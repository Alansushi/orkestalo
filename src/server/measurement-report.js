import { db } from './commerce.js';
import { bodyFont, displayFont, escapeHtml, number, metricCell, emailDocument } from './measurement-email-template.js';
import { analyzeSite, industryFor, sourceLabel, placementLabel, forOwner } from './measurement-insights.js';
import { palette, weeklyBars, horizontalBars, funnel as funnelChart, insightList, actionList } from './measurement-email-charts.js';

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

const localDay = iso => new Intl.DateTimeFormat('en-CA', { timeZone: REPORT_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
const addDays = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const weekLabel = day => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`)).replace('.', '');
export const HISTORY_WEEKS = 8;

// Agrupa filas diarias en las 8 semanas que terminan con la semana del reporte (la última es la actual).
function weeklySeries(period, { history = [], devices = [], conversions = [] }) {
  if (!period.end) return [];
  const first = addDays(period.end, -7 * HISTORY_WEEKS);
  const weeks = Array.from({ length: HISTORY_WEEKS }, (_, index) => {
    const start = addDays(first, index * 7);
    return { start, label: weekLabel(start), visits: 0, contactClicks: 0, formSubmits: 0, agendaClicks: 0, bookings: new Set(), payments: new Set(), appointments: new Set() };
  });
  const bucket = day => { const index = Math.floor((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${first}T00:00:00Z`)) / (7 * DAY)); return weeks[index]; };
  for (const row of history) { const week = row.day && bucket(String(row.day).slice(0, 10)); if (!week) continue; week.visits += count(row.visits); week.contactClicks += count(row.contact_clicks); week.formSubmits += count(row.form_submits); }
  for (const row of devices) { const week = row.day && bucket(String(row.day).slice(0, 10)); if (week) week.agendaClicks += count(row.agenda_clicks); }
  const sets = { booking_created: 'bookings', payment_approved: 'payments', appointment_confirmed: 'appointments' };
  for (const row of conversions) { const week = row.occurred_at && bucket(localDay(row.occurred_at)); if (week && sets[row.event]) week[sets[row.event]].add(row.key); }
  const series = weeks.map(week => ({ ...week, bookings: week.bookings.size, payments: week.payments.size, appointments: week.appointments.size }));
  // Las semanas anteriores al arranque de la medición no son caídas: se omiten, conservando al menos 4.
  const first_ = series.findIndex(week => week.visits || week.contactClicks || week.agendaClicks || week.formSubmits);
  return series.slice(first_ < 0 ? series.length - 4 : Math.min(first_, series.length - 4));
}

function ranked(rows, key, value) {
  const totals = new Map();
  for (const row of rows) totals.set(String(row[key] ?? ''), (totals.get(String(row[key] ?? '')) || 0) + count(row[value]));
  return [...totals].filter(([, total]) => total > 0).sort((a, b) => b[1] - a[1]);
}

export function buildWeeklyReport(period, sites, daily, previousDaily, sources, funnel, connections, rejections = [], extras = {}) {
  const cards = sites.map(site => {
    const rows = daily.filter(row => row.site_id === site.id);
    const before = previousDaily.filter(row => row.site_id === site.id);
    const isCami = site.slug === 'engranes-cami';
    const conversions = funnel.filter(row => row.site_id === site.id);
    const verified = event => new Set(conversions.filter(row => row.event === event).map(row => row.key)).size;
    const own = list => (list || []).filter(row => row.site_id === site.id);
    const devices = own(extras.devices);
    const weekDevices = !period.end ? [] : devices.filter(row => String(row.day).slice(0, 10) >= period.start && String(row.day).slice(0, 10) < period.end);
    const metrics = { visits: total(rows, 'visits'), contactClicks: total(rows, 'contact_clicks'), formSubmits: total(rows, 'form_submits'), agendaClicks: total(weekDevices, 'agenda_clicks'), bookings: verified('booking_created'), approvedPayments: verified('payment_approved'), confirmedAppointments: verified('appointment_confirmed') };
    const baseline = before.length ? { visits: total(before, 'visits'), contactClicks: total(before, 'contact_clicks'), formSubmits: total(before, 'form_submits') } : null;
    const topSources = ranked(sources.filter(row => row.site_id === site.id), 'source', 'visits').slice(0, 3).map(([source, visits]) => ({ source: source || 'directo', visits }));
    const history = extras.history ? own(extras.history) : [...before, ...rows];
    const weeks = weeklySeries(period, { history, devices, conversions: own(extras.conversions) });
    const recent = period.end ? addDays(period.end, -28) : '';
    const sources4 = ranked(own(extras.sources4).filter(row => String(row.day).slice(0, 10) >= recent), 'source', 'visits').map(([source, visits]) => ({ source: source || 'directo', visits }));
    const placements = ranked(own(extras.actions).filter(row => ['agenda_click', 'contact_click'].includes(row.name) && String(row.day).slice(0, 10) >= recent), 'label', 'events').map(([label, clicks]) => ({ label, clicks }));
    const deviceMix = ranked(devices.filter(row => String(row.day).slice(0, 10) >= recent), 'device', 'visits').map(([device, visits]) => ({ device, visits }));
    const activeDays = [...history, ...devices].filter(row => row.day && (!period.end || String(row.day).slice(0, 10) < period.end)).map(row => String(row.day).slice(0, 10)).sort();
    const industry = industryFor(site.slug);
    const analysis = analyzeSite({ slug: site.slug, industry, weeks, sources: sources4.length ? sources4 : topSources, placements, devices: deviceMix, lastActivity: activeDays.at(-1) || null, periodEnd: period.end });
    return { id: site.id, slug: site.slug, name: String(site.name), isCami, industry, industryLabel: analysis.industry.label, status: rows.length ? 'con datos' : 'sin datos', metrics, comparison: rows.length && baseline ? { visits: percent(metrics.visits, baseline.visits), contactClicks: percent(metrics.contactClicks, baseline.contactClicks), formSubmits: percent(metrics.formSubmits, baseline.formSubmits) } : null, sources: topSources, sources4, placements, devices: deviceMix, weeks, totals: analysis.totals, insights: analysis.insights, actions: analysis.actions };
  });
  const summary = { visits: total(cards.map(c => c.metrics), 'visits'), contactClicks: total(cards.map(c => c.metrics), 'contactClicks'), formSubmits: total(cards.filter(c => !c.isCami).map(c => c.metrics), 'formSubmits'), camiDrafts: total(cards.filter(c => c.isCami).map(c => c.metrics), 'formSubmits'), bookings: total(cards.map(c => c.metrics), 'bookings'), approvedPayments: total(cards.map(c => c.metrics), 'approvedPayments'), confirmedAppointments: total(cards.map(c => c.metrics), 'confirmedAppointments'), agendaClicks: total(cards.map(c => c.metrics), 'agendaClicks') };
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
  // Un mismo aviso repetido en todos los sitios se muestra una vez.
  const grouped = new Map();
  for (const item of quality) { const key = `${item.provider}|${item.detail}`; grouped.set(key, [...(grouped.get(key) || []), item]); }
  const collapsed = [...grouped.values()].map(items => items.length > 1 && items.length === cards.length ? { ...items[0], site: 'Todos los sitios' } : items).flat();
  return { period, summary, sites: cards, quality: collapsed };
}

function siteTextLines(site, { owner = false } = {}) {
  const lines = [`${site.name} · ${site.industryLabel} — ${site.status}`, `${number(site.metrics.visits)} visitas (${site.comparison ? change(site.comparison.visits) : 'sitio nuevo o sin datos de la semana anterior'}); ${number(site.metrics.contactClicks)} clics para abrir un canal (${site.comparison ? change(site.comparison.contactClicks) : 'sin base comparable'}); ${number(site.metrics.agendaClicks)} clics en Agendar.`];
  lines.push(site.isCami ? `${number(site.metrics.formSubmits)} borradores preparados (${site.comparison ? change(site.comparison.formSubmits) : 'sin base comparable'}); los clics y borradores no confirman solicitudes recibidas.` : `${number(site.metrics.formSubmits)} formularios enviados (${site.comparison ? change(site.comparison.formSubmits) : 'sin base comparable'}).`);
  lines.push(`Resultados verificados: ${number(site.metrics.bookings)} reservas, ${number(site.metrics.approvedPayments)} pagos aprobados, ${number(site.metrics.confirmedAppointments)} citas confirmadas.`);
  lines.push(`Visitas por semana: ${site.weeks.map(week => `${week.label} ${week.visits}`).join(' · ')}`);
  lines.push(`Fuentes principales: ${site.sources.length ? site.sources.map(source => `${sourceLabel(source.source)} (${number(source.visits)})`).join(', ') : 'sin datos'}.`);
  const insights = owner ? forOwner(site.insights) : site.insights;
  const actions = owner ? forOwner(site.actions) : site.actions;
  if (insights.length) lines.push('Lecturas:', ...insights.map(item => `- ${item.title}. ${item.text}`));
  if (actions.length) lines.push('Acciones:', ...actions.map((item, index) => `${index + 1}. ${item.title} (${item.owner}). ${item.detail}`));
  return lines;
}

export function weeklyReportText(report) {
  const { period, summary, sites, quality } = report;
  const lines = [`Medición semanal de sitios · ${period.label}`, '', 'Resumen ejecutivo', `${number(summary.visits)} visitas · ${number(summary.contactClicks)} clics para abrir un canal · ${number(summary.agendaClicks || 0)} clics en Agendar`, `${number(summary.formSubmits)} formularios enviados · ${number(summary.camiDrafts)} borradores preparados en CAMI`, `Resultados verificados: ${number(summary.bookings)} reservas, ${number(summary.approvedPayments)} pagos aprobados, ${number(summary.confirmedAppointments)} citas confirmadas.`, '', 'Por sitio'];
  for (const site of sites) lines.push('', ...siteTextLines(site));
  lines.push('', 'Calidad de datos');
  lines.push(...(quality.length ? quality.map(item => `${item.site} · ${item.provider}: ${item.detail}`) : ['Sin incidencias registradas.']));
  lines.push('', 'Los clics muestran intención de contacto; no confirman mensajes, solicitudes ni citas.');
  return lines.join('\n');
}

const deltaChip = value => {
  if (value === null || value === undefined) return `<span style="font:11px/1.3 ${bodyFont};color:${palette.muted};">sin base</span>`;
  const color = value > 0 ? '#2f6b00' : value < 0 ? '#a3245f' : palette.muted;
  return `<span style="font:600 11px/1.3 ${bodyFont};color:${color};">${value > 0 ? '▲ +' : value < 0 ? '▼ ' : ''}${value} %</span>`;
};

function kpi(label, value, note, background = '#ffffff') {
  return `<td width="33%" valign="top" style="padding:12px 12px;background:${background};border:1px solid ${palette.line};"><span style="display:block;font:600 11px/1.3 ${bodyFont};color:#414149;">${escapeHtml(label)}</span><strong style="display:block;margin:6px 0 4px;font:700 28px/1 ${displayFont};letter-spacing:-1px;color:${palette.ink};">${number(value)}</strong>${note}</td>`;
}

function funnelStages(site) {
  const visits = site.totals.visits4;
  if (site.industry === 'consultorio') {
    const appointments = site.weeks.slice(-4).reduce((acc, week) => acc + week.appointments, 0);
    return [{ label: 'visitas', value: visits }, { label: 'clics en Agendar o WhatsApp', value: site.totals.intent4 }, { label: 'reservas', value: site.totals.bookings4 }, { label: 'citas confirmadas', value: appointments }];
  }
  const submissions = site.weeks.slice(-4).reduce((acc, week) => acc + week.formSubmits, 0);
  return [{ label: 'visitas', value: visits }, { label: 'clics para contactar', value: site.totals.intent4 }, { label: site.isCami ? 'borradores de cotización' : 'formularios enviados', value: submissions }];
}

const sectionTitle = (title, note = '') => `<h4 style="margin:18px 0 8px;font:700 14px/1.2 ${displayFont};color:${palette.ink};">${escapeHtml(title)}${note ? ` <span style="font:400 11px/1.2 ${bodyFont};color:${palette.muted};">${escapeHtml(note)}</span>` : ''}</h4>`;

// Bloque de un sitio: lo usan el reporte interno (todos los sitios) y el reporte para cada dueño.
export function siteBlockHtml(site, { owner = false } = {}) {
  const insights = owner ? forOwner(site.insights) : site.insights;
  const actions = owner ? forOwner(site.actions) : site.actions;
  const results = site.industry === 'consultorio' ? site.metrics.bookings : site.metrics.formSubmits;
  const resultsLabel = site.industry === 'consultorio' ? 'Reservas verificadas' : site.isCami ? 'Borradores preparados' : 'Formularios enviados';
  const resultsNote = site.industry === 'consultorio' ? `<span style="font:11px/1.3 ${bodyFont};color:${palette.muted};">${number(site.metrics.confirmedAppointments)} citas · ${number(site.metrics.approvedPayments)} pagos</span>` : deltaChip(site.comparison?.formSubmits ?? null);
  const intent = site.metrics.contactClicks + site.metrics.agendaClicks;
  const sourceRows = site.sources4.length ? site.sources4 : site.sources;
  const sources = sourceRows.slice(0, 5).map(item => ({ label: sourceLabel(item.source), value: item.visits }));
  const sourceTotal = sourceRows.reduce((acc, item) => acc + item.visits, 0);
  const placements = site.placements.slice(0, 4).map(item => ({ label: placementLabel(item.label), value: item.clicks }));
  const placementTotal = site.placements.reduce((acc, item) => acc + item.clicks, 0);
  return `<tr><td style="padding:0 24px 18px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border:1px solid ${palette.line};background:#ffffff;"><tr><td style="padding:18px 18px 4px;border-top:4px solid ${site.isCami ? palette.blue : palette.ink};">
${owner ? '' : `<span style="display:inline-block;padding:3px 9px;border-radius:10px;background:${palette.lavender};font:600 10px/1.4 ${bodyFont};color:${palette.ink};">${escapeHtml(site.industryLabel)}</span>
<h3 style="margin:8px 0 2px;font:700 21px/1.2 ${displayFont};color:${palette.ink};">${escapeHtml(site.name)}</h3>`}
<p style="margin:0 0 12px;font:12px/1.4 ${bodyFont};color:${palette.muted};">${site.status === 'sin datos' ? 'Sin mediciones esta semana' : escapeHtml(site.comparison ? change(site.comparison.visits) : 'Sin base de la semana anterior')}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>${kpi('Visitas', site.metrics.visits, deltaChip(site.comparison?.visits ?? null), palette.lime)}${kpi('Clics de intención', intent, `<span style="font:11px/1.3 ${bodyFont};color:${palette.muted};">${number(site.metrics.agendaClicks)} Agendar · ${number(site.metrics.contactClicks)} canal</span>`)}${kpi(resultsLabel, results, resultsNote)}</tr></table>
${sectionTitle('Visitas por semana', `últimas ${site.weeks.length} semanas`)}${weeklyBars(site.weeks)}
${sectionTitle('Del interés al resultado', 'últimas 4 semanas')}${funnelChart(funnelStages(site))}
${sectionTitle('De dónde llegan', 'últimas 4 semanas')}${horizontalBars(sources, { total: sourceTotal })}
${placements.length ? sectionTitle('Dónde hacen clic', 'últimas 4 semanas') + horizontalBars(placements, { color: palette.ink, total: placementTotal }) : ''}
${insights.length ? sectionTitle('Lo que dicen los datos') + insightList(insights) : ''}
</td></tr><tr><td style="padding:14px 18px 6px;background:${palette.paper};"><h4 style="margin:0 0 10px;font:700 14px/1.2 ${displayFont};color:${palette.ink};">Acciones para esta semana</h4>${actionList(actions)}</td></tr>
${site.isCami ? `<tr><td style="padding:10px 18px;background:${palette.soft};font:12px/1.5 ${bodyFont};color:#343443;"><strong>CAMI:</strong> borradores y clics no confirman solicitudes recibidas.</td></tr>` : ''}
<tr><td style="padding:10px 18px 14px;font:12px/1.5 ${bodyFont};color:#343443;">Resultados verificados: ${number(site.metrics.bookings)} reservas, ${number(site.metrics.approvedPayments)} pagos aprobados, ${number(site.metrics.confirmedAppointments)} citas confirmadas.</td></tr></table></td></tr>`;
}

function overviewTable(sites) {
  const order = { alert: 0, watch: 1, good: 2, info: 3 };
  const signal = site => { const top = [...site.insights].sort((a, b) => order[a.tone] - order[b.tone])[0]; return top ? { alert: ['#ffe3f1', 'Atención'], watch: [palette.paper, 'Vigilar'], good: ['#f3ffd1', 'Va bien'], info: [palette.soft, 'Estable'] }[top.tone] : [palette.soft, 'Estable']; };
  const rows = sites.map(site => { const [background, text] = signal(site); return `<tr><td style="padding:9px 6px 9px 0;border-bottom:1px solid ${palette.line};font:600 13px/1.3 ${bodyFont};color:${palette.ink};">${escapeHtml(site.name)}<br><span style="font:400 11px/1.3 ${bodyFont};color:${palette.muted};">${escapeHtml(site.industryLabel)}</span></td><td align="right" style="padding:9px 6px;border-bottom:1px solid ${palette.line};font:700 15px/1 ${displayFont};">${number(site.metrics.visits)}<br>${deltaChip(site.comparison?.visits ?? null)}</td><td align="right" style="padding:9px 6px;border-bottom:1px solid ${palette.line};font:700 15px/1 ${displayFont};">${number(site.metrics.contactClicks + site.metrics.agendaClicks)}</td><td align="right" style="padding:9px 0 9px 6px;border-bottom:1px solid ${palette.line};"><span style="display:inline-block;padding:3px 8px;border-radius:10px;background:${background};font:600 11px/1.3 ${bodyFont};color:${palette.ink};">${text}</span></td></tr>`; }).join('');
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="padding:0 0 6px;font:600 11px/1.3 ${bodyFont};color:${palette.muted};">Sitio</td><td align="right" style="padding:0 6px 6px;font:600 11px/1.3 ${bodyFont};color:${palette.muted};">Visitas</td><td align="right" style="padding:0 6px 6px;font:600 11px/1.3 ${bodyFont};color:${palette.muted};">Intención</td><td align="right" style="padding:0 0 6px;font:600 11px/1.3 ${bodyFont};color:${palette.muted};">Señal</td></tr>${rows}</table>`;
}

export function weeklyReportHtml(report) {
  const { period, summary, sites, quality } = report;
  const verified = [
    ['Reservas', summary.bookings],
    ['Pagos aprobados', summary.approvedPayments],
    ['Citas confirmadas', summary.confirmedAppointments],
  ].map(([label, value]) => `<td width="33%" valign="top" style="padding:12px 8px;border-right:1px solid #b9b1f4;"><strong style="display:block;font:700 25px/1.1 ${displayFont};">${number(value)}</strong><span style="font:600 11px/1.4 ${bodyFont};">${label}</span></td>`).join('');
  const qualityRows = quality.length
    ? quality.map(item => `<p style="margin:0 0 8px;font:13px/1.5 ${bodyFont};">${escapeHtml(item.site)} · <strong>${escapeHtml(item.provider)}</strong>: ${escapeHtml(item.detail)}</p>`).join('')
    : `<p style="margin:0;font:13px/1.5 ${bodyFont};">Sin incidencias registradas.</p>`;
  return emailDocument({
    preheader: `Visitas, intención, resultados y acciones por sitio de ${period.label}.`,
    label: 'Medición semanal',
    title: `${period.label} en números.`,
    subtitle: 'Qué pasó en cada sitio, qué significa y qué hacer esta semana.',
    content: `<tr><td style="padding:22px 24px 10px;"><h2 style="margin:0 0 13px;font:700 19px/1.2 ${displayFont};">Alcance y contacto</h2><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>${metricCell('Visitas',summary.visits,{ background: '#dbff77' })}${metricCell('Clics de contacto',summary.contactClicks)}</tr><tr>${metricCell('Clics en Agendar',summary.agendaClicks || 0)}${metricCell('Formularios y borradores',summary.formSubmits + summary.camiDrafts)}</tr></table></td></tr><tr><td style="padding:12px 24px 18px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#d9d5ff;color:#17181c;"><tr><td colspan="3" style="padding:16px 16px 2px;font:700 17px/1.2 ${displayFont};">Resultados verificados</td></tr><tr>${verified}</tr></table></td></tr><tr><td style="padding:6px 24px 22px;"><h2 style="margin:0 0 10px;font:700 19px/1.2 ${displayFont};">Semáforo de la cartera</h2>${overviewTable(sites)}</td></tr><tr><td style="padding:0 24px 12px;"><h2 style="margin:0;font:700 21px/1.2 ${displayFont};">Sitio por sitio</h2></td></tr>${sites.map(site => siteBlockHtml(site)).join('')}<tr><td style="padding:8px 24px 24px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f7f6f2;border-left:4px solid #555cff;"><tr><td style="padding:16px 18px;"><h2 style="margin:0 0 10px;font:700 16px/1.2 ${displayFont};">Calidad de datos</h2>${qualityRows}</td></tr></table><p style="margin:18px 0 0;font:11px/1.5 ${bodyFont};color:#595960;">Los clics muestran intención de contacto; no confirman mensajes, solicitudes ni citas. Solo se mide a quien acepta cookies analíticas, así que las cifras son un piso, no el total.</p></td></tr>`,
    footer: 'Orkéstalo · Medición con contexto',
  });
}

// Reporte para el dueño de un sitio: su bloque sin notas internas de operación ni otros sitios.
export function siteReport(report, slug) {
  const site = report.sites.find(item => item.slug === slug);
  if (!site) return null;
  const subject = `${site.name} · Reporte semanal · ${report.period.label}`;
  const html = emailDocument({
    preheader: `Visitas, intención y acciones recomendadas para ${site.name} · ${report.period.label}.`,
    label: 'Reporte de sitio',
    title: site.name,
    subtitle: `${report.period.label} · ${site.industryLabel}`,
    content: `<tr><td style="padding:22px 24px 12px;font:14px/1.55 ${bodyFont};color:${palette.ink};">Este es el resumen de tu sitio de la semana: cuántas personas llegaron, cuántas intentaron contactarte y qué te recomendamos hacer. Las gráficas comparan con las semanas anteriores.</td></tr>${siteBlockHtml(site, { owner: true })}<tr><td style="padding:4px 24px 22px;font:11px/1.5 ${bodyFont};color:${palette.muted};">Solo se mide a quien acepta cookies analíticas, así que las cifras son un piso, no el total. Los clics muestran intención de contacto; no confirman mensajes ni citas. No incluimos nombres ni datos de pacientes o clientes.</td></tr>`,
    footer: 'Orkéstalo · Medición con contexto · ¿Dudas? Responde este correo.',
  });
  return { subject, text: [subject, '', ...siteTextLines(site, { owner: true }), '', 'Solo se mide a quien acepta cookies analíticas; las cifras son un piso, no el total.'].join('\n'), html };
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
  const historyStart = addDays(period.end, -7 * HISTORY_WEEKS);
  const recent = addDays(period.end, -28);
  const siteFilter = siteSlug ? `&slug=eq.${encodeURIComponent(siteSlug)}` : '';
  const sites = await allRows('measurement_sites', `?active=eq.true${siteFilter}&select=id,slug,name,active&order=name.asc`);
  if (!sites.length) return null;
  const scoped = siteSlug ? `&site_id=eq.${encodeURIComponent(sites[0].id)}` : '';
  // Historial y desgloses son complementarios: si alguno falla, el reporte sale igual con lo esencial.
  const optional = promise => promise.catch(() => []);
  const [daily, previousDaily, sources, funnel, connections, rejections, history, devices, conversions, sources4, actions] = await Promise.all([
    allRows('measurement_event_daily', `?select=site_id,day,visits,contact_clicks,form_submits${scoped}&day=gte.${period.start}&day=lt.${period.end}`),
    allRows('measurement_event_daily', `?select=site_id,day,visits,contact_clicks,form_submits${scoped}&day=gte.${previous}&day=lt.${period.start}`),
    allRows('measurement_source_daily', `?select=site_id,source,visits${scoped}&day=gte.${period.start}&day=lt.${period.end}`),
    allRows('measurement_conversions', `?select=site_id,event,key${scoped}&occurred_at=gte.${localMidnightUtc(period.start)}&occurred_at=lt.${localMidnightUtc(period.end)}`),
    allRows('measurement_connections', `?select=site_id,provider,last_error${scoped}`),
    // Dato opcional de calidad: si la tabla aún no existe, el reporte se envía igual.
    optional(allRows('measurement_rejections', `?select=site_id,reason,total${scoped}&day=gte.${period.start}&day=lt.${period.end}`)),
    optional(allRows('measurement_event_daily', `?select=site_id,day,visits,contact_clicks,form_submits${scoped}&day=gte.${historyStart}&day=lt.${period.end}`)),
    optional(allRows('measurement_device_daily', `?select=site_id,day,device,visits,agenda_clicks${scoped}&day=gte.${historyStart}&day=lt.${period.end}`)),
    optional(allRows('measurement_conversions', `?select=site_id,event,key,occurred_at${scoped}&occurred_at=gte.${localMidnightUtc(historyStart)}&occurred_at=lt.${localMidnightUtc(period.end)}`)),
    optional(allRows('measurement_source_daily', `?select=site_id,day,source,visits${scoped}&day=gte.${recent}&day=lt.${period.end}`)),
    optional(allRows('measurement_action_daily', `?select=site_id,day,name,label,events${scoped}&name=in.(agenda_click,contact_click)&day=gte.${recent}&day=lt.${period.end}`)),
  ]);
  return buildWeeklyReport(period, sites, daily, previousDaily, sources, funnel, connections, rejections, { history, devices, conversions, sources4, actions });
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
