import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import contact from '../api/contact.js';
import webhook from '../api/mercado-pago-webhook.js';
import orderStatus from '../api/order-status.js';
import retryNotices from '../api/retry-notices.js';
import { MARKETING_CONSENT_VERSION, db, resetRateKeyWarning, verifyMercadoSignature } from '../src/server/commerce.js';

function response() {
  return { statusCode: 200, headers: {}, setHeader(name, value) { this.headers[name] = value; }, end(value) { this.body = JSON.parse(value); } };
}

// Real columns, from supabase/migrations: the fake must reject what PostgREST would reject.
const consent = ['marketing_consent', 'marketing_consented_at', 'marketing_consent_version'];
const tableColumns = {
  inquiries: ['folio', 'name', 'email', 'phone', 'type', 'description', 'budget', 'date', 'reference', 'created_at', 'email_claimed_at', 'email_sent_at', 'notice_held', ...consent],
  orders: ['folio', 'name', 'email', 'whatsapp', 'business', 'amount_mxn', 'terms_version', 'accepted_terms_at', 'status', 'mp_order_id', 'mp_status_detail', 'created_at', 'email_claimed_at', 'email_sent_at', ...consent],
};

function fakeServices({ failRate = false, failDb = false, failEmail = false, mpStatus = 'created', mpDetail = 'created' } = {}) {
  const inquiries = new Map();
  const orders = new Map();
  const emails = [];
  const rates = new Map();
  const mpId = 'ORDTEST123456';
  const fetch = async (url, options = {}) => {
    const parsed = new URL(url);
    if (parsed.hostname === 'db.example.supabase.co') {
      if (failDb) return Response.json({ message: 'unavailable' }, { status: 503 });
      const table = parsed.pathname.split('/').at(-1);
      if (table === 'claim_request_rate') {
        if (failRate) return Response.json({ message: 'rpc down' }, { status: 500 });
        const args = JSON.parse(options.body);
        const key = `${args.p_bucket}|${args.p_client_hash}`;
        rates.set(key, (rates.get(key) || 0) + 1);
        return Response.json(rates.get(key) <= args.p_limit);
      }
      const map = table === 'orders' ? orders : inquiries;
      if (options.method === 'POST') {
        const row = JSON.parse(options.body);
        map.set(row.folio, row);
        return Response.json([row]);
      }
      if (options.method === 'PATCH') {
        const folioFilter = parsed.searchParams.get('folio');
        if (folioFilter.startsWith('in.(')) {
          const rows = folioFilter.slice(4, -1).split(',').map((reference) => map.get(reference)).filter((row) => row && !row.email_sent_at);
          for (const row of rows) Object.assign(row, JSON.parse(options.body));
          return new Response(null, { status: 204 });
        }
        const reference = folioFilter.slice(3);
        const row = map.get(reference);
        if (!row || (parsed.searchParams.has('email_sent_at') && row.email_sent_at) || (parsed.searchParams.has('or') && row.email_claimed_at)) return Response.json([]);
        Object.assign(row, JSON.parse(options.body));
        return Response.json([row]);
      }
      const columns = table === 'orders' ? tableColumns.orders : tableColumns.inquiries;
      const select = (parsed.searchParams.get('select') || '*').split(',');
      const filters = [...parsed.searchParams.keys()].filter((name) => !['select', 'order', 'limit', 'offset', 'or'].includes(name));
      const unknown = [...select.filter((name) => name !== '*'), ...filters].filter((name) => !columns.includes(name));
      if (unknown.length) return Response.json({ message: `column ${table}.${unknown[0]} does not exist` }, { status: 400 });
      if (parsed.searchParams.has('created_at')) return Response.json([...map.values()]);
      if (parsed.searchParams.has('email_sent_at')) return Response.json([...map.values()].filter((row) => !row.email_sent_at && (!parsed.searchParams.has('notice_held') || (parsed.searchParams.get('notice_held') === 'is.true') === (row.notice_held === true)) && (!parsed.searchParams.has('status') || row.status === parsed.searchParams.get('status').slice(3))));
      const field = parsed.searchParams.has('mp_order_id') ? 'mp_order_id' : 'folio';
      const value = parsed.searchParams.get(field).slice(3);
      return Response.json([...map.values()].filter((row) => row[field] === value));
    }
    if (parsed.hostname === 'api.mercadopago.com') {
      const order = [...orders.values()].find((row) => row.mp_order_id === mpId);
      return Response.json({ id: mpId, external_reference: order.folio, total_amount: '7000.00', currency: 'MXN', status: mpStatus, status_detail: mpDetail });
    }
    if (parsed.hostname === 'api.resend.com') {
      if (failEmail) return Response.json({}, { status: 503 });
      emails.push(JSON.parse(options.body));
      return Response.json({ id: 'email-1' });
    }
    throw new Error(`Unexpected request ${url}`);
  };
  return { fetch, inquiries, orders, emails, rates, mpId, setPayment(status, detail) { mpStatus = status; mpDetail = detail; }, setEmailFailure(value) { failEmail = value; } };
}

async function withServices(services, fn) {
  const previousFetch = globalThis.fetch;
  const previousNow = Date.now;
  const previousEnv = Object.fromEntries(['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'MERCADO_PAGO_ACCESS_TOKEN', 'MERCADO_PAGO_WEBHOOK_SECRET', 'RESEND_API_KEY', 'ORKESTA_EMAIL_FROM', 'CRON_SECRET'].map((key) => [key, process.env[key]]));
  Object.assign(process.env, { SUPABASE_URL: 'https://db.example.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_test', MERCADO_PAGO_ACCESS_TOKEN: 'mp-token', MERCADO_PAGO_WEBHOOK_SECRET: 'webhook-secret', RESEND_API_KEY: 'mail-token', ORKESTA_EMAIL_FROM: 'Orkesta <avisos@orkestalo.com>', CRON_SECRET: 'cron-secret' });
  globalThis.fetch = services.fetch;
  try { await fn(); } finally {
    globalThis.fetch = previousFetch;
    Date.now = previousNow;
    for (const [key, value] of Object.entries(previousEnv)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}

const historicalFolio = 'ORK26-1234567890ABCDEF12';
function seedHistoricalOrder(services, status = 'pending') {
  services.orders.set(historicalFolio, { folio: historicalFolio, mp_order_id: services.mpId, status, name: 'Ana López', email: 'ana@example.com', whatsapp: '+52 55 1234 5678', business: 'Café Ana', terms_version: 'buen-fin-2026-v1' });
  return historicalFolio;
}

test('contact records optional marketing choice only with a reachable channel', async () => {
  const services = fakeServices();
  await withServices(services, async () => {
    for (const input of [
      { name: 'Ana', type: 'sitio-web', description: 'Quiero un sitio para mi negocio.' },
      { name: 'Beto', email: 'beto@example.com', type: 'sitio-web', description: 'Quiero un sitio para mi negocio.', marketingConsent: false },
    ]) {
      const res = response();
      await contact({ method: 'POST', body: input }, res);
      assert.equal(res.statusCode, 201);
      const saved = services.inquiries.get(res.body.folio);
      assert.equal(saved.marketing_consent, false);
      assert.equal(saved.marketing_consented_at, null);
      assert.equal(saved.marketing_consent_version, null);
    }
    const optedIn = response();
    await contact({ method: 'POST', body: { name: 'Caro', phone: '+52 55 1234 5678', type: 'sitio-web', description: 'Quiero un sitio para mi negocio.', marketingConsent: true } }, optedIn);
    assert.equal(optedIn.statusCode, 201);
    const saved = services.inquiries.get(optedIn.body.folio);
    assert.equal(saved.marketing_consent, true);
    assert.equal(saved.marketing_consent_version, MARKETING_CONSENT_VERSION);
    assert.match(saved.marketing_consented_at, /^\d{4}-\d{2}-\d{2}T/);
    const invalid = response();
    await contact({ method: 'POST', body: { name: 'Dani', type: 'sitio-web', description: 'Quiero un sitio para mi negocio.', marketingConsent: true } }, invalid);
    assert.equal(invalid.statusCode, 400);
    assert.equal(services.inquiries.size, 3);
    assert.equal(services.emails.length, 3);
  });
});

test('Supabase secret key is sent only as apikey for Data API requests', async () => {
  const previousFetch = globalThis.fetch;
  const previousUrl = process.env.SUPABASE_URL;
  const previousSecret = process.env.SUPABASE_SECRET_KEY;
  const previousLegacy = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = 'https://db.example.supabase.co';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'https://db.example.supabase.co/rest/v1/inquiries?select=folio');
    assert.equal(options.headers.apikey, 'sb_secret_test');
    assert.equal(options.headers.Authorization, undefined);
    return Response.json([{ folio: 'ORK26-1234567890ABCDEF12' }]);
  };
  try {
    assert.deepEqual(await db('inquiries', { query: '?select=folio' }), [{ folio: 'ORK26-1234567890ABCDEF12' }]);
  } finally {
    globalThis.fetch = previousFetch;
    for (const [key, value] of Object.entries({ SUPABASE_URL: previousUrl, SUPABASE_SECRET_KEY: previousSecret, SUPABASE_SERVICE_ROLE_KEY: previousLegacy })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('contact is stored before email; email failure still leaves a folio', async () => {
  const services = fakeServices({ failEmail: true });
  await withServices(services, async () => {
    const res = response();
    await contact({ method: 'POST', body: { name: 'Ana', email: 'ana@example.com', type: 'sitio-web', description: 'Quiero un sitio para mi negocio.' } }, res);
    assert.equal(res.statusCode, 201);
    assert.match(res.body.folio, /^ORK26-[A-F0-9]{18}$/);
    assert.equal(res.body.emailSent, false);
    assert.equal(services.inquiries.get(res.body.folio).email, 'ana@example.com');
  });
});

test('historical order remains available through status, webhook and duplicate notifications', async () => {
  const services = fakeServices();
  await withServices(services, async () => {
    const reference = seedHistoricalOrder(services);
    const status = response();
    await orderStatus({ method: 'GET', url: `/api/order-status?folio=${reference}` }, status);
    assert.equal(status.body.status, 'pending');
    services.setPayment('processed', 'accredited');
    const query = `?type=order&data.id=${services.mpId}`;
    const requestId = 'test-request';
    const ts = String(Date.now());
    const digest = createHmac('sha256', 'webhook-secret').update(`id:${services.mpId.toLowerCase()};request-id:${requestId};ts:${ts};`).digest('hex');
    const req = { method: 'POST', url: `/api/mercado-pago-webhook${query}`, headers: { 'x-signature': `ts=${ts},v1=${digest}`, 'x-request-id': requestId } };
    const first = response();
    await webhook(req, first);
    assert.equal(first.statusCode, 200);
    assert.equal(services.orders.get(reference).status, 'approved');
    assert.equal(services.emails.length, 1);
    const repeat = response();
    await webhook(req, repeat);
    assert.equal(repeat.statusCode, 200);
    assert.equal(services.emails.length, 1);
    services.setPayment('failed', 'rejected');
    const after = response();
    await orderStatus({ method: 'GET', url: `/api/order-status?folio=${reference}` }, after);
    assert.equal(after.body.status, 'approved');
  });
});

test('invalid webhook signatures are rejected before any lookup', async () => {
  const services = fakeServices();
  await withServices(services, async () => {
    const res = response();
    await webhook({ method: 'POST', url: '/api/mercado-pago-webhook?type=order&data.id=ORDTEST123456', headers: { 'x-signature': 'bad', 'x-request-id': 'x' } }, res);
    assert.equal(res.statusCode, 401);
    assert.equal(services.emails.length, 0);
  });
  assert.equal(verifyMercadoSignature({ signature: 'bad', requestId: 'x', dataId: 'ORDTEST123456', secret: 'secret' }), false);
});

test('rejected payment is recorded without approval notice', async () => {
  const services = fakeServices({ mpStatus: 'failed', mpDetail: 'rejected' });
  await withServices(services, async () => {
    const reference = seedHistoricalOrder(services);
    const checked = response();
    await orderStatus({ method: 'GET', url: `/api/order-status?folio=${reference}` }, checked);
    assert.equal(checked.body.status, 'rejected');
    assert.equal(services.orders.get(reference).status, 'rejected');
    assert.equal(services.emails.length, 0);
  });
});

test('a failed checkout is not shown as a pending payment', async () => {
  const services = fakeServices();
  await withServices(services, async () => {
    const reference = 'ORK26-1234567890ABCDEF12';
    services.orders.set(reference, { folio: reference, status: 'checkout_error' });
    const checked = response();
    await orderStatus({ method: 'GET', url: `/api/order-status?folio=${reference}` }, checked);
    assert.equal(checked.statusCode, 200);
    assert.equal(checked.body.status, 'checkout_error');
  });
});

test('approved payment remains visible if email fails and can retry later', async () => {
  const services = fakeServices({ failEmail: true, mpStatus: 'processed', mpDetail: 'accredited' });
  await withServices(services, async () => {
    const reference = seedHistoricalOrder(services);
    const checked = response();
    await orderStatus({ method: 'GET', url: `/api/order-status?folio=${reference}` }, checked);
    assert.equal(checked.statusCode, 200);
    assert.equal(checked.body.status, 'approved');
    assert.equal(services.orders.get(reference).email_claimed_at, null);
    assert.equal(services.orders.get(reference).email_sent_at, undefined);
  });
});

test('daily retry sends a pending notice for a historical approved order once', async () => {
  const services = fakeServices({ mpStatus: 'processed', mpDetail: 'accredited' });
  await withServices(services, async () => {
    const reference = seedHistoricalOrder(services, 'approved');
    const request = { method: 'GET', headers: { authorization: 'Bearer cron-secret' } };
    const first = response();
    await retryNotices(request, first);
    assert.equal(first.statusCode, 200);
    assert.equal(first.body.sent, 1);
    assert.equal(services.emails.length, 1);
    assert.ok(services.orders.get(reference).email_sent_at);
    const repeat = response();
    await retryNotices(request, repeat);
    assert.equal(repeat.body.sent, 0);
    assert.equal(services.emails.length, 1);
  });
});

test('daily retry sends saved inquiry after an email outage and requires a secret', async () => {
  const services = fakeServices({ failEmail: true });
  await withServices(services, async () => {
    const created = response();
    await contact({ method: 'POST', body: { name: 'Ana', type: 'sitio-web', description: 'Quiero un sitio para mi negocio.' } }, created);
    assert.equal(created.body.emailSent, false);
    const denied = response();
    await retryNotices({ method: 'GET', headers: { authorization: 'Bearer wrong' } }, denied);
    assert.equal(denied.statusCode, 401);
    services.setEmailFailure(false);
    const retried = response();
    await retryNotices({ method: 'GET', headers: { authorization: 'Bearer cron-secret' } }, retried);
    assert.equal(retried.statusCode, 200);
    assert.equal(retried.body.sent, 1);
    assert.equal(services.inquiries.get(created.body.folio).email_sent_at !== undefined, true);
    assert.equal(services.emails.length, 1);
  });
});

const inquiryInput = { name: 'Ana', type: 'sitio-web', description: 'Quiero un sitio para mi negocio.' };
const fromClient = (ip, body = inquiryInput) => ({ method: 'POST', headers: { 'x-real-ip': ip }, body });

test('contact ignores the honeypot field without saving or counting', async () => {
  const services = fakeServices();
  await withServices(services, async () => {
    const trap = response();
    await contact(fromClient('203.0.113.1', { ...inquiryInput, company_website: 'https://spam.example' }), trap);
    assert.equal(trap.statusCode, 201);
    assert.equal(services.inquiries.size, 0);
    assert.equal(services.rates.size, 0);
  });
});

test('contact limits each client to 5 inquiries per window without affecting others', async () => {
  const services = fakeServices();
  await withServices(services, async () => {
    for (let index = 0; index < 5; index += 1) {
      const ok = response();
      await contact(fromClient('203.0.113.1'), ok);
      assert.equal(ok.statusCode, 201);
    }
    const size = services.inquiries.size;
    const refused = response();
    await contact(fromClient('203.0.113.1'), refused);
    assert.equal(refused.statusCode, 429);
    assert.equal(services.inquiries.size, size);
    const other = response();
    await contact(fromClient('203.0.113.2'), other);
    assert.equal(other.statusCode, 201);
    // Only a keyed hash is stored as the client identifier, never the raw IP.
    assert.equal([...services.rates.keys()].some((key) => key.includes('203.0.113')), false);
    // x-forwarded-for is used when x-real-ip is missing; its first entry identifies the client.
    const forwarded = response();
    await contact({ method: 'POST', headers: { 'x-forwarded-for': '203.0.113.1, 10.0.0.1' }, body: inquiryInput }, forwarded);
    assert.equal(forwarded.statusCode, 429);
  });
});

test('contact still accepts inquiries when the per-client limiter fails or has no client key', async () => {
  const services = fakeServices({ failRate: true });
  await withServices(services, async () => {
    const originalError = console.error;
    console.error = () => {};
    try {
      const res = response();
      await contact(fromClient('203.0.113.1'), res);
      assert.equal(res.statusCode, 201);
      assert.equal(res.body.emailSent, true);
    } finally { console.error = originalError; }
    const anonymous = response();
    await contact({ method: 'POST', headers: {}, body: inquiryInput }, anonymous);
    assert.equal(anonymous.statusCode, 201);
  });
});

test('global flood threshold saves held inquiries without email and never refuses them', async () => {
  const services = fakeServices();
  await withServices(services, async () => {
    for (let index = 0; index < 61; index += 1) services.inquiries.set(`FLOOD${index}`, { folio: `FLOOD${index}`, created_at: new Date().toISOString() });
    const flooded = response();
    await contact(fromClient('203.0.113.1'), flooded);
    assert.equal(flooded.statusCode, 201);
    assert.equal(flooded.body.emailSent, false);
    assert.equal(services.inquiries.get(flooded.body.folio).notice_held, true);
    for (let index = 61; index < 400; index += 1) services.inquiries.set(`FLOOD${index}`, { folio: `FLOOD${index}`, created_at: new Date().toISOString() });
    const still = response();
    await contact(fromClient('203.0.113.2'), still);
    assert.equal(still.statusCode, 201);
    assert.equal(services.emails.length, 0);
  });
});

test('contact sends the normal email when the global count cannot be measured', async () => {
  const services = fakeServices();
  await withServices(services, async () => {
    const base = globalThis.fetch;
    globalThis.fetch = (url, options = {}) => new URL(url).searchParams.has('created_at') ? Promise.reject(new Error('rate lookup down')) : base(url, options);
    const originalError = console.error;
    console.error = () => {};
    try {
      const res = response();
      await contact(fromClient('203.0.113.1'), res);
      assert.equal(res.statusCode, 201);
      assert.equal(res.body.emailSent, true);
      assert.equal(services.inquiries.get(res.body.folio).notice_held, undefined);
      assert.equal(services.emails.length, 1);
    } finally { console.error = originalError; }
  });
});

test('retry job sends one digest for held inquiries and marks them sent', async () => {
  const services = fakeServices();
  await withServices(services, async () => {
    for (let index = 0; index < 3; index += 1) services.inquiries.set(`HELD${index}`, { folio: `HELD${index}`, name: `Nombre ${index}`, type: 'sitio-web', email: 'a@example.com', description: 'Texto privado largo', created_at: new Date().toISOString(), notice_held: true });
    const request = { method: 'GET', headers: { authorization: 'Bearer cron-secret' } };
    const first = response();
    await retryNotices(request, first);
    assert.equal(first.statusCode, 200);
    assert.equal(services.emails.length, 1);
    assert.match(services.emails[0].subject, /^3 consultas retenidas/);
    for (let index = 0; index < 3; index += 1) assert.match(services.emails[0].text, new RegExp(`HELD${index} \\| Nombre ${index} \\| sitio-web`));
    assert.doesNotMatch(services.emails[0].text, /Texto privado|a@example\.com/);
    assert.equal([...services.inquiries.values()].every((row) => row.email_sent_at), true);
    const repeat = response();
    await retryNotices(request, repeat);
    assert.equal(services.emails.length, 1);
  });
});

test('retry job leaves held inquiries untouched when the digest fails', async () => {
  const services = fakeServices({ failEmail: true });
  await withServices(services, async () => {
    services.inquiries.set('HELD0', { folio: 'HELD0', name: 'Ana', type: 'sitio-web', created_at: new Date().toISOString(), notice_held: true });
    const originalError = console.error;
    console.error = () => {};
    try {
      const res = response();
      await retryNotices({ method: 'GET', headers: { authorization: 'Bearer cron-secret' } }, res);
      assert.equal(res.statusCode, 503);
      assert.equal(res.body.failed, 1);
      assert.equal(services.inquiries.get('HELD0').email_sent_at, undefined);
    } finally { console.error = originalError; }
  });
});

test('retry job skips held inquiries individually and the migration adds the flag, table and function', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../api/retry-notices.js', import.meta.url), 'utf8');
  assert.match(source, /notice_held=is\.false/);
  const sql = await readFile(new URL('../supabase/migrations/20261211013636_contact_rate_and_notice_hold.sql', import.meta.url), 'utf8');
  assert.match(sql, /add column if not exists notice_held boolean not null default false/);
  assert.match(sql, /alter table public\.request_rate enable row level security/);
  assert.match(sql, /revoke all on public\.request_rate from public, anon, authenticated/);
  assert.doesNotMatch(sql, /grant [^;]*\bto\b[^;]*\b(anon|authenticated|public)\b/i);
  assert.match(sql, /grant execute on function public\.claim_request_rate\(text, text, integer, integer\) to service_role/);
  assert.match(sql, /revoke all on function public\.claim_request_rate\(text, text, integer, integer\) from public, anon, authenticated/);
  const fn = sql.match(/create function public\.claim_request_rate[\s\S]+?\$\$;/)?.[0];
  assert.match(fn, /set search_path = ''/);
  assert.match(fn, /interval '24 hours'/);
});

test('bearerMatches compares cron secrets without accepting wrong or missing ones', async () => {
  const { bearerMatches } = await import('../src/server/commerce.js');
  assert.equal(bearerMatches('Bearer abc123', 'abc123'), true);
  for (const [header, secret] of [['Bearer abc124', 'abc123'], ['Bearer abc', 'abc123'], ['abc123', 'abc123'], [undefined, 'abc123'], ['Bearer abc123', ''], ['Bearer ', '']]) assert.equal(bearerMatches(header, secret), false);
});

test('missing rate-limit key is logged once and requests are still accepted', async () => {
  const services = fakeServices();
  const saved = { salt: process.env.RATE_LIMIT_SALT, cron: process.env.CRON_SECRET };
  await withServices(services, async () => {
    delete process.env.RATE_LIMIT_SALT; delete process.env.CRON_SECRET;
    resetRateKeyWarning();
    const originalError = console.error, logged = [];
    console.error = (...args) => logged.push(args.join(' '));
    try {
      for (let i = 0; i < 3; i++) { const res = response(); await contact(fromClient('203.0.113.9'), res); assert.equal(res.statusCode, 201); }
    } finally { console.error = originalError; for (const [key, value] of [['RATE_LIMIT_SALT', saved.salt], ['CRON_SECRET', saved.cron]]) if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    assert.deepEqual(logged.filter((line) => line.includes('Límite por cliente desactivado')), ['Límite por cliente desactivado: falta RATE_LIMIT_SALT']);
    assert.equal(services.rates.size, 0);
    assert.doesNotMatch(logged.join('\n'), /203\.0\.113/);
  });
});
