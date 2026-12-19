// Gráficas para correo hechas solo con tablas: Gmail, Apple Mail y Outlook no ejecutan JS ni muestran SVG de forma fiable.
import { bodyFont, displayFont, escapeHtml, number } from './measurement-email-template.js';

export const palette = { ink: '#17181c', blue: '#555cff', lime: '#dbff77', lavender: '#d9d5ff', soft: '#eeedff', paper: '#f7f6f2', line: '#d8d7d1', muted: '#595960', pink: '#ff91c9', gray: '#e8e8e5' };

const empty = '<span style="font-size:0;line-height:0;">&nbsp;</span>';

// Barras verticales por semana. La última semana (la del reporte) va en azul; las anteriores en lavanda.
export function weeklyBars(series, { key = 'visits', height = 84, label = 'Visitas por semana' } = {}) {
  const values = series.map(week => Number(week[key]) || 0);
  const max = Math.max(1, ...values);
  const columns = series.map((week, index) => {
    const value = values[index];
    const current = index === series.length - 1;
    const bar = value > 0 ? Math.max(4, Math.round(value / max * height)) : 2;
    return `<td width="${Math.floor(100 / series.length)}%" valign="bottom" align="center" style="padding:0 3px;height:${height + 18}px;"><span style="display:block;margin-bottom:3px;font:600 10px/1 ${bodyFont};color:${current ? palette.ink : palette.muted};">${number(value)}</span><div style="height:${bar}px;background:${current ? palette.blue : value > 0 ? palette.lavender : palette.gray};border-radius:3px 3px 0 0;">${empty}</div></td>`;
  }).join('');
  const labels = series.map((week, index) => `<td align="center" style="padding:5px 2px 0;font:10px/1.2 ${bodyFont};color:${index === series.length - 1 ? palette.ink : palette.muted};border-top:1px solid ${palette.line};">${escapeHtml(week.label)}</td>`).join('');
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" aria-label="${escapeHtml(label)}"><tr>${columns}</tr><tr>${labels}</tr></table>`;
}

// Barras horizontales: fuentes, ubicaciones de clic, dispositivos.
export function horizontalBars(rows, { color = palette.blue, total = null, unit = '' } = {}) {
  if (!rows.length) return `<p style="margin:0;font:12px/1.4 ${bodyFont};color:${palette.muted};">Sin datos esta semana.</p>`;
  const max = Math.max(1, ...rows.map(row => row.value));
  const sum = total ?? rows.reduce((acc, row) => acc + row.value, 0);
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows.map(row => {
    const width = Math.max(2, Math.round(row.value / max * 100));
    const share = sum > 0 ? ` · ${Math.round(row.value / sum * 100)} %` : '';
    return `<tr><td width="30%" style="padding:4px 8px 4px 0;font:12px/1.3 ${bodyFont};color:${palette.ink};">${escapeHtml(row.label)}</td><td width="48%" style="padding:4px 0;"><table role="presentation" width="${width}%" cellspacing="0" cellpadding="0"><tr><td style="height:12px;background:${row.color || color};border-radius:6px;">${empty}</td></tr></table></td><td width="22%" align="right" style="padding:4px 0 4px 8px;font:600 12px/1.3 ${bodyFont};color:${palette.ink};white-space:nowrap;">${number(row.value)}${unit}<span style="font-weight:400;color:${palette.muted};">${share}</span></td></tr>`;
  }).join('')}</table>`;
}

// Embudo: cada etapa muestra su volumen y el porcentaje que pasa desde la etapa anterior.
export function funnel(stages) {
  const top = Math.max(1, stages[0]?.value || 0);
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${stages.map((stage, index) => {
    const width = stage.value > 0 ? Math.max(6, Math.round(stage.value / top * 100)) : 2;
    const previous = index > 0 ? stages[index - 1].value : null;
    const rate = previous ? `${Math.round(stage.value / previous * 100)} % de la etapa anterior` : index === 0 ? 'punto de partida' : 'sin base';
    const fill = [palette.ink, palette.blue, palette.lavender, palette.lime][Math.min(index, 3)];
    return `<tr><td style="padding:4px 0;"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td width="${width}%" style="height:26px;background:${fill};border-radius:4px;">${empty}</td><td style="padding-left:${width > 2 ? 8 : 0}px;font:12px/1.2 ${bodyFont};color:${palette.ink};white-space:nowrap;"><strong style="font:700 15px/1 ${displayFont};">${number(stage.value)}</strong> ${escapeHtml(stage.label)}</td></tr></table><span style="display:block;margin-top:2px;font:10px/1.2 ${bodyFont};color:${palette.muted};">${escapeHtml(rate)}</span></td></tr>`;
  }).join('')}</table>`;
}

const tones = {
  alert: { background: '#ffe3f1', border: palette.pink, tag: 'Atención' },
  watch: { background: palette.paper, border: palette.ink, tag: 'Vigilar' },
  good: { background: '#f3ffd1', border: '#9ccc1f', tag: 'Va bien' },
  info: { background: palette.soft, border: palette.blue, tag: 'Lectura' },
};

export function insightList(insights) {
  if (!insights.length) return '';
  return insights.map(item => {
    const tone = tones[item.tone] || tones.info;
    return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 8px;background:${tone.background};border-left:4px solid ${tone.border};"><tr><td style="padding:11px 14px;"><span style="font:700 10px/1 ${bodyFont};letter-spacing:.6px;text-transform:uppercase;color:${palette.muted};">${tone.tag}</span><strong style="display:block;margin:4px 0 3px;font:700 14px/1.3 ${displayFont};color:${palette.ink};">${escapeHtml(item.title)}</strong><span style="font:13px/1.45 ${bodyFont};color:#343443;">${escapeHtml(item.text)}</span></td></tr></table>`;
  }).join('');
}

export function actionList(actions) {
  if (!actions.length) return `<p style="margin:0;font:13px/1.45 ${bodyFont};color:${palette.muted};">Sin acciones nuevas: mantener lo que funciona y revisar la próxima semana.</p>`;
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${actions.map((action, index) => `<tr><td width="34" valign="top" style="padding:0 10px 12px 0;"><div style="width:28px;height:28px;border-radius:14px;background:${palette.lime};text-align:center;font:700 14px/28px ${displayFont};color:${palette.ink};">${index + 1}</div></td><td valign="top" style="padding:2px 0 12px;"><strong style="display:block;font:700 14px/1.3 ${displayFont};color:${palette.ink};">${escapeHtml(action.title)}</strong><span style="display:block;margin-top:2px;font:13px/1.45 ${bodyFont};color:#343443;">${escapeHtml(action.detail)}</span><span style="display:inline-block;margin-top:5px;padding:2px 8px;border-radius:10px;background:${palette.gray};font:600 10px/1.5 ${bodyFont};color:${palette.muted};">${escapeHtml(action.owner)}</span></td></tr>`).join('')}</table>`;
}
