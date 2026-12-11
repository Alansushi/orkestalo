import { claimRate, clientKey, db, json, rateKey, readBody, validEmail, withinRate } from '../src/server/commerce.js';
import { measurementAccessForEmail, measurementAccessFromToken, measurementUserFromToken } from '../src/server/measurement.js';
import { readPending, setPending } from '../src/server/measurement-auth.js';

function configured() {
  return ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'MEASUREMENT_OWNER_EMAIL', 'RESEND_API_KEY', 'ORKESTA_EMAIL_FROM']
    .every(key => Boolean(process.env[key]));
}

async function authRequest(path, token, body) {
  return fetch(`${process.env.SUPABASE_URL}/auth/v1/${path}`, {
    method: 'POST',
    headers: { apikey: process.env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
}

async function handle(req, res) {
  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', [
      'orkesta_measurement_session=; HttpOnly; Secure; SameSite=Strict; Path=/api/measurement-dashboard; Max-Age=0',
      'orkesta_measurement_pending=; HttpOnly; Secure; SameSite=Strict; Path=/api/measurement-session; Max-Age=0',
    ]);
    return json(res, 200, { ok: true });
  }
  if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return json(res, 405, { error: 'Método no permitido' });
  if (!configured()) return json(res, 503, { error: 'Panel no configurado' });
  const { email, code, type, action, factorId } = readBody(req) || {};
  if (action === 'enroll' || req.method === 'PATCH') {
    const token = readPending(req);
    const access = await measurementUserFromToken(token, { requireAal2: false });
    if (!access) return json(res, 401, { error: 'Vuelve a introducir el código del correo' });
    const user = access.user;
    if (req.method === 'PATCH' && !await claimRate('measurement-totp', rateKey(user.id), { windowSeconds: 900, limit: 8 })) return json(res, 429, { error: 'Demasiados intentos. Espera unos minutos antes de volver a probar.' });
    const verified = user.factors?.find(f => f.factor_type === 'totp' && f.status === 'verified');
    if (action === 'enroll' && req.method === 'POST') {
      if (verified) return json(res, 409, { error: 'El autenticador ya está configurado' });
      const enrolled = await authRequest('factors', token, { factor_type: 'totp', friendly_name: 'Panel Orkesta' });
      if (!enrolled.ok) return json(res, 503, { error: 'No se pudo configurar el autenticador' });
      const factor = await enrolled.json();
      return json(res, 200, { factorId: factor.id, qr: factor.totp?.qr_code, secret: factor.totp?.secret });
    }
    if (req.method !== 'PATCH' || !/^\d{6}$/.test(code) || typeof factorId !== 'string' || !/^[0-9a-f-]{36}$/i.test(factorId) || (verified && verified.id !== factorId)) return json(res, 400, { error: 'Código de autenticador inválido' });
    const challenge = await authRequest(`factors/${encodeURIComponent(factorId)}/challenge`, token, {});
    if (!challenge.ok) return json(res, 401, { error: 'No se pudo iniciar la verificación' });
    const { id: challengeId } = await challenge.json();
    const verifiedResponse = await authRequest(`factors/${encodeURIComponent(factorId)}/verify`, token, { challenge_id: challengeId, code });
    if (!verifiedResponse.ok) return json(res, 422, { error: 'Código de autenticador inválido o vencido' });
    const session = await verifiedResponse.json();
    if (!await measurementAccessFromToken(session.access_token)) return json(res, 403, { error: 'Acceso sin segundo factor confirmado' });
    res.setHeader('Set-Cookie', [
      `orkesta_measurement_session=${encodeURIComponent(session.access_token)}; HttpOnly; Secure; SameSite=Strict; Path=/api/measurement-dashboard; Max-Age=${Math.min(session.expires_in || 3600, 3600)}`,
      'orkesta_measurement_pending=; HttpOnly; Secure; SameSite=Strict; Path=/api/measurement-session; Max-Age=0',
    ]);
    return json(res, 200, { ok: true });
  }
  if (!validEmail(email)) return json(res, 400, { error: 'Correo inválido' });
  const submitted = email.trim().toLowerCase();
  if (req.method === 'POST') {
    if (!await withinRate(req, 'measurement-code', { windowSeconds: 600, limit: 10 })) return json(res, 429, { error: 'Demasiadas solicitudes. Inténtalo más tarde.' });
    const emailAccess = await measurementAccessForEmail(email);
    if (!emailAccess) {
      // Same answer as for an invited address so the form cannot be used to list who has access; nothing is sent.
      if (!await claimRate('measurement-code-unknown', rateKey(submitted), { windowSeconds: 60, limit: 1 })) return json(res, 429, { error: 'Espera un minuto antes de pedir otro código' });
      return json(res, 200, { ok: true, type: 'magiclink' });
    }
    const normalizedEmail = emailAccess.email;
    try {
      const allowed = await db('rpc/measurement_claim_code_request', { method: 'POST', body: { p_owner_email: normalizedEmail } });
      if (!allowed) return json(res, 429, { error: 'Espera un minuto antes de pedir otro código' });
      const generated = await fetch(`${process.env.SUPABASE_URL}/auth/v1/admin/generate_link`, {
        method: 'POST',
        headers: { apikey: process.env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${process.env.SUPABASE_SECRET_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'magiclink', email: normalizedEmail }),
        signal: AbortSignal.timeout(8000),
      });
      if (!generated.ok) throw new Error(`Supabase Auth ${generated.status}`);
      const { email_otp, verification_type } = await generated.json();
      if (!/^\d{6,8}$/.test(email_otp) || !['signup', 'magiclink'].includes(verification_type)) throw new Error('Supabase Auth no devolvió un código válido');
      const mailed = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: process.env.ORKESTA_EMAIL_FROM,
          to: [normalizedEmail],
          subject: 'Código de acceso al panel de Orkéstalo',
          text: `Tu código de acceso es ${email_otp}. Úsalo en el panel de medición; no lo compartas.`,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!mailed.ok) throw new Error(`Correo ${mailed.status}`);
      // The real type (signup for never-used invitations) is not revealed: the verify step tries both.
      return json(res, 200, { ok: true, type: 'magiclink' });
    } catch (error) {
      console.error('Fallo de envío de código de medición', error);
      return json(res, 503, { error: 'No se pudo enviar el código' });
    }
  }

  if (typeof code !== 'string' || !/^\d{6,8}$/.test(code) || !['signup', 'magiclink'].includes(type)) return json(res, 400, { error: 'Código inválido' });
  const tooMany = () => json(res, 429, { error: 'Demasiados intentos. Espera unos minutos antes de volver a probar.' });
  // Per email+client so one client cannot lock the owner out; the email-only ceiling still bounds distributed guessing.
  const client = clientKey(req);
  if (client && !await claimRate('measurement-otp-client', rateKey(`${submitted}|${client}`), { windowSeconds: 900, limit: 8 })) return tooMany();
  if (!await claimRate('measurement-otp', rateKey(submitted), { windowSeconds: 900, limit: client ? 40 : 8 })) return tooMany();
  const emailAccess = await measurementAccessForEmail(email);
  if (!emailAccess) return json(res, 401, { error: 'Código inválido o vencido' });
  const normalizedEmail = emailAccess.email;
  try {
    let response;
    for (const attempt of [type, type === 'signup' ? 'magiclink' : 'signup']) {
      response = await fetch(`${process.env.SUPABASE_URL}/auth/v1/verify`, {
        method: 'POST',
        headers: { apikey: process.env.SUPABASE_SECRET_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: attempt, email: normalizedEmail, token: code }),
        signal: AbortSignal.timeout(8000),
      });
      if (response.ok) break;
    }
    if (!response.ok) return json(res, 401, { error: 'Código inválido o vencido' });
    const data = await response.json();
    const access = await measurementUserFromToken(data.access_token, { requireAal2: false });
    if (!access || access.email !== normalizedEmail) return json(res, 403, { error: 'Sin acceso al panel' });
    const user = access.user;
    setPending(res, data.access_token);
    const factor = user.factors?.find(f => f.factor_type === 'totp' && f.status === 'verified');
    return json(res, 200, { ok: true, mfa: factor ? 'verify' : 'enroll', factorId: factor?.id });
  } catch (error) {
    console.error('Fallo de acceso al panel', error);
    return json(res, 503, { error: 'Acceso no disponible' });
  }
}

export default async function handler(req, res) {
  try { return await handle(req, res); }
  catch (error) {
    console.error('Fallo de autorización del panel', error);
    return json(res, 503, { error: 'Acceso no disponible' });
  }
}
