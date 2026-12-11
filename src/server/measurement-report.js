import { db } from './commerce.js';

const REPORT_TIME_ZONE = 'America/Mexico_City';
const DAY = 86400000;

function mexicoCityDate(now) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: REPORT_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const value = type => Number(parts.find(part => part.type === type).value);
  return new Date(Date.UTC(value('year'), value('month') - 1, value('day')));
}

function localMidnightUtc(day) {
  const midnight = Date.parse(`${day}T00:00:00Z`);
  const offset = new Intl.DateTimeFormat('en-US', { timeZone: REPORT_TIME_ZONE, timeZoneName: 'shortOffset' }).formatToParts(new Date(midnight)).find(part => part.type === 'timeZoneName').value;
  const [, sign, hours, minutes = '0'] = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(offset);
  const offsetMinutes = (sign === '+' ? 1 : -1) * (Number(hours) * 60 + Number(minutes));
  return new Date(midnight - offsetMinutes * 60000).toISOString();
}

export function weeklyPeriod(now = new Date()) {
  const today = mexicoCityDate(now);
  const end = new Date(today.getTime() - ((today.getUTCDay() + 6) % 7) * DAY);
  const start = new Date(end.getTime() - 7 * DAY);
  const lastDay = new Date(end.getTime() - DAY);
  const format = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const shortFormat = new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  const startLabel = start.getUTCFullYear() === lastDay.getUTCFullYear() ? shortFormat.format(start) : format.format(start);
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
    label: `${startLabel} al ${format.format(lastDay)}`,
    key: start.toISOString().slice(0, 10),
  };
}

const count = value => Number(value) || 0;
const total = (rows, key) => rows.reduce((sum, row) => sum + count(row[key]), 0);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
const number = value => new Intl.NumberFormat('es-MX').format(value);
const percent = (current, previous) => previous > 0 ? Math.round((current - previous) / previous * 100) : null;
const change = value => value === null ? 'Sin base comparable' : `${value > 0 ? '+' : ''}${value} % vs. semana anterior`;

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

export function buildWeeklyReport(period, sites, daily, previousDaily, sources, funnel, connections, rejections = []) {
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
  // Los eventos rechazados por el servidor no dejan otra huella: se avisan para que una pérdida de datos no pase desapercibida.
  const rejected = new Map();
  for (const row of rejections) {
    const site = cards.find(card => card.id === row.site_id);
    if (!site || count(row.total) < 1) continue;
    const entry = rejected.get(site.id) || { site: site.name, invalid: 0, unauthorized: 0 };
    if (row.reason === 'invalid_payload') entry.invalid += count(row.total); else entry.unauthorized += count(row.total);
    rejected.set(site.id, entry);
  }
  for (const entry of rejected.values()) {
    const parts = [entry.invalid ? `${number(entry.invalid)} con datos no válidos` : null, entry.unauthorized ? `${number(entry.unauthorized)} de un sitio u origen no autorizado` : null].filter(Boolean);
    quality.push({ site: entry.site, provider: 'Medición', detail: `El servidor rechazó ${parts.join(' y ')} esta semana. Si el sitio sigue enviando datos, revisa que su versión del colector coincida con la del servidor.` });
  }
  return { period, summary, sites: cards, quality };
}

export function weeklyReportText(report) {
  const { period, summary, sites, quality } = report;
  const lines = [`Medición semanal de sitios · ${period.label}`, '', 'Resumen ejecutivo', `${number(summary.visits)} visitas · ${number(summary.contactClicks)} clics para abrir un canal de contacto`, `${number(summary.formSubmits)} formularios enviados · ${number(summary.camiDrafts)} borradores preparados en CAMI`, `Resultados verificados: ${number(summary.bookings)} reservas, ${number(summary.approvedPayments)} pagos aprobados, ${number(summary.confirmedAppointments)} citas confirmadas.`, '', 'Por sitio'];
  for (const site of sites) {
    lines.push('', `${site.name} — ${site.status}`, `${number(site.metrics.visits)} visitas (${site.comparison ? change(site.comparison.visits) : 'sitio nuevo o sin datos de la semana anterior'}); ${number(site.metrics.contactClicks)} clics para abrir un canal (${site.comparison ? change(site.comparison.contactClicks) : 'sin base comparable'}).`);
    lines.push(site.isCami ? `${number(site.metrics.formSubmits)} borradores preparados (${site.comparison ? change(site.comparison.formSubmits) : 'sin base comparable'}); los clics y borradores no confirman solicitudes recibidas.` : `${number(site.metrics.formSubmits)} formularios enviados (${site.comparison ? change(site.comparison.formSubmits) : 'sin base comparable'}).`);
    lines.push(`Resultados verificados: ${number(site.metrics.bookings)} reservas, ${number(site.metrics.approvedPayments)} pagos aprobados, ${number(site.metrics.confirmedAppointments)} citas confirmadas.`);
    lines.push(`Fuentes principales: ${site.sources.length ? site.sources.map(source => `${source.source} (${number(source.visits)})`).join(', ') : 'sin datos'}.`);
  }
  lines.push('', 'Calidad de datos');
  lines.push(...(quality.length ? quality.map(item => `${item.site} · ${item.provider}: ${item.detail}`) : ['Sin incidencias registradas.']));
  lines.push('', 'Los clics muestran intención de contacto; no confirman mensajes, solicitudes ni citas.');
  return lines.join('\n');
}

export function weeklyReportHtml(report) {
  const { period, summary, sites, quality } = report;
  const displayFont = "'Space Grotesk',Arial,Helvetica,sans-serif";
  const bodyFont = "'DM Sans',Arial,Helvetica,sans-serif";
  const metric = (label, value, background = '#ffffff') => `<td width="50%" valign="top" style="padding:18px 16px;background:${background};border:1px solid #d8d7d1;color:#17181c;"><span style="font:600 12px/1.4 ${bodyFont};color:#414149;">${escapeHtml(label)}</span><br><strong style="display:block;margin-top:7px;font:700 32px/1 ${displayFont};letter-spacing:-1px;">${number(value)}</strong></td>`;
  const verified = [
    ['Reservas', summary.bookings],
    ['Pagos aprobados', summary.approvedPayments],
    ['Citas confirmadas', summary.confirmedAppointments],
  ].map(([label, value]) => `<td width="33%" valign="top" style="padding:12px 8px;border-right:1px solid #b9b1f4;"><strong style="display:block;font:700 25px/1.1 ${displayFont};">${number(value)}</strong><span style="font:600 11px/1.4 ${bodyFont};">${label}</span></td>`).join('');
  const cards = sites.map(site => {
    const comparison = site.comparison ? change(site.comparison.visits) : 'Sin base de la semana anterior';
    const submissionLabel = site.isCami ? 'Borradores preparados' : 'Formularios enviados';
    const submissionComparison = site.comparison ? change(site.comparison.formSubmits) : 'Sin base comparable';
    const contactComparison = site.comparison ? change(site.comparison.contactClicks) : 'Sin base comparable';
    const sources = site.sources.length
      ? site.sources.map(source => `<span style="display:inline-block;margin:0 6px 6px 0;padding:6px 10px;background:#f1f0eb;border-radius:12px;font:12px/1.3 ${bodyFont};">${escapeHtml(source.source)} <strong>${number(source.visits)}</strong></span>`).join('')
      : '<span style="font-size:12px;color:#595960;">Sin datos de fuentes</span>';
    return `<tr><td style="padding:0 24px 14px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid #d8d7d1;background:#ffffff;"><tr><td colspan="2" style="padding:18px 18px 10px;border-top:4px solid ${site.isCami ? '#555cff' : '#17181c'};"><h3 style="margin:0;font:700 20px/1.2 ${displayFont};color:#17181c;">${escapeHtml(site.name)}</h3><p style="margin:5px 0 0;font:12px/1.4 ${bodyFont};color:#595960;">${site.status === 'sin datos' ? 'Sin mediciones esta semana' : escapeHtml(comparison)}</p></td></tr><tr><td width="35%" valign="top" style="padding:8px 18px 16px;"><strong style="display:block;font:700 36px/1 ${displayFont};letter-spacing:-1.5px;color:#17181c;">${number(site.metrics.visits)}</strong><span style="font:12px/1.4 ${bodyFont};color:#595960;">visitas</span></td><td width="65%" valign="top" style="padding:8px 18px 16px;font:13px/1.45 ${bodyFont};color:#17181c;"><strong>${number(site.metrics.contactClicks)}</strong> clics para abrir un canal<br><span style="color:#595960;">${escapeHtml(contactComparison)}</span><br><strong>${number(site.metrics.formSubmits)}</strong> ${submissionLabel.toLowerCase()}<br><span style="color:#595960;">${escapeHtml(submissionComparison)}</span></td></tr><tr><td colspan="2" style="padding:12px 18px;background:${site.isCami ? '#eeedff' : '#f7f6f2'};font:12px/1.5 ${bodyFont};color:#343443;">${site.isCami ? '<strong>CAMI:</strong> borradores y clics no confirman solicitudes recibidas.<br>' : ''}Resultados verificados: ${number(site.metrics.bookings)} reservas, ${number(site.metrics.approvedPayments)} pagos aprobados, ${number(site.metrics.confirmedAppointments)} citas confirmadas.</td></tr><tr><td colspan="2" style="padding:13px 18px 10px;"><span style="display:block;margin-bottom:7px;font:600 11px/1.3 ${bodyFont};color:#595960;">Fuentes principales</span>${sources}</td></tr></table></td></tr>`;
  }).join('');
  const qualityRows = quality.length
    ? quality.map(item => `<p style="margin:0 0 8px;font:13px/1.5 ${bodyFont};">${escapeHtml(item.site)} · <strong>${escapeHtml(item.provider)}</strong>: ${escapeHtml(item.detail)}</p>`).join('')
    : `<p style="margin:0;font:13px/1.5 ${bodyFont};">Sin incidencias registradas.</p>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@font-face{font-family:'Space Grotesk';src:url('https://www.orkestalo.com/media/fonts/space-grotesk-700.ttf')}@font-face{font-family:'DM Sans';src:url('https://www.orkestalo.com/media/fonts/dm-sans-400.ttf')}</style></head><body style="margin:0;background:#f7f6f2;color:#17181c;font-family:${bodyFont};"><span style="display:none!important;visibility:hidden;max-height:0;overflow:hidden;">Visitas, contactos y resultados verificados de ${escapeHtml(period.label)}.</span><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f7f6f2;"><tr><td align="center" style="padding:20px 8px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;"><tr><td style="padding:18px 24px;border-bottom:1px solid #d8d7d1;"><strong style="font:700 19px/1 ${displayFont};letter-spacing:-1px;color:#17181c;">orkéstalo<span style="color:#555cff;">.</span></strong><span style="float:right;font:12px/1.3 ${bodyFont};color:#595960;">Medición semanal</span></td></tr><tr><td style="padding:26px 24px 28px;background:#17181c;color:#ffffff;border-top:5px solid #dbff77;"><h1 style="margin:0 0 8px;font:700 31px/1.08 ${displayFont};letter-spacing:-1px;">${escapeHtml(period.label)}<br>en números.</h1><p style="margin:0;font:13px/1.5 ${bodyFont};color:#e3e2dd;">Una lectura de lo que pasó en los sitios.</p></td></tr><tr><td style="padding:22px 24px 10px;"><h2 style="margin:0 0 13px;font:700 19px/1.2 ${displayFont};">Alcance y contacto</h2><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>${metric('Visitas',summary.visits,'#dbff77')}${metric('Clics de contacto',summary.contactClicks)}</tr><tr>${metric('Formularios enviados',summary.formSubmits)}${metric('Borradores CAMI',summary.camiDrafts)}</tr></table></td></tr><tr><td style="padding:12px 24px 26px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#d9d5ff;color:#17181c;"><tr><td colspan="3" style="padding:16px 16px 2px;font:700 17px/1.2 ${displayFont};">Resultados verificados</td></tr><tr>${verified}</tr></table></td></tr><tr><td style="padding:0 24px 12px;"><h2 style="margin:0;font:700 21px/1.2 ${displayFont};">Sitio por sitio</h2></td></tr>${cards}<tr><td style="padding:8px 24px 24px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f7f6f2;border-left:4px solid #555cff;"><tr><td style="padding:16px 18px;"><h2 style="margin:0 0 10px;font:700 16px/1.2 ${displayFont};">Calidad de datos</h2>${qualityRows}</td></tr></table><p style="margin:18px 0 0;font:11px/1.5 ${bodyFont};color:#595960;">Los clics muestran intención de contacto; no confirman mensajes, solicitudes ni citas.</p></td></tr><tr><td style="padding:15px 24px;background:#17181c;color:#ffffff;font:11px/1.4 ${bodyFont};">Orkéstalo · Medición con contexto</td></tr></table></td></tr></table></body></html>`;
}

async function allRows(table, query) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await db(table, { query: `${query}&limit=1000&offset=${offset}` });
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

export async function reportData(period, siteSlug = null) {
  const previous = new Date(Date.parse(`${period.start}T00:00:00Z`) - 7 * DAY).toISOString().slice(0, 10);
  const siteFilter = siteSlug ? `&slug=eq.${encodeURIComponent(siteSlug)}` : '';
  const sites = await allRows('measurement_sites', `?active=eq.true${siteFilter}&select=id,slug,name,active&order=name.asc`);
  if (!sites.length) return null;
  const scoped = siteSlug ? `&site_id=eq.${encodeURIComponent(sites[0].id)}` : '';
  const [daily, previousDaily, sources, funnel, connections, rejections] = await Promise.all([
    allRows('measurement_event_daily', `?select=site_id,day,visits,contact_clicks,form_submits${scoped}&day=gte.${period.start}&day=lt.${period.end}`),
    allRows('measurement_event_daily', `?select=site_id,day,visits,contact_clicks,form_submits${scoped}&day=gte.${previous}&day=lt.${period.start}`),
    allRows('measurement_source_daily', `?select=site_id,source,visits${scoped}&day=gte.${period.start}&day=lt.${period.end}`),
    allRows('measurement_conversions', `?select=site_id,event,key${scoped}&occurred_at=gte.${localMidnightUtc(period.start)}&occurred_at=lt.${localMidnightUtc(period.end)}`),
    allRows('measurement_connections', `?select=site_id,provider,last_error${scoped}`),
    // Dato opcional de calidad: si la tabla aún no existe, el reporte se envía igual.
    allRows('measurement_rejections', `?select=site_id,reason,total${scoped}&day=gte.${period.start}&day=lt.${period.end}`).catch(() => []),
  ]);
  return buildWeeklyReport(period, sites, daily, previousDaily, sources, funnel, connections, rejections);
}

async function send(period, recipient, idempotencyKey) {
  const report = await reportData(period);
  if (!report) return { sent: false, reason: 'no_active_sites' };
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ from: process.env.ORKESTA_EMAIL_FROM, to: [recipient], subject: `Medición semanal de sitios · ${period.label}`, text: weeklyReportText(report), html: weeklyReportHtml(report) }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Correo ${response.status}`);
  const accepted = await response.json();
  return { sent: true, period: period.key, messageId: accepted.id || null };
}

export async function sendWeeklyReport(now = new Date()) {
  if (mexicoCityDate(now).getUTCDay() !== 1) return { sent: false, reason: 'not_due' };
  if (!process.env.MEASUREMENT_REPORT_EMAIL || !process.env.RESEND_API_KEY || !process.env.ORKESTA_EMAIL_FROM) return { sent: false, reason: 'not_configured' };
  const period = weeklyPeriod(now);
  const result = await send(period, process.env.MEASUREMENT_REPORT_EMAIL, `measurement-weekly-${period.key}`);
  return { sent: result.sent, ...(result.reason ? { reason: result.reason } : {}), ...(result.period ? { period: result.period } : {}) };
}

export async function sendWeeklyReportPreview(now = new Date()) {
  if (!process.env.RESEND_API_KEY || !process.env.ORKESTA_EMAIL_FROM) return { sent: false, reason: 'not_configured' };
  const period = weeklyPeriod(now);
  return send(period, 'info@orkestalo.com', `measurement-weekly-preview-${period.key}`);
}
