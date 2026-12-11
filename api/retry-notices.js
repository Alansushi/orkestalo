import { bearerMatches, db, json, reconcile, sendHeldInquiriesDigest, sendInquiryNotice } from '../src/server/commerce.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Método no permitido' });
  if (!bearerMatches(req.headers.authorization, process.env.CRON_SECRET)) return json(res, 401, { error: 'No autorizado' });
  let sent = 0;
  let failed = 0;
  try {
    const inquiries = await db('inquiries', { query: '?email_sent_at=is.null&notice_held=is.false&select=*&order=created_at.asc&limit=100' });
    for (const inquiry of inquiries) {
      try { if (await sendInquiryNotice(inquiry)) sent++; } catch (error) { failed++; console.error('No se pudo reintentar el aviso de consulta', error); }
    }
    // Held during a flood: one digest instead of one email per inquiry.
    const held = await db('inquiries', { query: '?email_sent_at=is.null&notice_held=is.true&select=folio,name,type,email,phone,created_at&order=created_at.asc&limit=50' });
    if (held.length) {
      try {
        await sendHeldInquiriesDigest(held);
        await db('inquiries', { method: 'PATCH', query: `?folio=in.(${held.map((row) => encodeURIComponent(row.folio)).join(',')})&email_sent_at=is.null`, body: { email_sent_at: new Date().toISOString() }, prefer: 'return=minimal' });
        sent++;
      } catch (error) { failed++; console.error('No se pudo enviar el resumen de consultas retenidas', error); }
    }
    const orders = await db('orders', { query: '?status=eq.approved&email_sent_at=is.null&select=mp_order_id&limit=50' });
    for (const order of orders) {
      try { if ((await reconcile(order.mp_order_id)).noticeFailed) failed++; else sent++; } catch (error) { failed++; console.error('No se pudo reintentar el aviso de pedido', error); }
    }
    return json(res, failed ? 503 : 200, { sent, failed });
  } catch (error) {
    console.error('No se pudieron buscar avisos pendientes', error);
    return json(res, 503, { error: 'No se pudieron procesar avisos pendientes' });
  }
}
