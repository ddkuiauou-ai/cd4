const fs = require('node:fs');
const { hash } = require('node:crypto');
const { gunzipSync } = require('node:zlib');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { execFileSync } = require('node:child_process');
const { ROOT, STAGE, readJson, relativeFile, sha256, sourceFingerprint, sourceFingerprintPaths, writeJson } = require('./static-tools.cjs');
const { acquireStoreLock, jsonHash, operationPhase, planRelease, publishRelease, readRelease, writeReleaseBuildState } = require('./static-release-store.cjs');
const { RUNS, markReleaseRun, cleanReleaseRuns } = require('./clean-static-release.cjs');
const { createR2Client, r2Config, compareObjectResponse } = require('./static-r2-client.cjs');
const { buildRelease } = require('./build-static-release.cjs');
const { dailyRange } = require('./static-daily-input.cjs');
const { archiveSource, restoreSource, cleanPortable } = require('./static-portable-r2.cjs');

const CURRENT = 'cd-release/current.json';
const digest = /^[a-f0-9]{64}$/;
const commitHash = /^[a-f0-9]{40}$/;
const daySyntax = /^\d{4}-\d{2}-\d{2}$/;
const runName = /^release-[A-Za-z0-9]+$/;
const reviewKey = id => `cd-release/candidates/${id}.json`;
const modes = ['daily', 'full', 'verify'];
const valid = (pattern, value) => typeof value === 'string' && pattern.test(value);

function compareActive(left, right) {
  const active = inventory => {
    const byKey = new Map((inventory?.objects ?? []).map(row => [row.key, row]));
    return new Map((inventory?.activeKeys ?? [...byKey.keys()]).map(key => [key, byKey.get(key)]));
  };
  const current = active(left), candidate = active(right);
  const changed = [...candidate].filter(([key, record]) => JSON.stringify(record) !== JSON.stringify(current.get(key))).map(([key]) => key);
  const removed = [...current.keys()].filter(key => !candidate.has(key));
  return { changed, removed };
}

function batches(operations, chunk = 256) {
  const groups = new Map();
  for (const operation of operations) {
    const phase = operation.action === 'retire' ? 4 : operationPhase(operation.key);
    const group = groups.get(phase) ?? [];
    group.push(operation);
    groups.set(phase, group);
  }
  return [...groups].sort(([a], [b]) => a - b).flatMap(([phase, group]) => {
    const size = phase === 4 ? 1_000 : chunk;
    return Array.from({ length: Math.ceil(group.length / size) }, (_, i) => ({ phase, operations: group.slice(i * size, (i + 1) * size) }));
  });
}

async function bounded(items, limit, work) {
  let index = 0, failure;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!failure && index < items.length) {
      try { await work(items[index++]); } catch (error) { failure ??= error; }
    }
  });
  await Promise.all(workers);
  if (failure) throw failure;
}

async function getState(client, config) {
  const entry = await client.getJson(config.stateBucket, CURRENT);
  if (!entry) return { value: { version: 1, current: null, previous: null, pending: null }, etag: null };
  const { value } = entry;
  if (value?.version !== 1 || [value.current, value.previous].filter(row => row != null).some(row => !valid(digest, row.releaseId) || !valid(digest, row.candidateId)
    || !valid(commitHash, row.commit) || !valid(daySyntax, row.day))
    || (value.pending != null && (!valid(digest, value.pending.id) || !Number.isSafeInteger(value.pending.next) || value.pending.next < 0))) {
    throw new Error('Invalid durable R2 release pointer');
  }
  return entry;
}

async function getDescriptor(client, config, id) {
  if (!valid(digest, id)) throw new Error('Invalid candidate ID');
  const entry = await client.getJson(config.stateBucket, reviewKey(id), { forUpdate: false });
  if (!entry || entry.value.version !== 1 || jsonHash(entry.value) !== id || !valid(runName, entry.value.run)
    || !valid(commitHash, entry.value.commit) || !valid(daySyntax, entry.value.day)
    || (entry.value.runnerPlatform !== undefined && (entry.value.mode !== 'full' || entry.value.runnerPlatform !== 'win32'))) {
    throw new Error('Invalid or missing release candidate');
  }
  if (jsonHash(entry.value.inventory) !== entry.value.releaseId) throw new Error('R2 release inventory digest mismatch');
  return entry.value;
}

async function checkActiveInventory(client, config, active) {
  if (!active) return;
  const descriptor = await getDescriptor(client, config, active.candidateId);
  if (descriptor.releaseId !== active.releaseId || descriptor.commit !== active.commit || descriptor.day !== active.day) {
    throw new Error('R2 active inventory differs from its success pointer');
  }
  if (JSON.stringify(descriptor.portable?.head) !== JSON.stringify(active.portable)) {
    throw new Error('R2 portable publication head differs from its success pointer');
  }
  return descriptor;
}

async function smokeRelease(client, config, request = fetch) {
  const { value: { current } } = await getState(client, config);
  if (!current) throw new Error('No completed release to verify');
  const { inventory } = await checkActiveInventory(client, config, current);
  const active = new Set(inventory.activeKeys ?? inventory.objects.map(object => object.key));
  const objects = new Map(inventory.objects.map(object => [object.key, object]));
  const paths = {
    samsungPer: '/security/KOSPI.005930/per/',
    marketCsv: `/downloads/market/${current.day}.csv`,
  };
  const targets = Object.entries(paths).map(([label, url]) => {
    const key = url.slice(1) + (url.endsWith('/') ? 'index.html' : '');
    return { label, url, object: active.has(key) ? objects.get(key) : undefined };
  });
  async function compare(read) {
    const checks = await Promise.all(targets.map(async ({ label, url, object }) => {
      if (!object) return [label, { result: 'missing-active-key' }];
      try { return [label, await read(object, url)]; }
      catch { return [label, { result: 'request-failed' }]; }
    }));
    return { verified: checks.every(([, result]) => result.sha256Matches && result.contentTypeMatches),
      objects: Object.fromEntries(checks) };
  }
  const bucket = await compare(object => client.verifyObject(config.publicBucket, object));
  const publicOrigin = config.publicOriginConfigured
    ? await compare(async (object, url) => compareObjectResponse(await request(new URL(url, config.origin), {
      credentials: 'omit', redirect: 'manual', cache: 'no-cache', signal: AbortSignal.timeout(30_000),
    }), object))
    : { verified: false, skipped: 'R2_PUBLIC_ORIGIN is not configured' };
  return { mode: 'smoke', day: current.day, bucket, publicOrigin };
}

async function register(client, config, descriptor) {
  const id = jsonHash(descriptor);
  try { await client.putJson(config.stateBucket, reviewKey(id), descriptor); }
  catch (error) {
    if (error.code !== 'R2_CONFLICT') throw error;
    await getDescriptor(client, config, id);
  }
  return id;
}

async function putPointer(client, config, value, etag, stage) {
  try { return await client.putJson(config.stateBucket, CURRENT, value, etag); }
  catch (error) {
    if (error.code !== 'R2_CONFLICT') throw error;
    throw Object.assign(new Error(`R2 private state changed concurrently (${stage})`), { code: error.code });
  }
}

function fullOperations(plan) {
  const active = new Set(plan.inventory.activeKeys);
  return [...plan.inventory.objects.filter(object => active.has(object.key)).map(object => ({ action: 'put', ...object })),
    ...plan.operations.filter(operation => operation.action === 'retire')];
}

// A failed writer can have replaced even a file whose corrected bytes now
// match the last success. Re-publish those paths and sweep partial new keys.
function reconcilePending(operations, inventory, interrupted) {
  if (!interrupted) return operations;
  const objects = new Map(inventory.objects.map(row => [row.key, row]));
  const active = new Set(inventory.activeKeys);
  const done = new Set(operations.map(row => row.key));
  const result = operations.slice();
  for (const { key, sha256 } of interrupted.operations) {
    if (done.has(key)) continue;
    if (!objects.has(key)) result.push({ action: 'retire', key, sha256 });
    else if (active.has(key) && operationPhase(key) !== 0) result.push({ action: 'put', ...objects.get(key) });
  }
  return result;
}

function plannedCounts(operations) {
  const puts = operations.filter(row => row.action === 'put');
  return { putKeys: puts.length, putBytes: puts.reduce((total, row) => total + row.bytes, 0),
    deleteKeys: operations.length - puts.length };
}

// Public deletions are idempotent and follow the switch. If interrupted, use the
// committed inventory to finish only its obsolete keys before the next publication.
async function finishRetirement(client, config, entry, descriptor) {
  const { retiring, ...state } = entry.value;
  if (!retiring) return entry;
  if (state.pending || !state.current) throw new Error('Invalid R2 cleanup pointer');
  descriptor ??= await checkActiveInventory(client, config, state.current);
  const live = new Set(descriptor.inventory.objects.map(object => object.key));
  const keys = descriptor.operations.filter(row => row.action === 'retire').map(row => relativeFile(row.key));
  if (keys.some(key => live.has(key))) throw new Error('Cannot remove a live R2 object');
  for (let offset = 0; offset < keys.length; offset += 1000) await client.deleteKeys(config.publicBucket, keys.slice(offset, offset + 1000));
  return { value: state, etag: await putPointer(client, config, state, entry.etag, 'cleanup') };
}

async function executePending({ client, config, entry, descriptor, candidate, compressedHtml, concurrency = 24 }) {
  let { value, etag } = entry;
  const pending = value.pending;
  if (!pending || pending.id !== jsonHash(descriptor) || pending.base !== (value.current?.releaseId ?? null)
    || descriptor.base !== pending.base || descriptor.baseCandidateId !== (value.current?.candidateId ?? null)) {
    throw new Error('R2 candidate base changed');
  }
  const ordered = batches(descriptor.operations);
  if (pending.next > ordered.length) throw new Error('Invalid R2 checkpoint');
  for (const operation of descriptor.operations) {
    relativeFile(operation.key);
    if (operation.action !== 'retire' && (operation.action !== 'put' || !digest.test(operation.sha256))) throw new Error('Invalid R2 key operation');
  }
  let uploadedBytes = 0;
  for (let index = pending.next; index < ordered.length; index++) {
    const group = ordered[index];
    if (group.phase === 4) break;
    await bounded(group.operations, concurrency, async operation => {
      const compressed = compressedHtml?.get(operation.key);
      const raw = compressed
        ? gunzipSync(await fs.promises.readFile(compressed.file), { maxOutputLength: operation.bytes + 1 })
        : await fs.promises.readFile(path.join(candidate, ...operation.key.split('/')));
      if (raw.length !== operation.bytes || hash('sha256', raw) !== operation.sha256) {
        throw new Error(`Candidate object changed: ${operation.key}`);
      }
      const bytes = await client.putObject(config.publicBucket, operation, raw);
      uploadedBytes += bytes;
    });
    if (descriptor.mode !== 'daily' || !descriptor.portable) {
      value = { ...value, pending: { ...pending, next: index + 1 } };
      etag = await putPointer(client, config, value, etag, 'checkpoint');
    }
  }
  const current = { releaseId: descriptor.releaseId, candidateId: pending.id, commit: descriptor.commit, day: descriptor.day,
    ...(descriptor.portable && { portable: descriptor.portable.head }) };
  const completed = { version: 1, current, pending: null };
  if (ordered.at(-1)?.phase === 4) completed.retiring = true;
  etag = await putPointer(client, config, completed, etag, 'commit');
  let cleaned;
  if (descriptor.portable) {
    try { cleaned = await cleanPortable({ client, bucket: config.stateBucket, readPointer: () => getState(client, config), id: pending.id, descriptor }); }
    catch (error) { console.warn('Portable R2 cleanup deferred:', error.code ?? error.name); }
  }
  await finishRetirement(client, config, { value: completed, etag }, descriptor);
  return { uploadedBytes, cleaned };
}

function previousRelease(current, descriptor) {
  if (!current) return null;
  const { inventory } = descriptor;
  const objects = new Map(inventory.objects.map(object => [object.key, object]));
  const keys = inventory.activeKeys ?? [...objects.keys()];
  const active = new Set(keys);
  return { releaseId: current.releaseId, inventory, objects, active,
    activeDigest: jsonHash(keys.map(key => objects.get(key))) };
}

function committedFingerprint(commit, temporary) {
  const checkout = path.join(temporary, 'candidate-commit');
  fs.mkdirSync(checkout);
  try {
    const archive = path.join(temporary, 'candidate-commit.tar');
    execFileSync('git', ['archive', '--format=tar', '--output=' + archive, commit, '--', ...sourceFingerprintPaths],
      { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    execFileSync('tar', ['-xf', archive, '-C', checkout], { stdio: ['ignore', 'pipe', 'pipe'] });
    return sourceFingerprint(checkout);
  } catch {
    throw new Error('Cannot identify the registered full candidate commit from local Git history');
  }
}

function requireLocal(file, expected, directory = false) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!(directory ? stat?.isDirectory() : stat?.isFile()) || fs.realpathSync(file) !== expected) {
    throw new Error('Owning runner is missing a controlled full candidate file or directory');
  }
}

async function checkPortableRecovery(client, descriptor, source, state, manifest) {
  const { portable } = descriptor;
  if (!portable) return;
  const head = { sample: manifest.sample, sourcePublications: manifest.sourcePublications, referenceDate: manifest.referenceDate };
  const { sourceCode, routes, documents, buildId, snapshotId } = state;
  const expectedState = { sourceCode, routes, documents, buildId, snapshotId };
  if (portable.version !== 1 || !Array.isArray(portable.parts) || !portable.parts.length || portable.output !== undefined
    || jsonHash(head) !== jsonHash(portable.head) || jsonHash(expectedState) !== jsonHash(portable.state)) {
    throw new Error('Registered portable baseline differs from the local full candidate');
  }
  const missing = new Set(portable.parts.map(part => part.key));
  for await (const key of client.listPortableKeys()) missing.delete(key);
  if (missing.size) throw new Error('A registered portable source bundle is missing');
  const root = fs.realpathSync(source);
  const seen = new Set();
  for (const part of portable.parts) {
    if (!valid(digest, part.sha256) || !Number.isSafeInteger(part.bytes) || part.bytes < 0
      || !/^cd-release\/portable\/source\/release-[A-Za-z0-9]+\/[a-f0-9]{64}\.gz$/.test(part.key)
      || !part.key.endsWith(`/${part.sha256}.gz`) || !Array.isArray(part.files) || !part.files.length) {
      throw new Error('Invalid registered portable source bundle');
    }
    for (const object of part.files) {
      const key = relativeFile(object.key);
      const filename = path.join(root, key);
      requireLocal(filename, filename);
      if (seen.has(key) || fs.statSync(filename).size !== object.bytes || sha256(filename) !== object.sha256) {
        throw new Error('Frozen source differs from its registered portable baseline');
      }
      seen.add(key);
    }
  }
  if (!['manifest.json', 'identities.json', 'companies.json', 'company-assets.json'].every(key => seen.has(key))) {
    throw new Error('Registered portable baseline is missing frozen source metadata');
  }
}

async function verifyFullRecovery({ client, config, descriptor, current, store, scratch, fingerprint, platform }) {
  const ownerPlatform = descriptor.runnerPlatform ?? 'darwin';
  if (platform !== ownerPlatform) {
    throw new Error(`A registered full candidate requires its owning ${ownerPlatform === 'win32' ? 'Windows' : 'Mac'} runner`);
  }
  if (!fs.lstatSync(RUNS, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error('Owning runner is missing its full candidate storage');
  }
  const run = path.join(RUNS, descriptor.run);
  const real = path.join(fs.realpathSync(RUNS), descriptor.run);
  requireLocal(run, real, true);
  const source = path.join(run, 'source');
  const output = path.join(run, 'out');
  const record = name => {
    const file = path.join(run, name);
    requireLocal(file, path.join(real, name));
    try { return readJson(file); }
    catch { throw new Error('Invalid owning runner full candidate record'); }
  };
  const owner = record('release-owner.json');
  const report = record('report.json');
  const state = record('build-state.json');
  if (owner.version !== 1 || owner.status !== 'candidate' || owner.store !== path.resolve(store)
    || !Array.isArray(owner.references) || ![source, output, state.packInput].every(file => owner.references.includes(file))
    || report.success !== true || report.candidateOnly !== true || report.dryRun !== true || report.mode !== 'full'
    || report.pointerWrites !== 0 || report.totalObjects !== descriptor.inventory.objects.length
    || report.run !== run || report.output !== output || report.source !== source
    || report.releaseId !== descriptor.releaseId || report.day !== descriptor.day
    || state.mode !== 'full' || state.sample !== false || state.source !== source
    || state.candidateOut !== output || state.baseReleaseId !== descriptor.base || state.day !== descriptor.day
    || !valid(digest, state.sourceCode) || ![source, path.join(run, 'packed-input')].includes(state.packInput)
    || (current?.portable && !descriptor.portable)) {
    throw new Error('Registered full candidate differs from the owning runner records');
  }
  requireLocal(output, path.join(real, 'out'), true);
  requireLocal(source, path.join(real, 'source'), true);
  requireLocal(state.packInput, path.join(real, path.basename(state.packInput)), true);
  const manifest = record('source/manifest.json');
  const packed = state.packInput === source ? manifest : record('packed-input/manifest.json');
  if (manifest.version !== 1 || manifest.sample?.enabled !== false || manifest.referenceDate !== descriptor.day
    || packed.snapshotId !== state.snapshotId || packed.referenceDate !== descriptor.day
    || fingerprint(descriptor.commit, scratch()) !== state.sourceCode) {
    throw new Error('Frozen full candidate day, snapshot or commit differs from its registration');
  }
  const baseline = previousRelease(current, await checkActiveInventory(client, config, current));
  await checkPortableRecovery(client, descriptor, source, state, manifest);
  let plan;
  try { plan = await planRelease({ candidate: output, previous: baseline }); }
  catch { throw new Error('Owning runner could not verify the full candidate output'); }
  if (plan.releaseId !== descriptor.releaseId || jsonHash(fullOperations(plan)) !== jsonHash(descriptor.operations)
    || jsonHash(plan.operations) !== jsonHash(report.operations)) {
    throw new Error('Full candidate output or operations differ from the registered inventory');
  }
}

async function adoptLocal(store, descriptor) {
  const run = path.join(RUNS, descriptor.run);
  const candidate = path.join(run, 'out');
  const state = readJson(path.join(run, 'build-state.json'));
  const result = await publishRelease({ candidate, root: store, expectedPrevious: descriptor.base,
    beforeCommit({ releaseId }) {
      if (releaseId !== descriptor.releaseId) throw new Error('Local candidate diverges from the R2 release');
      writeReleaseBuildState(store, releaseId, state);
    } });
  if (result.releaseId !== descriptor.releaseId) throw new Error('Local candidate diverges from the R2 release');
  if (!result.pointerWrites) writeReleaseBuildState(store, result.releaseId, state);
  markReleaseRun(run, store, 'published', [state.source, state.packInput, candidate]);
  return result;
}

async function deploy(options, { client, config, build = buildRelease,
  platform = process.platform, fingerprint = committedFingerprint } = {}) {
  const { mode, store, candidateId, commit, concurrency = 24, day, input, pointerOnly } = options;
  let repair = dailyRange(options);
  if (repair && (mode !== 'daily' || day !== undefined || input !== undefined)) {
    throw new Error('Use --date or --from [--to] only with a daily DB build');
  }
  if (input !== undefined && (mode !== 'daily' || !valid(daySyntax, day) || !path.isAbsolute(input))) {
    throw new Error('A refreshed input requires daily mode, an explicit business day, and an absolute input path');
  }
  if (pointerOnly) {
    if (mode !== 'status') throw new Error('--pointer-only requires --mode status');
    const { value } = await getState(client, config);
    const { current, pending } = value;
    const head = current?.portable;
    if (!Object.hasOwn(value, 'current') || (head !== undefined && (head?.referenceDate !== current.day
      || head.sample?.enabled !== false || !head.sourcePublications || typeof head.sourcePublications !== 'object'
      || Array.isArray(head.sourcePublications)))) {
      throw new Error('Invalid durable R2 release pointer');
    }
    return { mode, current, pending, pendingMode: pending?.mode ?? null, readable: true };
  }
  if (mode === 'smoke') return smokeRelease(client, config);
  const roles = ['public', 'state'];
  if (mode === 'status') {
    const probes = await Promise.allSettled(roles.map(role => client.probeBucket(config[role + 'Bucket'])));
    const buckets = Object.fromEntries(probes.map((result, index) => [roles[index], result.status === 'fulfilled'
      ? result.value : { readable: false, transportFailed: true }]));
    if (probes.some(result => result.status !== 'fulfilled' || !result.value.readable)) return { mode, buckets, readable: false };
    const entry = await getState(client, config);
    await checkActiveInventory(client, config, entry.value.current);
    const pendingMode = entry.value.pending && (entry.value.pending.mode
      ?? (await getDescriptor(client, config, entry.value.pending.id)).mode);
    const fullCandidates = [];
    for await (const key of client.listPortableKeys('cd-release/candidates/')) {
      const id = /^cd-release\/candidates\/([a-f0-9]{64})\.json$/.exec(key)?.[1];
      if (!id || id === entry.value.current?.candidateId) continue;
      const candidate = await getDescriptor(client, config, id);
      if (candidate.mode === 'full' && candidate.baseCandidateId === (entry.value.current?.candidateId ?? null)) {
        fullCandidates.push({ candidateId: id, run: candidate.run });
      }
    }
    return { mode, ...entry.value, pendingMode, fullCandidates, buckets, readable: true };
  }
  if (mode === 'provision') {
    const unlock = acquireStoreLock(store, 'r2-operation');
    try {
      const stateBucket = await client.prepareBucket(config.stateBucket);
      const publicBucket = await client.prepareBucket(config.publicBucket);
      return { mode, buckets: { public: publicBucket.status, state: stateBucket.status } };
    } finally { unlock(); }
  }
  const checks = await Promise.allSettled(roles.map(role => client.checkBucket(config[role + 'Bucket'])));
  const faults = checks.flatMap((result, index) => result.status === 'rejected' ? [roles[index] + ': ' + result.reason.message] : []);
  if (faults.length) throw new Error('R2 bucket preflight failed (' + faults.join(', ') + ')');
  const unlock = acquireStoreLock(store, 'r2-operation');
  let temporary;
  function scratch() { return temporary ??= fs.mkdtempSync(path.join(store, 'portable-')); }
  try {
    let entry = await getState(client, config);
    if (entry.value.retiring) entry = await finishRetirement(client, config, entry);
    const current = entry.value.current;
    if (input !== undefined) {
      if (!current?.portable || entry.value.pending) {
        throw new Error('A refreshed daily requires a published portable baseline with no interrupted release');
      }
      if (day <= current.day) throw new Error('A refreshed daily must advance the published business day');
      const manifest = readJson(path.join(input, 'manifest.json'));
      const heads = manifest.sourcePublications ?? {};
      if (manifest.referenceDate !== day || manifest.sample?.enabled !== false
        || !Object.keys(heads).length || Object.values(heads).some(head => head.asOf !== day)
        || Object.keys(current.portable.sourcePublications).some(key => !heads[key])) {
        throw new Error('Refreshed input must contain a complete official publication for the requested business day');
      }
    }
    const pending = entry.value.pending;
    const rebuild = pending && (mode === 'full' || (mode === 'daily' && pending.mode === 'daily'));
    const interrupted = rebuild ? await getDescriptor(client, config, pending.id) : null;
    if (interrupted && (interrupted.baseCandidateId !== (current?.candidateId ?? null)
      || interrupted.base !== (current?.releaseId ?? null))) throw new Error('Interrupted release base changed');
    if (mode === 'daily' && interrupted?.repair) {
      const retry = dailyRange(interrupted.repair);
      if (repair && JSON.stringify(repair) !== JSON.stringify(retry)) throw new Error('Retry the interrupted daily first without date arguments');
      repair = retry;
    }
    const targetedResume = mode === 'resume' && candidateId !== undefined;
    if (targetedResume && !valid(digest, candidateId)) throw new Error('Invalid candidate ID');
    if (targetedResume && entry.value.pending && entry.value.pending.id !== candidateId) {
      throw new Error('A different R2 candidate is pending');
    }
    if (pending && !rebuild && !['resume', 'promote'].includes(mode)) {
      throw new Error('Resume the interrupted R2 release before starting another');
    }
    if (targetedResume && !entry.value.pending && current?.candidateId === candidateId) {
      if ((await checkActiveInventory(client, config, current)).mode !== 'full') {
        throw new Error('Only a registered full candidate can be recovered by ID');
      }
      return { mode, candidateId, releaseId: current.releaseId, day: current.day, ...plannedCounts([]) };
    }
    if (mode === 'resume' && !entry.value.pending && !targetedResume) {
      if (!current) return { mode, ...plannedCounts([]) };
      if (!current.portable && readRelease(store)?.releaseId !== current.releaseId) {
        await adoptLocal(store, await checkActiveInventory(client, config, current));
      }
      return { mode, releaseId: current.releaseId, ...plannedCounts([]) };
    }
    const base = current?.releaseId ?? null;
    let descriptor, id, compressedHtml, daily;
    if (mode === 'resume' || mode === 'promote') {
      id = (mode === 'resume' && !targetedResume) ? entry.value.pending?.id : candidateId;
      if (entry.value.pending && entry.value.pending.id !== id) throw new Error('A different R2 candidate is pending');
      descriptor = await getDescriptor(client, config, id);
      if (mode === 'promote' && descriptor.mode !== 'verify') throw new Error('Only an independent review candidate can be promoted');
      if (targetedResume && descriptor.mode !== 'full') throw new Error('Only a registered full candidate can be recovered by ID');
    } else {
      if (['daily', 'verify'].includes(mode) && !base) throw new Error('Publish a full R2 baseline first');
      if (mode === 'verify' && commit !== current.commit) throw new Error('Independent verification requires the last successful commit');
      if (mode === 'daily' && commit !== current.commit) {
        return { mode, requiresFull: true, reason: 'The checked-out commit differs from the last successful release.', ...plannedCounts([]) };
      }
      const targetDay = mode === 'verify' ? current.day : day;
      let baselineDescriptor, baseline, buildOptions = {};
      if (mode === 'daily' && current.portable) {
        const source = path.join(scratch(), 'source');
        writeJson(path.join(source, 'manifest.json'), current.portable);
        buildOptions = { previousRelease: { releaseId: base }, previousState: { source }, portable: {
          interruptedKeys: interrupted && new Set(interrupted.operations.map(row => row.key)),
          async restoreSource() {
            baselineDescriptor = await checkActiveInventory(client, config, current);
            baseline = previousRelease(current, baselineDescriptor);
            const previousState = await restoreSource({ client, checkpoint: baselineDescriptor.portable,
              source, temporary, parallel: bounded });
            return { previousRelease: baseline, previousState };
          },
        } };
      } else {
        const local = readRelease(store);
        if (mode === 'daily' && local?.releaseId !== base) return { mode, requiresFull: true,
          reason: 'Publish a full R2 release to create the portable daily baseline.', ...plannedCounts([]) };
        baselineDescriptor = await checkActiveInventory(client, config, current);
        baseline = local?.releaseId === base && !current?.portable ? local : previousRelease(current, baselineDescriptor);
        if (mode !== 'daily') buildOptions = { previousRelease: baseline, previousState: null };
      }
      const report = await build({ store, daily: mode === 'daily', candidateOnly: true, clean: mode === 'verify',
        independent: mode === 'verify', day: targetDay, ...(input !== undefined && { input }), ...repair, ...buildOptions });
      if (report.requiresFull) return { mode, requiresFull: true, reason: report.reason, ...plannedCounts([]) };
      if (report.unchanged && (interrupted || (repair && !report.daily))) throw new Error('The requested daily could not be rebuilt');
      if (report.unchanged) return { mode, releaseId: base, day: current?.day,
        reason: report.reason, ...(report.daily && { daily: report.daily }), ...(report.key && { publicationKey: report.key }), ...plannedCounts([]) };
      if (!daySyntax.test(report.day)) throw new Error('R2 publication requires a valid frozen business day');
      const plan = report.plan ?? await planRelease({ candidate: report.output, root: store, previous: baseline, retainPrevious: false });
      const diff = compareActive(baseline?.inventory, plan.inventory);
      if (mode === 'verify' && !diff.changed.length && !diff.removed.length) {
        markReleaseRun(report.run, store, 'unchanged');
        try { cleanReleaseRuns({ store }); } catch (error) { console.warn('Local release cleanup deferred:', error.code ?? error.name); }
        return { mode, equal: true, releaseId: base, ...plannedCounts([]) };
      }
      daily = report.daily;
      compressedHtml = report.compressedHtml;
      const operations = reconcilePending(mode === 'daily' ? plan.operations : fullOperations(plan), plan.inventory, interrupted);
      descriptor = { version: 1, mode, run: path.basename(report.run), base, baseCandidateId: entry.value.current?.candidateId ?? null,
        releaseId: plan.releaseId, commit,
        day: report.day, inventory: plan.inventory, operations, ...(repair && { repair }),
        ...(mode === 'full' && platform === 'win32' && { runnerPlatform: platform }) };
      if (mode === 'daily' && !operations.length && !report.state) return { mode, releaseId: base, ...plannedCounts([]) };
      if (report.state) {
        descriptor.portable = await archiveSource({ client, state: report.state, run: descriptor.run, temporary: scratch(),
          previous: mode === 'full' ? undefined : baselineDescriptor?.portable, parallel: bounded });
      } else if (current?.portable) throw new Error('Candidate has no portable daily baseline');
      id = await register(client, config, descriptor);
      console.log('R2 candidate registered:', id);
      if (mode === 'verify') return { mode, equal: false, candidateId: id, releaseId: plan.releaseId,
        changedKeys: diff.changed.length, removedKeys: diff.removed.length, ...plannedCounts([]), promotion: plannedCounts(operations) };
    }
    if (descriptor.base !== base || descriptor.baseCandidateId !== (entry.value.current?.candidateId ?? null)) {
      throw new Error('Review candidate base is stale; build another candidate');
    }
    if (descriptor.runnerPlatform === 'win32' && platform !== 'win32') {
      throw new Error('A registered full candidate requires its owning Windows runner');
    }
    if (targetedResume && !entry.value.pending) {
      await verifyFullRecovery({ client, config, descriptor, current, store, scratch, fingerprint, platform });
    }
    const localCandidate = path.join(RUNS, descriptor.run, 'out');
    const candidate = fs.existsSync(path.join(localCandidate, 'index.html')) ? localCandidate : null;
    if (mode === 'resume' && descriptor.mode === 'daily' && descriptor.portable) throw new Error('Run daily again to rebuild the interrupted update');
    if (!candidate && !compressedHtml?.has('index.html')) throw new Error('Candidate unavailable on this runner; start a new full build');
    if (!pending || rebuild) {
      const value = { version: 1, current, pending: { id, base, next: 0, mode: descriptor.mode,
        ...(descriptor.portable && { portable: true }) } };
      entry = { value, etag: await putPointer(client, config, value, entry.etag, 'claim') };
    }
    const { uploadedBytes, cleaned } = await executePending({ client, config, entry, descriptor, candidate: candidate ?? localCandidate, compressedHtml, concurrency });
    if (!descriptor.portable) await adoptLocal(store, descriptor);
    else if (fs.existsSync(localCandidate)) markReleaseRun(path.dirname(localCandidate), store, 'published');
    try { cleanReleaseRuns({ store }); } catch (error) { console.warn('Local release cleanup deferred:', error.code ?? error.name); }
    return { mode, candidateId: id, releaseId: descriptor.releaseId, day: descriptor.day, ...plannedCounts(descriptor.operations), uploadedBytes, cleaned, daily };
  } finally {
    try { if (temporary) fs.rmSync(temporary, { recursive: true, force: true }); }
    finally { unlock(); }
  }
}

function resolveAppBuild(mode, configured = process.env.STATIC_RELEASE_APP_CHECKOUT) {
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  if (configured === undefined) return { commit: git(ROOT, 'rev-parse', 'HEAD'), build: buildRelease };
  if (!['daily', 'verify'].includes(mode) || !path.isAbsolute(configured)) {
    throw new Error('STATIC_RELEASE_APP_CHECKOUT requires daily or verify mode and an absolute checkout path');
  }
  try {
    const checkout = fs.realpathSync(configured);
    const commit = git(checkout, 'rev-parse', 'HEAD');
    if (!valid(commitHash, commit) || fs.realpathSync(git(checkout, 'rev-parse', '--show-toplevel')) !== checkout
      || git(checkout, 'status', '--porcelain', '--untracked-files=normal')) {
      throw new Error('Invalid app checkout');
    }
    git(ROOT, 'merge-base', '--is-ancestor', commit, 'HEAD');
    const script = path.join(checkout, 'scripts', 'build-static-release.cjs');
    requireLocal(script, script);
    const { buildRelease: build } = require(script);
    if (typeof build !== 'function') throw new Error('Invalid app build');
    return { commit, build };
  } catch {
    throw new Error('STATIC_RELEASE_APP_CHECKOUT must be a clean repository checkout of an ancestor of the release controller');
  }
}

function githubSummary(report) {
  if (!process.env.GITHUB_STEP_SUMMARY) return;
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
    '### R2 ' + report.mode, '', `- 릴리스: ${report.releaseId ?? '—'}`,
    `- 후보: ${report.candidateId ?? '—'}`, `- 공개 PUT 계획: ${report.putKeys ?? 0}개 (원문 ${report.putBytes ?? 0} bytes)`,
    `- 이번 실행의 공개 PUT 본문: ${report.uploadedBytes ?? 0} bytes`,
    `- 철회: ${report.deleteKeys ?? 0}`,
    ...(report.daily ? ['- 반영한 기간 ' + report.daily.ranges.map(r => r.from + ' ~ ' + r.to).join(', ') + ' (' + report.daily.tradingDays + '거래일)'] : []),
    ...(report.mode === 'daily' && report.reason && !report.requiresFull
      ? [`- 유지한 공개일: ${report.day} (${report.reason}${report.publicationKey ? ', ' + report.publicationKey : ''})`] : []),
    ...(report.equal === false ? [`- 변경 ${report.changedKeys}, 제거 ${report.removedKeys}. 후보 ID로 promote를 실행해 검수본을 게시합니다.`] : []),
    ...(report.requiresFull ? [`- 전체 빌드 필요: ${String(report.reason).replace(/[\r\n]/g, ' ')}`] : []), '',
  ].join('\n') + '\n');
}

if (require.main === module) {
  Promise.resolve().then(async () => {
    const { values } = parseArgs({ options: { mode: { type: 'string' }, store: { type: 'string' }, day: { type: 'string' },
      date: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' },
      'candidate-id': { type: 'string' }, 'pointer-only': { type: 'boolean' }, input: { type: 'string' } } });
    if (!['full', 'daily', 'verify', 'promote', 'resume', 'status', 'provision', 'smoke'].includes(values.mode)) {
      throw new Error('Choose --mode full, daily, verify, promote, resume, status, provision or smoke');
    }
    if (values['pointer-only'] && (values.mode !== 'status' || values.day !== undefined || values['candidate-id'] !== undefined
      || values.input !== undefined || values.date !== undefined || values.from !== undefined || values.to !== undefined)) {
      throw new Error('--pointer-only is only for release status without a day or candidate');
    }
    if (!process.env.STATIC_RELEASE_HOME) throw new Error('Set STATIC_RELEASE_HOME to the dedicated persistent runner directory');
    const { commit, build } = resolveAppBuild(values.mode);
    if (!commitHash.test(commit)) throw new Error('Cannot resolve the checked-out commit');
    const config = r2Config();
    const client = createR2Client(config);
    const concurrency = Number(process.env.R2_PUT_CONCURRENCY ?? 24);
    if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64) throw new Error('R2_PUT_CONCURRENCY must be between 1 and 64');
    const result = await deploy({ mode: values.mode, store: path.resolve(values.store ?? path.join(STAGE, 'r2-local-release')),
      commit, concurrency, candidateId: values['candidate-id'],
      date: values.date, from: values.from, to: values.to,
      day: values.day, input: values.input, pointerOnly: values['pointer-only'] }, { client, config, build });
    if (values.mode === 'status' && result.readable && process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, `release_commit=${result.current?.commit ?? ''}\nrelease_day=${result.current?.day ?? ''}\n` +
        `release_id=${result.current?.releaseId ?? ''}\npending_mode=${modes.includes(result.pendingMode) ? result.pendingMode : ''}\n` +
        `pending_next=${result.pending?.next ?? ''}\n` +
        `active_portable=${Boolean(result.current?.portable)}\n`);
    }
    if (values.mode === 'status') {
      console.log(JSON.stringify({ mode: 'status', ...(values['pointer-only'] && { pointerOnly: true }), buckets: result.buckets,
        ...(result.readable ? { activeRelease: Boolean(result.current), releaseId: result.current?.releaseId ?? null,
          releaseCommit: result.current?.commit ?? null, releaseDay: result.current?.day ?? null, activePortable: Boolean(result.current?.portable),
          interruptedRelease: Boolean(result.pending), pendingMode: modes.includes(result.pendingMode) ? result.pendingMode : null,
          pendingNext: result.pending?.next ?? null, fullCandidates: result.fullCandidates } : {}),
        publicOrigin: config.origin.href }));
      if (!result.readable) process.exitCode = 1;
    } else if (values.mode === 'provision') {
      console.log(JSON.stringify(result));
    } else if (values.mode === 'smoke') {
      console.log(JSON.stringify(result));
      if (!result.bucket.verified || (config.publicOriginConfigured && !result.publicOrigin.verified)) process.exitCode = 1;
    } else {
      githubSummary(result);
      console.log(JSON.stringify(result));
    }
    if (result.requiresFull) process.exitCode = 2;
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { compareActive, batches, plannedCounts, executePending, deploy, smokeRelease };
