import { db, json, withinRate } from '../src/server/commerce.js';
import { countRejection, countryFrom, siteForCapture, validateMeasurement } from '../src/server/measurement.js';
import { revokeMeasurement } from '../src/server/measurement-revoke.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
  // Generous per-client cap, checked before any validation that writes to the DB.
  if (!(await withinRate(req, 'measurement', { windowSeconds: 60, limit: 120 }))) return json(res, 429, { error: 'Demasiadas solicitudes' });
  // content-length may be absent or malformed (chunked bodies), so the parsed body is measured as well.
  const declared = Number(req.headers['content-length']);
  const actual = typeof req.body === 'string' ? Buffer.byteLength(req.body) : req.body && typeof req.body === 'object' ? Buffer.byteLength(JSON.stringify(req.body)) : 0;
  if (declared > 12000 || actual > 12000) return json(res, 413, { error: 'Lote demasiado grande' });
  let raw = req.body;
  if (typeof raw === 'string' && raw.length <= 12000) {
    try { raw = JSON.parse(raw); } catch { raw = null; }
  }
  if (raw && !Array.isArray(raw) && Object.keys(raw).sort().join(',') === 'reference,site') return revokeMeasurement(raw, req, res);
  const input = validateMeasurement(raw);
  if (!input) {
    await countRejection(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw.site : null, 'invalid_payload');
    return json(res, 400, { error: 'Evento inválido' });
  }
  try {
    const site = await siteForCapture(input.site, req.headers.origin);
    if (!site) {
      await countRejection(input.site, 'not_authorized');
      return json(res, 403, { error: 'Sitio no autorizado' });
    }
    const country = countryFrom(req.headers);
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
    res.setHeader('Vary', 'Origin');
    // Upsert by (site_id,event_id) makes beacon retries count once.
    await db('measurement_events', {
      method: 'POST', query: '?on_conflict=site_id,event_id',
      body: input.events.map(event => ({ ...event, site_id: site.id, ...(country ? { country } : {}) })),
      prefer: 'resolution=ignore-duplicates,return=minimal',
    });
    return json(res, 202, { accepted: input.events.length });
  } catch (error) {
    console.error('Fallo al registrar medición', error);
    return json(res, 503, { error: 'Medición no disponible' });
  }
}
