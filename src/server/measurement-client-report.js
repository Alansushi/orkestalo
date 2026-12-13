import { reportData, weeklyPeriod } from './measurement-report.js';
import { fetchAnaPayments } from './measurement-ana-payments.js';
import { bodyFont, displayFont, escapeHtml, number, metricCell, emailDocument, emailSection, emailRow } from './measurement-email-template.js';

export const ANA_SITE_SLUG = 'dra-ana-mora';

export function isAnaReportDue(now = new Date(), initialDate = process.env.MEASUREMENT_ANA_POC_INITIAL_DATE) {
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const monday = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', weekday: 'short' }).format(now) === 'Mon';
  return monday || initialDate === local;
}

const money = value => new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' }).format(value);

export function anaReportText(report, payments, insights = null) {
  if (report.sites.length !== 1) throw new Error('El reporte de Ana debe contener un solo sitio');
  const site = report.sites[0];
  const lines = [
    `Dra. Ana Mora · Reporte semanal · ${report.period.label}`,
    '',
    'Cobros de pacientes en Mercado Pago',
    `Anticipos aprobados: ${number(payments.approvedCount)}`,
    `Importe bruto aprobado: ${money(payments.grossApprovedMxn)}`,
    `Reembolsos: ${money(payments.refundedMxn)}; contracargos: ${money(payments.chargedBackMxn)}`,
    `Importe tras reembolsos y contracargos conocidos: ${money(payments.retainedAfterReversalsMxn)}`,
    '',
    'Actividad del sitio registrada por Orkéstalo',
    site.status === 'sin datos' ? 'Visitas: sin medición registrada en el periodo' : `Visitas: ${number(site.metrics.visits)}${site.comparison?.visits != null ? ` (${site.comparison.visits >= 0 ? '+' : ''}${site.comparison.visits} % frente a la semana anterior)` : ''}`,
    `Fuentes principales: ${site.sources.length ? site.sources.map(item => `${item.source} (${number(item.visits)})`).join(', ') : 'sin datos'}`,
    `Clics para abrir un canal de contacto: ${number(site.metrics.contactClicks)}`,
    `Formularios enviados: ${number(site.metrics.formSubmits)}`,
    `Reservas registradas: ${number(site.metrics.bookings)}`,
    `Pagos observados por la medición: ${number(site.metrics.approvedPayments)}`,
    `Citas confirmadas: ${number(site.metrics.confirmedAppointments)}`,
    '',
    'Los importes de Mercado Pago son brutos, anteriores a comisiones e impuestos; no incluyen cobros realizados en consultorio. Reembolsos y contracargos reflejan su estado al generar el reporte.',
    'Los pagos observados por la medición pueden diferir de los cobros reales porque su atribución depende del consentimiento y de la captura de eventos.',
    'Los clics de contacto no confirman mensajes enviados.',
  ];
  if (insights) {
    lines.push('', `Businesses in ChatGPT · ${insights.period}`, `Menciones: ${number(insights.mentions)}`, `Clics al sitio desde ChatGPT: ${number(insights.websiteClicks)}`);
    if (insights.topics?.length) lines.push(`Temas de descubrimiento: ${insights.topics.join(', ')}`);
    lines.push('Datos transcritos manualmente de Business Hub; ventana y definición distintas de las visitas del sitio.');
  }
  if (report.quality.length) lines.push('', 'Calidad de datos', ...report.quality.map(item => `${item.provider}: ${item.detail}`));
  return lines.join('\n');
}

export function anaReportHtml(report, payments, insights = null) {
  if (report.sites.length !== 1) throw new Error('El reporte de Ana debe contener un solo sitio');
  const site = report.sites[0];
  const table = rows => `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows.map(cells => `<tr>${cells}</tr>`).join('')}</table>`;
  const sources = site.sources.length
    ? site.sources.map(item => `<tr><td style="padding:4px 0;font:13px/1.5 ${bodyFont};">${escapeHtml(item.source)}: <strong>${number(item.visits)}</strong> visitas</td></tr>`).join('')
    : `<tr><td style="font:13px/1.5 ${bodyFont};">Sin datos de fuentes</td></tr>`;
  const paymentContent = `${table([metricCell('Anticipos aprobados', payments.approvedCount) + metricCell('Importe bruto aprobado', money(payments.grossApprovedMxn), { formatted: true })])}<p style="font:13px/1.5 ${bodyFont};">Reembolsos: ${money(payments.refundedMxn)} · Contracargos: ${money(payments.chargedBackMxn)}<br>Importe tras reversos conocidos: <strong>${money(payments.retainedAfterReversalsMxn)}</strong></p>`;
  const activityContent = `${site.status === 'sin datos' ? '<p style="font-size:13px;color:#a34b00">Sin medición de visitas registrada en el periodo.</p>' : ''}${table([
    metricCell('Visitas', site.status === 'sin datos' ? 'Sin datos' : site.metrics.visits, { formatted: site.status === 'sin datos' }) + metricCell('Clics de contacto', site.metrics.contactClicks),
    metricCell('Reservas', site.metrics.bookings) + metricCell('Pagos observados', site.metrics.approvedPayments),
  ])}<p style="font:13px/1.5 ${bodyFont};">${site.comparison?.visits != null ? `Visitas: ${site.comparison.visits >= 0 ? '+' : ''}${site.comparison.visits} % frente a la semana anterior.` : 'Sin base comparable de visitas.'}</p><h3 style="font:700 16px/1.2 ${displayFont};">De dónde llegaron</h3><table role="presentation" width="100%" cellspacing="0" cellpadding="0">${sources}</table><p style="font:13px/1.5 ${bodyFont};">${number(site.metrics.formSubmits)} formularios enviados · ${number(site.metrics.confirmedAppointments)} citas confirmadas</p>`;
  const business = insights ? emailSection('Businesses in ChatGPT', `<p style="font:13px/1.5 ${bodyFont};">Periodo: ${escapeHtml(insights.period)}</p><p style="font:13px/1.5 ${bodyFont};">${number(insights.mentions)} menciones · ${number(insights.websiteClicks)} clics al sitio</p>${insights.topics?.length ? `<p style="font:13px/1.5 ${bodyFont};">Temas: ${insights.topics.map(escapeHtml).join(', ')}</p>` : ''}<p style="font:11px/1.5 ${bodyFont};">Datos incorporados manualmente desde Business Hub; no equivalen a visitas ni a referentes del sitio.</p>`, 'padding:18px 24px;background:#eeedff;') : '';
  const quality = report.quality.length ? report.quality.map(item => `<p style="margin:0 0 8px;font:13px/1.5 ${bodyFont};">${escapeHtml(item.provider)}: ${escapeHtml(item.detail)}</p>`).join('') : `<p style="margin:0;font:13px/1.5 ${bodyFont};">Sin incidencias registradas.</p>`;
  return emailDocument({
    preheader: `Cobros y actividad del sitio de la Dra. Ana Mora · ${report.period.label}.`,
    label: 'Reporte de sitio',
    title: 'Dra. Ana Mora',
    subtitle: report.period.label,
    content: emailSection('Cobros de pacientes en Mercado Pago', paymentContent, 'padding:22px 24px 10px;')
      + emailSection('Actividad del sitio', activityContent)
      + business
      + emailSection('Calidad de datos', quality, 'padding:18px 24px;background:#f7f6f2;')
      + emailRow(`<p style="margin:0;font:11px/1.5 ${bodyFont};color:#595960;">Los importes de Mercado Pago son brutos antes de comisiones e impuestos y excluyen cobros en consultorio. Reembolsos y contracargos reflejan el estado al generar el reporte. Los pagos observados por la medición pueden diferir de los cobros reales. Los clics de contacto no confirman mensajes enviados.</p>`, 'padding:18px 24px;'),
    footer: 'Orkéstalo · Medición con contexto',
  });
}

export async function prepareAnaReport(now = new Date(), { load = reportData, loadPayments = fetchAnaPayments, insights = null } = {}) {
  const period = weeklyPeriod(now);
  const report = await load(period, ANA_SITE_SLUG);
  if (!report) return { ready: false, reason: 'site_inactive_or_missing' };
  if (report.sites.length !== 1) return { ready: false, reason: 'invalid_site_scope' };
  const payments = await loadPayments(period);
  return {
    ready: true,
    period: period.key,
    subject: `Dra. Ana Mora · Reporte semanal · ${period.label}`,
    text: anaReportText(report, payments, insights),
    html: anaReportHtml(report, payments, insights),
  };
}

export async function sendAnaReportPreview(now = new Date(), { prepare = prepareAnaReport, fetcher = fetch } = {}) {
  const report = await prepare(now);
  if (!report.ready) return report;
  if (!process.env.RESEND_API_KEY || !process.env.ORKESTA_EMAIL_FROM) return { sent: false, reason: 'mail_not_configured' };
  const response = await fetcher('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `measurement-ana-poc-template-v2-${report.period}` },
    body: JSON.stringify({ from: process.env.ORKESTA_EMAIL_FROM, to: ['info@orkestalo.com'], subject: `[POC] ${report.subject}`, text: report.text, html: report.html }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Correo ${response.status}`);
  const result = await response.json();
  return { sent: true, period: report.period, messageId: result.id || null };
}
