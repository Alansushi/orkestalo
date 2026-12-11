import test from 'node:test';
import assert from 'node:assert/strict';
import * as measurement from '../src/server/measurement.js';

const token = (aal = 'aal2') => `x.${Buffer.from(JSON.stringify({ aal, sub: 'user-1' })).toString('base64url')}.x`;

test('invited users have one site, require aal2, and lose access after revocation', async () => {
  const before = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SECRET_KEY, owner: process.env.MEASUREMENT_OWNER_EMAIL, fetch: global.fetch };
  process.env.SUPABASE_URL = 'https://db.example.test';
  process.env.SUPABASE_SECRET_KEY = 'secret';
  process.env.MEASUREMENT_OWNER_EMAIL = 'owner@example.test';
  global.fetch = async () => new Response(JSON.stringify({ id: 'user-1', email: 'guest@example.test', email_confirmed_at: '2026-11-27', factors: [] }), { status: 200 });
  let invited = true;
  const db = async (table, { query }) => {
    assert.equal(table, 'measurement_viewers');
    assert.match(query, /guest%40example\.test/);
    return invited ? [{ site_id: 'cami-site' }] : [];
  };
  try {
    assert.equal(typeof measurement.measurementAccessFromToken, 'function');
    assert.deepEqual(await measurement.measurementAccessFromToken(token(), { db }), { role: 'viewer', siteId: 'cami-site' });
    assert.equal(await measurement.measurementAccessFromToken(token('aal1'), { db }), null);
    invited = false;
    assert.equal(await measurement.measurementAccessFromToken(token(), { db }), null);
  } finally {
    global.fetch = before.fetch;
    for (const [key, value] of [['SUPABASE_URL', before.url], ['SUPABASE_SECRET_KEY', before.key], ['MEASUREMENT_OWNER_EMAIL', before.owner]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('a viewer row without a site grants no access', async () => {
  const before = process.env.MEASUREMENT_OWNER_EMAIL;
  process.env.MEASUREMENT_OWNER_EMAIL = 'owner@example.test';
  try {
    assert.equal(await measurement.measurementAccessForEmail('guest@example.test', { db: async () => [{ site_id: null }] }), null);
    assert.deepEqual(await measurement.measurementAccessForEmail('guest@example.test', { db: async () => [{ site_id: 'cami-site' }] }), { role: 'viewer', siteId: 'cami-site', email: 'guest@example.test' });
  } finally { if (before === undefined) delete process.env.MEASUREMENT_OWNER_EMAIL; else process.env.MEASUREMENT_OWNER_EMAIL = before; }
});

test('tokenIsAal2 requires aal2 and a matching subject', () => {
  const jwt = payload => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.x`;
  assert.equal(measurement.tokenIsAal2(jwt({ aal: 'aal2', sub: 'u' }), 'u'), true);
  assert.equal(measurement.tokenIsAal2(jwt({ aal: 'aal1', sub: 'u' }), 'u'), false);
  assert.equal(measurement.tokenIsAal2(jwt({ aal: 'aal2', sub: 'other' }), 'u'), false);
  assert.equal(measurement.tokenIsAal2('garbage', 'u'), false);
  assert.equal(measurement.tokenIsAal2(undefined, 'u'), false);
});
