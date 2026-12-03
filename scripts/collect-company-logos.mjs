import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import staticTools from './static-tools.cjs';

const resolvePackage = createRequire(import.meta.url).resolve;
const sharpPath = resolvePackage('sharp', { paths: [resolvePackage('next/package.json')] });
const { default: sharp } = await import(pathToFileURL(sharpPath).href);
const { readJson } = staticTools;
const root = path.resolve(import.meta.dirname, '..');
const publicRoot = path.join(root, 'public');
const catalogDirectory = path.join(root, '.static-build', 'company-logos');
const catalogPath = path.join(catalogDirectory, 'catalog.sqlite');
const maximumImageBytes = 512 * 1024;
const providers = [
  { name: 'naver', format: 'png', url: ticker => `https://ssl.pstatic.net/imgstock/fn/real/logo/png/stock/Stock${ticker}.png` },
  { name: 'stockticker', format: 'svg', url: ticker => `https://stockticker.kr/logo/s/KRX-${ticker}` },
];

function listedCompanies(input) {
  const ids = new Set(readJson(path.join(input, 'search-security-ids.json')));
  const companyRows = readJson(path.join(input, 'companies.json'));
  const allSecurities = readJson(path.join(input, 'identities.json'));
  const securities = new Map();
  for (const row of allSecurities) {
    if (!ids.has(row.securityId) || !row.companyId) continue;
    const companySecurities = securities.get(row.companyId) ?? [];
    companySecurities.push(row);
    securities.set(row.companyId, companySecurities);
  }
  return companyRows.filter(row => securities.has(row.companyId))
    .sort((a, b) => (a.marketcapRank ?? Infinity) - (b.marketcapRank ?? Infinity))
    .map(row => {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(row.companyId)) throw Error('Unexpected company ID');
      const candidates = securities.get(row.companyId)
        .filter(security => /^[A-Z0-9]{6}$/.test(security.ticker))
        .sort((a, b) => Number(b.type === '보통주') - Number(a.type === '보통주') || a.ticker.localeCompare(b.ticker));
      return { id: row.companyId, name: row.korName ?? row.name, tickers: [...new Set(candidates.map(security => security.ticker))] };
    });
}

function openCatalog() {
  fs.mkdirSync(catalogDirectory, { recursive: true });
  const db = new DatabaseSync(catalogPath);
  db.exec(`PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS company_logo (
      company_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      ticker TEXT,
      logo TEXT,
      source TEXT,
      source_url TEXT,
      status TEXT NOT NULL CHECK (status IN ('found', 'missing', 'error')),
      reason TEXT,
      CHECK ((status = 'found') = (logo IS NOT NULL))
    ) STRICT;`);
  return db;
}

function reserveRequestSlot() {
  const start = Math.max(Date.now(), nextRequestAt);
  nextRequestAt = start + 125;
  return delay(Math.max(0, start - Date.now()));
}

let nextRequestAt = 0;

async function downloadLogo(url, format) {
  await reserveRequestSlot();
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(12_000) });
  if (response.status === 404 || response.status === 410) return null;
  if (response.status === 429) {
    const retryAfter = response.headers.get('retry-after');
    const seconds = retryAfter == null ? 20 : Number(retryAfter);
    const wait = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
    nextRequestAt = Math.max(nextRequestAt, Date.now() + Math.max(20_000, Number.isFinite(wait) ? wait : 0));
  }
  if (!response.ok) throw Error(`HTTP ${response.status}`);
  const expectedType = format === 'svg' ? 'image/svg+xml' : 'image/png';
  if (response.headers.get('content-type')?.split(';')[0] !== expectedType) throw Error('Unexpected image format');
  if (Number(response.headers.get('content-length')) > maximumImageBytes) throw Error('Image exceeds size limit');
  let bytes = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    bytes += chunk.length;
    if (bytes > maximumImageBytes) throw Error('Image exceeds size limit');
    chunks.push(chunk);
  }
  const input = Buffer.concat(chunks);
  if (format === 'svg') {
    const markup = input.toString('utf8');
    // StockTicker returns a generated initial or question mark for missing logos.
    if (/<text\b/i.test(markup)) return null;
    if (/<!DOCTYPE|<script\b|<foreignObject\b|<image\b|@import/i.test(markup)) throw Error('Unsupported SVG content');
  }
  const image = sharp(input, { density: 144, limitInputPixels: 4_000_000 });
  const metadata = await image.metadata();
  if (metadata.format !== format || metadata.width < 16 || metadata.height < 16) throw Error('Invalid logo');
  return image.resize(88, 88, { fit: 'contain', background: '#00000000' })
    .extend({ top: 4, bottom: 4, left: 4, right: 4, background: '#00000000' })
    .webp({ lossless: true }).toBuffer();
}

function saveLogo(id, bytes) {
  const digest = createHash('sha256').update(bytes).digest('hex').slice(0, 20);
  const key = `company-logos/${id}/${digest}.webp`;
  const file = path.join(publicRoot, key);
  const temporary = `${file}.${randomUUID()}.tmp`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(temporary, bytes, { flag: 'wx' });
    try {
      fs.linkSync(temporary, file);
    } catch (error) {
      if (error.code !== 'EEXIST' || !fs.readFileSync(file).equals(bytes)) throw error;
    }
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  return key;
}

async function collectLogo(company) {
  let lastError;
  for (const provider of providers) {
    for (const ticker of company.tickers) {
      const sourceUrl = provider.url(ticker);
      try {
        const bytes = await downloadLogo(sourceUrl, provider.format);
        if (bytes) return { ticker, bytes, source: provider.name, sourceUrl };
      } catch (error) {
        lastError = error;
      }
    }
  }
  if (lastError) throw lastError;
  return null;
}

async function main() {
  const { values } = parseArgs({ options: { input: { type: 'string' }, retry: { type: 'boolean' } } });
  if (!values.input) throw Error('Usage: bun run logos:collect --input <snapshot-source> [--retry]');
  const companies = listedCompanies(path.resolve(values.input));
  const db = openCatalog();
  try {
    const existing = new Map(db.prepare('SELECT company_id, logo, status FROM company_logo').all()
      .map(row => [row.company_id, row]));
    const store = db.prepare(`INSERT INTO company_logo (company_id, name, ticker, logo, source, source_url, status, reason)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(company_id) DO UPDATE SET
      name=excluded.name, ticker=excluded.ticker, logo=excluded.logo, source=excluded.source,
      source_url=excluded.source_url, status=excluded.status, reason=excluded.reason`);
    const pending = companies.filter(company => {
      const previous = existing.get(company.id);
      if (previous?.logo && fs.existsSync(path.join(publicRoot, previous.logo))) return false;
      return previous?.status !== 'missing' || values.retry;
    });
    const activeIds = new Set(companies.map(company => company.id));
    let cursor = 0;
    let done = companies.length - pending.length;
    console.log(`${companies.length} companies, ${pending.length} to check`);
    async function collect() {
      while (cursor < pending.length) {
        const company = pending[cursor++];
        try {
          const result = await collectLogo(company);
          const key = result ? saveLogo(company.id, result.bytes) : null;
          store.run(company.id, company.name, result?.ticker ?? company.tickers[0] ?? null, key,
            result?.source ?? null, result?.sourceUrl ?? null, result ? 'found' : 'missing', null);
        } catch (error) {
          store.run(company.id, company.name, company.tickers[0] ?? null, null, null, null, 'error', error.message);
        }
        done++;
        if (done % 100 === 0 || done === companies.length) console.log(`Checked ${done}/${companies.length}`);
      }
    }
    await Promise.all(Array.from({ length: 6 }, collect));
    const rows = db.prepare('SELECT * FROM company_logo ORDER BY company_id').all()
      .filter(row => activeIds.has(row.company_id));
    const counts = Object.fromEntries(['found', 'missing', 'error'].map(status => [status, rows.filter(row => row.status === status).length]));
    console.log(JSON.stringify({ companies: companies.length, ...counts, catalog: catalogPath }));
    if (counts.error) process.exitCode = 1;
  } finally {
    db.close();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
