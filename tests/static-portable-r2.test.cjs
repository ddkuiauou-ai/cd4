const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { gzipSync } = require('node:zlib');
const { releaseRunFixtures } = require('./helpers/release-run-fixtures.cjs');

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-portable-test-'));
process.env.STATIC_RELEASE_HOME = home;
test.after(() => fs.rmSync(home, { recursive: true, force: true }));
const { RUNS, markReleaseRun } = require('../scripts/clean-static-release.cjs');
const { deploy } = require('../scripts/deploy-static-r2.cjs');
const { planRelease } = require('../scripts/static-release-store.cjs');
const { createR2Client } = require('../scripts/static-r2-client.cjs');
const { cleanPortable } = require('../scripts/static-portable-r2.cjs');
const { readJson, writeJson } = require('../scripts/static-tools.cjs');
const createRun = releaseRunFixtures(test, RUNS);

const CURRENT = 'cd-release/current.json';
const commit = 'a'.repeat(40);
const config = { publicBucket: 'test-site', stateBucket: 'test-state', origin: new URL('https://example.test/') };
const sha256 = data => createHash('sha256').update(data).digest('hex');
const partName = sha256('SECURITY').slice(0, 32);
const archiveKey = `data/security-history/${partName}.archive.json.gz`;
const currentKey = `data/security-history/${partName}.current.json.gz`;
const securityKey = 'data/security/SECURITY.json.gz';
const firstDay = '2026-11-25', secondDay = '2026-11-26', thirdDay = '2026-11-27';
const sourcePublication = 'security_latest/krx-all';

function memoryR2() {
  const metadata = new Map(), privateObjects = new Map(), publicObjects = new Map(), publicHeaders = new Map();
  const metadataReads = [], privateReads = [], privateWrites = [], publicWrites = [];
  const mock = { metadata, privateObjects, publicObjects, publicHeaders, metadataReads, privateReads, privateWrites, publicWrites };
  mock.client = {
    async checkBucket(bucket) { assert.ok([config.stateBucket, config.publicBucket].includes(bucket)); },
    async probeBucket() { return { readable: true }; },
    async getJson(bucket, key) {
      assert.equal(bucket, config.stateBucket);
      metadataReads.push(key);
      return structuredClone(metadata.get(key) ?? null);
    },
    async putJson(bucket, key, value, etag = null) {
      assert.equal(bucket, config.stateBucket);
      assert.equal(metadata.get(key)?.etag ?? null, etag);
      if (mock.failClaim && key === CURRENT && value.pending?.next === 0) {
        throw Object.assign(new Error('candidate claim conflict'), { code: 'R2_CONFLICT' });
      }
      const next = sha256(JSON.stringify(value));
      metadata.set(key, { value: structuredClone(value), etag: next });
      return next;
    },
    async putPrivateObject(object, file) {
      if (mock.failPrivate) throw new Error('private staged PUT failed');
      const bytes = fs.readFileSync(file);
      assert.equal(object.sha256, sha256(bytes));
      assert.equal(object.bytes, bytes.length);
      privateObjects.set(object.key, bytes);
      privateWrites.push(object.key);
    },
    async getPrivateObject(object, file) {
      const bytes = privateObjects.get(object.key);
      assert.equal(object.sha256, sha256(bytes));
      assert.equal(object.bytes, bytes.length);
      privateReads.push(object.key);
      fs.writeFileSync(file, bytes);
    },
    async *listPortableKeys(prefix = 'cd-release/portable/') {
      yield* [...metadata.keys(), ...privateObjects.keys()].filter(key => key.startsWith(prefix));
    },
    async putObject(bucket, object, raw) {
      assert.equal(bucket, config.publicBucket);
      if (mock.failPublic === object.key) throw new Error('public staged PUT failed');
      publicObjects.set(object.key, raw.toString('utf8'));
      publicHeaders.set(object.key, object.headers);
      publicWrites.push(object.key);
      return raw.length;
    },
    async deleteKeys(bucket, keys) {
      const objects = bucket === config.stateBucket ? privateObjects : publicObjects;
      for (const key of keys) {
        objects.delete(key);
        if (bucket === config.stateBucket) metadata.delete(key);
      }
    },
  };
  return mock;
}

async function fixture(day, revision, options, previousRelease = options.previousRelease, stage) {
  const run = createRun();
  const output = path.join(run, 'out');
  const source = path.join(run, 'source');
  for (const directory of ['data/security', 'data/security-history', 'data/company', 'assets', 'rankings']) {
    fs.mkdirSync(path.join(source, directory), { recursive: true });
  }
  fs.mkdirSync(path.join(output, 'downloads/market'), { recursive: true });
  writeJson(path.join(source, 'manifest.json'), { version: 1, snapshotId: day, separatedCompanyAssets: true, historyPacks: true,
    sourcePublications: { [sourcePublication]: { asOf: day, revision } }, sample: { enabled: false }, referenceDate: day });
  writeJson(path.join(source, 'identities.json'), [{ securityId: 'SECURITY' }]);
  for (const file of ['companies.json', 'company-assets.json']) writeJson(path.join(source, file), {});
  for (const [key, content] of [[archiveKey, 'frozen archive'], [currentKey, day], [securityKey, revision]]) {
    fs.writeFileSync(path.join(source, key), gzipSync(content));
  }
  fs.writeFileSync(path.join(source, 'data/company/COMPANY.json.gz'), 'not carried');
  fs.writeFileSync(path.join(source, 'assets/historical.json'), 'not carried');
  fs.writeFileSync(path.join(source, 'rankings/rank.json'), 'not carried');
  fs.writeFileSync(path.join(output, 'index.html'), `<p>${revision}</p>`);
  fs.writeFileSync(path.join(output, 'robots.txt'), 'User-agent: *');
  fs.writeFileSync(path.join(output, 'downloads/market', day + '.csv'), `\uFEFF기준일,종목코드\n${day},005930`);
  const plan = await planRelease({ candidate: output, previous: previousRelease, ...stage?.(output) });
  const state = { source, day, sourceCode: 'f'.repeat(64), routes: { '/': revision }, documents: plan.documents,
    buildId: 'b'.repeat(64), snapshotId: day, candidateOut: output, packInput: source, mode: 'full', sample: false,
    baseReleaseId: previousRelease?.releaseId ?? null };
  writeJson(path.join(run, 'build-state.json'), state);
  writeJson(path.join(run, 'report.json'), { run, source, day, output, releaseId: plan.releaseId, operations: plan.operations,
    success: true, candidateOnly: true, dryRun: true, mode: 'full', pointerWrites: 0, totalObjects: plan.inventory.objects.length });
  markReleaseRun(run, options.store, 'candidate', [source, output]);
  return { run, output, day, plan, state };
}

test('the owning Mac can safely claim an exact registered full candidate before the pending pointer exists', async () => {
  const mock = memoryR2();
  const store = path.join(home, 'recover-mac');
  const run = (mode, extra = {}, dependencies = {}) => deploy({ mode, store, commit, ...extra }, {
    client: mock.client, config, platform: 'darwin', fingerprint: candidateCommit => {
      assert.equal(candidateCommit, commit);
      return 'f'.repeat(64);
    },
    build: () => assert.fail('recovery must use the saved full output'), ...dependencies,
  });
  const first = await run('full', {}, { build: options => fixture(firstDay, '1000', options) });
  let saved;
  mock.failClaim = true;
  await assert.rejects(run('full', {}, { build: async options => (saved = await fixture(secondDay, '1001', options)) }),
    { code: 'R2_CONFLICT', message: 'R2 private state changed concurrently (claim)' });
  mock.failClaim = false;
  const candidates = [...mock.metadata].filter(([key]) => key.startsWith('cd-release/candidates/'));
  const [registered, { value: descriptor }] = candidates.at(-1);
  const candidateId = path.basename(registered, '.json');
  assert.equal(descriptor.releaseId, saved.plan.releaseId);
  assert.deepEqual((await run('status')).fullCandidates, [{ candidateId, run: path.basename(saved.run) }]);
  const putCount = mock.publicWrites.length;
  const resume = (options, dependencies) => run('resume', { candidateId, commit: '9'.repeat(40), ...options }, dependencies);
  const pointer = () => mock.metadata.get(CURRENT).value;
  assert.equal(pointer().current.candidateId, first.candidateId);
  assert.equal(pointer().pending, null);
  await assert.rejects(resume({}, { platform: 'linux' }), /requires its owning Mac/);
  await assert.rejects(resume({ store: path.join(home, 'other') }), /differs from the owning runner records/);
  await assert.rejects(resume({}, { fingerprint: () => 'wrong-commit' }), /snapshot or commit differs/);

  assert.ok(![...mock.metadata.keys()].some(key => key.startsWith('cd-release/portable/refs/')));
  const bundle = descriptor.portable.parts[0].key;
  const bytes = mock.privateObjects.get(bundle);
  mock.privateObjects.delete(bundle);
  await assert.rejects(resume(), /portable source bundle is missing/);
  mock.privateObjects.set(bundle, bytes);

  const reportFile = path.join(saved.run, 'report.json');
  const report = readJson(reportFile);
  writeJson(reportFile, { ...report, success: false });
  await assert.rejects(resume(), /differs from the owning runner records/);
  writeJson(reportFile, report);
  const sourceFile = path.join(saved.state.source, securityKey);
  const originalSource = fs.readFileSync(sourceFile);
  fs.writeFileSync(sourceFile, 'tampered frozen input');
  await assert.rejects(resume(), /Frozen source differs/);
  fs.writeFileSync(sourceFile, originalSource);
  const index = path.join(saved.output, 'index.html');
  const originalIndex = fs.readFileSync(index);
  fs.unlinkSync(index);
  if (process.platform === 'win32') fs.symlinkSync(saved.state.source, index, 'junction');
  else fs.symlinkSync(sourceFile, index);
  await assert.rejects(resume(), /could not verify the full candidate output/);
  if (process.platform === 'win32') fs.rmdirSync(index);
  else fs.unlinkSync(index);
  fs.writeFileSync(index, 'tampered output');
  await assert.rejects(resume(), /output or operations differ from the registered inventory/);
  fs.writeFileSync(index, originalIndex);
  assert.equal(pointer().pending, null);
  assert.equal(mock.publicWrites.length, putCount);

  const recovered = await resume();
  assert.equal(recovered.candidateId, candidateId);
  assert.equal(pointer().current.candidateId, candidateId);
  assert.equal(pointer().current.commit, commit);
  assert.equal(pointer().pending, null);
  assert.equal(mock.publicObjects.get('index.html'), '<p>1001</p>');
  assert.equal(readJson(path.join(saved.run, 'release-owner.json')).status, 'published');
  const publishedCount = mock.publicWrites.length;
  assert.equal((await resume({}, { platform: 'linux' })).putKeys, 0);
  assert.equal(mock.publicWrites.length, publishedCount);
  const status = await run('status');
  assert.equal(status.current.releaseId, recovered.releaseId);
  assert.equal(status.current.commit, commit);
  assert.ok(status.current.portable);
  assert.equal(status.pending, null);
  assert.ok(!mock.metadata.has(`cd-release/candidates/${first.candidateId}.json`));
  await assert.rejects(run('resume', { candidateId: first.candidateId }), /missing release candidate/);
  const review = await run('verify', {}, { build: options => fixture(secondDay, 'independent review', options) });
  await assert.rejects(run('resume', { candidateId: review.candidateId }), /Only a registered full candidate/);
});

test('a registered Windows full candidate is recovered by its Windows runner', async () => {
  const mock = memoryR2();
  const store = path.join(home, 'recover-windows');
  const run = (mode, extra = {}, dependencies = {}) => deploy({ mode, store, commit, ...extra }, {
    client: mock.client, config, platform: 'win32', fingerprint: () => 'f'.repeat(64),
    build: () => assert.fail('recovery must reuse the saved candidate'), ...dependencies,
  });
  mock.failClaim = true;
  await assert.rejects(run('full', {}, { build: options => fixture(firstDay, '1000', options) }), /state changed concurrently/);
  mock.failClaim = false;
  const [key, { value: candidate }] = [...mock.metadata].find(([name]) => name.startsWith('cd-release/candidates/'));
  const candidateId = path.basename(key, '.json');
  assert.equal(candidate.runnerPlatform, 'win32');
  await assert.rejects(run('resume', { candidateId }, { platform: 'darwin' }), /requires its owning Windows runner/);
  assert.equal(mock.publicWrites.length, 0);
  const result = await run('resume', { candidateId });
  assert.equal(result.candidateId, candidateId);
  assert.equal(mock.metadata.get(CURRENT).value.current.candidateId, candidateId);
});

for (const bundler of ['turbopack', 'webpack']) test(`Windows full to clean Linux dailies keeps lazy ${bundler} charts only while needed`, async () => {
  const mock = memoryR2();
  const detail = 'company/KOSPI.005930/marketcap/index.html';
  const runtime = name => `_next/static/chunks/${bundler === 'turbopack' ? 'turbopack-shared' : 'webpack-' + name}.js`;
  const entry = name => `_next/static/chunks/${name}.js`;
  const chart = name => `_next/static/chunks/1304.${name}.js`;
  const run = (day, name, reuse) => {
    const full = day === firstDay;
    return deploy({ mode: full ? 'full' : 'daily', store: path.join(home, 'runner-' + day), commit }, {
      client: mock.client, config, platform: full ? 'win32' : 'linux',
      async build(options) {
        const baseline = await options.portable?.restoreSource();
        const previousDocuments = baseline?.previousState.documents;
        return fixture(day, day, options, baseline?.previousRelease, output => {
          const write = (key, body) => {
            const file = path.join(output, key);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, body);
          };
          const html = `<script src="/${runtime(name)}"></script><script src="/${entry(name)}"></script>`;
          write('index.html', day + html);
          write(runtime(name), 'runtime');
          write(entry(name), `load("/${chart(name)}")`);
          write(chart(name), name);
          if (!reuse) write(detail, html);
          return { previousDocuments, retained: reuse ? new Map([[detail, previousDocuments[detail]]]) : undefined };
        });
      },
    });
  };
  await run(firstDay, 'aaa', false);
  const writes = mock.publicWrites.length;
  await run(secondDay, 'bbb', true);
  await run(thirdDay, 'ccc', true);
  assert.equal(mock.publicObjects.get(chart('aaa')), 'aaa');
  assert.ok(mock.publicObjects.get(detail).includes(entry('aaa')));
  assert.ok(!mock.publicWrites.slice(writes).some(key => [detail, runtime('aaa'), entry('aaa'), chart('aaa')].includes(key)));
  await run('2026-11-30', 'ddd', true);
  assert.ok(!mock.publicObjects.has(chart('bbb')), 'unrelated compiler outputs must not accumulate');
  await run('2026-12-01', 'ddd', false);
  assert.ok(!mock.publicObjects.has(chart('aaa')), 'retire unused chart as soon as the referencing document changes');
  await run('2026-12-02', 'ddd', true);
  assert.ok(!mock.publicObjects.has(chart('aaa')));
  assert.ok(!mock.publicObjects.has(entry('aaa')));
  assert.equal(mock.publicObjects.has(runtime('aaa')), bundler === 'turbopack');
  assert.equal(mock.publicObjects.get(chart('ddd')), 'ddd');
});

test('a full seeds portable input, no-op reads only heads, a clean runner rebuilds a failed daily without an output backup', async () => {
  const mock = memoryR2();
  const run = (mode, folder, build, extra = {}) => deploy({ mode, store: path.join(home, folder), commit, ...extra },
    { client: mock.client, config, build });
  const descriptor = id => mock.metadata.get(`cd-release/candidates/${id}.json`).value;
  const pointer = () => mock.metadata.get(CURRENT).value;
  const full = await run('full', 'mac', options => {
    assert.equal(options.previousRelease, null);
    return fixture(firstDay, '1000', options);
  });
  const seeded = descriptor(full.candidateId).portable;
  assert.ok(seeded.parts.length > 1);
  assert.ok(seeded.parts.every(part => part.files.every(file => !/^assets\/|^data\/company\/|^rankings\//.test(file.key))));
  const oldArchive = seeded.parts.find(part => part.files.some(file => file.key === archiveKey));
  assert.equal(mock.privateWrites.filter(key => key === oldArchive.key).length, 1);
  assert.equal(pointer().current.day, firstDay);

  mock.metadataReads.length = 0;
  const noOp = await run('daily', 'noop', options => {
    const manifest = readJson(path.join(options.previousState.source, 'manifest.json'));
    assert.equal(manifest.sourcePublications[sourcePublication].asOf, firstDay);
    assert.deepEqual(fs.readdirSync(options.previousState.source), ['manifest.json']);
    return { unchanged: true, reason: 'same-publication', day: firstDay };
  });
  assert.equal(noOp.putKeys, 0);
  assert.equal(noOp.day, firstDay);
  assert.equal(noOp.reason, 'same-publication');
  assert.deepEqual(mock.metadataReads, [CURRENT]);
  assert.deepEqual(mock.privateReads, []);

  const build = async options => {
    const { previousRelease, previousState } = await options.portable.restoreSource();
    assert.equal(previousRelease.releaseId, full.releaseId);
    assert.equal(previousState.snapshotId, firstDay);
    assert.deepEqual(previousState.documents, { 'index.html': [] });
    assert.deepEqual(fs.readFileSync(path.join(previousState.source, archiveKey)), gzipSync('frozen archive'));
    assert.deepEqual(fs.readFileSync(path.join(previousState.source, currentKey)), gzipSync(firstDay));
    assert.ok(!fs.existsSync(path.join(previousState.source, 'assets/historical.json')));
    return fixture(secondDay, '1001', options, previousRelease);
  };
  const publicWrites = mock.publicWrites.length;
  mock.failPrivate = true;
  await assert.rejects(run('daily', 'private-failure', build), /private staged PUT failed/);
  assert.equal(pointer().pending, null);
  assert.equal(mock.publicWrites.length, publicWrites);
  mock.failPrivate = false;

  mock.failPublic = 'index.html';
  await assert.rejects(run('daily', 'first-linux', build), /public staged PUT failed/);
  const interrupted = pointer().pending;
  const pending = descriptor(interrupted.id);
  assert.equal(pointer().current.candidateId, full.candidateId);
  assert.equal(interrupted.next, 0);
  assert.equal(pending.portable.output, undefined);
  assert.equal((await run('status', 'dispatch')).pendingMode, 'daily');
  assert.equal(mock.privateWrites.filter(key => key === oldArchive.key).length, 1);
  fs.rmSync(path.join(RUNS, pending.run), { recursive: true, force: true });

  mock.failPublic = null;
  mock.privateReads.length = 0;
  const second = await run('daily', 'new-linux', build);
  assert.equal(second.releaseId, pending.releaseId);
  assert.equal(pointer().current.day, secondDay);
  assert.equal(pointer().previous, undefined);
  assert.equal(pointer().pending, null);
  assert.deepEqual(mock.privateReads.sort(), seeded.parts.map(part => part.key).sort());
  assert.ok(!mock.privateWrites.some(key => key.includes('/output/')));
  assert.equal([...mock.metadata.keys()].filter(key => key.startsWith('cd-release/candidates/')).length, 1);
  assert.equal(mock.publicObjects.get('index.html'), '<p>1001</p>');
  assert.ok(mock.publicObjects.has(`downloads/market/${firstDay}.csv`));
  assert.ok(!fs.existsSync(path.join(home, 'new-linux/current.json')));

  mock.privateReads.length = 0;
  const verify = await run('verify', 'mac', options => {
    assert.equal(options.previousRelease.releaseId, second.releaseId);
    assert.equal(options.previousState, null);
    assert.equal(options.day, secondDay);
    assert.equal(options.clean, true);
    return fixture(secondDay, '1001', options);
  });
  assert.equal(verify.equal, true);
  assert.deepEqual(mock.privateReads, []);

  const third = await run('daily', 'third-linux', async options => {
    const { previousRelease, previousState } = await options.portable.restoreSource();
    assert.equal(previousRelease.releaseId, second.releaseId);
    assert.equal(previousState.snapshotId, secondDay);
    assert.deepEqual(fs.readFileSync(path.join(previousState.source, currentKey)), gzipSync(secondDay));
    return fixture(thirdDay, '1002', options, previousRelease);
  });
  assert.equal(third.day, thirdDay);
  assert.equal(pointer().current.day, thirdDay);
  assert.equal(pointer().previous, undefined);
  assert.equal(mock.privateWrites.filter(key => key === oldArchive.key).length, 1);
  assert.ok(mock.privateObjects.has(oldArchive.key));
  assert.deepEqual(new Set(mock.privateObjects.keys()), new Set(descriptor(third.candidateId).portable.parts.map(part => part.key)));
});

test('an interrupted historical correction can be retried on a different PC even if the data reverted', async () => {
  const mock = memoryR2();
  const pointer = () => mock.metadata.get(CURRENT).value;
  const run = (folder, mode, build, args = {}) => deploy({ mode, store: path.join(home, folder), commit, ...args },
    { client: mock.client, config, build });
  const first = await run('first-win', 'full', opts => fixture(thirdDay, 'original', opts));
  const patch = async options => {
    assert.equal(options.from, firstDay);
    assert.equal(options.to, firstDay);
    const { previousRelease } = await options.portable.restoreSource();
    return fixture(thirdDay, 'replaced', options, previousRelease, dir => {
      fs.writeFileSync(path.join(dir, 'robots.txt'), 'abandoned');
      fs.writeFileSync(path.join(dir, 'extra.html'), 'abandoned');
    });
  };
  mock.failPublic = 'index.html';
  await assert.rejects(run('first-linux', 'daily', patch, { date: firstDay }), /public staged PUT failed/);
  assert.equal(mock.publicObjects.get('robots.txt'), 'abandoned');
  assert.equal(pointer().current.candidateId, first.candidateId);
  await assert.rejects(run('second-linux', 'daily', patch, { date: secondDay }), /Retry the interrupted daily/);
  mock.failPublic = null;
  const retry = await run('second-mac', 'daily', async options => {
    assert.deepEqual([options.from, options.to], [firstDay, firstDay]);
    assert.ok(options.portable.interruptedKeys.has('index.html'));
    const { previousRelease } = await options.portable.restoreSource();
    return fixture(thirdDay, 'original', options, previousRelease);
  });
  assert.equal(retry.day, thirdDay);
  assert.equal(pointer().pending, null);
  assert.equal(mock.publicObjects.get('robots.txt'), 'User-agent: *');
  assert.equal(mock.publicObjects.get('index.html'), '<p>original</p>');
  assert.ok(!mock.publicObjects.has('extra.html'));
  assert.ok(!mock.privateWrites.some(key => key.includes('/output/')));
});

test('a new full can replace interrupted daily or full uploads and reseeds all inputs', async () => {
  const mock = memoryR2();
  const run = (folder, mode, build, args = {}) => deploy({ mode, store: path.join(home, folder), commit, ...args },
    { client: mock.client, config, build });
  const first = await run('win-one', 'full', opts => fixture(firstDay, 'base', opts));
  const pointer = () => mock.metadata.get(CURRENT).value;
  const old = [...mock.privateObjects.keys()];
  mock.failPublic = 'index.html';
  await assert.rejects(run('runner-a', 'daily', async opts => {
    const { previousRelease } = await opts.portable.restoreSource();
    return fixture(secondDay, 'bad', opts, previousRelease, dir => fs.writeFileSync(path.join(dir, 'partial.html'), 'partial'));
  }), /public staged PUT failed/);
  assert.equal(pointer().pending.mode, 'daily');
  await assert.rejects(run('win-two', 'full', opts => fixture(secondDay, 'replace', opts)), /public staged PUT failed/);
  assert.equal(pointer().pending.mode, 'full');
  assert.equal(pointer().current.candidateId, first.candidateId);
  mock.failPublic = null;
  const result = await run('mac-new', 'full', opts => fixture(thirdDay, 'rebuilt', opts));
  assert.equal(pointer().current.candidateId, result.candidateId);
  assert.equal(pointer().pending, null);
  assert.equal(mock.publicObjects.get('index.html'), '<p>rebuilt</p>');
  assert.ok(!mock.publicObjects.has('partial.html'));
  assert.ok(mock.publicObjects.has('downloads/market/' + firstDay + '.csv'));
  assert.ok(old.every(key => !mock.privateObjects.has(key)));
  assert.equal([...mock.metadata.keys()].filter(key => key.startsWith('cd-release/candidates/')).length, 1);
});

test('an interrupted public cleanup retries its obsolete keys without replaying a published day', async () => {
  const mock = memoryR2();
  const key = '_next/static/chunks/old.js';
  const run = (mode, build) => deploy({ mode, store: path.join(home, 'cleanup-retry'), commit }, { client: mock.client, config, build });
  await run('full', options => fixture(firstDay, '1000', options, undefined, output => {
    fs.mkdirSync(path.dirname(path.join(output, key)), { recursive: true });
    fs.writeFileSync(path.join(output, key), 'old');
  }));
  const remove = mock.client.deleteKeys;
  mock.client.deleteKeys = async (bucket, keys) => {
    if (bucket === config.publicBucket) throw new Error('public delete interrupted');
    await remove(bucket, keys);
  };
  await assert.rejects(run('full', options => fixture(secondDay, '1001', options)), /public delete interrupted/);
  const current = () => mock.metadata.get(CURRENT).value;
  assert.equal(current().current.day, secondDay);
  assert.equal(current().retiring, true);
  assert.equal([...mock.metadata.keys()].filter(key => key.startsWith('cd-release/candidates/')).length, 1);
  const published = mock.publicWrites.length;
  assert.ok(mock.publicObjects.has(key));
  mock.client.deleteKeys = remove;
  const report = await run('daily', async () => ({ unchanged: true, reason: 'same-publication' }));
  assert.equal(report.putKeys, 0);
  assert.equal(mock.publicWrites.length, published);
  assert.equal(current().retiring, undefined);
  assert.ok(!mock.publicObjects.has(key));
  assert.ok(mock.publicObjects.has('downloads/market/' + firstDay + '.csv'));
  assert.ok(mock.publicObjects.has('index.html'));
});

test('cleanup keeps exact live source keys, stops on missing files and ignores unrelated objects', async () => {
  const mock = memoryR2();
  const run = (mode, build) => deploy({ mode, store: path.join(home, 'retention'), commit }, { client: mock.client, config, build });
  const descriptor = id => mock.metadata.get(`cd-release/candidates/${id}.json`).value;
  const first = await run('full', options => fixture(firstDay, '1000', options));
  const active = descriptor(first.candidateId);
  const clean = () => cleanPortable({ client: mock.client, bucket: config.stateBucket, readPointer: () => mock.metadata.get(CURRENT),
    descriptor: active, id: first.candidateId });
  const orphan = `cd-release/portable/source/release-orphan/${'0'.repeat(64)}.gz`;
  const unrelated = `cd-release/unrelated/${'0'.repeat(64)}.gz`;
  mock.privateObjects.set(orphan, Buffer.from('interrupted stage'));
  mock.privateObjects.set(unrelated, Buffer.from('unmanaged'));
  const key = active.portable.parts[0].key, original = mock.privateObjects.get(key);
  mock.privateObjects.delete(key);
  await assert.rejects(clean(), /Incomplete active R2 listing/);
  assert.ok(mock.privateObjects.has(orphan));
  mock.privateObjects.set(key, original);
  const review = await run('verify', options => fixture(firstDay, 'corrected', options));
  const reviewParts = descriptor(review.candidateId).portable.parts;
  const oldRef = `cd-release/portable/refs/${first.candidateId}.json`;
  mock.metadata.set(oldRef, { value: { version: 1 } });
  mock.metadata.set('cd-release/portable/cleanup.json', { value: { version: 1 } });
  const second = await run('full', options => fixture(secondDay, '1001', options));
  assert.ok(!mock.privateObjects.has(orphan));
  assert.ok(mock.privateObjects.has(unrelated));
  assert.ok(reviewParts.every(part => !mock.privateObjects.has(part.key)));
  assert.ok(active.portable.parts.every(part => !mock.privateObjects.has(part.key)));
  assert.ok(descriptor(second.candidateId).portable.parts.every(part => mock.privateObjects.has(part.key)));
  assert.ok(!mock.metadata.has(`cd-release/candidates/${review.candidateId}.json`));
  assert.ok(!mock.metadata.has('cd-release/portable/cleanup.json'));
  assert.ok(!mock.metadata.has(oldRef));
  assert.equal(await clean(), 0);
});

test('year rollover publishes local compressed HTML directly, revalidates the raw bytes and retries on another runner', async () => {
  const mock = memoryR2();
  const yearEnd = '2026-12-30', newYear = '2027-01-04';
  const run = (mode, build, runner = 'year-rollover') => deploy({ mode, store: path.join(home, runner), commit }, { client: mock.client, config, build });
  const pointer = () => mock.metadata.get(CURRENT).value;
  const full = await run('full', options => fixture(yearEnd, '1000', options));
  const baseline = mock.metadata.get(`cd-release/candidates/${full.candidateId}.json`).value.portable;
  const originalArchive = baseline.parts.find(part => part.files.some(file => file.key === archiveKey));
  const build = corrupt => async options => {
    const { previousRelease } = await options.portable.restoreSource();
    const staged = await fixture(newYear, '1001', options, previousRelease);
    const index = path.join(staged.output, 'index.html');
    const raw = fs.readFileSync(index);
    const file = path.join(staged.run, 'compressed-html', 'index.html.gz');
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, gzipSync(corrupt ? 'header typo' : raw));
    fs.rmSync(index);
    staged.compressedHtml = new Map([['index.html', { file, bytes: raw.length, sha256: sha256(raw), dependencies: [] }]]);
    return staged;
  };
  await assert.rejects(run('daily', build(true)), /Candidate object changed/);
  assert.equal(pointer().current.releaseId, full.releaseId);
  assert.equal(pointer().pending.mode, 'daily');
  const completed = await run('daily', build(false), 'second-year-runner');
  assert.equal(mock.privateWrites.filter(key => key === originalArchive.key).length, 1);
  assert.equal(completed.day, newYear);
  assert.equal(mock.publicObjects.get('index.html'), '<p>1001</p>');
  assert.deepEqual(mock.publicHeaders.get('index.html'), {
    'cache-control': 'public, max-age=0, must-revalidate', 'content-type': 'text/html; charset=utf-8',
  });
  assert.ok(mock.publicObjects.has(`downloads/market/${yearEnd}.csv`));
  assert.equal(pointer().pending, null);
});

test('signed portable bundle traffic stays private and rejects altered downloads', async () => {
  const bytes = gzipSync('private fixture');
  const digest = sha256(bytes);
  const key = 'cd-release/portable/source/' + digest + '.gz';
  const object = { key, sha256: digest, bytes: bytes.length };
  const scratch = fs.mkdtempSync(path.join(home, 'signed-'));
  const file = path.join(scratch, 'source.gz');
  fs.writeFileSync(file, bytes);
  let corrupted = false;
  const client = createR2Client({ ...config, endpoint: new URL('https://r2.example.test'), accessKey: 'access', secret: 'secret' }, {
    async request(url, options) {
      assert.match(options.headers.authorization, /^AWS4-HMAC-SHA256 /);
      if (url.searchParams.has('prefix')) {
        assert.equal(url.pathname, `/${config.stateBucket}`);
        assert.equal(url.searchParams.get('prefix'), 'cd-release/portable/');
        assert.equal(url.searchParams.get('encoding-type'), 'url');
        if (!url.searchParams.has('continuation-token')) {
          return new Response(`<ListBucketResult><Contents><Key>${encodeURIComponent(key)}</Key></Contents><IsTruncated>true</IsTruncated>`
            + '<NextContinuationToken>x&amp;y</NextContinuationToken></ListBucketResult>');
        }
        assert.equal(url.searchParams.get('continuation-token'), 'x&y');
        return new Response('<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>');
      }
      assert.equal(url.pathname, `/${config.stateBucket}/${key}`);
      if (options.method === 'PUT') {
        assert.equal(options.headers['content-type'], 'application/gzip');
        assert.equal(options.headers['cache-control'], 'no-store');
        assert.equal(options.headers['if-none-match'], '*');
        assert.equal(options.headers['x-amz-content-sha256'], digest);
        const input = [];
        for await (const chunk of options.body) input.push(chunk);
        assert.deepEqual(Buffer.concat(input), bytes);
        return new Response(null, { status: 412 });
      }
      return new Response(corrupted ? Buffer.alloc(bytes.length) : bytes);
    },
  });
  await client.putPrivateObject(object, file);
  const received = path.join(scratch, 'received.gz');
  await client.getPrivateObject(object, received);
  assert.deepEqual(fs.readFileSync(received), bytes);
  const keys = [];
  for await (const listed of client.listPortableKeys()) keys.push(listed);
  assert.deepEqual(keys, [key]);
  corrupted = true;
  await assert.rejects(client.getPrivateObject(object, path.join(scratch, 'corrupt.gz')), /digest mismatch/);
});

test('one refreshed daily publishes only the requested later day and retains prior market CSVs', async () => {
  const mock = memoryR2();
  const store = path.join(home, 'refresh');
  const run = (mode, build, extra = {}) => deploy({ mode, store, commit, ...extra }, { client: mock.client, config, build });
  const baseline = await run('full', options => fixture(firstDay, '1000', options));
  const input = fs.mkdtempSync(path.join(home, 'input-'));
  const manifest = path.join(input, 'manifest.json');
  const noBuild = () => assert.fail('Invalid refreshed input must not build');
  await assert.rejects(run('full', noBuild, { input, day: thirdDay }), /requires daily mode/);
  await assert.rejects(run('daily', noBuild, { input, day: firstDay }), /must advance/);
  writeJson(manifest, { sample: { enabled: false }, referenceDate: thirdDay,
    sourcePublications: { [sourcePublication]: { asOf: secondDay, revision: '1002' } } });
  const initialWrites = mock.publicWrites.length;
  await assert.rejects(run('daily', noBuild, { input, day: thirdDay }), /complete official publication/);
  assert.equal(mock.publicWrites.length, initialWrites);

  writeJson(manifest, { sample: { enabled: false }, referenceDate: thirdDay,
    sourcePublications: { [sourcePublication]: { asOf: thirdDay, revision: '1002' } } });
  const published = await run('daily', async options => {
    assert.equal(options.input, input);
    assert.equal(options.daily, true);
    assert.equal(options.day, thirdDay);
    const { previousRelease } = await options.portable.restoreSource();
    assert.equal(previousRelease.releaseId, baseline.releaseId);
    return fixture(thirdDay, '1002', options, previousRelease);
  }, { input, day: thirdDay });

  assert.equal(published.day, thirdDay);
  assert.equal(published.mode, 'daily');
  assert.deepEqual(mock.publicWrites.slice(initialWrites), [`downloads/market/${thirdDay}.csv`, 'index.html']);
  assert.ok(mock.publicObjects.has(`downloads/market/${firstDay}.csv`));
  assert.ok(!mock.publicObjects.has(`downloads/market/${secondDay}.csv`));
  assert.equal(mock.metadata.get(CURRENT).value.current.day, thirdDay);
});
