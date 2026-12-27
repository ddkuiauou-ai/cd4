const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createBusinessPageLoader } = require('./helpers/business-page-loader.cjs');
const { fixture, day, publication } = require('./helpers/business-data.cjs');
const { createStaticAliases } = require('../scripts/static-aliases.cjs');
const { assertReusableStaticInput, projectExpected, firstDifference, routeInventory, normalizeAuditTimestamps } = require('../scripts/verify-static-input.cjs');
const { routeFingerprints, planRender } = require('../scripts/static-render-plan.cjs');

function write(directory, filename, value) {
  const destination = path.join(directory, filename); fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.writeFileSync(`${destination}.tmp`, JSON.stringify(value)); fs.renameSync(`${destination}.tmp`, destination);
}
function input(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'cd4-static-adapter-'));
  const previous = process.env.STATIC_SNAPSHOT_DIR;
  process.env.STATIC_SNAPSHOT_DIR = directory;
  t.after(() => { if (previous === undefined) delete process.env.STATIC_SNAPSHOT_DIR; else process.env.STATIC_SNAPSHOT_DIR = previous;
    fs.rmSync(directory, { recursive: true, force: true }); });
  const manifest = { version: 1, snapshotId: 'one', securityAliases: {}, companyAliases: {}, securityCodes: [], companyCodes: [] };
  write(directory, 'manifest.json', manifest);
  return { directory, manifest, server: createBusinessPageLoader().load('lib/static-build/server.ts') };
}

test('reuse accepts adjusted snapshots and rejects nominal archives and legacy CSV bodies before rendering', t => {
  const { directory, manifest } = input(t);
  const check = () => assertReusableStaticInput(directory, manifest);
  manifest.securityCodes = ['KOSPI.005930'];
  manifest.securityAliases = { 'KOSPI.005930': 'common' };
  const columns = ['date', 'close', 'officialClose', 'shares'];
  write(directory, 'assets/price.json', { columns });
  write(directory, 'data/security/common.json', { assets: { prices: '/price.json' } });
  for (const route of ['company-marketcap', 'security-marketcap', 'security-pbr', 'security-bps', 'security-eps', 'security-div', 'security-dps']) {
    write(directory, 'rankings/' + route + '.json', { scopes: { 'krx-all': { state: 'unpublished' } } });
  }
  const metadata = { scope: 'security', metric: 'per', scopeKey: 'krx-all', referenceDate: '2026-10-16', rankDate: '2026-10-16',
    generatedAt: '2026-10-16T09:00:00Z', revision: '1', calculationId: 'first', totalCount: 0 };
  write(directory, 'rankings/security-per.json', { scopes: { 'krx-all': { state: 'published', totalCount: 0, csv: { url: '/per.csv', metadata } } } });
  const csv = path.join(directory, 'assets/per.csv');
  fs.writeFileSync(csv, '\uFEFF순위,종목코드,시장,종목명,PER(배),기준일 종가(원)');
  assert.doesNotThrow(check);
  Object.assign(manifest, { separatedCompanyAssets: true, historyPacks: true });
  assert.throws(check, /baseline/);
  manifest.adjustmentCounts = { common: 42 };
  write(directory, 'data/security/common.json', { assets: { yearly: { prices: { archive: '/past.json', current: '/price.json' } } } });
  write(directory, 'assets/past.json', { columns: ['date', 'close'] });
  assert.throws(check, /price columns/);
  write(directory, 'assets/past.json', { columns });
  assert.doesNotThrow(check);
  const priceTable = { schemaVersion: 1, columns, rows: [] };
  const combined = { schemaVersion: 1, tables: { prices: priceTable } };
  write(directory, 'assets/price.json', combined);
  assert.throws(check, /price columns/);
  const withSelector = currentTable => write(directory, 'data/security/common.json', {
    assets: { yearly: { prices: { archive: '/past.json', current: '/price.json', currentTable } } },
  });
  withSelector('per');
  assert.throws(check, /price selector/);
  withSelector('prices');
  for (const malformed of [{ ...combined, schemaVersion: 2 }, { schemaVersion: 1, tables: {} },
    { schemaVersion: 1, tables: { prices: { ...priceTable, schemaVersion: 2 } } }]) {
    write(directory, 'assets/price.json', malformed);
    assert.throws(check, /price table/);
  }
  write(directory, 'assets/price.json', { schemaVersion: 1, tables: { prices: { ...priceTable, columns: ['date', 'close'] } } });
  assert.throws(check, /price columns/);
  write(directory, 'assets/price.json', combined);
  assert.doesNotThrow(check);
  fs.writeFileSync(csv, '\uFEFF범위,지표,단위,표시 참고 기준일,순위 기준일,파일 산출 시각');
  assert.throws(check, /CSV 형식/);
});

test('release fingerprints refresh live routes while retaining stable ended details', t => {
  const { directory } = input(t);
  const definitions = [
    ['active', 'current'], ['related', 'current'], ['ended', 'inactive'], ['former', 'inactive'],
  ];
  write(directory, 'identities.json', definitions.map(([securityId, companyId]) => ({ securityId, companyId, ticker: securityId })));
  const securityAliases = Object.fromEntries(definitions.map(([id]) => [id, id]));
  const companyAliases = { current: 'current', inactive: 'inactive' };
  const routes = ['/', '/per/', '/dashboard/', '/company/current/', '/company/inactive/', '/company/inactive/marketcap/',
    ...definitions.map(([id]) => '/security/' + id + '/per/')].map(path => ({ path }));
  const build = (referenceDate, securityChanges = {}, companyChanges = {}, archivedSecurities = ['related', 'ended', 'former'], currentMembers = ['active']) => {
    write(directory, 'entity-digests.json', {
      archivedSecurities, companyMembers: { current: currentMembers, inactive: [] },
      security: { active: 'active', related: 'related', ended: 'ended', former: 'former', ...securityChanges },
      company: { current: 'current', inactive: 'inactive', ...companyChanges },
    });
    return routeFingerprints(directory, { referenceDate, routes, securityAliases, companyAliases });
  };
  const prior = build('2026-12-30');
  const next = build('2027-01-04', { former: 'corrected' });
  assert.deepEqual(planRender(next, prior, true), { removed: [], changed: [
    '/', '/per/', '/dashboard/', '/company/current/', '/security/active/per/', '/security/former/per/',
  ] });
  const changedMember = build('2027-01-04', { active: 'member-content-changed', former: 'corrected' });
  assert.deepEqual(planRender(changedMember, next, true).changed, ['/company/current/', '/security/active/per/', '/security/related/per/']);
  const changedCompany = build('2027-01-04', { former: 'corrected' }, { inactive: 'renamed' });
  assert.deepEqual(planRender(changedCompany, next, true).changed,
    ['/company/inactive/', '/company/inactive/marketcap/', '/security/ended/per/', '/security/former/per/']);
  const relisting = build('2027-01-04', { former: 'corrected' }, {}, ['related', 'former']);
  assert.deepEqual(planRender(relisting, next, true).changed, ['/security/ended/per/']);
  const mixedPublication = day => build(day, {}, {}, undefined, ['active', 'related']);
  assert.ok(planRender(mixedPublication('2027-01-04'), mixedPublication('2026-12-30'), true).changed.includes('/security/related/per/'));
});

test('static alias inventory mirrors live dotted syntax, combined ambiguity, and stable ID precedence', () => {
  const securities = [
    { securityId: 'one', companyId: 'company-one', exchange: 'KOSPI', ticker: '000001', name: 'Dotted.Name', korName: '공통명' },
    { securityId: 'two', companyId: 'company-two', exchange: 'KOSDAQ', ticker: '000001', name: '공통명', korName: '다른이름' },
    { securityId: '__proto__', companyId: 'constructor', exchange: 'NYSE', ticker: 'OTHER', name: 'one', korName: '.leading' },
  ];
  const aliases = createStaticAliases(securities, [{ companyId: 'company-one' }, { companyId: 'company-two' }, { companyId: 'constructor' }]);
  assert.equal(aliases.securityAliases['KOSPI.000001'], 'one');
  assert.equal(Object.hasOwn(aliases.securityAliases, '000001'), false);
  assert.equal(Object.hasOwn(aliases.securityAliases, '공통명'), false);
  assert.equal(Object.hasOwn(aliases.securityAliases, 'Dotted.Name'), false);
  assert.equal(aliases.securityAliases.one, 'one');
  assert.equal(aliases.securityAliases.__proto__, '__proto__');
  assert.equal(aliases.securityAliases['.leading'], '__proto__');
  assert.equal(aliases.companyAliases.constructor, 'constructor');
});

test('static JSON cache follows manifest replacement and input directory changes rather than serving old revisions', t => {
  const { directory, manifest, server } = input(t);
  const identities = { ...manifest, securityAliases: { 'KOSPI.000001': 'security' }, companyAliases: { company: 'company' } };
  const writeIdentities = (root, snapshotId, name) => {
    write(root, 'identities.json', [{ securityId: 'security', companyId: 'company', name }]);
    write(root, 'companies.json', [{ companyId: 'company', name }]);
    write(root, 'manifest.json', { ...identities, snapshotId });
  };
  const assertIdentities = name => {
    assert.equal(server.resolveStaticSecurity('KOSPI.000001').name, name);
    assert.equal(server.resolveStaticCompany('company').name, name);
  };
  const ranking = revision => ({ version: 1, metric: 'per', scope: 'security', scopes: { 'krx-all': {
    state: 'published', publication: { revision }, totalCount: 0, totalPages: 1, pages: { 1: '/ranking.json' }, csv: null } } });
  write(directory, 'rankings/security-per.json', ranking('1'));
  write(directory, 'assets/ranking.json', { items: [], revision: '1' });
  writeIdentities(directory, 'one', 'first');
  assert.equal(server.getStaticManifest().snapshotId, 'one');
  assert.equal(server.getStaticRankingPage('per', 'security', 1).revision, '1');
  assertIdentities('first');
  write(directory, 'rankings/security-per.json', ranking('9007199254740993'));
  write(directory, 'assets/ranking.json', { items: [], revision: '9007199254740993' });
  writeIdentities(directory, 'two', 'replacement');
  assert.equal(server.getStaticManifest().snapshotId, 'two');
  assert.equal(server.getStaticRankingPage('per', 'security', 1).revision, '9007199254740993');
  assertIdentities('replacement');
  const second = fs.mkdtempSync(path.join(os.tmpdir(), 'cd4-static-adapter-next-'));
  t.after(() => fs.rmSync(second, { recursive: true, force: true }));
  writeIdentities(second, 'other-directory', 'other directory');
  process.env.STATIC_SNAPSHOT_DIR = second;
  assert.equal(server.getStaticManifest().snapshotId, 'other-directory');
  assertIdentities('other directory');
  process.env.STATIC_SNAPSHOT_DIR = directory;
  assert.equal(server.getStaticManifest().snapshotId, 'two');
  assertIdentities('replacement');
});

test('closed release inputs cache manifest lookups until the compiler selects a new snapshot', t => {
  const { directory, manifest, server } = input(t);
  const previous = process.env.STATIC_RELEASE_FROZEN_SNAPSHOT;
  t.after(() => {
    if (previous === undefined) delete process.env.STATIC_RELEASE_FROZEN_SNAPSHOT;
    else process.env.STATIC_RELEASE_FROZEN_SNAPSHOT = previous;
  });
  const stat = t.mock.method(fs, 'statSync');
  process.env.STATIC_RELEASE_FROZEN_SNAPSHOT = 'one';
  assert.equal(server.getStaticManifest().snapshotId, 'one');
  assert.equal(server.getStaticManifest().snapshotId, 'one');
  write(directory, 'manifest.json', { ...manifest, snapshotId: 'two' });
  process.env.STATIC_RELEASE_FROZEN_SNAPSHOT = 'two';
  assert.equal(server.getStaticManifest().snapshotId, 'two');
  assert.equal(stat.mock.calls.filter(call => call.arguments[0] === path.join(directory, 'manifest.json')).length, 0);
});

test('static scope and identity lookups reject inherited keys but allow an actual stable prototype-named ID', t => {
  const { directory, manifest, server } = input(t);
  const aliases = createStaticAliases([{ securityId: '__proto__', companyId: 'constructor', exchange: 'KOSPI', ticker: '1' }], [{ companyId: 'constructor' }]);
  write(directory, 'identities.json', [{ securityId: '__proto__', companyId: 'constructor' }]);
  write(directory, 'companies.json', [{ companyId: 'constructor' }]);
  write(directory, 'manifest.json', { ...manifest, ...aliases });
  write(directory, 'rankings/security-per.json', { version: 1, metric: 'per', scope: 'security', scopes: {} });
  assert.equal(server.resolveStaticSecurity('__proto__').securityId, '__proto__');
  assert.equal(server.resolveStaticCompany('constructor').companyId, 'constructor');
  assert.equal(server.resolveStaticSecurity('constructor'), null);
  assert.equal(server.resolveStaticCompany('toString'), null);
  for (const key of ['__proto__', 'constructor', 'toString', 'missing']) {
    const result = server.getStaticRankingPage('per', 'security', 1, key);
    assert.equal(result.state, 'unpublished'); assert.deepEqual(result.items, []);
    assert.equal(server.getStaticRankingPage('per', 'security', 1, key, 'old').revisionChanged, true);
  }
  assert.deepEqual(server.getStaticRankingParams('per', 'security'), [{ page: '1' }]);
});

test('descending static ranks paginate the global reverse order across the twenty/hundred boundary', t => {
  const { directory, server } = input(t);
  const all = Array.from({ length: 125 }, (_, index) => ({ currentRank: index + 1 }));
  const pages = {};
  for (const [page, items] of [[1, all.slice(0, 20)], [2, all.slice(20, 120)], [3, all.slice(120)]]) {
    pages[page] = `/page-${page}.json`; write(directory, `assets/page-${page}.json`, { page, items });
  }
  write(directory, 'rankings/security-per.json', { scopes: { 'krx-all': {
    state: 'published', totalCount: 125, totalPages: 3, pages, publication: { revision: '1' } } } });
  const ranks = page => server.getStaticRankingPage('per', 'security', page, 'krx-all', undefined, true).items.map(row => row.currentRank);
  assert.deepEqual(ranks(1), all.slice(105).map(row => row.currentRank).reverse());
  assert.deepEqual(ranks(2), all.slice(5, 105).map(row => row.currentRank).reverse());
  assert.deepEqual(ranks(3), [5, 4, 3, 2, 1]);
  const tied = all.map((_, index) => ({ currentRank: 1, securityId: String(index).padStart(3, '0') }));
  for (const [page, items] of [[1, tied.slice(0, 20)], [2, tied.slice(20, 120)], [3, tied.slice(120)]]) {
    write(directory, `assets/page-${page}.json`, { page, items });
  }
  write(directory, 'manifest.json', { version: 1, snapshotId: 'ties' });
  assert.deepEqual(server.getStaticRankingPage('per', 'security', 1, 'krx-all', undefined, true).items,
    tied.slice(0, 20));
});

test('file detail adapter preserves live provider DTO fields, exact decimals, publication and date filtering', async t => {
  const { directory, manifest, server } = input(t);
  const previous = process.env.STATIC_PREPARING;
  process.env.STATIC_PREPARING = '1';
  t.after(() => { if (previous === undefined) delete process.env.STATIC_PREPARING; else process.env.STATIC_PREPARING = previous; });
  const { state, load } = fixture();
  state.securities[0].delistingDate = null;
  state.prices.push({ securityId: 'security-1', date: day('2026-10-01'), close: '9007199254740993.125', volume: '9007199254740993' });
  state.prices.push({ securityId: 'security-1', date: day('2026-10-02'), close: '0', volume: '0' });
  state.metrics.push({ securityId: 'security-1', date: day('2026-10-01'), per: '-5', pbr: '0', eps: null });
  state.marketcaps.push({ securityId: 'security-1', date: day('2026-10-02'), marketcap: '9007199254740993', shares: '9007199254740993' });
  const provider = load('lib/data/detail-snapshot.ts');
  const live = await provider.getSecurityDetailSnapshot('security-1', 'per');
  const liveCompany = await provider.getCompanyDetailSnapshot('company-1');
  const rankings = {};
  for (const metric of ['marketcap', 'per', 'pbr', 'eps', 'bps', 'div', 'dps']) {
    const detail = await provider.getSecurityDetailSnapshot('security-1', metric);
    rankings[metric] = { ranking: detail.ranking, neighbors: detail.neighbors };
  }
  write(directory, 'manifest.json', { ...manifest, securityAliases: { 'security-1': 'security-1', 'KOSPI.000001': 'security-1' },
    companyAliases: { 'company-1': 'company-1' } });
  write(directory, 'identities.json', [{ securityId: 'security-1', companyId: 'company-1' }]);
  write(directory, 'companies.json', [{ companyId: 'company-1' }]);
  write(directory, 'data/security/security-1.json', { security: live.security, metrics: live.history, assets: {}, rankings });
  write(directory, 'data/company/company-1.json', { company: live.company, companySecs: live.companySecs, neighbors: liveCompany.neighbors, assets: {} });
  const actual = server.getStaticSecurityDetail('KOSPI.000001', 'per');
  assert.equal(firstDifference(projectExpected(actual, live), live), null);
  assert.equal(actual.security.prices[1].close, '9007199254740993.125');
  assert.equal(server.getStaticSecurityDetail('security-1', 'price', '2026-10-02', '2026-10-02').history.length, 1);
  assert.equal(server.getStaticSecurityDetail('security-1', 'per', '2026-10-02').history.length, 0);
  assert.equal(firstDifference(projectExpected(server.getStaticCompanyDetail('company-1'), liveCompany), liveCompany), null);
});

test('static dividend comparison reads the sibling at the exact anniversary observation, including its unadjusted close', t => {
  const { directory, manifest, server } = input(t);
  const date = '2025-10-02';
  const period = { periodId: 'current', listingDate: '2024-01-01', delistingDate: null };
  const common = { securityId: 'common', state: 'published', dpsDate: '2026-10-08', prices: [], marketcaps: [], listingPeriods: [period] };
  const preferred = { ...common, securityId: 'preferred' };
  write(directory, 'manifest.json', { ...manifest, securityAliases: { common: 'common' } });
  write(directory, 'identities.json', [{ securityId: 'common', companyId: 'company-1' }]);
  write(directory, 'data/company/company-1.json', { company: {}, companySecs: [common, preferred] });
  write(directory, 'data/security/common.json', { security: common, assets: {}, rankings: {},
    metrics: [{ date, dps: '1446', div: '1.62' }, { date: '2025-10-10', dps: '1600' }] });
  write(directory, 'data/security/preferred.json', { security: preferred, assets: {}, rankings: {},
    metrics: [{ date, dps: '1447', div: '0', divState: 'provided' }, { date: '2025-10-31', dps: '1700' }],
    archive: { marketcaps: [], prices: [{ date, close: '70000', advClose: '69000' }], metrics: [
      { date, dps: '1447', div: '0', divState: 'provided' }, { date: '2025-10-31', dps: '1700' },
    ] } });
  const detail = server.getStaticSecurityDetail('common', 'dps');
  assert.deepEqual(detail.companySecs.find(member => member.securityId === 'preferred').dividendReference,
    { date, dps: '1447', div: '0', price: '70000' });
});

test('a lagging company publication keeps pre-five-year comparison points within each member listing cutoff', t => {
  const { directory, manifest, server } = input(t);
  const archivedDay = '2026-10-07';
  const publicationDay = '2027-01-04';
  const common = { securityId: 'common', state: 'published', publication: { asOf: publicationDay }, prices: [], marketcaps: [],
    listingPeriods: [{ periodId: 'open', listingDate: '2021-09-01', delistingDate: null }] };
  const preferred = { ...common, securityId: 'preferred', state: 'unpublished', publication: null,
    listingPeriods: [
      { periodId: 'first', listingDate: '2019-01-01', delistingDate: '2020-01-01' },
      { periodId: 'final', listingDate: '2021-09-01', delistingDate: '2026-10-08' },
    ] };
  const records = [
    { date: '2019-12-30', dps: '10' }, { date: '2021-10-11', dps: '0' }, { date: archivedDay, dps: '9' },
  ];
  write(directory, 'manifest.json', { ...manifest, securityAliases: { common: 'common', preferred: 'preferred' },
    sourcePublications: { 'security_latest/krx-all': { asOf: publicationDay }, 'company_marketcap/krx-all': { asOf: archivedDay } } });
  write(directory, 'identities.json', ['common', 'preferred'].map(securityId => ({ securityId, companyId: 'company-1' })));
  write(directory, 'data/company/company-1.json', { company: {}, companySecs: [common, preferred] });
  write(directory, 'data/security/common.json', { security: common, assets: {}, rankings: {}, metrics: records });
  write(directory, 'data/security/preferred.json', { security: preferred, assets: { historyCutoff: archivedDay }, rankings: {}, metrics: records });
  const detail = server.getStaticSecurityDetail('common', 'dps');
  assert.equal(detail.security.historyCutoff, publicationDay);
  assert.deepEqual(detail.companySecs.map(member => member.dividendHistory.map(row => row.date)),
    [['2021-10-11', archivedDay], ['2021-10-11', archivedDay]]);
  const final = server.getStaticSecurityDetail('preferred', 'dps');
  assert.equal(final.security.selectedPeriod.periodId, 'final');
  assert.equal(final.security.historicalPeriod, false);
  assert.equal(final.security.historyCutoff, archivedDay);
  assert.equal(server.getStaticDetailAssets('security', 'preferred').historyCutoff, archivedDay);
  assert.deepEqual(final.history, records.slice(1));
  const historical = server.getStaticSecurityDetail('preferred', 'dps', undefined, undefined, 'first');
  assert.equal(historical.security.historicalPeriod, true);
  assert.equal(historical.security.historyCutoff, undefined);
  assert.deepEqual(historical.history, records.slice(0, 1));
});

for (const metric of ['marketcap', 'dps']) test(`${metric} constituent ranks use the official publication and listing period`, async t => {
  const { directory, manifest, server } = input(t);
  const { db, load, state } = fixture();
  const date = '2026-10-02';
  state.publications.push(publication('security_rank', metric, 1n, 2));
  state.ranks.push({ ...state.ranks[0], securityId: 'security-2', currentRank: 3 });
  const rows = await load('lib/data/security-ranking-detail.ts').readSecurityMemberRanks(db, ['security-1', 'security-2'], metric);
  assert.deepEqual(rows.map(({ rank, date }) => ({ rank, date })), [{ rank: 1, date }, { rank: 3, date }]);
  const [query] = state.queries.filter(entry => entry.table === 'rank');
  assert.match(query.sql, /"publication_key".*"result_revision".*"calculation_id".*"rank_date".*"ranking_state".*"security_id" in/i);
  assert.ok(query.params.includes(`security_rank/krx-all/${metric}`));
  assert.ok(query.params.includes('included'));
  const members = rows.map(({ securityId }) => ({
    securityId, state: 'published', prices: [], marketcaps: [],
    listingPeriods: [{ periodId: 'current', listingDate: securityId === 'security-1' ? '2024-01-01' : '2026-10-02', delistingDate: null }],
  }));
  write(directory, 'manifest.json', { ...manifest, securityAliases: { 'security-1': 'security-1' } });
  write(directory, 'identities.json', [{ securityId: 'security-1', companyId: 'company-1' }]);
  write(directory, 'data/company/company-1.json', { company: {}, companySecs: members });
  for (const [index, security] of members.entries()) {
    const ranking = { currentRank: rows[index].rank, rankDate: date, rankingState: 'included',
      valueObservedAt: index === 0 ? date : '2026-10-01' };
    write(directory, `data/security/${security.securityId}.json`, { security, assets: {}, metrics: [], rankings: { [metric]: { ranking } } });
  }
  const detail = server.getStaticSecurityDetail('security-1', metric);
  assert.deepEqual(detail.companySecs.map(member => member[`${metric}Ranking`]), [{ rank: 1, date }, undefined]);
});

test('route inventory accounts for seven security metrics, two company routes, rankings and first-page aliases', () => {
  const manifest = { securityCodes: ['s1', 's2'], companyCodes: ['c1'], routes: Array(23),
    extraction: { sourceSecurities: 3004, sourceCompanies: 2745 } };
  const result = routeInventory(manifest, [{ scopes: { all: { totalPages: 1 } } }, { scopes: { all: { totalPages: 2 }, custom: { totalPages: 1 } } }]);
  assert.deepEqual(result, { expectedPages: 23, actualPages: 23, fullPlannedPages: 26525 });
});

test('parity normalization changes only audit timestamp representation and preserves exact financial/source dates', () => {
  assert.deepEqual(normalizeAuditTimestamps({ createdAt: '2026-10-08 17:13:44.278263+00',
    value: '9007199254740993.125', date: '2026-10-06', revision: '9007199254740993' }), {
    createdAt: '2026-10-08T17:13:44.278Z', value: '9007199254740993.125', date: '2026-10-06', revision: '9007199254740993' });
});
