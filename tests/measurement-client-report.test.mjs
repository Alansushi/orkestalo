import test from 'node:test';
import assert from 'node:assert/strict';
import { anaReportHtml, anaReportText, prepareAnaReport, sendAnaReportPreview } from '../src/server/measurement-client-report.js';
import { reportData, weeklyPeriod } from '../src/server/measurement-report.js';

const period = weeklyPeriod(new Date('2026-12-07T15:00:00Z'));
const example = {
  period,
  sites: [{ status: 'con datos', name: 'Dra. Ana Mora', metrics: { visits: 24, contactClicks: 3, formSubmits: 1, bookings: 2, approvedPayments: 1, confirmedAppointments: 1 }, comparison: { visits: 20 }, sources: [{ source: 'google', visits: 12 }, { source: 'directo', visits: 8 }] }],
  quality: [],
};

test('Ana report contains only her metrics and defines approved deposits precisely', () => {
  const text = anaReportText(example);
  assert.match(text, /24 visitas|Visitas: 24/);
  assert.match(text, /Anticipos aprobados y verificados: 1/);
  assert.match(text, /no ingresos netos ni pagos en consultorio/);
  assert.doesNotMatch(text, /Fernanda|CAMI|paciente/i);
  assert.match(anaReportHtml(example), /google: <strong>12<\/strong>/);
});

test('manually entered ChatGPT insights are separate and escaped in HTML', () => {
  const insights = { period: 'Últimos 28 días', mentions: 3, websiteClicks: 1, topics: ['ortodoncia <script>'] };
  const html = anaReportHtml(example, insights);
  assert.match(html, /Businesses in ChatGPT/);
  assert.match(html, /ortodoncia &lt;script&gt;/);
  assert.doesNotMatch(html, /ortodoncia <script>/);
  assert.match(anaReportText(example, insights), /Datos transcritos manualmente/);
});

test('preview stays unready when Ana has no verified site data', async () => {
  assert.deepEqual(await prepareAnaReport(new Date('2026-12-07T15:00:00Z'), { load: async () => null }), { ready: false, reason: 'site_inactive_or_missing' });
  assert.deepEqual(await prepareAnaReport(new Date('2026-12-07T15:00:00Z'), { load: async () => ({ ...example, sites: [{ ...example.sites[0], status: 'sin datos' }] }) }), { ready: false, reason: 'no_visit_data' });
  const prepared = await prepareAnaReport(new Date('2026-12-07T15:00:00Z'), { load: async (_period, slug) => {
    assert.equal(slug, 'dra-ana-mora');
    return example;
  } });
  assert.equal(prepared.ready, true);
  assert.equal(prepared.period, '2026-11-30');
  assert.match(prepared.subject, /Dra\. Ana Mora/);
});

test('Ana data queries are scoped by site ID before aggregation', async () => {
  const original = global.fetch;
  const old = Object.fromEntries(['SUPABASE_URL', 'SUPABASE_SECRET_KEY'].map(key => [key, process.env[key]]));
  Object.assign(process.env, { SUPABASE_URL: 'https://db.example.test', SUPABASE_SECRET_KEY: 'test' });
  const queries = [];
  global.fetch = async url => {
    const value = String(url);
    queries.push(value);
    if (value.includes('measurement_sites')) return Response.json([{ id: 'ana-id', slug: 'dra-ana-mora', name: 'Dra. Ana Mora' }]);
    if (value.includes('measurement_event_daily') && value.includes('day=gte.2026-11-30')) return Response.json([{ site_id: 'ana-id', visits: 7 }]);
    return Response.json([]);
  };
  try {
    const report = await reportData(period, 'dra-ana-mora');
    assert.equal(report.sites.length, 1);
    assert.equal(report.sites[0].metrics.visits, 7);
    assert.ok(queries.find(query => query.includes('measurement_sites')).includes('slug=eq.dra-ana-mora'));
    assert.ok(queries.filter(query => !query.includes('measurement_sites')).every(query => query.includes('site_id=eq.ana-id')));
  } finally {
    global.fetch = original;
    for (const [key, value] of Object.entries(old)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

test('POC mail can only go to Orkestalo and uses a separate idempotency key', async () => {
  const old = { key: process.env.RESEND_API_KEY, from: process.env.ORKESTA_EMAIL_FROM };
  process.env.RESEND_API_KEY = 'test';
  process.env.ORKESTA_EMAIL_FROM = 'Orkesta <avisos@orkestalo.com>';
  let sent;
  try {
    const result = await sendAnaReportPreview(new Date(), {
      prepare: async () => ({ ready: true, period: '2026-11-30', subject: 'Ana', text: 'texto', html: '<p>texto</p>' }),
      fetcher: async (_url, options) => { sent = options; return Response.json({ id: 'mail_test' }); },
    });
    assert.deepEqual(result, { sent: true, period: '2026-11-30', messageId: 'mail_test' });
    assert.deepEqual(JSON.parse(sent.body).to, ['info@orkestalo.com']);
    assert.equal(sent.headers['Idempotency-Key'], 'measurement-ana-poc-2026-11-30');
    assert.match(JSON.parse(sent.body).subject, /^\[POC\]/);
  } finally {
    if (old.key === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = old.key;
    if (old.from === undefined) delete process.env.ORKESTA_EMAIL_FROM; else process.env.ORKESTA_EMAIL_FROM = old.from;
  }
});
