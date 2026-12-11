import { db, folio, json, marketingConsentRecord, normalizeContact, readBody, sendInquiryNotice, withinRate } from '../src/server/commerce.js';

// Safety net only: during a global flood inquiries are saved but their notice is held (never refused).
// The per-client limit below is the real control.
const HELD_ABOVE = 60;

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
  const body = readBody(req);
  // Honeypot: real visitors never see this field. Pretend success so bots learn nothing.
  if (typeof body?.company_website === 'string' && body.company_website.trim()) return json(res, 201, { folio: folio(), emailSent: false });
  const input = normalizeContact(body);
  if (!input) return json(res, 400, { error: 'Revisa los datos del formulario.' });
  if (!(await withinRate(req, 'contact', { windowSeconds: 600, limit: 5 }))) return json(res, 429, { error: 'Has enviado varias consultas seguidas. Intenta de nuevo en unos minutos o escríbenos por WhatsApp.' });
  const reference = folio();
  // If the global rate cannot be measured, proceed normally rather than hold real leads.
  let held = false;
  try {
    const since = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    held = (await db('inquiries', { query: `?created_at=gte.${encodeURIComponent(since)}&select=folio&limit=${HELD_ABOVE + 1}` })).length > HELD_ABOVE;
  } catch (error) {
    console.error('No se pudo medir el ritmo de consultas', error);
  }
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
