// Lecturas y acciones del reporte semanal. Son reglas explícitas y revisables, no un modelo:
// cada una dice qué dato la dispara, para que el dueño del sitio pueda comprobarla.

export const INDUSTRIES = {
  consultorio: { label: 'Consultorio médico', goal: 'citas agendadas', intent: 'pacientes que tocan Agendar o WhatsApp' },
  industrial: { label: 'Industria · venta B2B', goal: 'cotizaciones', intent: 'clientes que piden cotización o escriben' },
  estudio: { label: 'Estudio digital', goal: 'conversaciones de proyecto', intent: 'personas que escriben para un proyecto' },
  general: { label: 'Sitio web', goal: 'contactos', intent: 'personas que intentan contactar' },
};

const SITE_INDUSTRY = { 'dra-ana-mora': 'consultorio', 'dra-fernanda-suaste': 'consultorio', 'engranes-cami': 'industrial', orkesta: 'estudio' };

export const industryFor = slug => SITE_INDUSTRY[slug] || 'general';

const SOURCE_LABELS = { directo: 'Directo', instagram: 'Instagram', google: 'Google', facebook: 'Facebook', other: 'Otros sitios', chatgpt: 'ChatGPT', whatsapp: 'WhatsApp', linkedin: 'LinkedIn', youtube: 'YouTube', tiktok: 'TikTok', gemini: 'Gemini', perplexity: 'Perplexity', bing: 'Bing' };
export const sourceLabel = source => SOURCE_LABELS[String(source).toLowerCase()] || String(source);

const PLACEMENT_LABELS = { hero: 'Primera pantalla', booking: 'Sección de agenda', floating: 'Botón flotante', footer: 'Pie de página', nav: 'Menú', services: 'Servicios', form: 'Formulario', other: 'Otro lugar', '': 'Sin ubicación' };
export const placementLabel = label => PLACEMENT_LABELS[label] || label;

const sum = (rows, key) => rows.reduce((acc, row) => acc + (Number(row[key]) || 0), 0);
const pct = (part, whole) => whole > 0 ? Math.round(part / whole * 100) : 0;
const DAY = 86400000;

function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
}

const shortDate = day => new Intl.DateTimeFormat('es-MX', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));

// site: { slug, industry, weeks[8], sources[], placements[], devices[], lastActivity, periodEnd }
export function analyzeSite(site) {
  const industry = INDUSTRIES[site.industry] || INDUSTRIES.general;
  const weeks = site.weeks;
  const last4 = weeks.slice(-4);
  const prev4 = weeks.slice(-8, -4);
  const visits4 = sum(last4, 'visits');
  const visitsPrev4 = sum(prev4, 'visits');
  const agenda4 = sum(last4, 'agendaClicks');
  const contact4 = sum(last4, 'contactClicks');
  const intent4 = agenda4 + contact4;
  const bookings4 = sum(last4, 'bookings');
  const insights = [];
  const actions = [];
  const isClinic = site.industry === 'consultorio';

  // 1. Sin señales: antes que cualquier lectura, saber si la medición sigue viva.
  const silentDays = site.lastActivity && site.periodEnd ? daysBetween(site.lastActivity, site.periodEnd) : null;
  if (weeks.length && (silentDays === null || silentDays >= 7)) {
    insights.push({ tone: 'alert', audience: 'internal', title: 'La medición no recibe datos', text: site.lastActivity ? `El último evento llegó el ${shortDate(site.lastActivity)}. Puede ser falta de tráfico o que el colector o el aviso de cookies dejaron de cargar.` : 'No hay eventos en las últimas 8 semanas.' });
    actions.push({ owner: 'Orkéstalo', audience: 'internal', title: 'Verificar el colector en producción', detail: 'Abrir el sitio con ?orkesta_test=1, aceptar cookies y confirmar que el evento de prueba llega a Supabase. Si llega, el problema es tráfico, no medición.' });
  }

  // 2. Tendencia de 4 semanas contra las 4 anteriores; una semana sola engaña con este volumen.
  if (visitsPrev4 >= 10) {
    const change = Math.round((visits4 - visitsPrev4) / visitsPrev4 * 100);
    if (change <= -25) insights.push({ tone: 'watch', title: `Visitas a la baja: ${change} % en 4 semanas`, text: `${visits4} visitas en las últimas 4 semanas contra ${visitsPrev4} en las 4 anteriores.` });
    else if (change >= 25) insights.push({ tone: 'good', title: `Visitas al alza: +${change} % en 4 semanas`, text: `${visits4} visitas en las últimas 4 semanas contra ${visitsPrev4} en las 4 anteriores.` });
  }
  if (visits4 > 0 && visits4 < 30) insights.push({ tone: 'info', title: 'Volumen bajo: leer tendencia, no porcentajes', text: `Con ${visits4} visitas en 4 semanas, una sola persona mueve los porcentajes. Las conclusiones se apoyan en el acumulado.` });

  // 3. Intención: qué parte de las visitas intenta contactar.
  if (visits4 >= 10) {
    const rate = pct(intent4, visits4);
    if (rate >= 15) insights.push({ tone: 'good', title: `${rate} % de las visitas muestra intención`, text: `${intent4} clics en ${isClinic ? 'Agendar o WhatsApp' : 'canales de contacto'} sobre ${visits4} visitas en 4 semanas. El sitio convence; el reto es traer más visitas.` });
    else if (intent4 === 0) {
      insights.push({ tone: 'watch', title: 'Visitas sin intención de contacto', text: `${visits4} visitas en 4 semanas y ningún clic para contactar.` });
      actions.push({ owner: 'Orkéstalo', title: 'Hacer visible el siguiente paso', detail: site.industry === 'industrial' ? 'Poner «Cotizar» y WhatsApp en la primera pantalla y junto a cada producto, con el tiempo de respuesta prometido.' : 'Poner un botón de contacto en la primera pantalla y uno flotante en móvil.' });
    } else if (rate < 5) insights.push({ tone: 'watch', title: `Solo ${rate} % de las visitas intenta contactar`, text: `${intent4} clics de contacto en ${visits4} visitas en 4 semanas.` });
  }

  // 4. Fuga entre el clic en Agendar y la reserva: dónde se pierde el paciente.
  if (isClinic && agenda4 >= 5) {
    const rate = pct(bookings4, agenda4);
    if (rate < 40) {
      insights.push({ tone: 'alert', title: `De ${agenda4} clics en Agendar, ${bookings4} reservas`, text: `${100 - rate} % de quienes abren la agenda no termina. Es la fuga más grande del embudo.` });
      insights.at(-1).text += ' Solo se cuentan las reservas de visitas que aceptaron cookies, así que la fuga real puede ser menor.';
      actions.push({ owner: 'Orkéstalo', title: 'Revisar el flujo de agenda paso a paso', detail: 'Medir en qué paso abandonan (horario, datos, anticipo) y probar mostrar horarios disponibles antes de pedir datos y explicar el anticipo antes del pago.' });
    }
  }

  // 5. WhatsApp contra agenda: si escriben más de lo que agendan, la respuesta rápida es la palanca.
  if (isClinic && contact4 >= 3 && contact4 >= agenda4) {
    insights.push({ tone: 'info', title: 'Prefieren escribir que agendar', text: `${contact4} clics en WhatsApp o teléfono contra ${agenda4} en Agendar en 4 semanas.` });
    actions.push({ owner: 'Cliente', title: 'Responder WhatsApp en menos de 1 hora', detail: 'Un mensaje automático con el enlace de agenda y horarios evita perder pacientes fuera de horario. Orkéstalo puede configurarlo.' });
  }

  // Sin tráfico suficiente no hay nada que optimizar dentro del sitio: primero hay que traer visitas.
  if (silentDays !== null && silentDays < 7 && visits4 < 10) actions.push({ owner: site.industry === 'estudio' ? 'Orkéstalo' : 'Cliente', title: 'Traer las primeras visitas constantes', detail: site.industry === 'estudio' ? 'Publicar cada semana un caso del portafolio en LinkedIn e Instagram con enlace etiquetado (utm_source) y sumarlo a la firma de correo y a las propuestas.' : 'Poner el enlace del sitio en la biografía de redes, la firma de correo y los mensajes de WhatsApp Business, etiquetado con utm_source para saber cuál funciona.' });

  // 6. Dependencia de una sola fuente.
  const sourceTotal = sum(site.sources, 'visits');
  const top = site.sources[0];
  if (top && sourceTotal >= 10 && top.visits / sourceTotal >= 0.4 && top.source !== 'directo') {
    insights.push({ tone: 'info', title: `${sourceLabel(top.source)} trae ${pct(top.visits, sourceTotal)} % de las visitas`, text: 'Funciona, pero concentra el riesgo: si baja la publicación en esa red, bajan las visitas.' });
  }
  const google = site.sources.find(item => item.source === 'google');
  if (sourceTotal >= 10 && pct(google?.visits || 0, sourceTotal) < 15 && site.industry !== 'estudio') {
    actions.push({ owner: isClinic ? 'Cliente' : 'Orkéstalo', title: isClinic ? 'Activar búsquedas locales en Google' : 'Ganar búsquedas por producto en Google', detail: isClinic ? 'Completar el Perfil de Empresa de Google con horarios, fotos y enlace de agenda, y pedir una reseña a cada paciente atendido esta semana.' : 'Dar de alta el sitio en Search Console y crear una página por familia de producto con medidas y materiales.' });
  }

  // 7. Dónde se hace clic: si la primera pantalla convierte, no esconder el botón.
  const placementTotal = sum(site.placements, 'clicks');
  const topPlacement = site.placements.find(item => item.label && item.label !== 'other');
  if (topPlacement && placementTotal >= 5) insights.push({ tone: 'info', title: `${placementLabel(topPlacement.label)} concentra ${pct(topPlacement.clicks, placementTotal)} % de los clics`, text: 'Es el lugar del sitio que más empuja a actuar; cualquier cambio de diseño debe conservarlo.' });

  // 8. Móvil: casi todo el tráfico de estos negocios llega desde el teléfono.
  const deviceTotal = sum(site.devices.filter(item => item.device !== 'sin_dato'), 'visits');
  const mobile = site.devices.find(item => item.device === 'mobile');
  if (deviceTotal >= 10 && pct(mobile?.visits || 0, deviceTotal) >= 70) insights.push({ tone: 'info', title: `${pct(mobile.visits, deviceTotal)} % llega desde el celular`, text: 'Las pruebas de diseño y velocidad se hacen primero en móvil.' });

  const tone = { alert: 0, watch: 1, good: 2, info: 3 };
  insights.sort((a, b) => tone[a.tone] - tone[b.tone]);
  return { industry, insights: insights.slice(0, 4), actions: actions.slice(0, 3), totals: { visits4, visitsPrev4, intent4, agenda4, contact4, bookings4 } };
}

// Para el dueño del sitio: se ocultan lecturas y tareas internas de operación.
export const forOwner = items => items.filter(item => item.audience !== 'internal');
