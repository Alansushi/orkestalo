import { isIP } from 'node:net';

function ipv6Groups(address) {
  let text = address.toLowerCase();
  const tail = text.match(/(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  if (tail) {
    const octets = tail.split('.').map(Number);
    if (octets.some(n => n > 255)) return null;
    text = `${text.slice(0, -tail.length)}${((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const side = part => part ? part.split(':') : [];
  const head = side(halves[0]), rest = side(halves[1] ?? '');
  const fill = 8 - head.length - rest.length;
  if (halves.length === 1 ? fill !== 0 : fill < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? fill : 0).fill('0'), ...rest];
  if (groups.length !== 8 || groups.some(g => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map(g => Number.parseInt(g, 16));
}

function privateIp(address) {
  if (address.includes(':')) {
    const g = ipv6Groups(address);
    if (!g) return true;
    if (g.slice(0, 5).every(n => n === 0) && g[5] === 0xffff) return privateIp(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`);
    return g.slice(0, 6).every(n => n === 0) // ::, ::1 and the deprecated IPv4-compatible ::/96
      || g[0] === 0x64 && g[1] === 0xff9b // NAT64 64:ff9b::/96 and 64:ff9b:1::/48
      || g[0] === 0x2002 // 6to4
      || g[0] === 0x2001 && (g[1] === 0 || g[1] === 0xdb8) // Teredo and documentation
      || g[0] === 0x100 && g[1] === 0 && g[2] === 0 && g[3] === 0 // discard-only
      || (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0 || (g[0] & 0xff00) === 0xff00;
  }
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a,b] = parts;
  return a === 0 || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254 || a === 172 && b >= 16 && b <= 31 || a === 192 && (b === 168 || b === 0) || a === 100 && b >= 64 && b <= 127 || a === 198 && (b === 18 || b === 19) || a === 192 && b === 0;
}

export function siteUrlAllowed(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (url.protocol !== 'https:' || url.port || url.username || url.password || !host.includes('.') || host === 'localhost' || /\.(?:localhost|local|internal|test|invalid)$/.test(host) || isIP(host) && privateIp(host)) return null;
    return url;
  } catch { return null; }
}

export function paidEventReady(event) {
  return Number(event?.price) > 0 && !!siteUrlAllowed(event?.bookingUrl) && ['cal.com','app.cal.com'].includes(new URL(event.bookingUrl).hostname) && event.bookingFields?.some(field => field.slug === 'orkesta_invite' && field.hidden === true && field.type === 'shortText') === true;
}

export function onboardingSteps({ clinic, connected, templates = [] }) {
  const approved = kind => templates.some(t => t.kind === kind && t.approved_at && t.tested_at && t.tested_revision === t.revision);
  const identity = !!clinic.sender_name && !!clinic.reply_to && !!clinic.identity_confirmed_at;
  const content = !!clinic.content_reviewed_at;
  const calendar = !!connected && !!clinic.cal_event_type_id && !!clinic.cal_webhook_ready;
  const privacy = !!clinic.privacy_accepted_at;
  return [
    { id:'identity', done:identity },
    { id:'calendar', done:calendar },
    { id:'content', done:content },
    ...['welcome','followup','invite','survey'].map(kind => ({ id:kind, done:approved(kind) })),
    { id:'privacy', done:privacy },
    { id:'activate', done:identity && content && calendar && privacy && ['welcome','followup','invite','survey'].every(approved) && ['welcome','followup','survey'].every(kind => clinic[`${kind}_enabled`]) },
  ];
}

export function canActivateEmail({ clinic, connected, templates, kind }) {
  const steps = onboardingSteps({ clinic, connected, templates });
  if (!steps.find(step => step.id === 'identity')?.done || !steps.find(step => step.id === 'content')?.done || !steps.find(step => step.id === 'calendar')?.done || !steps.find(step => step.id === 'privacy')?.done || !steps.find(step => step.id === kind)?.done) return false;
  if (kind === 'invite' && (!clinic.cal_paid_event_type_id || !clinic.cal_paid_event_ready || !clinic.cal_paid_webhook_ready)) return false;
  return true;
}

export function isPrivateAddress(address) { return privateIp(address); }
