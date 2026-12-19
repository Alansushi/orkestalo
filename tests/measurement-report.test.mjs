import test from 'node:test';
import assert from 'node:assert/strict';
import { weeklyPeriod, buildWeeklyReport, weeklyReportText, weeklyReportHtml, sendWeeklyReport, sendWeeklyReportPreview } from '../src/server/measurement-report.js';

test('executive report compares only comparable sites and separates CAMI drafts from verified results', () => {
  const period = weeklyPeriod(new Date('2026-12-07T15:00:00Z'));
  const sites = [{ id: 'ana', slug: 'dra-ana-mora', name: 'Dra. Ana', active: true }, { id: 'cami', slug: 'engranes-cami', name: 'Engranes CAMI', active: true }, { id: 'new', slug: 'new', name: 'New <Site>', active: true }];
  const daily = [{site_id:'ana',day:'2026-12-03',visits:20,contact_clicks:4,form_submits:2},{site_id:'cami',day:'2026-12-04',visits:10,contact_clicks:3,form_submits:2}];
  const previous = [{site_id:'ana',day:'2026-11-26',visits:10,contact_clicks:2,form_submits:1}];
  const sources = [{site_id:'ana',source:'google',visits:7},{site_id:'ana',source:'google',visits:5},{site_id:'ana',source:'directo',visits:8},{site_id:'cami',source:'directo',visits:10}];
  const funnel = [{site_id:'ana',event:'booking_created',key:'one'},{site_id:'ana',event:'payment_approved',key:'two'},{site_id:'ana',event:'appointment_confirmed',key:'three'}];
  const report = buildWeeklyReport(period,sites,daily,previous,sources,funnel,[]);
  assert.deepEqual(report.summary, {visits:30,contactClicks:7,formSubmits:2,camiDrafts:2,bookings:1,approvedPayments:1,confirmedAppointments:1,agendaClicks:0});
  assert.equal(report.sites[0].comparison.visits, 100);
  assert.equal(report.sites[0].comparison.contactClicks, 100);
  assert.equal(report.sites[0].comparison.formSubmits, 100);
  assert.equal(report.sites[1].comparison, null);
  assert.equal(report.sites[2].status, 'sin datos');
  assert.deepEqual(report.sites[0].sources.map(x=>x.source), ['google','directo']);
  assert.deepEqual(report.sites[0].sources.map(x=>x.visits), [12,8]);
  const text = weeklyReportText(report);
  assert.match(text, /CAMI.*borradores preparados/s);
  assert.doesNotMatch(text, /2 solicitudes recibidas/);
  const html = weeklyReportHtml(report);
  assert.match(html, /New &lt;Site&gt;/);
  assert.doesNotMatch(html, /New <Site>/);
  assert.match(html, /Google/);
  assert.match(html, /100 %/);
  assert.match(html, /0 Agendar · 4 canal/);
  assert.match(html, /Semáforo de la cartera/);
  assert.match(html, /Visitas por semana/);
  assert.match(html, /Acciones para esta semana/);
  assert.match(html, /\+100 % vs\. semana anterior/);
  assert.match(html, /#dbff77/);
  assert.match(html, /#17181c/);
});

test('quality issues use readable descriptions without raw provider errors', () => {
  const report = buildWeeklyReport(weeklyPeriod(new Date('2026-12-07T15:00:00Z')),[{id:'a',slug:'a',name:'A'}],[],[],[],[],[{site_id:'a',provider:'pagespeed',last_error:'HTTP 429'},{site_id:'a',provider:'crux',last_error:'Sin datos disponibles'}]);
  const text = weeklyReportText(report);
  assert.match(text, /calidad de datos/i);
  assert.match(text, /límite de consultas/i);
  assert.match(text, /tráfico insuficiente/i);
  assert.doesNotMatch(text, /HTTP 429|Sin datos disponibles/);
});

test('verified results count conversion events in the report week, including a visit from an earlier week', () => {
  const report = buildWeeklyReport(weeklyPeriod(new Date('2026-12-07T15:00:00Z')),[{id:'a',slug:'a',name:'A'}],[],[],[],[{site_id:'a',event:'booking_created',key:'booking-nov'}],[]);
  assert.equal(report.summary.bookings, 1);
});

test('CAMI card shows verified outcomes separately from prepared drafts', () => {
  const report=buildWeeklyReport(weeklyPeriod(new Date('2026-12-07T15:00:00Z')),[{id:'cami',slug:'engranes-cami',name:'CAMI'}],[{site_id:'cami',visits:3,form_submits:2}],[],[],[{site_id:'cami',event:'booking_created',key:'one'}],[]);
  const html=weeklyReportHtml(report);
  assert.match(html, /Resultados verificados<\/td>/);
  assert.match(html, /Resultados verificados: 1 reservas/);
  assert.match(html,/borradores y clics no confirman solicitudes recibidas/);
});

test('site with no current measurement does not claim a percentage decline', () => {
  const report=buildWeeklyReport(weeklyPeriod(new Date('2026-12-07T15:00:00Z')),[{id:'a',slug:'a',name:'A'}],[],[{site_id:'a',visits:40}],[],[],[]);
  assert.equal(report.sites[0].comparison,null);
  assert.doesNotMatch(weeklyReportHtml(report),/-100 %/);
});

test('report fetches additional source pages instead of silently truncating the week', async () => {
  const oldFetch=global.fetch;
  const old=Object.fromEntries(['MEASUREMENT_REPORT_EMAIL','RESEND_API_KEY','ORKESTA_EMAIL_FROM','SUPABASE_URL','SUPABASE_SECRET_KEY'].map(k=>[k,process.env[k]]));
  Object.assign(process.env,{MEASUREMENT_REPORT_EMAIL:'reports@example.com',RESEND_API_KEY:'test',ORKESTA_EMAIL_FROM:'Orkesta <avisos@orkestalo.com>',SUPABASE_URL:'https://db.example.test',SUPABASE_SECRET_KEY:'test'});
  const queries=[];
  global.fetch=async (url,options) => {
    const u=String(url); queries.push(u);
    if(u.includes('measurement_sites')) return new Response(JSON.stringify([{id:'a',slug:'a',name:'A'}]));
    if(u.includes('measurement_source_daily')) return new Response(JSON.stringify(u.includes('offset=1000') ? [{site_id:'a',source:'segundo',visits:2}] : Array.from({length:1000},()=>({site_id:'a',source:'primero',visits:1}))));
    if(u.includes('api.resend.com')) return new Response(JSON.stringify({id:'preview'}));
    return new Response('[]');
  };
  try {
    await sendWeeklyReportPreview(new Date('2026-12-07T15:00:00Z'));
    assert.ok(queries.some(q=>q.includes('measurement_source_daily') && q.includes('offset=1000')));
  } finally {
    global.fetch=oldFetch;
    for(const [k,v] of Object.entries(old)) if(v===undefined) delete process.env[k]; else process.env[k]=v;
  }
});

test('weekly report covers the previous complete week', () => {
  assert.deepEqual(weeklyPeriod(new Date('2026-12-07T15:00:00Z')), {
    start: '2026-11-30', end: '2026-12-07', label: '30 de noviembre al 6 de diciembre de 2026', key: '2026-11-30',
  });
});

test('weekly period follows Mexico City Mondays across UTC and year boundaries', () => {
  assert.deepEqual(weeklyPeriod(new Date('2027-01-04T15:00:00Z')), {
    start:'2026-12-28',end:'2027-01-04',label:'28 de diciembre de 2026 al 3 de enero de 2027',key:'2026-12-28',
  });
  assert.equal(weeklyPeriod(new Date('2026-12-07T05:59:00Z')).key,'2026-11-23');
});

test('weekly report keeps medical contacts out of the email', () => {
  const report = weeklyReportText(buildWeeklyReport({ label: '30 de noviembre al 6 de diciembre de 2026' },
    [{ id: 'ana', slug: 'dra-ana-mora', name: 'Dra. Ana', active: true }],
    [{ site_id: 'ana', visits: 12, contact_clicks: 3, form_submits: 1 }],
    [], [], [], [{ site_id: 'ana', provider: 'pagespeed', last_error: 'No disponible' }]));
  assert.match(report, /Dra\. Ana.*12 visitas/s);
  assert.match(report, /PageSpeed.*No se pudo actualizar/s);
  assert.doesNotMatch(report, /nombre|correo|teléfono|paciente/i);
});

test('weekly report mails the configured recipient once per period key', async () => {
  const original = { fetch: global.fetch, email: process.env.MEASUREMENT_REPORT_EMAIL, key: process.env.RESEND_API_KEY, from: process.env.ORKESTA_EMAIL_FROM, url: process.env.SUPABASE_URL, secret: process.env.SUPABASE_SECRET_KEY };
  Object.assign(process.env, { MEASUREMENT_REPORT_EMAIL: 'reports@example.com', RESEND_API_KEY: 'mail-secret', ORKESTA_EMAIL_FROM: 'Orkesta <info@example.com>', SUPABASE_URL: 'https://db.example.test', SUPABASE_SECRET_KEY: 'server-secret' });
  const calls = [];
  global.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    if (String(url).includes('measurement_sites')) return new Response(JSON.stringify([{ id: 'ana', slug: 'dra-ana-mora', name: 'Dra. Ana', active: true }]), { status: 200 });
    if (String(url).includes('measurement_event_daily')) return new Response(JSON.stringify([{ site_id: 'ana', visits: 12, contact_clicks: 3, form_submits: 1 }]), { status: 200 });
    if (String(url).includes('api.resend.com')) return new Response(JSON.stringify({id:'email_123'}), { status: 200 });
    return new Response('[]', { status: 200 });
  };
  try {
    assert.deepEqual(await sendWeeklyReport(new Date('2026-12-07T15:00:00Z')), { sent: true, period: '2026-11-30' });
    const mail = calls.find(call => call.url === 'https://api.resend.com/emails');
    assert.deepEqual(JSON.parse(mail.options.body).to, ['reports@example.com']);
    assert.match(JSON.parse(mail.options.body).html, /<table/);
    assert.match(JSON.parse(mail.options.body).text, /Resumen ejecutivo/);
    assert.equal(mail.options.headers['Idempotency-Key'], 'measurement-weekly-2026-11-30');
    assert.match(mail.options.body, /Medición semanal/);
    assert.ok(calls.some(call => call.url.includes('measurement_conversions') && call.url.includes('occurred_at=gte.2026-11-30T06:00:00.000Z') && call.url.includes('occurred_at=lt.2026-12-07T06:00:00.000Z')));
    assert.deepEqual(await sendWeeklyReportPreview(new Date('2026-12-07T15:00:00Z')), { sent: true, period: '2026-11-30', messageId: 'email_123' });
    const preview = calls.filter(call => call.url === 'https://api.resend.com/emails').at(-1);
    assert.deepEqual(JSON.parse(preview.options.body).to, ['info@orkestalo.com']);
    assert.equal(preview.options.headers['Idempotency-Key'], 'measurement-weekly-preview-2026-11-30');
  } finally {
    global.fetch = original.fetch;
    for (const [key, value] of [['MEASUREMENT_REPORT_EMAIL',original.email], ['RESEND_API_KEY',original.key], ['ORKESTA_EMAIL_FROM',original.from], ['SUPABASE_URL',original.url], ['SUPABASE_SECRET_KEY',original.secret]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test('weekly report sends only on Monday in Mexico City', async () => {
  assert.deepEqual(await sendWeeklyReport(new Date('2026-12-07T05:59:00Z')), {sent:false,reason:'not_due'});
  assert.deepEqual(await sendWeeklyReport(new Date('2026-12-08T15:00:00Z')), {sent:false,reason:'not_due'});
});

test('daily maintenance runs at 9 AM Mexico City so the Monday report is on time', async () => {
  const {readFile} = await import('node:fs/promises');
  const config=JSON.parse(await readFile(new URL('../vercel.json',import.meta.url),'utf8'));
  assert.equal(config.schedules['measurement-maintenance']?.schedule,'0 9 * * *');
  assert.equal(config.schedules['measurement-maintenance']?.timezone,'America/Mexico_City');
});

test('rejected events are reported as a data-quality notice per site without exposing any payload', () => {
  const sites = [{ id: 'ana', name: 'Dra. Ana', slug: 'dra-ana-mora' }, { id: 'fer', name: 'Dra. Fer', slug: 'dra-fernanda-suaste' }];
  const rows = [{ site_id: 'ana', day: '2026-11-30', visits: 5, contact_clicks: 1, form_submits: 0 }];
  const rejections = [{ site_id: 'ana', reason: 'invalid_payload', total: 4 }, { site_id: 'ana', reason: 'not_authorized', total: 1 }, { site_id: 'fer', reason: 'invalid_payload', total: 0 }, { site_id: 'otro', reason: 'invalid_payload', total: 9 }];
  const report = buildWeeklyReport({ label: '30 de noviembre al 6 de diciembre de 2026' }, sites, rows, [], [], [], [], rejections);
  assert.deepEqual(report.quality.map(x => [x.site, x.provider]), [['Dra. Ana', 'Medición']]);
  assert.match(report.quality[0].detail, /4 con datos no válidos y 1 de un sitio u origen no autorizado/);
  assert.match(weeklyReportText(report), /Dra\. Ana · Medición: El servidor rechazó/);
  assert.equal(buildWeeklyReport({ label: 'x' }, sites, rows, [], [], [], [], []).quality.length, 0);
  assert.equal(buildWeeklyReport({ label: 'x' }, sites, rows, [], [], [], []).quality.length, 0);
});
