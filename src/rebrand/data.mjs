export const services = [
  {
    slug: 'diseno-desarrollo-web', type: 'sitio-web', number: '01',
    visual: '/media/orkesta-2/assets/services/servicio-desarrollo-web.webp',
    name: { es: 'Diseño y desarrollo web', en: 'Web design and development' },
    summary: { es: 'Sitios claros, rápidos y fáciles de mantener, preparados para buscadores y herramientas de IA. Podemos crear fotos, videos y piezas visuales para su lanzamiento.', en: 'Clear, fast websites prepared for search engines and AI tools. We can create photos, videos and visual assets for their launch.' },
    deliverables: { es: ['Estrategia y arquitectura de contenidos', 'Diseño adaptable y accesible', 'Fotografía, video y piezas visuales para el sitio, según el proyecto', 'Desarrollo, SEO técnico y preparación para búsqueda con IA'], en: ['Content strategy and information architecture', 'Responsive and accessible design', 'Photography, video and visual assets for the site, depending on the project', 'Development, technical SEO and preparation for AI search'] },
    scope: { es: 'Partimos del mensaje, las páginas necesarias y las acciones que debe poder realizar quien visita el sitio. Organizamos la información para personas y sistemas de búsqueda. Si faltan fotos, video o piezas visuales, podemos crearlos como parte del proyecto.', en: 'We start with the message, the pages needed and the actions visitors should be able to take. We organize information for people and search systems. If photos, video or visual assets are missing, we can create them as part of the project.' },
    conditions: { es: 'El contenido, las integraciones y la fecha de publicación se acuerdan según el alcance y los materiales disponibles. Si después quieres contenido recurrente para redes, definimos contigo el formato, la frecuencia y los entregables en una propuesta individual.', en: 'Content, integrations and launch date are agreed based on scope and available materials. If you later want recurring content for social media, we define the format, frequency and deliverables with you in an individual proposal.' },
  },
  {
    slug: 'experiencias-digitales', type: 'experiencia-digital', number: '02',
    visual: '/media/orkesta-2/assets/services/servicio-experiencias-digitales.webp',
    name: { es: 'Experiencias digitales', en: 'Digital experiences' },
    summary: { es: 'Micrositios, invitaciones y recorridos interactivos pensados para una ocasión y sus personas.', en: 'Microsites, invitations and interactive journeys designed for an occasion and its people.' },
    deliverables: { es: ['Concepto y recorrido', 'Interacciones y contenido', 'Pruebas en dispositivos y lanzamiento'], en: ['Concept and journey', 'Interactions and content', 'Device testing and launch'] },
    scope: { es: 'Diseñamos el recorrido para una ocasión concreta y organizamos la información que las personas necesitan consultar.', en: 'We design the journey for a specific occasion and organize the information people need to find.' },
    conditions: { es: 'Las funciones como confirmaciones, mapas o formularios se definen con los datos y permisos del proyecto.', en: 'Features such as RSVPs, maps or forms depend on the project’s data and permissions.' },
  },
  {
    slug: 'automatizacion-ia', type: 'automatizacion-ia', number: '03',
    visual: '/media/orkesta-2/assets/services/servicio-automatizacion-ia.webp',
    name: { es: 'Automatización e IA', en: 'Automation and AI' },
    summary: { es: 'Flujos que conectan conversaciones, documentos y sistemas para reducir trabajo repetitivo.', en: 'Flows connecting conversations, documents and systems to reduce repetitive work.' },
    deliverables: { es: ['Diagnóstico del proceso', 'Prototipo y validación', 'Implementación y documentación'], en: ['Process discovery', 'Prototype and validation', 'Implementation and documentation'] },
    scope: { es: 'Mapeamos tareas repetitivas, sistemas, excepciones y decisiones que deben seguir bajo control humano.', en: 'We map repetitive tasks, systems, exceptions and decisions that must stay under human control.' },
    conditions: { es: 'La viabilidad y el calendario dependen de las APIs, permisos, datos y controles disponibles; se definen antes de implementar.', en: 'Feasibility and timing depend on available APIs, permissions, data and controls; they are defined before implementation.' },
  },
];

// Add a project only when its public URL and Orkesta attribution have been verified.
// Never capture personal RSVP, gift, banking or guest data in portfolio media.
export const projects = [
  {
    slug: 'grafik', status: 'published', category: 'sitios', name: { es: 'GRAFIK', en: 'GRAFIK' },
    summary: { es: 'Un sitio para explorar trabajos y servicios de impresión con una dirección visual directa.', en: 'A website for exploring print work and services through a direct visual language.' },
    detail: { es: 'La portada presenta trabajos reales, materiales y rutas claras para cotizar. El contraste visual deja que los impresos ocupen el centro de la experiencia.', en: 'The homepage presents real work, materials and clear paths to request a quote. Its visual contrast puts print work at the center.' },
    url: 'https://www.grafik.mx/', scope: { es: 'Sitio web · imprenta', en: 'Website · print studio' },
    note: { es: 'Sitio público de GRAFIK. La captura muestra solo la portada.', en: 'GRAFIK public website. The capture shows the homepage only.' },
    image: '/media/projects/grafik-desktop.webp', mobileImage: '/media/projects/grafik-mobile.webp',
  },
  {
    slug: 'dra-ana-mora', status: 'published', category: 'sitios', name: { es: 'Dra. Ana Mora', en: 'Dr. Ana Mora' },
    summary: { es: 'Presencia web para servicios de odontología y ortodoncia, con acceso visible a consulta y tratamientos.', en: 'A website for dentistry and orthodontics with clear access to consultation and treatments.' },
    detail: { es: 'La portada organiza especialidades, credenciales y una vía de contacto. La información clínica visible se atribuye al sitio de la doctora, sin prometer resultados médicos.', en: 'The homepage organizes specialties, credentials and a contact path. Clinical information belongs to the doctor’s site; no medical outcomes are claimed.' },
    url: 'https://www.draanamora.com.mx/', scope: { es: 'Sitio web · odontología', en: 'Website · dentistry' },
    note: { es: 'Sitio público de la Dra. Ana Lizette Badillo Mora. La captura muestra solo la portada.', en: 'Public website of Dr. Ana Lizette Badillo Mora. The capture shows the homepage only.' },
    image: '/media/projects/dra-ana-mora-desktop.webp', mobileImage: '/media/projects/dra-ana-mora-mobile.webp',
  },
  {
    slug: 'diego-y-giselle', status: 'published', category: 'experiencias', name: { es: 'Diego & Giselle', en: 'Diego & Giselle' },
    summary: { es: 'Una invitación digital que organiza la historia, los momentos y la información del evento en un recorrido móvil.', en: 'A digital invitation that brings the story, key moments and event information into one mobile journey.' },
    detail: { es: 'La portada presenta a la pareja y guía hacia la historia y los detalles de la celebración. Solo mostramos la vista inicial, sin datos de invitados o regalos.', en: 'The homepage introduces the couple and guides visitors to their story and event details. Only the first view is shown, without guest or gift data.' },
    url: 'https://www.diegoygiselle.com/',
    scope: { es: 'Experiencia digital · invitación', en: 'Digital experience · invitation' },
    note: { es: 'Evento concluido. La vista pública se muestra solo como referencia; no se enviarán confirmaciones.', en: 'Past event. The public site is shown for reference only; no RSVPs will be sent.' },
    image: '/media/projects/diego-y-giselle-desktop.webp', mobileImage: '/media/projects/diego-y-giselle-mobile.webp',
  },
  {
    slug: 'dra-fernanda-suaste', status: 'published', category: 'sitios', name: { es: 'Dra. Fernanda Suaste', en: 'Dra. Fernanda Suaste' },
    summary: { es: 'Un sitio odontológico que explica el cuidado del diente natural y ordena el camino hacia una valoración.', en: 'A dental website explaining natural tooth care and guiding visitors toward an assessment.' },
    detail: { es: 'La página da protagonismo a una ilustración anatómica y estructura el contenido en tratamientos, perfil profesional y proceso de atención.', en: 'An anatomical illustration anchors the page, with content organized around treatments, the doctor and the care process.' },
    url: 'https://www.fersuasmi.com.mx/', scope: { es: 'Sitio web · salud dental', en: 'Website · dental care' },
    note: { es: 'Sitio público de la Dra. Fernanda Suaste. La captura muestra solo la portada.', en: 'Public website of Dr. Fernanda Suaste. The capture shows the homepage only.' },
    image: '/media/projects/dra-fernanda-suaste-desktop.webp', mobileImage: '/media/projects/dra-fernanda-suaste-mobile.webp',
  },
  {
    slug: 'expression-grafica', status: 'published', category: 'sitios', name: { es: 'Expression Gráfica', en: 'Expression Gráfica' },
    summary: { es: 'Un catálogo web para servicios de impresión offset y digital, con fotografía del trabajo en taller.', en: 'A website catalog for offset and digital print services with workshop photography.' },
    detail: { es: 'La portada muestra producción real y separa servicios, trabajos, proceso y contacto. La marca pública usa el nombre Expression Gráfica.', en: 'The homepage shows real production and separates services, work, process and contact. The public brand is Expression Gráfica.' },
    url: 'https://expresiongrafica.vercel.app/', scope: { es: 'Sitio web · imprenta', en: 'Website · print shop' },
    note: { es: 'Sitio público de Expression Gráfica. La captura muestra solo la portada.', en: 'Expression Gráfica public website. The capture shows the homepage only.' },
    image: '/media/projects/expression-grafica-desktop.webp', mobileImage: '/media/projects/expression-grafica-mobile.webp',
  },
  {
    slug: 'engranes-cami', status: 'published', category: 'sitios', name: { es: 'Engranes CAMI', en: 'Engranes CAMI' },
    summary: { es: 'Un sitio para presentar la fabricación de engranes, maquinados y reparación de reductores.', en: 'A website presenting gear manufacturing, machining and gearbox repair.' },
    detail: { es: 'La portada presenta el trabajo industrial de Engranes CAMI y organiza el acceso a sus servicios y contacto.', en: 'The homepage introduces Engranes CAMI’s industrial work and organizes access to its services and contact information.' },
    url: 'https://www.engranescami.com/', scope: { es: 'Sitio web · industria', en: 'Website · industry' },
    note: { es: 'La captura muestra solo la portada del sitio.', en: 'The capture shows the site’s homepage only.' },
    image: '/media/projects/engranes-cami-desktop.jpg', mobileImage: '/media/projects/engranes-cami-mobile.jpg',
  },
  {
    slug: 'clinica-alvora', status: 'in-construction', category: 'sitios', name: { es: 'Clínica Alvora', en: 'Clínica Alvora' },
    summary: { es: 'Una vista previa de la identidad digital para una clínica de especialidades odontológicas.', en: 'A preview of the digital identity for a specialist dental clinic.' },
    scope: { es: 'Sitio web · odontología', en: 'Website · dentistry' },
    image: '/media/projects/alvora-vertical-oscuro.png',
  },
];
