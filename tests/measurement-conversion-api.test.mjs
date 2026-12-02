import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import conversion from '../api/measurement-conversion.js';

function response() { return { statusCode: 0, body: null, setHeader() {}, end(value) { this.body = JSON.parse(value); } }; }
const input = { site: 'dra-ana-mora', reference: '90c3be77-45f2-4c9b-a8cb-4b12c6c9655b', event: 'booking_created', key: 'a'.repeat(64) };
test('forged signatures never query or write conversions; valid duplicates use one site key', async () => {
  const old = { fetch: global.fetch, url: process.env.SUPABASE_URL, db: process.env.SUPABASE_SECRET_KEY, secret: process.env.MEASUREMENT_ANA_SECRET };
  process.env.SUPABASE_URL = 'https://db.example.test';
  process.env.SUPABASE_SECRET_KEY = 'db-secret';
  process.env.MEASUREMENT_ANA_SECRET = 'shared-secret';
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes('measurement_sites')) return new Response(JSON.stringify([{ id: 'site-ana', active: true }]), { status: 200 });
    if (String(url).includes('measurement_conversions') && options.method === 'GET') return new Response(JSON.stringify([{ attribution_ref: input.reference }]), { status: 200 });
    return new Response(null, { status: 204 });
  };
  try {
    const raw = JSON.stringify(input);
    const timestamp = String(Date.now());
    const nonce = 'b'.repeat(32);
    const req = { method: 'POST', body: raw, headers: { 'x-measurement-timestamp': timestamp, 'x-measurement-nonce': nonce, 'x-measurement-signature': '0'.repeat(64) } };
    const denied = response();
    await conversion(req, denied);
    assert.equal(denied.statusCode, 401);
    assert.equal(calls.length, 0);
    req.headers['x-measurement-signature'] = createHmac('sha256', 'shared-secret').update(`${timestamp}.${nonce}.${raw}`).digest('hex');
    const accepted = response();
    await conversion(req, accepted);
    assert.equal(accepted.statusCode, 202);
    const insert = calls.find(x => x.url.includes('measurement_conversions'));
    assert.equal(JSON.parse(insert.options.body).key, input.key);
    assert.equal(JSON.parse(insert.options.body).site_id, 'site-ana');
    assert.match(insert.url, /on_conflict=site_id,event,key/);

    const payment = { site: input.site, event: 'payment_approved', booking_key: input.key, key: 'c'.repeat(64) };
    const paymentRaw = JSON.stringify(payment);
    const paymentNonce = 'd'.repeat(32);
    const paymentRequest = { method: 'POST', body: paymentRaw, headers: { 'x-measurement-timestamp': timestamp, 'x-measurement-nonce': paymentNonce, 'x-measurement-signature': createHmac('sha256', 'shared-secret').update(`${timestamp}.${paymentNonce}.${paymentRaw}`).digest('hex') } };
    const paymentResponse = response();
    await conversion(paymentRequest, paymentResponse);
    assert.equal(paymentResponse.statusCode, 202);
    const paymentInsert = calls.filter(x => x.url.includes('measurement_conversions') && x.options.method === 'POST').at(-1);
    assert.equal(JSON.parse(paymentInsert.options.body).attribution_ref, input.reference);
  } finally {
    global.fetch = old.fetch;
    for (const [name, value] of [['SUPABASE_URL',old.url],['SUPABASE_SECRET_KEY',old.db],['MEASUREMENT_ANA_SECRET',old.secret]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
});

test('conversions without a consented visit are dropped unless MEASUREMENT_COUNT_UNATTRIBUTED=1', async () => {
  const old = { fetch: global.fetch, url: process.env.SUPABASE_URL, db: process.env.SUPABASE_SECRET_KEY, secret: process.env.MEASUREMENT_ANA_SECRET, flag: process.env.MEASUREMENT_COUNT_UNATTRIBUTED };
  process.env.SUPABASE_URL = 'https://db.example.test';
  process.env.SUPABASE_SECRET_KEY = 'db-secret';
  process.env.MEASUREMENT_ANA_SECRET = 'shared-secret';
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes('measurement_sites')) return new Response(JSON.stringify([{ id: 'site-ana', active: true }]), { status: 200 });
    if (String(url).includes('measurement_conversions') && options.method === 'GET') return new Response('[]', { status: 200 });
    return new Response(null, { status: 204 });
  };
  const send = async (payload, n) => {
    const raw = JSON.stringify(payload), timestamp = String(Date.now()), nonce = String(n).repeat(32).slice(0, 32);
    const res = response();
    await conversion({ method: 'POST', body: raw, headers: { 'x-measurement-timestamp': timestamp, 'x-measurement-nonce': nonce, 'x-measurement-signature': createHmac('sha256', 'shared-secret').update(`${timestamp}.${nonce}.${raw}`).digest('hex') } }, res);
    return res;
  };
  const noReference = { site: 'dra-ana-mora', event: 'booking_created', key: 'e'.repeat(64) };
  const payment = { site: 'dra-ana-mora', event: 'payment_approved', booking_key: 'e'.repeat(64), key: 'f'.repeat(64) };
  const writes = () => calls.filter(x => x.url.includes('measurement_conversions') && x.options.method === 'POST');
  try {
    delete process.env.MEASUREMENT_COUNT_UNATTRIBUTED;
    assert.equal((await send(noReference, 1)).statusCode, 400);
    const dropped = await send(payment, 2);
    assert.equal(dropped.statusCode, 202);
    assert.equal(dropped.body.accepted, false);
    assert.equal(writes().length, 0);

    process.env.MEASUREMENT_COUNT_UNATTRIBUTED = '1';
    assert.equal((await send(noReference, 3)).statusCode, 202);
    assert.equal(JSON.parse(writes().at(-1).options.body).attribution_ref, null);
    assert.equal((await send(payment, 4)).body.accepted, true);
    assert.equal(JSON.parse(writes().at(-1).options.body).attribution_ref, null);
    assert.equal((await send({ ...noReference, reference: 'no-es-uuid' }, 5)).statusCode, 400);
  } finally {
    global.fetch = old.fetch;
    for (const [name, value] of [['SUPABASE_URL',old.url],['SUPABASE_SECRET_KEY',old.db],['MEASUREMENT_ANA_SECRET',old.secret],['MEASUREMENT_COUNT_UNATTRIBUTED',old.flag]]) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
});
