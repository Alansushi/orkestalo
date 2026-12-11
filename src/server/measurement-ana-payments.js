import { createHmac } from 'node:crypto';

const REPORT_URL = 'https://www.draanamora.com.mx/api/private/report-payments';
const KEYS = ['periodStart', 'periodEnd', 'approvedCount', 'grossApprovedMxn', 'refundedMxn', 'chargedBackMxn', 'retainedAfterReversalsMxn'];

export async function fetchAnaPayments(period, { fetcher = fetch, secret = process.env.MEASUREMENT_ANA_SECRET, now = Date.now() } = {}) {
  if (!secret) throw new Error('Acceso a cobros de Ana no configurado');
  const timestamp = String(now);
  const signature = createHmac('sha256', secret).update(`ana-payments:${period.start}:${period.end}:${timestamp}`).digest('hex');
  const url = new URL(REPORT_URL);
  url.searchParams.set('start', period.start);
  url.searchParams.set('end', period.end);
  const response = await fetcher(url, { headers: { 'x-orkesta-timestamp': timestamp, 'x-orkesta-signature': signature }, cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Cobros de Ana no disponibles: ${response.status}`);
  const data = await response.json();
  if (!data || typeof data !== 'object' || Array.isArray(data) || data.periodStart !== period.start || data.periodEnd !== period.end || Object.keys(data).some(key => !KEYS.includes(key))) throw new Error('Respuesta de cobros inválida');
  for (const key of KEYS.slice(2)) if (!Number.isFinite(data[key]) || data[key] < 0) throw new Error('Respuesta de cobros inválida');
  if (!Number.isInteger(data.approvedCount)) throw new Error('Respuesta de cobros inválida');
  return data;
}
