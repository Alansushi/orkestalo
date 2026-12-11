import { db } from './commerce.js';

const NAMES = new Set(['page_view', 'section_view', 'contact_click', 'agenda_click', 'form_start', 'form_submit', 'site_error']);
const CAMI_NAMES = new Set(['page_view', 'section_view', 'contact_click', 'form_start', 'form_error', 'quote_draft', 'product_interest', 'faq_open']);
const CHANNELS = new Set(['whatsapp', 'phone', 'email', 'form', 'map']);
const DEVICES = new Set(['mobile', 'tablet', 'desktop']);
const LABELS = new Set(['hero', 'nav', 'services', 'about', 'faq', 'booking', 'contact', 'footer', 'form', 'other', 'floating', 'why', 'how', 'testimonials', 'credentials', 'products']);
const INPUT_KEYS = new Set(['site', 'events']);
const EVENT_KEYS = new Set(['id', 'session', 'name', 'path', 'label', 'channel', 'utm_source', 'utm_medium', 'utm_campaign', 'referrer_host', 'attribution_ref', 'page_order', 'device', 'test']);
const ROUTES = new Set(['/','/servicios','/preguntas-frecuentes','/buen-fin-mercado-pago','/aviso-de-privacidad','/politica-de-cookies','/politica-cancelacion','/terminos-de-uso','/gracias','/pago-pendiente','/error-pago']);
const ORKESTA_ROUTES = new Set(['/', '/proyectos/', '/contacto/', '/aviso-de-privacidad/',
  '/proyectos/grafik/', '/proyectos/dra-ana-mora/', '/proyectos/diego-y-giselle/',
  '/proyectos/dra-fernanda-suaste/', '/proyectos/expression-grafica/', '/proyectos/aranza-y-mateo/', '/proyectos/engranes-cami/',
  '/servicios/diseno-desarrollo-web/', '/servicios/experiencias-digitales/', '/servicios/automatizacion-ia/']);
const CAMI_ROUTES = new Set(['/', '/nosotros', '/trabajos', '/cotizar', '/aviso-de-privacidad']);
const CAMI_INTERESTS = new Set(['engranes-rectos', 'engranes-helicoidales', 'engranes-conicos', 'coronas-y-sinfines', 'flechas-y-ejes', 'maquinados-industriales', 'reparacion-de-reductores', 'fabricacion-sobre-plano-o-muestra']);
const CAMI_FIELDS = new Set(['name', 'email', 'phone', 'city', 'type', 'description', 'quantity', 'material', 'neededBy', 'files']);
const CAMI_LABELS = new Set([...LABELS, ...CAMI_INTERESTS, ...CAMI_FIELDS, ...Array.from({ length: 8 }, (_, i) => `faq-${i + 1}`)]);
const SOURCES = new Set(['google','bing','duckduckgo','yahoo','facebook','instagram','meta','tiktok','youtube','linkedin','x','whatsapp','doctoralia','chatgpt','perplexity','gemini','copilot','claude','linktree','email','direct','other']);
const MEDIUMS = new Set(['cpc','paid','organic','social','email','referral','none','other']);
const REFERRERS = new Set(['google','bing','duckduckgo','yahoo','facebook','instagram','tiktok','youtube','linkedin','x','whatsapp','doctoralia','chatgpt','perplexity','gemini','copilot','claude','linktree','other']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE = /^[\p{L}\p{N} _.-]+$/u;

function short(value, max) {
  return typeof value === 'string' && value.length <= max && SAFE.test(value) ? value : null;
}

export function validateMeasurement(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !INPUT_KEYS.has(k))) return null;
  if (typeof input.site !== 'string' || !/^[a-z0-9-]{3,60}$/.test(input.site) || !Array.isArray(input.events) || input.events.length < 1 || input.events.length > 20) return null;
  const events = [];
  for (const item of input.events) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).some(k => !EVENT_KEYS.has(k))) return null;
    const cami = input.site === 'engranes-cami';
    const routes = cami ? CAMI_ROUTES : input.site === 'orkesta' ? ORKESTA_ROUTES : ROUTES;
    if (!UUID.test(item.id) || !UUID.test(item.session) || !(cami ? CAMI_NAMES : NAMES).has(item.name) || !routes.has(item.path)) return null;
    if (item.page_order != null && (item.name !== 'page_view' || !Number.isSafeInteger(item.page_order) || item.page_order < 1 || item.page_order > 1000000)) return null;
    if (item.attribution_ref != null && !UUID.test(item.attribution_ref)) return null;
    if (item.label != null && !(cami ? CAMI_LABELS : LABELS).has(item.label)) return null;
    if (item.channel != null && !CHANNELS.has(item.channel)) return null;
    if (item.device != null && !DEVICES.has(item.device)) return null;
    if (item.test != null && item.test !== true) return null;
    if (item.name === 'contact_click' && !item.channel) return null;
    if (cami && (item.name === 'product_interest' && !CAMI_INTERESTS.has(item.label) ||
      item.name === 'faq_open' && !/^faq-[1-8]$/.test(item.label || '') ||
      item.name === 'form_error' && (!CAMI_FIELDS.has(item.label) || item.path !== '/cotizar') ||
      item.name === 'quote_draft' && (item.path !== '/cotizar' || item.label !== 'form'))) return null;
    const row = { event_id: item.id, session_id: item.session, name: item.name, path: item.path, attribution_ref: item.attribution_ref || null };
    if (item.page_order != null) row.page_order = item.page_order;
    if (item.device != null) row.device = item.device;
    if (item.test === true) row.is_test = true;
    for (const key of ['label', 'channel', 'utm_source', 'utm_medium', 'utm_campaign', 'referrer_host']) {
      if (item[key] != null) {
        const max = key === 'referrer_host' ? 160 : key === 'label' ? 80 : 100;
        const clean = short(item[key], max);
        if (!clean) return null;
        if (key === 'utm_source' && !SOURCES.has(clean)) return null;
        if (key === 'utm_medium' && !MEDIUMS.has(clean)) return null;
        if (key === 'referrer_host' && !REFERRERS.has(clean)) return null;
        if (key === 'utm_campaign' && !/^cmp_[a-f0-9]{16}$/.test(clean)) return null;
        row[key] = clean;
      }
    }
    events.push(row);
  }
  return { site: input.site, events };
}

// Solo el código de país de dos letras que Vercel ya calculó; nunca se guarda la IP ni el user-agent.
export function countryFrom(headers = {}) {
  const value = String(headers['x-vercel-ip-country'] || '').toUpperCase();
  return /^[A-Z]{2}$/.test(value) && value !== 'XX' ? value : null;
}

const REJECTIONS = new Set(['invalid_payload', 'not_authorized']);
// Los eventos rechazados no dejan registro: en el plan Hobby los logs duran 1 hora. Se cuenta por sitio, día y motivo, sin guardar el contenido.
export async function countRejection(slug, reason, { db: database = db } = {}) {
  if (typeof slug !== 'string' || !/^[a-z0-9-]{3,60}$/.test(slug) || !REJECTIONS.has(reason)) return;
  try {
    await database('rpc/measurement_count_rejection', { method: 'POST', body: { p_slug: slug, p_reason: reason }, prefer: 'return=minimal' });
  } catch { /* counting must never change the response */ }
}

export function exactOrigin(origin, allowed) {
  if (typeof origin !== 'string' || !Array.isArray(allowed)) return false;
  try {
    const parsed = new URL(origin);
    return parsed.origin === origin && parsed.protocol === 'https:' && allowed.includes(origin);
  } catch { return false; }
}

export async function siteForCapture(slug, origin, requireActive = true) {
  const sites = await db('measurement_sites', { query: `?slug=eq.${encodeURIComponent(slug)}&select=id,active,allowed_origins&limit=1` });
  const site = sites[0];
  return site && (!requireActive || site.active) && exactOrigin(origin, site.allowed_origins) ? site : null;
}

// True when the JWT was issued after a second factor and belongs to the user the Auth server resolved.
export function tokenIsAal2(token, userId) {
  try {
    const payload = JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString('utf8'));
    return payload.aal === 'aal2' && !!userId && payload.sub === userId;
  } catch { return false; }
}

async function authUserFromToken(token, requireAal2 = true) {
  if (!token || !process.env.MEASUREMENT_OWNER_EMAIL || !process.env.SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) return false;
  const response = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: process.env.SUPABASE_SECRET_KEY, Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) return false;
  const user = await response.json();
  if (!user.email_confirmed_at || typeof user.email !== 'string' || (requireAal2 && !user.id)) return false;
  if (requireAal2 && !tokenIsAal2(token, user.id)) return false;
  return user;
}

export async function ownerUserFromToken(token, requireAal2 = true) {
  const user = await authUserFromToken(token, requireAal2);
  return user && user.email.toLowerCase() === process.env.MEASUREMENT_OWNER_EMAIL.toLowerCase() ? user : false;
}

export async function measurementAccessForEmail(email, { db: database = db } = {}) {
  if (typeof email !== 'string' || email.length > 254) return null;
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return null;
  if (normalized === process.env.MEASUREMENT_OWNER_EMAIL?.toLowerCase()) return { role: 'owner', email: normalized };
  const rows = await database('measurement_viewers', { query: `?email=eq.${encodeURIComponent(normalized)}&select=site_id&limit=1` });
  return rows[0]?.site_id ? { role: 'viewer', siteId: rows[0].site_id, email: normalized } : null;
}

export async function measurementUserFromToken(token, { requireAal2 = true, db: database = db } = {}) {
  const user = await authUserFromToken(token, requireAal2);
  if (!user) return null;
  const access = await measurementAccessForEmail(user.email, { db: database });
  return access ? { ...access, user } : null;
}

export async function measurementAccessFromToken(token, options = {}) {
  const result = await measurementUserFromToken(token, options);
  return result ? { role: result.role, ...(result.siteId ? { siteId: result.siteId } : {}) } : null;
}

export async function ownerFromToken(token) {
  return Boolean(await ownerUserFromToken(token));
}
