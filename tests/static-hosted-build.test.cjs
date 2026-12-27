const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { gunzipSync } = require('node:zlib');
const { test } = require('node:test');
const { assembleCandidate, moveExport } = require('../scripts/build-static-release.cjs');
const { hostedBatchHtmlBytes, hostedRenderBatches, mergeHostedExport } = require('../scripts/static-hosted-build.cjs');
const { planRelease, publishRelease, readRelease } = require('../scripts/static-release-store.cjs');
const { sourceFingerprint, sourceFingerprintPaths } = require('../scripts/static-tools.cjs');
const { siteOrigin } = require('../config/site-origin.cjs');

function scratch(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-hosted-export-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function write(root, key, content) {
  const file = path.join(root, key);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const hash = value => createHash('sha256').update(value).digest('hex');
const table = value => {
  const sha256 = hash(value);
  return { path: `static-data/shared/${sha256.slice(0, 2)}/${sha256.slice(0, 20)}.json`,
    sha256, bytes: Buffer.byteLength(value) };
};

test('release fingerprints tolerate Git checkout line endings but still detect code and binary changes', t => {
  const root = scratch(t);
  function checkout(directory, eol) {
    for (const file of sourceFingerprintPaths.filter(name => name.includes('.'))) write(directory, file, '{}' + eol);
    write(directory, 'app/page.tsx', 'export default function Page() {' + eol + '  return null' + eol + '}');
    write(directory, 'public/robots.txt', 'User-agent: *' + eol);
    write(directory, 'public/logo.webp', Buffer.from([255, 13, 10]));
    return sourceFingerprint(directory);
  }
  const linux = path.join(root, 'linux');
  const full = checkout(path.join(root, 'windows'), '\r\n');
  write(linux, 'public/company-logos/local/0123456789abcdef0123.webp', 'development only');
  assert.equal(checkout(linux, '\n'), full);
  write(linux, 'public/logo.webp', Buffer.from([255, 10]));
  assert.notEqual(sourceFingerprint(linux), full);
  write(linux, 'public/logo.webp', Buffer.from([255, 13, 10]));
  write(linux, 'app/page.tsx', 'export default function Page() { return 1 }');
  assert.notEqual(sourceFingerprint(linux), full);
});

test('assembly and planning read at most four HTML files at once and preserve hashes and references', async t => {
  const input = scratch(t), output = path.join(input, 'out');
  const pages = Array.from({ length: 9 }, (_, i) => i ? `/per/${i + 1}/` : '/');
  const manifest = { assets: [], routes: pages.map(path => ({ path })) };
  for (const name of ['company-marketcap', 'security-marketcap', 'security-per', 'security-pbr', 'security-eps',
    'security-bps', 'security-div', 'security-dps']) {
    write(input, `rankings/${name}.json`, JSON.stringify({ metric: name.split('-')[1], scopes: {} }));
  }
  write(output, 'robots.txt', `Sitemap: ${siteOrigin}/sitemap.xml`);
  write(output, 'sitemap.xml', `<urlset>${pages.map(page => `<url><loc>${siteOrigin}${page}</loc></url>`).join('')}</urlset>`);
  const expected = pages.map((page, i) => {
    const key = page.slice(1) + 'index.html', chunk = `_next/static/chunks/chart-${i}.js`;
    const html = `<script src="/${chunk}"></script>순위 ${i + 1}`;
    write(output, key, html);
    write(output, chunk, 'chart');
    return { key, chunk, html };
  });
  const readFile = fs.promises.readFile;
  let active = 0, peak = 0;
  t.mock.method(fs.promises, 'readFile', async (file, ...args) => {
    if (!file.endsWith('.html')) return readFile(file, ...args);
    peak = Math.max(peak, ++active);
    try { return await readFile(file, ...args); }
    finally { active--; }
  });
  await assembleCandidate({ output, input, manifest, changed: pages });
  assert.equal(peak, 4);
  peak = 0;
  const plan = await planRelease({ candidate: output, previous: null });
  assert.equal(peak, 4);
  for (const { key, chunk, html } of expected) {
    assert.equal(plan.inventory.objects.find(item => item.key === key).sha256, hash(html));
    assert.deepEqual(plan.documents[key], [chunk]);
  }
});

test('hosted planning builds the full inventory from changed bytes and verified baseline metadata', async t => {
  const root = scratch(t), store = path.join(root, 'store'), first = path.join(root, 'first'), full = path.join(root, 'full'),
    hosted = path.join(root, 'hosted'), input = path.join(root, 'input');
  const history = table('{"old":"9007199254740993"}'), ranking = table('{"revision":"43"}');
  const firstDay = '2026-12-30', secondDay = '2027-01-04';
  const firstCsv = `downloads/market/${firstDay}.csv`, secondCsv = `downloads/market/${secondDay}.csv`;
  const firstRanking = 'revision,value\n42,1', nextRanking = 'revision,value\n43,0';
  const rankingKey = 'ranking-data/securities-per.csv';
  const detail = 'security/KOSPI.005930/marketcap/index.html';
  const oldChunk = '_next/static/chunks/unchanged.js';
  const detailHtml = `<script src="/${oldChunk}"></script><a href="/${history.path}">History</a>`;
  write(first, 'index.html', 'Day 42');
  write(first, 'robots.txt', `Sitemap: ${siteOrigin}/sitemap.xml`);
  write(first, 'stale/index.html', 'Expired');
  write(first, detail, detailHtml);
  write(first, oldChunk, 'function price() {}');
  write(first, history.path, '{"old":"9007199254740993"}');
  write(first, firstCsv, `\uFEFF기준일,종목코드\n${firstDay},005930`);
  write(first, rankingKey, firstRanking);
  await publishRelease({ candidate: first, root: store });
  const previous = readRelease(store);
  const { documents } = await planRelease({ candidate: first, previous });

  const manifest = { assets: [history, ranking], requiredFiles: [rankingKey, secondCsv, 'sitemap.xml'],
    routes: [{ path: '/' }, { path: '/security/KOSPI.005930/marketcap/' }] };
  for (const base of ['company-marketcap', ...['marketcap', 'per', 'pbr', 'eps', 'bps', 'div', 'dps'].map(metric => 'security-' + metric)]) {
    const current = base === 'security-per';
    write(input, `rankings/${base}.json`, JSON.stringify({ metric: base.split('-')[1], scopes: { 'krx-all': {
      state: current ? 'published' : 'unpublished', pages: current ? { '1': '/' + ranking.path } : {},
    } } }));
  }
  write(input, 'assets/' + ranking.path, '{"revision":"43"}');
  for (const candidate of [full, hosted]) {
    write(candidate, 'index.html', 'Day 43');
    write(candidate, 'robots.txt', `Sitemap: ${siteOrigin}/sitemap.xml`);
    write(candidate, 'sitemap.xml', `<urlset>${manifest.routes.map(route =>
      `<url><loc>${siteOrigin}${route.path}</loc></url>`).join('')}</urlset>`);
    write(candidate, secondCsv, `\uFEFF기준일,종목코드\n${secondDay},005930`);
    write(candidate, rankingKey, nextRanking);
    write(candidate, oldChunk, 'function price() {}');
  }
  write(full, detail, detailHtml);
  write(full, history.path, '{"old":"9007199254740993"}');
  write(full, ranking.path, '{"revision":"43"}');
  write(hosted, 'robots.txt', 'Sitemap: https://wrong.example/sitemap.xml');
  await assert.rejects(assembleCandidate({ output: hosted, input, manifest, changed: ['/'], previous, previousDocuments: documents }),
    /robots.txt/);
  write(hosted, 'robots.txt', `Sitemap: ${siteOrigin}/sitemap.xml`);
  const { retained } = await assembleCandidate({ output: hosted, input, manifest, changed: ['/'], previous, previousDocuments: documents });
  assert.ok(retained.has(history.path));
  assert.ok(retained.has(detail));
  assert.ok(!fs.existsSync(path.join(hosted, history.path)));
  assert.ok(!fs.existsSync(path.join(hosted, detail)));
  const plan = await planRelease({ candidate: hosted, previous, retained });
  const exact = await planRelease({ candidate: full, previous });
  assert.deepEqual(plan.inventory, exact.inventory);
  assert.deepEqual(plan.operations, exact.operations);
  assert.ok(plan.inventory.objects.some(record => record.key === firstCsv));
  assert.deepEqual(plan.operations.map(operation => operation.key),
    [ranking.path, secondCsv, rankingKey, 'index.html', 'sitemap.xml', 'stale/index.html']);
  write(full, oldChunk, 'different bytes under the same immutable URL');
  await assert.rejects(planRelease({ candidate: full, previous }), { code: 'IMMUTABLE_OBJECT_COLLISION', key: oldChunk });
  assert.equal(plan.operations.find(operation => operation.key === secondCsv).headers['x-market-row-count'], '1');
  assert.equal(plan.operations.find(operation => operation.key === rankingKey).headers['content-disposition'], 'attachment');
  await assert.rejects(assembleCandidate({ output: hosted, input, manifest, changed: ['/'], previous, previousDocuments: {} }),
    /Missing checkpoint document/);
  const rollover = path.join(root, 'rollover'), compressedHtml = new Map();
  mergeHostedExport({ exported: hosted, output: rollover, compressedHtml, compressedDirectory: path.join(root, 'compressed-html') });
  const assembled = await assembleCandidate({ output: rollover, input, manifest, changed: ['/'], previous,
    previousDocuments: documents, compressedHtml });
  const compactPlan = await planRelease({ candidate: rollover, previous, retained: assembled.retained, compressedHtml });
  assert.deepEqual(compactPlan.inventory, exact.inventory);
  assert.deepEqual(compactPlan.operations, exact.operations);
});

test('export waves bound previous HTML estimates and reject differing shared bundle bytes', t => {
  const root = scratch(t);
  const roomyDisk = 32 * 2 ** 30;
  assert.equal(hostedBatchHtmlBytes(roomyDisk, false), 1024 * 2 ** 20);
  assert.equal(hostedBatchHtmlBytes(roomyDisk - 1, false), 512 * 2 ** 20);
  assert.equal(hostedBatchHtmlBytes(roomyDisk, true), 384 * 2 ** 20);
  const waves = hostedRenderBatches(['/per/1/', '/per/2/', '/per/3/'], { objects: new Map([
    ['per/1/index.html', { bytes: 140 * 1024 }],
  ]) }, 220 * 1024);
  assert.deepEqual(waves, [['/per/1/'], ['/per/2/', '/per/3/']]);
  const exported = path.join(root, 'temporary'), output = path.join(root, 'out');
  const chunk = '_next/static/chunks/release.js';
  write(exported, 'per/1/index.html', 'First');
  write(exported, 'per/1/__next._full.txt', 'RSC');
  write(exported, 'per/1/__next.security/$d$secCode/per/__PAGE__.txt', 'nested RSC');
  write(exported, chunk, 'unchanged');
  mergeHostedExport({ exported, output });
  assert.ok(!fs.existsSync(exported));
  assert.ok(!fs.existsSync(path.join(output, 'per/1/__next._full.txt')));
  assert.ok(!fs.existsSync(path.join(output, 'per/1/__next.security/$d$secCode/per/__PAGE__.txt')));
  write(exported, 'per/2/index.html', 'Second');
  write(exported, chunk, 'unchanged');
  mergeHostedExport({ exported, output });
  assert.equal(fs.readFileSync(path.join(output, 'per/1/index.html'), 'utf8'), 'First');
  assert.equal(fs.readFileSync(path.join(output, 'per/2/index.html'), 'utf8'), 'Second');
  write(exported, chunk, 'different');
  assert.throws(() => mergeHostedExport({ exported, output }), /disagree on shared output/);
});

test('Windows retries a transient lock while moving the Next export', async t => {
  const root = scratch(t);
  const source = path.join(root, 'export');
  const destination = path.join(root, 'candidate');
  write(source, 'index.html', 'Full output');
  const rename = fs.promises.rename;
  let attempts = 0;
  t.mock.method(fs.promises, 'rename', async (from, to) => {
    attempts += 1;
    if (attempts === 1) throw Object.assign(new Error('Export handle is still open'), { code: 'EPERM' });
    return rename(from, to);
  });
  if (process.platform !== 'win32') {
    await assert.rejects(moveExport(source, destination), { code: 'EPERM' });
    assert.equal(attempts, 1);
    return;
  }
  await moveExport(source, destination);
  assert.equal(attempts, 2);
  assert.equal(fs.readFileSync(path.join(destination, 'index.html'), 'utf8'), 'Full output');
});

test('year rollover compresses candidate HTML while preserving its public body, dependencies and headers', async t => {
  const root = scratch(t), full = path.join(root, 'full'), exported = path.join(root, 'batch'),
    output = path.join(root, 'out'), compressedDirectory = path.join(root, 'compressed-html');
  const chunk = '_next/static/chunks/release.js';
  const html = `<!doctype html><script src="/${chunk}"></script>${'여러 해의 이력'.repeat(2_000)}`;
  for (const directory of [full, exported]) {
    write(directory, 'index.html', html);
    write(directory, chunk, 'browser code');
  }
  const compressedHtml = new Map();
  mergeHostedExport({ exported, output, compressedHtml, compressedDirectory });
  assert.ok(!fs.existsSync(path.join(output, 'index.html')));
  const entry = compressedHtml.get('index.html');
  assert.deepEqual(entry.dependencies, [chunk]);
  assert.ok(fs.statSync(entry.file).size < entry.bytes);
  assert.equal(gunzipSync(fs.readFileSync(entry.file)).toString('utf8'), html);
  const compact = await planRelease({ candidate: output, previous: null, compressedHtml });
  const exact = await planRelease({ candidate: full, previous: null });
  assert.deepEqual(compact.inventory, exact.inventory);
  assert.deepEqual(compact.operations, exact.operations);
  assert.deepEqual(compact.documents, exact.documents);
  write(output, 'index.html', html);
  await assert.rejects(planRelease({ candidate: output, previous: null, compressedHtml }), /Invalid compressed candidate document/);
});
