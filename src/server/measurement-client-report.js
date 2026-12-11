import { reportData, weeklyPeriod } from './measurement-report.js';
import { fetchAnaPayments } from './measurement-ana-payments.js';

export const ANA_SITE_SLUG = 'dra-ana-mora';

export function isAnaReportDue(now = new Date(), initialDate = process.env.MEASUREMENT_ANA_POC_INITIAL_DATE) {
  const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const monday = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Mexico_City', weekday: 'short' }).format(now) === 'Mon';
  return monday || initialDate === local;
}

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const number = value => new Intl.NumberFormat('es-MX').format(value);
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
  const metric = (label, value) => `<td style="padding:14px;border:1px solid #deddd7;width:50%;vertical-align:top"><span style="font-size:12px;color:#57575f">${escapeHtml(label)}</span><br><strong style="font-size:28px">${typeof value === 'number' ? number(value) : escapeHtml(value)}</strong></td>`;
  const sources = site.sources.length ? site.sources.map(item => `<li>${escapeHtml(item.source)}: <strong>${number(item.visits)}</strong> visitas</li>`).join('') : '<li>Sin datos de fuentes</li>';
  const business = insights ? `<section style="padding:20px 24px;background:#f1f0ff"><h2 style="margin:0 0 8px;font-size:18px">Businesses in ChatGPT</h2><p style="margin:0 0 10px">Periodo: ${escapeHtml(insights.period)}</p><p style="margin:0">${number(insights.mentions)} menciones · ${number(insights.websiteClicks)} clics al sitio</p>${insights.topics?.length ? `<p>Temas: ${insights.topics.map(escapeHtml).join(', ')}</p>` : ''}<small>Datos incorporados manualmente desde Business Hub; no equivalen a visitas ni a referentes del sitio.</small></section>` : '';
  const quality = report.quality.length ? `<section style="padding:20px 24px;background:#f7f6f2"><h2 style="font-size:16px">Calidad de datos</h2>${report.quality.map(item => `<p>${escapeHtml(item.provider)}: ${escapeHtml(item.detail)}</p>`).join('')}</section>` : '';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f7f6f2;color:#17181c;font-family:Arial,Helvetica,sans-serif"><div style="max-width:600px;margin:20px auto;background:white"><header style="padding:18px 24px;background:#17181c;color:white"><strong style="font-size:20px">orkéstalo.</strong><span style="float:right;font-size:12px">Reporte de sitio</span></header><section style="padding:26px 24px"><h1 style="font-size:27px;margin:0 0 8px">Dra. Ana Mora</h1><p style="margin:0;color:#57575f">${escapeHtml(report.period.label)}</p></section><section style="padding:0 24px 20px"><h2 style="font-size:18px">Cobros de pacientes en Mercado Pago</h2><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>${metric('Anticipos aprobados', payments.approvedCount)}${metric('Importe bruto aprobado', money(payments.grossApprovedMxn))}</tr></table><p style="font-size:13px">Reembolsos: ${money(payments.refundedMxn)} · Contracargos: ${money(payments.chargedBackMxn)}<br>Importe tras reversos conocidos: <strong>${money(payments.retainedAfterReversalsMxn)}</strong></p><h2 style="font-size:18px">Actividad del sitio</h2>${site.status === 'sin datos' ? '<p style="font-size:13px;color:#a34b00">Sin medición de visitas registrada en el periodo.</p>' : ''}<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>${metric('Visitas', site.status === 'sin datos' ? 'Sin datos' : site.metrics.visits)}${metric('Clics de contacto', site.metrics.contactClicks)}</tr><tr>${metric('Reservas', site.metrics.bookings)}${metric('Pagos observados', site.metrics.approvedPayments)}</tr></table>${site.comparison?.visits != null ? `<p style="font-size:13px">Visitas: ${site.comparison.visits >= 0 ? '+' : ''}${site.comparison.visits} % frente a la semana anterior.</p>` : '<p style="font-size:13px">Sin base comparable de visitas.</p>'}<h2 style="font-size:18px">De dónde llegaron</h2><ul>${sources}</ul><p>${number(site.metrics.formSubmits)} formularios enviados · ${number(site.metrics.confirmedAppointments)} citas confirmadas</p></section>${business}${quality}<footer style="padding:18px 24px;font-size:11px;line-height:1.5;color:#57575f">Los importes de Mercado Pago son brutos antes de comisiones e impuestos y excluyen cobros en consultorio. Reembolsos y contracargos reflejan el estado al generar el reporte. Los pagos observados por la medición pueden diferir de los cobros reales. Los clics de contacto no confirman mensajes enviados.</footer></div></body></html>`;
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
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `measurement-ana-poc-${report.period}` },
    body: JSON.stringify({ from: process.env.ORKESTA_EMAIL_FROM, to: ['info@orkestalo.com'], subject: `[POC] ${report.subject}`, text: report.text, html: report.html }),
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Correo ${response.status}`);
  const result = await response.json();
  return { sent: true, period: report.period, messageId: result.id || null };
}
