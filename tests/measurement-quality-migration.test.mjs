import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql = await readFile(new URL('../supabase/migrations/20261202150000_measurement_quality.sql', import.meta.url), 'utf8');

test('every replaced analytics view excludes internal test events and keeps Mexico City days', () => {
  const views = [...sql.matchAll(/create or replace view public\.(\w+) [\s\S]+?;\n(?=\n|create|--|$)/g)];
  assert.deepEqual(views.map(x => x[1]).sort(), ['measurement_action_daily', 'measurement_channel_daily', 'measurement_event_daily', 'measurement_funnel', 'measurement_page_30d', 'measurement_source_daily', 'measurement_transition_30d']);
  for (const [text, name] of views) {
    assert.match(text, /not is_test/, `${name} must exclude tests`);
    assert.match(text, /security_invoker = true/, `${name} must keep security_invoker`);
    if (!/_30d$/.test(name)) assert.match(text, /America\/Mexico_City/, `${name} must group by Mexico City day`);
  }
});

test('new objects are readable and writable only by service_role and never by public roles', () => {
  assert.doesNotMatch(sql, /grant [^;]*\bto\b[^;]*\b(anon|authenticated|public)\b/i);
  for (const name of ['measurement_device_daily', 'measurement_country_daily', 'measurement_conversion_daily']) {
    assert.match(sql, new RegExp(`revoke all on public\\.${name} from public, anon, authenticated`));
    assert.match(sql, new RegExp(`grant select on public\\.${name} to service_role`));
  }
  assert.match(sql, /alter table public\.measurement_rejections enable row level security/);
  assert.match(sql, /revoke all on public\.measurement_rejections from public, anon, authenticated/);
  assert.match(sql, /revoke execute on function public\.measurement_count_rejection\(text, text\) from public, anon, authenticated/);
  assert.match(sql, /grant execute on function public\.measurement_count_rejection\(text, text\) to service_role/);
});

test('the rejection counter pins its search path and never stores payload content', () => {
  const fn = sql.match(/create function public\.measurement_count_rejection[\s\S]+?\$\$;/)?.[0];
  assert.ok(fn);
  assert.match(fn, /set search_path = ''/);
  assert.match(fn, /security invoker/);
  const table = sql.match(/create table public\.measurement_rejections \(([\s\S]+?)\n\);/)?.[1];
  assert.deepEqual([...table.matchAll(/^\s+(\w+) /gm)].map(x => x[1]).filter(x => x !== 'primary'), ['site_id', 'day', 'reason', 'total']);
});

test('new columns are constrained to coarse values', () => {
  assert.match(sql, /add column device text check \(device in \('mobile','tablet','desktop'\)\)/);
  assert.match(sql, /add column country text check \(country ~ '\^\[A-Z\]\{2\}\$'\)/);
  assert.match(sql, /add column is_test boolean not null default false/);
});
