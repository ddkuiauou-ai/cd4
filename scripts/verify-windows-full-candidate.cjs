const assert = process.getBuiltinModule('node:assert/strict');
const { createHash } = process.getBuiltinModule('node:crypto');
const fs = process.getBuiltinModule('node:fs');
const path = process.getBuiltinModule('node:path');
const { isDeepStrictEqual } = process.getBuiltinModule('node:util');

const dir = fs.realpathSync(process.argv[2]);
const previousDir = fs.realpathSync(process.argv[3]);
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const report = read(path.join(dir, 'report.json'));
const manifest = read(path.join(dir, 'source', 'manifest.json'));
const previous = read(path.join(previousDir, 'report.json'));
const previousManifest = read(path.join(previousDir, 'source', 'manifest.json'));
assert.equal(process.platform, 'win32');
assert.equal(report.run, dir);
assert.equal(report.success, true);
assert.equal(report.mode, 'full');
assert.equal(report.candidateOnly, true);
assert.equal(report.dryRun, true);
assert.equal(report.output, path.join(dir, 'out'));
assert.equal(report.source, path.join(dir, 'source'));
assert.equal(manifest.sample.enabled, false);
assert.equal(manifest.sample.securities, manifest.securityCodes.length);
assert.ok(manifest.sample.securities > 0 && manifest.sample.companies > 0);
for (const field of ['objectWrites', 'pointerWrites', 'bytesWritten']) assert.equal(report[field], 0);

const inputMatches = manifest.referenceDate === previousManifest.referenceDate
  && isDeepStrictEqual(manifest.sourceRevisions, previousManifest.sourceRevisions);
if (inputMatches) assert.equal(report.releaseId, previous.releaseId, 'Candidate differs for the same publication and app');

const planned = new Map(report.operations.filter(object => object.action === 'put').map(object => [object.key, object]));
assert.equal(planned.size, report.totalObjects);
const market = `downloads/market/${manifest.referenceDate}.csv`;
for (const key of ['index.html', 'security/KOSPI.005930/per/index.html', 'search-data.json', 'sitemap.xml', market]) {
  const object = planned.get(key);
  assert.ok(object, key);
  const data = fs.readFileSync(path.join(report.output, key));
  assert.equal(data.length, object.bytes, key);
  assert.equal(createHash('sha256').update(data).digest('hex'), object.sha256, key);
}
assert.equal(planned.get(market).headers['x-market-reference-date'], manifest.referenceDate);
assert.equal(Number(planned.get(market).headers['x-market-row-count']), manifest.marketCsv.rowCount);

const profile = fs.readFileSync(path.join(dir, 'candidate-io-profile.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
const start = profile.find(event => event.event === 'start' && event.name === 'move-export');
const end = profile.findLast(event => event.event === 'finish' && event.name === 'write-report');
assert.ok(start && end);
const summary = {
  workflowRunId: process.env.GITHUB_RUN_ID ?? null,
  runner: process.env.RUNNER_NAME ?? null,
  day: manifest.referenceDate,
  revision: manifest.sourceRevisions['security_latest/krx-all'],
  releaseId: report.releaseId,
  samePublicationAsLocal: inputMatches,
  sameReleaseAsLocal: report.releaseId === previous.releaseId,
  securities: manifest.sample.securities,
  companies: manifest.sample.companies,
  routes: manifest.routes.length,
  objects: report.totalObjects,
  marketRows: manifest.marketCsv.rowCount,
  candidateSeconds: (Date.parse(end.at) - Date.parse(start.at)) / 1000,
  stages: report.stages.map(({ name, seconds }) => ({ name, seconds })),
  objectWrites: report.objectWrites,
  pointerWrites: report.pointerWrites,
  bytesWritten: report.bytesWritten,
};
fs.writeFileSync(path.join(dir, 'windows-runner-summary.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary, null, 2));
