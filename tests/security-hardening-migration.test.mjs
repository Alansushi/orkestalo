import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql = await readFile(new URL('../supabase/migrations/20261210130000_security_hardening.sql', import.meta.url), 'utf8');

test('the hardening migration only adds columns, backfills safely and grants nothing', () => {
  assert.doesNotMatch(sql, /\b(grant|create table|create function|drop )/i);
  assert.match(sql, /alter table public\.clinic_oauth_states add column if not exists nonce_hash text;/);
  assert.match(sql, /alter table public\.clinics add column if not exists invite_approved boolean not null default false;/);
  assert.match(sql, /update public\.clinics set invite_approved = true where invite_enabled = true;/);
  assert.match(sql, /alter table public\.clinic_surveys add column if not exists expires_at timestamptz;/);
  assert.match(sql, /update public\.clinic_surveys set expires_at = now\(\) \+ interval '30 days' where responded_at is null/);
  assert.match(sql, /alter column expires_at set default now\(\) \+ interval '30 days'/);
});
