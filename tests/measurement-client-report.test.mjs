import test from 'node:test';
import assert from 'node:assert/strict';
import { anaReportHtml, anaReportText, prepareAnaReport, sendAnaReportPreview, isAnaReportDue } from '../src/server/measurement-client-report.js';
import { reportData, weeklyPeriod } from '../src/server/measurement-report.js';
import { fetchAnaPayments } from '../src/server/measurement-ana-payments.js';

const period = weeklyPeriod(new Date('2026-12-07T15:00:00Z'));
const example = {
  period,
  sites: [{ status: 'con datos', name: 'Dra. Ana Mora', metrics: { visits: 24, contactClicks: 3, formSubmits: 1, bookings: 2, approvedPayments: 1, confirmedAppointments: 1 }, comparison: { visits: 20 }, sources: [{ source: 'google', visits: 12 }, { source: 'directo', visits: 8 }] }],
  quality: [],
};
const payments = { periodStart: period.start, periodEnd: period.end, approvedCount: 3, grossApprovedMxn: 1500, refundedMxn: 500, chargedBackMxn: 0, retainedAfterReversalsMxn: 1000 };

test('Ana report contains only her metrics and defines approved deposits precisely', () => {
  const text = anaReportText(example, payments);
  assert.match(text, /24 visitas|Visitas: 24/);
  assert.match(text, /Anticipos aprobados: 3/);
  assert.match(text, /Importe bruto aprobado: \$1,500\.00/);
  assert.match(text, /Pagos observados por la medición: 1/);
  assert.doesNotMatch(text, /Fernanda|CAMI|PacienteDemo/i);
  assert.match(anaReportHtml(example, payments), /google: <strong>12<\/strong>/);
});

test('manually entered ChatGPT insights are separate and escaped in HTML', () => {
  const insights = { period: 'Últimos 28 días', mentions: 3, websiteClicks: 1, topics: ['ortodoncia <script>'] };
  const html = anaReportHtml(example, payments, insights);
  assert.match(html, /Businesses in ChatGPT/);
  assert.match(html, /ortodoncia &lt;script&gt;/);
  assert.doesNotMatch(html, /ortodoncia <script>/);
  assert.match(anaReportText(example, payments, insights), /Datos transcritos manualmente/);
});

test('Ana email uses the shared report shell and escapes dynamic labels', () => {
  const html = anaReportHtml({ ...example, period: { ...period, label: '<semana>' }, sites: [{ ...example.sites[0], sources: [{ source: '<origen>', visits: 2 }] }], quality: [{ provider: '<proveedor>', detail: '<detalle>' }] }, payments);
  assert.match(html, /Space Grotesk/);
  assert.match(html, /#dbff77/);
  assert.match(html, /<table role="presentation"/);
  for (const value of ['semana', 'origen', 'proveedor', 'detalle']) assert.match(html, new RegExp(`&lt;${value}&gt;`));
  assert.doesNotMatch(html, /<(semana|origen|proveedor|detalle)>/);
  assert.match(html, /Cobros de pacientes en Mercado Pago[\s\S]*Actividad del sitio[\s\S]*Calidad de datos/);
});

test('preview stays unready when Ana has no registered site and labels missing visit data', async () => {
  assert.deepEqual(await prepareAnaReport(new Date('2026-12-07T15:00:00Z'), { load: async () => null }), { ready: false, reason: 'site_inactive_or_missing' });
  const missing = await prepareAnaReport(new Date('2026-12-07T15:00:00Z'), { loadPayments: async () => payments, load: async () => ({ ...example, sites: [{ ...example.sites[0], status: 'sin datos' }] }) });
  assert.equal(missing.ready, true);
  assert.match(missing.text, /sin medición registrada/);
  const prepared = await prepareAnaReport(new Date('2026-12-07T15:00:00Z'), { loadPayments: async () => payments, load: async (_period, slug) => {
    assert.equal(slug, 'dra-ana-mora');
    return example;
  } });
  assert.equal(prepared.ready, true);
  assert.equal(prepared.period, '2026-11-30');
  assert.match(prepared.subject, /Dra\. Ana Mora/);
});

test('signed payment fetch rejects failures instead of sending a report with zero cobros', async () => {
  const result = await fetchAnaPayments(period, { secret: 'shared', now: 1234567890000, fetcher: async (url, options) => {
    assert.equal(url.searchParams.get('start'), period.start);
    assert.equal(url.searchParams.get('end'), period.end);
    assert.match(options.headers['x-orkesta-signature'], /^[a-f0-9]{64}$/);
    return Response.json(payments);
  } });
  assert.deepEqual(result, payments);
  await assert.rejects(fetchAnaPayments(period, { secret: 'shared', fetcher: async () => new Response('', { status: 503 }) }), /503/);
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
    assert.equal(sent.headers['Idempotency-Key'], 'measurement-ana-poc-template-v2-2026-11-30');
    assert.match(JSON.parse(sent.body).subject, /^\[POC\]/);
  } finally {
    if (old.key === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = old.key;
    if (old.from === undefined) delete process.env.ORKESTA_EMAIL_FROM; else process.env.ORKESTA_EMAIL_FROM = old.from;
  }
});

test('POC reuses maintenance schedule without adding a thirteenth function', async () => {
  const { readFile } = await import('node:fs/promises');
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.equal(config.crons.some(cron => cron.path === '/api/measurement-maintenance'), false);
  assert.deepEqual(config.schedules['measurement-maintenance'], { schedule: '0 9 * * *', timezone: 'America/Mexico_City', path: '/api/measurement-maintenance', requestMethod: 'GET' });
  assert.equal(isAnaReportDue(new Date('2026-12-11T20:00:00Z'), '2026-12-11'), true);
  assert.equal(isAnaReportDue(new Date('2026-12-12T20:00:00Z'), '2026-12-11'), false);
  assert.equal(isAnaReportDue(new Date('2026-12-14T15:00:00Z'), '2026-12-11'), true);
});
