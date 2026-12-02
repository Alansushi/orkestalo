import { db } from './commerce.js';

export function monthlyPeriod(now = new Date()) {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 1, 1));
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
    label: new Intl.DateTimeFormat('es-MX', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(start),
    key: start.toISOString().slice(0, 7),
  };
}

const count = value => Number(value) || 0;
const total = (rows, key) => rows.reduce((sum, row) => sum + count(row[key]), 0);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const number = value => new Intl.NumberFormat('es-MX').format(value);
const percent = (current, previous) => previous > 0 ? Math.round((current - previous) / previous * 100) : null;
const previousMonth = period => period.start ? new Intl.DateTimeFormat('es-MX', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.parse(`${period.start}T00:00:00Z`) - 86400000)) : 'mes anterior';
const change = (value, period) => value === null ? 'Sin base comparable' : `${value > 0 ? '+' : ''}${value} % vs. ${previousMonth(period)}`;

function qualityMessage(connection) {
  const error = String(connection.last_error || '');
  if (!error) return null;
  const provider = connection.provider === 'pagespeed' ? 'PageSpeed' : connection.provider === 'crux' ? 'CrUX' : null;
  if (!provider) return null;
  let detail = 'No se pudo actualizar esta medición; se intentará de nuevo.';
  if (error === 'HTTP 429') detail = 'Google alcanzó su límite de consultas; se intentará de nuevo.';
  else if (error === 'Sin datos disponibles' && provider === 'CrUX') detail = 'Tráfico insuficiente para mostrar datos reales de usuarios.';
  else if (error === 'Sin datos disponibles') detail = 'No hubo una medición disponible.';
  else if (error === 'Sin clave API') detail = 'Falta configurar el acceso a esta medición.';
  return { provider, detail };
}

export function buildMonthlyReport(period, sites, daily, previousDaily, sources, funnel, connections) {
  const cards = sites.map(site => {
    const rows = daily.filter(row => row.site_id === site.id);
    const before = previousDaily.filter(row => row.site_id === site.id);
    const isCami = site.slug === 'engranes-cami';
    const conversions = funnel.filter(row => row.site_id === site.id);
    const verified = event => new Set(conversions.filter(row => row.event === event).map(row => row.key)).size;
    const metrics = { visits: total(rows, 'visits'), contactClicks: total(rows, 'contact_clicks'), formSubmits: total(rows, 'form_submits'), bookings: verified('booking_created'), approvedPayments: verified('payment_approved'), confirmedAppointments: verified('appointment_confirmed') };
    const baseline = before.length ? { visits: total(before, 'visits'), contactClicks: total(before, 'contact_clicks'), formSubmits: total(before, 'form_submits') } : null;
    const sourceTotals = new Map();
    for (const row of sources.filter(row => row.site_id === site.id)) {
      const source = String(row.source || 'directo');
      sourceTotals.set(source, (sourceTotals.get(source) || 0) + count(row.visits));
    }
    const topSources = [...sourceTotals].filter(([, visits]) => visits > 0).sort((a,b) => b[1] - a[1]).slice(0,3).map(([source, visits]) => ({ source, visits }));
    return { id: site.id, name: String(site.name), isCami, status: rows.length ? 'con datos' : 'sin datos', metrics, comparison: rows.length && baseline ? { visits: percent(metrics.visits, baseline.visits), contactClicks: percent(metrics.contactClicks, baseline.contactClicks), formSubmits: percent(metrics.formSubmits, baseline.formSubmits) } : null, sources: topSources };
  });
  const summary = { visits: total(cards.map(c => c.metrics), 'visits'), contactClicks: total(cards.map(c => c.metrics), 'contactClicks'), formSubmits: total(cards.filter(c => !c.isCami).map(c => c.metrics), 'formSubmits'), camiDrafts: total(cards.filter(c => c.isCami).map(c => c.metrics), 'formSubmits'), bookings: total(cards.map(c => c.metrics), 'bookings'), approvedPayments: total(cards.map(c => c.metrics), 'approvedPayments'), confirmedAppointments: total(cards.map(c => c.metrics), 'confirmedAppointments') };
  const quality = connections.flatMap(connection => { const message = qualityMessage(connection); const site = cards.find(card => card.id === connection.site_id); return message && site ? [{ site: site.name, ...message }] : []; });
  return { period, summary, sites: cards, quality };
}

export function monthlyReportText(report) {
  const { period, summary, sites, quality } = report;
  const lines = [`Medición de sitios · ${period.label}`, '', 'Resumen ejecutivo', `${number(summary.visits)} visitas · ${number(summary.contactClicks)} clics para abrir un canal de contacto`, `${number(summary.formSubmits)} formularios enviados · ${number(summary.camiDrafts)} borradores preparados en CAMI`, `Resultados verificados: ${number(summary.bookings)} reservas, ${number(summary.approvedPayments)} pagos aprobados, ${number(summary.confirmedAppointments)} citas confirmadas.`, '', 'Por sitio'];
  for (const site of sites) {
    lines.push('', `${site.name} — ${site.status}`, `${number(site.metrics.visits)} visitas (${site.comparison ? change(site.comparison.visits, period) : `sitio nuevo o sin datos de ${previousMonth(period)}`}); ${number(site.metrics.contactClicks)} clics para abrir un canal (${site.comparison ? change(site.comparison.contactClicks, period) : 'sin base comparable'}).`);
    lines.push(site.isCami ? `${number(site.metrics.formSubmits)} borradores preparados (${site.comparison ? change(site.comparison.formSubmits, period) : 'sin base comparable'}); los clics y borradores no confirman solicitudes recibidas.` : `${number(site.metrics.formSubmits)} formularios enviados (${site.comparison ? change(site.comparison.formSubmits, period) : 'sin base comparable'}).`);
    lines.push(`Resultados verificados: ${number(site.metrics.bookings)} reservas, ${number(site.metrics.approvedPayments)} pagos aprobados, ${number(site.metrics.confirmedAppointments)} citas confirmadas.`);
    lines.push(`Fuentes principales: ${site.sources.length ? site.sources.map(source => `${source.source} (${number(source.visits)})`).join(', ') : 'sin datos'}.`);
  }
  lines.push('', 'Calidad de datos');
  lines.push(...(quality.length ? quality.map(item => `${item.site} · ${item.provider}: ${item.detail}`) : ['Sin incidencias registradas.']));
  lines.push('', 'Los clics muestran intención de contacto; no confirman mensajes, solicitudes ni citas.');
  return lines.join('\n');
}

export function monthlyReportHtml(report) {
  const { period, summary, sites, quality } = report;
  const cell = (label, value) => `<td width="50%" style="padding:14px;border:1px solid #d8d7d1;color:#17181c;"><span style="font-size:12px;color:#4d4e55;">${escapeHtml(label)}</span><br><strong style="font-size:23px;">${number(value)}</strong></td>`;
  const metricRow = (a,b) => `<tr>${cell(...a)}${cell(...b)}</tr>`;
  const cards = sites.map(site => `<tr><td style="padding:0 24px 16px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #d8d7d1;border-radius:8px;background:#ffffff;"><tr><td style="padding:20px;color:#17181c;"><h3 style="margin:0 0 8px;font-size:20px;">${escapeHtml(site.name)}</h3><p style="margin:0 0 12px;color:#4d4e55;">${escapeHtml(site.status === 'sin datos' ? `Sin datos en ${period.label}` : `${number(site.metrics.visits)} visitas · ${site.comparison ? change(site.comparison.visits, period) : `sitio nuevo o sin datos de ${previousMonth(period)}`}`)}</p><p style="margin:0 0 8px;">${number(site.metrics.contactClicks)} clics para abrir un canal (${site.comparison ? change(site.comparison.contactClicks, period) : 'sin base comparable'}) · ${number(site.metrics.formSubmits)} ${site.isCami ? 'borradores preparados' : 'formularios enviados'} (${site.comparison ? change(site.comparison.formSubmits, period) : 'sin base comparable'})</p><p style="margin:0 0 8px;color:#4d4e55;">${site.isCami ? 'Los borradores y clics no confirman solicitudes recibidas. ' : ''}Resultados verificados: ${number(site.metrics.bookings)} reservas, ${number(site.metrics.approvedPayments)} pagos aprobados, ${number(site.metrics.confirmedAppointments)} citas confirmadas.</p><p style="margin:0;color:#4d4e55;">Fuentes principales: ${site.sources.length ? site.sources.map(source => `${escapeHtml(source.source)} (${number(source.visits)})`).join(', ') : 'sin datos'}</p></td></tr></table></td></tr>`).join('');
  const qualityRows = quality.length ? quality.map(item => `<li style="margin:0 0 8px;">${escapeHtml(item.site)} · ${escapeHtml(item.provider)}: ${escapeHtml(item.detail)}</li>`).join('') : '<li>Sin incidencias registradas.</li>';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f7f6f2;font-family:Arial,Helvetica,sans-serif;color:#17181c;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f7f6f2;"><tr><td align="center" style="padding:24px 8px;"><table role="presentation" width="600" cellspacing="0" cellpadding="0" style="width:100%;max-width:600px;background:#ffffff;"><tr><td style="padding:28px 24px;background:#17181c;color:#ffffff;border-top:6px solid #dbff77;"><p style="margin:0 0 8px;letter-spacing:2px;font-size:12px;">ORKESTALO / MEDICIÓN</p><h1 style="margin:0;font-size:27px;line-height:1.2;">Reporte de ${escapeHtml(period.label)}</h1></td></tr><tr><td style="padding:24px;"><h2 style="margin:0 0 14px;font-size:20px;">Resumen ejecutivo</h2><table role="presentation" width="100%" cellspacing="0" cellpadding="0">${metricRow(['Visitas',summary.visits],['Clics de contacto',summary.contactClicks])}${metricRow(['Formularios enviados',summary.formSubmits],['Borradores CAMI',summary.camiDrafts])}</table><p style="line-height:1.5;">Resultados verificados: <strong>${number(summary.bookings)} reservas</strong>, <strong>${number(summary.approvedPayments)} pagos aprobados</strong> y <strong>${number(summary.confirmedAppointments)} citas confirmadas</strong>.</p></td></tr><tr><td style="padding:0 24px 12px;"><h2 style="margin:0;font-size:20px;">Por sitio</h2></td></tr>${cards}<tr><td style="padding:8px 24px 20px;"><h2 style="font-size:18px;">Calidad de datos</h2><ul style="padding-left:20px;line-height:1.5;color:#4d4e55;">${qualityRows}</ul><p style="font-size:12px;line-height:1.5;color:#4d4e55;">Los clics muestran intención de contacto; no confirman mensajes, solicitudes ni citas.</p></td></tr></table></td></tr></table></body></html>`;
}

async function allRows(table, query) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await db(table, { query: `${query}&limit=1000&offset=${offset}` });
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

async function reportData(period) {
  const previousStart = new Date(`${period.start}T00:00:00Z`);
  previousStart.setUTCMonth(previousStart.getUTCMonth() - 1);
  const previous = previousStart.toISOString().slice(0,10);
  const sites = await allRows('measurement_sites', '?active=eq.true&select=id,slug,name,active&order=name.asc');
  if (!sites.length) return null;
  const [daily, previousDaily, sources, funnel, connections] = await Promise.all([
    allRows('measurement_event_daily', `?select=site_id,day,visits,contact_clicks,form_submits&day=gte.${period.start}&day=lt.${period.end}`),
    allRows('measurement_event_daily', `?select=site_id,day,visits,contact_clicks,form_submits&day=gte.${previous}&day=lt.${period.start}`),
    allRows('measurement_source_daily', `?select=site_id,source,visits&day=gte.${period.start}&day=lt.${period.end}`),
    allRows('measurement_conversions', `?select=site_id,event,key&occurred_at=gte.${period.start}T00:00:00Z&occurred_at=lt.${period.end}T00:00:00Z`),
    allRows('measurement_connections', '?select=site_id,provider,last_error'),
  ]);
  return buildMonthlyReport(period, sites, daily, previousDaily, sources, funnel, connections);
}

async function send(period, recipient, idempotencyKey) {
  const report = await reportData(period);
  if (!report) return { sent: false, reason: 'no_active_sites' };
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ from: process.env.ORKESTA_EMAIL_FROM, to: [recipient], subject: `Medición de sitios · ${period.label}`, text: monthlyReportText(report), html: monthlyReportHtml(report) }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Correo ${response.status}`);
  const accepted = await response.json();
  return { sent: true, period: period.key, messageId: accepted.id || null };
}

export async function sendMonthlyReport(now = new Date()) {
  if (now.getUTCDate() !== 1) return { sent: false, reason: 'not_due' };
  if (!process.env.MEASUREMENT_REPORT_EMAIL || !process.env.RESEND_API_KEY || !process.env.ORKESTA_EMAIL_FROM) return { sent: false, reason: 'not_configured' };
  const period = monthlyPeriod(now);
  const result = await send(period, process.env.MEASUREMENT_REPORT_EMAIL, `measurement-monthly-${period.key}`);
  return { sent: result.sent, ...(result.reason ? { reason: result.reason } : {}), ...(result.period ? { period: result.period } : {}) };
}

export async function sendMonthlyReportPreview(now = new Date()) {
  if (!process.env.RESEND_API_KEY || !process.env.ORKESTA_EMAIL_FROM) return { sent: false, reason: 'not_configured' };
  const period = monthlyPeriod(now);
  return send(period, 'info@orkestalo.com', `measurement-html-preview-${period.key}`);
}
