export const displayFont = "'Space Grotesk',Arial,Helvetica,sans-serif";
export const bodyFont = "'DM Sans',Arial,Helvetica,sans-serif";

export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
export const number = value => new Intl.NumberFormat('es-MX').format(value);

export function metricCell(label, value, { background = '#ffffff', formatted = false } = {}) {
  return `<td width="50%" valign="top" style="padding:18px 16px;background:${background};border:1px solid #d8d7d1;color:#17181c;"><span style="font:600 12px/1.4 ${bodyFont};color:#414149;">${escapeHtml(label)}</span><br><strong style="display:block;margin-top:7px;font:700 32px/1 ${displayFont};letter-spacing:-1px;">${formatted ? escapeHtml(value) : number(value)}</strong></td>`;
}

export function emailRow(content, style = 'padding:0 24px 20px;') {
  return `<tr><td style="${style}">${content}</td></tr>`;
}

export function emailSection(title, content, style = 'padding:0 24px 20px;') {
  return emailRow(`<h2 style="margin:0 0 13px;font:700 19px/1.2 ${displayFont};">${escapeHtml(title)}</h2>${content}`, style);
}

export function emailDocument({ preheader, label, title, subtitle, content, footer }) {
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>@font-face{font-family:'Space Grotesk';src:url('https://www.orkestalo.com/media/fonts/space-grotesk-700.ttf')}@font-face{font-family:'DM Sans';src:url('https://www.orkestalo.com/media/fonts/dm-sans-400.ttf')}</style></head><body style="margin:0;background:#f7f6f2;color:#17181c;font-family:${bodyFont};"><span style="display:none!important;visibility:hidden;max-height:0;overflow:hidden;">${escapeHtml(preheader)}</span><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f7f6f2;"><tr><td align="center" style="padding:20px 8px;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;"><tr><td style="padding:18px 24px;border-bottom:1px solid #d8d7d1;"><strong style="font:700 19px/1 ${displayFont};letter-spacing:-1px;color:#17181c;">orkéstalo<span style="color:#555cff;">.</span></strong><span style="float:right;font:12px/1.3 ${bodyFont};color:#595960;">${escapeHtml(label)}</span></td></tr><tr><td style="padding:26px 24px 28px;background:#17181c;color:#ffffff;border-top:5px solid #dbff77;"><h1 style="margin:0 0 8px;font:700 31px/1.08 ${displayFont};letter-spacing:-1px;">${escapeHtml(title)}</h1><p style="margin:0;font:13px/1.5 ${bodyFont};color:#e3e2dd;">${escapeHtml(subtitle)}</p></td></tr>${content}<tr><td style="padding:15px 24px;background:#17181c;color:#ffffff;font:11px/1.4 ${bodyFont};">${footer}</td></tr></table></td></tr></table></body></html>`;
}
