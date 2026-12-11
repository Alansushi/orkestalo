import { db, folio, json, marketingConsentRecord, normalizeContact, readBody, sendInquiryNotice } from '../src/server/commerce.js';

// Soft ceiling: inquiries are saved but held (no email). Hard ceiling: writes are refused.
const HELD_ABOVE = 30;
const REJECT_ABOVE = 300;

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
  const body = readBody(req);
  // Honeypot: real visitors never see this field. Pretend success so bots learn nothing.
  if (typeof body?.company_website === 'string' && body.company_website.trim()) return json(res, 201, { folio: folio(), emailSent: false });
  const input = normalizeContact(body);
  if (!input) return json(res, 400, { error: 'Revisa los datos del formulario.' });
  const reference = folio();
  // If the rate cannot be measured we fail closed for email: save the lead, hold the notice.
  let recentCount = HELD_ABOVE + 1;
  try {
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    recentCount = (await db('inquiries', { query: `?created_at=gte.${encodeURIComponent(since)}&select=id&limit=${REJECT_ABOVE + 1}` })).length;
  } catch (error) {
    console.error('No se pudo medir el ritmo de consultas', error);
  }
  if (recentCount > REJECT_ABOVE) return json(res, 429, { error: 'Hay demasiadas consultas en este momento. Intenta de nuevo en unos minutos.' });
  const held = recentCount > HELD_ABOVE;
  try {
    const { marketingConsent, ...contact } = input;
    const saved = await db('inquiries', { method: 'POST', body: { folio: reference, ...contact, ...marketingConsentRecord(marketingConsent), ...(held ? { notice_held: true } : {}) } });
    if (saved.length !== 1) throw new Error('La consulta no se confirmó');
  } catch (error) {
    console.error('No se pudo guardar la consulta', error);
    return json(res, 503, { error: 'No pudimos guardar tu consulta. Intenta de nuevo.' });
  }
  if (held) return json(res, 201, { folio: reference, emailSent: false });
  let emailSent = false;
  try {
    emailSent = await sendInquiryNotice({ folio: reference, ...input });
  } catch (error) {
    console.error('Consulta guardada; falló el aviso por correo', error);
  }
  return json(res, 201, { folio: reference, emailSent });
}
