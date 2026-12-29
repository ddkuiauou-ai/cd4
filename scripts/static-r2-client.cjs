const { createHash, createHmac } = require('node:crypto');
const { createReadStream, createWriteStream } = require('node:fs');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { setTimeout: sleep } = require('node:timers/promises');
const { promisify } = require('node:util');
const gzip = promisify(require('node:zlib').gzip);
const { siteOrigin } = require('../config/site-origin.cjs');

const hash = (value, algorithm = 'sha256', encoding = 'hex') => createHash(algorithm).update(value).digest(encoding);
const hmac = (key, value) => createHmac('sha256', key).update(value).digest();
const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, character => '%' + character.charCodeAt(0).toString(16).toUpperCase());
const escape = value => value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[character]);
const decodeXml = value => value.replace(/&(amp|lt|gt|quot|apos);/g, (_, entity) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[entity]);
const s3Codes = new Set(['AccessDenied', 'InvalidAccessKeyId', 'SignatureDoesNotMatch', 'InvalidToken', 'ExpiredToken',
  'AuthorizationHeaderMalformed', 'NoSuchBucket', 'NoSuchKey', 'InvalidBucketName', 'BucketAlreadyExists',
  'BucketAlreadyOwnedByYou', 'InvalidLocationConstraint', 'SlowDown', 'ServiceUnavailable']);
const s3Code = body => {
  const code = body.match(/<(?:\w+:)?Code>([A-Za-z]+)<\/(?:\w+:)?Code>/)?.[1];
  return s3Codes.has(code) ? code : undefined;
};
const strongEtag = value => typeof value === 'string' && /^"[\x21\x23-\x7e\x80-\xff]*"$/.test(value);
const identityEncoding = { 'accept-encoding': 'identity' };
const unencoded = response => (response.headers.get('content-encoding') ?? 'identity').toLowerCase() === 'identity';

// Keep release IDs and change detection based on the original files. Sign the stored bytes.
async function gzipIfSmaller(body, headers) {
  const compressed = await gzip(body, { level: 6 });
  if (compressed.length >= Buffer.byteLength(body)) return body;
  headers['content-encoding'] = 'gzip';
  return compressed;
}

async function matchesBody(response, body) {
  const expected = Buffer.from(body);
  let offset = 0;
  for await (const chunk of response.body ?? []) {
    if (!expected.subarray(offset, offset + chunk.length).equals(chunk)) return false;
    offset += chunk.length;
  }
  return offset === expected.length;
}

async function compareObjectResponse(response, expected) {
  const mime = value => (value ?? '').toLowerCase().split(';').map(part => part.trim()).join(';');
  const contentTypeMatches = mime(response.headers.get('content-type')) === mime(expected.headers['content-type']);
  if (response.status !== 200) {
    await response.body?.cancel();
    return { http: response.status, sha256Matches: false, contentTypeMatches };
  }
  const digest = createHash('sha256');
  let bytes = 0;
  for await (const chunk of response.body ?? []) {
    bytes += chunk.length;
    if (bytes > expected.bytes) break;
    digest.update(chunk);
  }
  return { http: response.status, sha256Matches: bytes === expected.bytes && digest.digest('hex') === expected.sha256, contentTypeMatches };
}

function r2Config(env = process.env) {
  const endpoint = new URL(env.R2_ENDPOINT_URL || `https://${env.R2_ACCOUNT_ID || 'missing'}.r2.cloudflarestorage.com`);
  const publicBucket = env.R2_BUCKET_NAME;
  const stateBucket = env.R2_STATE_BUCKET_NAME || (publicBucket && publicBucket + '-state');
  if (!env.R2_ENDPOINT_URL && !/^[a-f\d]{32}$/i.test(env.R2_ACCOUNT_ID ?? '')) throw new Error('Configure R2_ACCOUNT_ID or R2_ENDPOINT_URL');
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password || endpoint.pathname !== '/' || endpoint.search || endpoint.hash) {
    throw new Error('R2_ENDPOINT_URL must be an HTTPS endpoint origin');
  }
  if (![publicBucket, stateBucket].every(name => /^[a-z\d][a-z\d-]{1,61}[a-z\d]$/.test(name ?? '')) || publicBucket === stateBucket) {
    throw new Error('Configure distinct R2_BUCKET_NAME and private R2_STATE_BUCKET_NAME');
  }
  const explicit = Boolean(env.R2_ACCESS_KEY_ID || env.R2_SECRET_ACCESS_KEY);
  const accessKey = explicit ? env.R2_ACCESS_KEY_ID : env.AWS_ACCESS_KEY_ID;
  const secret = explicit ? env.R2_SECRET_ACCESS_KEY : env.AWS_SECRET_ACCESS_KEY;
  if (!accessKey || !secret) throw new Error('Configure R2 S3 access credentials');
  const origin = new URL(env.R2_PUBLIC_ORIGIN || siteOrigin);
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('R2_PUBLIC_ORIGIN must be an HTTPS origin');
  }
  return { endpoint, publicBucket, stateBucket, accessKey, secret, token: explicit ? undefined : env.AWS_SESSION_TOKEN, origin,
    publicOriginConfigured: Boolean(env.R2_PUBLIC_ORIGIN) };
}

function createR2Client(config, { request = fetch, now = () => new Date(), pause = sleep } = {}) {
  const { endpoint, accessKey, secret, token } = config;
  async function call(method, bucket, key = '', { query = {}, headers = {}, body, file, sha256, bytes, diagnostic = false } = {}) {
    const pathname = '/' + [bucket, ...key.split('/')].map(encode).join('/').replace(/\/$/, '');
    const search = Object.entries(query).map(([name, value]) => [encode(name), encode(value)])
      .sort(([a], [b]) => a < b ? -1 : Number(a > b)).map(pair => pair.join('=')).join('&');
    const url = new URL(pathname + (search && '?' + search), endpoint);
    const digest = sha256 ?? hash(body ?? '');
    let status;
    for (let attempt = 0; attempt < 4; attempt++) {
      const time = now().toISOString().replace(/[-:]|\.\d{3}/g, '');
      const day = time.slice(0, 8);
      const scope = `${day}/auto/s3/aws4_request`;
      const signed = { ...headers, host: endpoint.host, 'x-amz-date': time, 'x-amz-content-sha256': digest,
        ...(token ? { 'x-amz-security-token': token } : {}) };
      const names = Object.keys(signed).sort();
      const canonical = names.map(name => name + ':' + signed[name].trim().replace(/\s+/g, ' ')).join('\n') + '\n';
      const signature = hmac(hmac(hmac(hmac('AWS4' + secret, day), 'auto'), 's3'), 'aws4_request');
      const message = ['AWS4-HMAC-SHA256', time, scope,
        hash([method, pathname, search, canonical, names.join(';'), digest].join('\n'))].join('\n');
      const authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${hmac(signature, message).toString('hex')}`;
      try {
        const response = await request(url, { method, headers: { ...signed, authorization, ...(file ? { 'content-length': bytes } : {}) },
          body: file ? createReadStream(file) : body, ...(file ? { duplex: 'half' } : {}), redirect: 'error',
          signal: AbortSignal.timeout(120_000) });
        if (response.ok || response.status === 404 || response.status === 412) return response;
        status = response.status;
        if (diagnostic && ((status !== 429 && status < 500) || attempt === 3)) return response;
        await response.body?.cancel();
        if (status !== 429 && status < 500) break;
      } catch { status = 'transport'; }
      if (attempt < 3) await pause(250 * 2 ** attempt);
    }
    throw new Error(`R2 ${method} failed (${status})`);
  }

  async function getJson(bucket, key, { forUpdate = true } = {}) {
    const response = await call('GET', bucket, key, forUpdate ? { headers: identityEncoding } : {});
    if (response.status === 404) {
      if (s3Code(await response.text()) === 'NoSuchKey') return null;
      throw new Error('R2 private object read returned an unconfirmed absence');
    }
    // A content-addressed reader can use a compressed representation and gets no conditional token.
    if (!forUpdate && response.status === 200) return { value: await response.json() };
    const etag = response.headers.get('etag');
    if (response.status !== 200 || !unencoded(response) || !strongEtag(etag)) {
      await response.body?.cancel();
      throw new Error('R2 private state read requires an unencoded object with a strong ETag');
    }
    return { value: await response.json(), etag };
  }

  async function verifyObject(bucket, object) {
    return compareObjectResponse(await call('GET', bucket, object.key, { diagnostic: true }), object);
  }

  async function listBucketStatus(bucket) {
    const response = await call('GET', bucket, '', { query: { 'list-type': '2', 'max-keys': '1' }, diagnostic: true });
    const body = await response.text();
    return { readable: response.ok && /<(?:\w+:)?ListBucketResult(?:\s|>)/.test(body), http: response.status, code: s3Code(body) };
  }

  function bucketError(operation, { http, code }) {
    return new Error(`R2 ${operation} failed (HTTP ${http}${code ? ', ' + code : ''})`);
  }

  async function checkBucket(bucket) {
    const result = await listBucketStatus(bucket);
    if (!result.readable) throw bucketError('ListObjectsV2', result);
  }

  async function probeBucket(bucket) {
    const [head, list] = await Promise.allSettled([
      call('HEAD', bucket, '', { diagnostic: true }).then(async response => {
        await response.body?.cancel();
        return response.status;
      }),
      listBucketStatus(bucket),
    ]);
    return {
      ...(head.status === 'fulfilled' ? { headHttp: head.value } : { headTransportFailed: true }),
      ...(list.status === 'fulfilled' ? { listHttp: list.value.http, listCode: list.value.code } : { listTransportFailed: true }),
      readable: list.status === 'fulfilled' && list.value.readable,
    };
  }

  async function prepareBucket(bucket) {
    const before = await listBucketStatus(bucket);
    if (before.readable) return { status: 'existing' };
    if (before.http !== 404 || before.code !== 'NoSuchBucket') throw bucketError('ListObjectsV2', before);
    const response = await call('PUT', bucket, '', { body: '', diagnostic: true });
    const code = s3Code(await response.text());
    if (!response.ok && !(response.status === 409 && code === 'BucketAlreadyOwnedByYou')) {
      throw bucketError('CreateBucket', { http: response.status, code });
    }
    await checkBucket(bucket);
    return { status: response.ok ? 'created' : 'existing' };
  }

  async function putJson(bucket, key, value, etag = null) {
    if (etag !== null && !strongEtag(etag)) throw new Error('R2 private state write requires a strong ETag');
    const json = JSON.stringify(value);
    const headers = {
      'content-type': 'application/json', 'cache-control': 'no-store', ...(etag ? { 'if-match': etag } : { 'if-none-match': '*' }),
    };
    const candidate = key.startsWith('cd-release/candidates/');
    const body = candidate ? await gzipIfSmaller(json, headers) : json;
    const response = await call('PUT', bucket, key, { body, headers });
    await response.body?.cancel().catch(() => {});
    if (response.status === 412 && !candidate) {
      // A transport retry can get a 412 after the original PUT was applied.
      try {
        const stored = await call('GET', bucket, key, { headers: identityEncoding });
        const latest = stored.headers.get('etag');
        if (stored.status === 200 && unencoded(stored) && strongEtag(latest)) {
          if (await matchesBody(stored, body)) return latest;
        } else await stored.body?.cancel();
      } catch { /* The conditional write remains unconfirmed. */ }
    }
    // register() checks immutable descriptors by ID after a conflicting or retried PUT.
    if (response.status === 412) throw Object.assign(new Error('R2 private state changed concurrently'), { code: 'R2_CONFLICT' });
    const latest = response.headers.get('etag');
    if (!response.ok || !strongEtag(latest)) throw new Error('R2 private state write could not be confirmed');
    return latest;
  }

  async function putObject(bucket, object, raw) {
    const headers = Object.fromEntries(Object.entries(object.headers).map(([name, value]) => [
      name.startsWith('x-market-') ? 'x-amz-meta-' + name.slice(2) : name, value,
    ]));
    const body = /\.(?:html|json|csv)$/.test(object.key) ? await gzipIfSmaller(raw, headers) : raw;
    const response = await call('PUT', bucket, object.key, { headers, body, sha256: body === raw ? object.sha256 : undefined });
    await response.body?.cancel();
    if (!response.ok) throw new Error(`R2 object PUT failed (${response.status})`);
    return body.length;
  }

  async function putPrivateObject({ key, sha256, bytes }, file) {
    const response = await call('PUT', config.stateBucket, key, { file, sha256, bytes, headers: {
      'content-type': 'application/gzip', 'cache-control': 'no-store', 'if-none-match': '*',
    } });
    await response.body?.cancel();
    if (!response.ok && response.status !== 412) throw new Error(`R2 private bundle PUT failed (${response.status})`);
  }

  async function getPrivateObject({ key, sha256, bytes }, file) {
    const response = await call('GET', config.stateBucket, key, { headers: identityEncoding });
    if (!response.ok || !response.body || !unencoded(response)) {
      await response.body?.cancel();
      throw new Error(`R2 private bundle GET failed (${response.status})`);
    }
    const digest = createHash('sha256');
    let length = 0;
    const verify = new Transform({ transform(chunk, _, callback) {
      length += chunk.length;
      if (length > bytes) return callback(new Error('R2 private bundle size mismatch'));
      digest.update(chunk);
      callback(null, chunk);
    } });
    await pipeline(response.body, verify, createWriteStream(file, { flags: 'wx', mode: 0o600 }));
    if (length !== bytes || digest.digest('hex') !== sha256) throw new Error('R2 private bundle digest mismatch');
  }

  async function* listPortableKeys(prefix = 'cd-release/portable/') {
    let continuation;
    do {
      const response = await call('GET', config.stateBucket, '', { query: { 'list-type': '2', 'encoding-type': 'url',
        prefix, ...(continuation ? { 'continuation-token': continuation } : {}) } });
      if (!response.ok) throw new Error('R2 private bundle listing failed');
      const xml = await response.text();
      if (!/<(?:\w+:)?ListBucketResult(?:\s|>)/.test(xml)) throw new Error('Invalid R2 private bundle listing');
      for (const match of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) yield decodeURIComponent(decodeXml(match[1]));
      const token = xml.match(/<NextContinuationToken>([^<]*)<\/NextContinuationToken>/)?.[1];
      if (/<IsTruncated>true<\/IsTruncated>/.test(xml) && !token) throw new Error('Missing R2 private listing continuation');
      continuation = token && decodeXml(token);
    } while (continuation);
  }

  async function deleteKeys(bucket, keys) {
    if (!keys.length || keys.length > 1000) throw new Error('R2 DELETE batch requires 1–1000 keys');
    const body = '<Delete xmlns="http://s3.amazonaws.com/doc/2006-03-01/">' +
      keys.map(key => '<Object><Key>' + escape(key) + '</Key></Object>').join('') + '<Quiet>true</Quiet></Delete>';
    const response = await call('POST', bucket, '', { query: { delete: '' }, body,
      headers: { 'content-type': 'application/xml', 'content-md5': hash(body, 'md5', 'base64') } });
    if (!response.ok || /<(?:\w+:)?Error(?:\s|>)/.test(await response.text())) throw new Error('R2 rejected a managed-key deletion batch');
  }

  return { checkBucket, probeBucket, prepareBucket, getJson, verifyObject, putJson, putObject,
    putPrivateObject, getPrivateObject, listPortableKeys, deleteKeys };
}

module.exports = { createR2Client, r2Config, compareObjectResponse };
