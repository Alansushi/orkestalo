import test from 'node:test';
import assert from 'node:assert/strict';
import track from '../api/measurement-track.js';

const event = { id: 'a9e6537d-6a58-49d5-a845-eecad58957d5', session: '90c3be77-45f2-4c9b-a8cb-4b12c6c9655b', name: 'contact_click', path: '/', channel: 'whatsapp', utm_source: 'google' };
function response() {
  return {
    headers: {}, statusCode: 0, body: null,
    setHeader(name, value) { this.headers[name] = value; },
    end(value) { this.body = JSON.parse(value); },
  };
}

test('capture resolves the site from the trusted origin and uses site-scoped deduplication', async () => {
  const previous = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SECRET_KEY, fetch: global.fetch };
  const calls = [];
  process.env.SUPABASE_URL = 'https://db.example.test';
  process.env.SUPABASE_SECRET_KEY = 'server-secret';
  global.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes('measurement_sites')) return new Response(JSON.stringify([{ id: 'site-ana', active: true, allowed_origins: ['https://www.draanamora.com.mx'] }]), { status: 200 });
    return new Response(null, { status: 204 });
  };
  try {
    const res = response();
    await track({ method: 'POST', headers: { origin: 'https://www.draanamora.com.mx' }, body: JSON.stringify({ site: 'dra-ana-mora', events: [event] }) }, res);
    assert.equal(res.statusCode, 202);
    assert.equal(res.headers['Access-Control-Allow-Origin'], 'https://www.draanamora.com.mx');
    const insert = calls.find(x => x.options.method === 'POST');
    assert.equal(JSON.parse(insert.options.body)[0].site_id, 'site-ana');
    assert.match(insert.url, /on_conflict=site_id,event_id/);
    assert.match(insert.options.headers.Prefer, /ignore-duplicates/);
    assert.equal(calls.every(x => x.options.headers.apikey === 'server-secret'), true);

    calls.length = 0;
    const denied = response();
    await track({ method: 'POST', headers: { origin: 'https://otro.example' }, body: JSON.stringify({ site: 'dra-ana-mora', events: [event] }) }, denied);
    assert.equal(denied.statusCode, 403);
    assert.equal(calls.some(x => x.options.method === 'POST' && x.url.includes('measurement_events')), false);
    assert.equal(calls.some(x => x.url.includes('rpc/measurement_count_rejection')), true);
  } finally {
    global.fetch = previous.fetch;
    if (previous.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = previous.url;
    if (previous.key === undefined) delete process.env.SUPABASE_SECRET_KEY; else process.env.SUPABASE_SECRET_KEY = previous.key;
  }
});

function withDatabase(handler) {
  return async () => {
    const previous = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SECRET_KEY, fetch: global.fetch };
    const calls = [];
    process.env.SUPABASE_URL = 'https://db.example.test';
    process.env.SUPABASE_SECRET_KEY = 'server-secret';
    global.fetch = async (url, options) => {
      calls.push({ url: String(url), options });
      if (String(url).includes('measurement_sites')) return new Response(JSON.stringify([{ id: 'site-ana', active: true, allowed_origins: ['https://www.draanamora.com.mx'] }]), { status: 200 });
      return new Response(null, { status: 204 });
    };
    try { await handler(calls); }
    finally {
      global.fetch = previous.fetch;
      if (previous.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = previous.url;
      if (previous.key === undefined) delete process.env.SUPABASE_SECRET_KEY; else process.env.SUPABASE_SECRET_KEY = previous.key;
    }
  };
}
const ana = { origin: 'https://www.draanamora.com.mx' };

test('country comes only from the Vercel header and is stored as two uppercase letters', withDatabase(async calls => {
  for (const [header, expected] of [['MX', 'MX'], ['us', 'US'], ['XX', undefined], ['T1', undefined], ['MEX', undefined], [undefined, undefined]]) {
    calls.length = 0;
    const res = response();
    await track({ method: 'POST', headers: { ...ana, ...(header ? { 'x-vercel-ip-country': header } : {}), 'user-agent': 'Mozilla/5.0 (iPhone)', 'x-forwarded-for': '203.0.113.9' }, body: JSON.stringify({ site: 'dra-ana-mora', events: [{ ...event, device: 'mobile' }] }) }, res);
    assert.equal(res.statusCode, 202);
    const row = JSON.parse(calls.find(x => x.url.includes('measurement_events')).options.body)[0];
    assert.equal(row.country, expected);
    assert.equal(row.device, 'mobile');
    assert.equal(JSON.stringify(row).includes('Mozilla') || JSON.stringify(row).includes('203.0.113.9'), false);
  }
}));

test('test events are stored flagged so reports can exclude them', withDatabase(async calls => {
  const res = response();
  await track({ method: 'POST', headers: ana, body: JSON.stringify({ site: 'dra-ana-mora', events: [{ ...event, test: true }] }) }, res);
  assert.equal(JSON.parse(calls.find(x => x.url.includes('measurement_events')).options.body)[0].is_test, true);
}));

test('rejected batches are counted by site and reason without storing their content', withDatabase(async calls => {
  const bad = response();
  await track({ method: 'POST', headers: ana, body: JSON.stringify({ site: 'dra-ana-mora', events: [{ ...event, label: 'dolor de muela' }] }) }, bad);
  assert.equal(bad.statusCode, 400);
  const invalid = calls.find(x => x.url.includes('rpc/measurement_count_rejection'));
  assert.deepEqual(JSON.parse(invalid.options.body), { p_slug: 'dra-ana-mora', p_reason: 'invalid_payload' });
  assert.equal(calls.some(x => x.options.body?.includes('dolor')), false);

  calls.length = 0;
  const wrongOrigin = response();
  await track({ method: 'POST', headers: { origin: 'https://otro.example' }, body: JSON.stringify({ site: 'dra-ana-mora', events: [event] }) }, wrongOrigin);
  assert.equal(wrongOrigin.statusCode, 403);
  assert.deepEqual(JSON.parse(calls.find(x => x.url.includes('rpc/measurement_count_rejection')).options.body), { p_slug: 'dra-ana-mora', p_reason: 'not_authorized' });

  calls.length = 0;
  for (const body of ['{"site":"Sitio Inválido!","events":[]}', '[]', 'no es json', JSON.stringify({ site: 'x'.repeat(100), events: [event] })]) {
    const res = response();
    await track({ method: 'POST', headers: ana, body }, res);
    assert.equal(res.statusCode, 400);
  }
  assert.equal(calls.some(x => x.url.includes('rpc/')), false);
}));

test('a failing rejection counter never changes the response', async () => {
  const previous = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SECRET_KEY, fetch: global.fetch };
  process.env.SUPABASE_URL = 'https://db.example.test';
  process.env.SUPABASE_SECRET_KEY = 'server-secret';
  global.fetch = async () => { throw new Error('database down'); };
  try {
    const res = response();
    await track({ method: 'POST', headers: ana, body: JSON.stringify({ site: 'dra-ana-mora', events: [{ ...event, label: 'dolor' }] }) }, res);
    assert.equal(res.statusCode, 400);
  } finally {
    global.fetch = previous.fetch;
    if (previous.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = previous.url;
    if (previous.key === undefined) delete process.env.SUPABASE_SECRET_KEY; else process.env.SUPABASE_SECRET_KEY = previous.key;
  }
});
