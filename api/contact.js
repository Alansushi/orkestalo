import { db, folio, json, marketingConsentRecord, normalizeContact, readBody, sendInquiryNotice } from '../src/server/commerce.js';

const MAX_INQUIRIES_PER_10_MIN = 30;

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
  const body = readBody(req);
  // Honeypot: real visitors never see this field. Pretend success so bots learn nothing.
  if (typeof body?.company_website === 'string' && body.company_website.trim()) return json(res, 201, { folio: folio(), emailSent: false });
  const input = normalizeContact(body);
  if (!input) return json(res, 400, { error: 'Revisa los datos del formulario.' });
  const reference = folio();
  // Flood ceiling: past it we still save the inquiry (never lose a lead) but skip the immediate email.
  let overCeiling = false;
  try {
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const recent = await db('inquiries', { query: `?created_at=gte.${encodeURIComponent(since)}&select=id&limit=${MAX_INQUIRIES_PER_10_MIN + 1}` });
    overCeiling = recent.length > MAX_INQUIRIES_PER_10_MIN;
  } catch (error) {
    console.error('No se pudo medir el ritmo de consultas', error);
  }
  try {
    const { marketingConsent, ...contact } = input;
    const saved = await db('inquiries', { method: 'POST', body: { folio: reference, ...contact, ...marketingConsentRecord(marketingConsent) } });
    if (saved.length !== 1) throw new Error('La consulta no se confirmó');
  } catch (error) {
    console.error('No se pudo guardar la consulta', error);
    return json(res, 503, { error: 'No pudimos guardar tu consulta. Intenta de nuevo.' });
  }
  if (overCeiling) return json(res, 201, { folio: reference, emailSent: false });
  let emailSent = false;
  try {
    emailSent = await sendInquiryNotice({ folio: reference, ...input });
  } catch (error) {
    console.error('Consulta guardada; falló el aviso por correo', error);
  }
  return json(res, 201, { folio: reference, emailSent });
}
