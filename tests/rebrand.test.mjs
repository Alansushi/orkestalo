import assert from 'node:assert/strict';
import { access, readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('portfolio separates published projects from projects in construction', async () => {
  const { projects } = await import('../src/rebrand/data.mjs');
  assert.equal(new Set(projects.map((project) => project.slug)).size, projects.length);
  assert.deepEqual(projects.filter(({ status }) => status === 'in-construction').map(({ slug }) => slug), ['clinica-alvora']);
  assert.equal(projects.filter(({ status }) => status === 'published').length, 6);
  assert.equal(projects.some(({ slug }) => slug === 'aranza-y-mateo'), false);
  assert.equal(projects.find(({ slug }) => slug === 'engranes-cami').url, 'https://www.engranescami.com/');
  assert.equal(projects.find(({ slug }) => slug === 'dra-fernanda-suaste').name.en, 'Dra. Fernanda Suaste');
  for (const project of projects) {
    assert.ok(['published', 'in-construction'].includes(project.status));
    if (project.status === 'published') assert.match(project.url, /^https:\/\//);
    else assert.equal(project.url, undefined);
    assert.ok(project.name.es && project.name.en && project.summary.es && project.summary.en);
    assert.ok(project.image);
    if (project.status === 'published') assert.ok(project.mobileImage && project.detail.es && project.detail.en);
    assert.notEqual(project.slug, 'sello');
  }
});

test('home and portfolio show construction cards after the published grid, outside its filters', async () => {
  for (const path of ['public/index.html', 'public/proyectos/index.html']) {
    const html = await read(path);
    const published = html.match(/<section id="proyectos"[\s\S]*?<\/section>/)?.[0]
      ?? html.match(/<section class="studio-section studio-section--dark"[\s\S]*?<\/section>/)?.[0];
    const construction = html.match(/<section id="proximamente"[\s\S]*?<\/section>/)?.[0];
    assert.ok(published, `${path}: published section`);
    assert.ok(construction, `${path}: construction section`);
    assert.ok(html.indexOf(published) < html.indexOf(construction), `${path}: section order`);
    assert.equal((published.match(/class="project-card"/g) || []).length, 6);
    assert.match(published, /dra-fernanda-suaste/);
    assert.match(published, /engranes-cami/);
    assert.doesNotMatch(published, /aranza-y-mateo|project-card__status/);
    assert.equal((construction.match(/class="project-card project-card--preview"/g) || []).length, 1);
    assert.match(construction, /Clínica Alvora/);
    assert.match(construction, /alvora-vertical-oscuro.png/);
    assert.doesNotMatch(construction, /<a\b|href=|project-card__visit/);
    assert.match(construction, /En construcción/);
    assert.match(construction, /Under construction/);
    assert.doesNotMatch(construction, /algunas partes de estos sitios aún pueden no funcionar/i);
    assert.doesNotMatch(construction, /some parts of these sites may not work yet/i);
    assert.doesNotMatch(construction, /data-project-category/);
  }
});

test('published case pages have no construction warning, and previews have no case pages', async () => {
  for (const slug of ['dra-fernanda-suaste', 'engranes-cami']) {
    const html = await read(`public/proyectos/${slug}/index.html`);
    assert.doesNotMatch(html, /En construcción|Under construction|case-construction-notice/);
    assert.match(html, /target="_blank" rel="noopener noreferrer"/);
  }
  for (const slug of ['aranza-y-mateo', 'clinica-alvora']) await assert.rejects(access(new URL(`../public/proyectos/${slug}/index.html`, import.meta.url)));
});

test('GRAFIK leads with verified outcomes while keeping detailed figures in local evidence', async () => {
  const { projects } = await import('../src/rebrand/data.mjs');
  const grafik = projects.find(({ slug }) => slug === 'grafik');
  assert.equal(grafik.evidence, true);
  assert.doesNotMatch(await read('public/assets/rebrand.js'), /docs\.google\.com\/spreadsheets|whatsappSessions/);
  for (const page of ['public/index.html', 'public/proyectos/index.html']) {
    const html = await read(page);
    assert.match(html, /Cada semana, nuevos clientes encuentran GRAFIK en línea/);
    assert.match(html, /Every week, new customers find GRAFIK online/);
  }
  const html = await read('public/proyectos/grafik/index.html');
  const evidence = html.match(/<section class="studio-section studio-section--paper case-evidence"[\s\S]*?<\/section>/)?.[0] ?? '';
  assert.ok(evidence);
  assert.ok(html.indexOf('case-evidence"') < html.indexOf('class="studio-wrap case-grid"'), 'GRAFIK story precedes the screenshot');
  assert.match(html, /Del trabajo impreso al contacto directo/);
  for (const text of ['cada ruta del sitio lleva al cliente a solicitar su cotización en pocos pasos', 'Cada semana, nuevos clientes encuentran GRAFIK en línea', 'ya recibe tráfico desde Google y Bing, lo que lo posiciona como una vía de captación propia', 'Contacto directo, todos los meses', 'decenas de visitantes dan el paso de escribir por WhatsApp', 'como ChatGPT ya aporta nuevas visitas y contactos', 'En GRAFIK ese canal ya funciona: los clientes encuentran el catálogo, usan el Estudio y piden su cotización por WhatsApp']) assert.ok(evidence.includes(text), text);
  assert.doesNotMatch(evidence, /case-evidence__fineprint|322|431|2026-12-08|Hobby|rutas principales/);
});

test('project cases share the GRAFIK layout: story first, then screenshot, closing paragraph and live-site button', async () => {
  const cases = {
    'diego-y-giselle': ['Toda la boda en un solo lugar.', 'La boda fue el 5 de septiembre de 2026.', 'All of the wedding in one place.'],
    'engranes-cami': ['Cada servicio claro desde el primer vistazo.', 'Con más de 30 años de experiencia como respaldo', 'Every service clear at first glance.'],
    'dra-fernanda-suaste': ['Del dolor de muela a una cita con confianza.', 'un botón directo para agendar', 'From a toothache to an appointment with confidence.'],
    'dra-ana-mora': ['Elige tu tratamiento y agenda en minutos.', 'los pasos de la primera consulta', 'Choose your treatment and book in minutes.'],
  };
  for (const [slug, texts] of Object.entries(cases)) {
    const html = await read(`public/proyectos/${slug}/index.html`);
    for (const text of texts) assert.ok(html.includes(text), `${slug}: ${text}`);
    assert.ok(html.indexOf('case-story-title') < html.indexOf('class="studio-wrap case-grid"'), `${slug}: story precedes the screenshot`);
    assert.match(html, /Ver sitio en línea/);
    assert.match(html, /View live site/);
    assert.match(html, /Captura de la página de inicio\. Se omiten datos privados\./);
    assert.doesNotMatch(html, /Visitar sitio público/);
  }
});

test('other project cases lead with a concrete use and a project-specific next step', async () => {
  const { projects } = await import('../src/rebrand/data.mjs');
  for (const project of projects.filter(({ status, slug }) => status === 'published' && slug !== 'grafik')) {
    assert.ok(project.headline?.es && project.headline?.en, `${project.slug}: headline in both languages`);
    assert.ok(project.nextStep?.title?.es && project.nextStep?.title?.en, `${project.slug}: next step title`);
    assert.ok(project.nextStep?.button?.es && project.nextStep?.button?.en, `${project.slug}: next step button`);
    const html = await read(`public/proyectos/${project.slug}/index.html`);
    for (const field of [project.summary, project.detail, project.headline, project.nextStep.title, project.nextStep.button]) {
      assert.ok(html.includes(field.es) && html.includes(field.en), `${project.slug}: bilingual copy`);
    }
    assert.match(html, new RegExp(`href="/contacto/\\?referencia=${project.slug}"`));
    assert.doesNotMatch(html, /sin prometer resultados médicos|no medical outcomes are claimed|la captura muestra solo la portada|the capture shows the homepage only/i);
  }
  const preview = projects.find(({ slug }) => slug === 'clinica-alvora');
  assert.match(preview.summary.es, /vista previa/i);
  assert.doesNotMatch(preview.summary.es, /pacientes|consultas|resultados/);
});

test('contact page offers native autofill, saved inquiry and optional WhatsApp', async () => {
  const home = await read('public/index.html');
  const contact = await read('public/contacto/index.html');
  const homeContact = home.match(/<section id="contacto"[\s\S]*?<\/section>/)?.[0] || '';
  assert.equal((homeContact.match(/class="studio-button studio-button--light"/g) || []).length, 1);
  assert.match(homeContact, /href="\/contacto\/"/);
  assert.doesNotMatch(homeContact, /data-wa-link/);
  assert.match(contact, /name="name" autocomplete="name" required/);
  assert.match(contact, /name="email" type="email" autocomplete="email"/);
  assert.match(contact, /name="phone" type="tel" autocomplete="tel"/);
  assert.doesNotMatch(contact, /name="email"[^>]*required/);
  assert.match(contact, /name="type" required/);
  assert.match(contact, /name="description"[^>]*required/);
  assert.equal((contact.match(/<button class="studio-button" type="submit"/g) || []).length, 1);
  assert.match(contact, /Enviar consulta/);
  assert.match(contact, /data-contact-folio/);
  assert.match(contact, /Abrir WhatsApp \(opcional\)/);
  assert.doesNotMatch(contact, /studio-form__fallback|Prefiero escribir por WhatsApp|Formulario no disponible/);
});

test('the new site generates semantic landing and readable route files', async () => {
  const home = await read('public/index.html');
  assert.match(home, /Ideas extraordinarias\. Experiencias digitales reales\./);
  assert.match(home, /data-portfolio-filter/);
  assert.match(home, /Lo que hemos construido/);
  assert.match(home, /<main id="contenido">/);
  for (const route of ['proyectos', 'contacto', 'servicios/diseno-desarrollo-web', 'servicios/experiencias-digitales', 'servicios/automatizacion-ia']) {
    const html = await read(`public/${route}/index.html`);
    assert.match(html, /<main id="contenido">/);
    assert.doesNotMatch(html, /hreflang=/);
  }
  const { projects } = await import('../src/rebrand/data.mjs');
  for (const project of projects.filter(({ status }) => status === 'published')) assert.match(await read(`public/proyectos/${project.slug}/index.html`), new RegExp(project.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  const sitemap = await read('public/sitemap.xml');
  for (const project of projects.filter(({ status }) => status === 'published')) assert.ok(sitemap.includes(`https://www.orkestalo.com/proyectos/${project.slug}/`));
  assert.doesNotMatch(sitemap, /aranza-y-mateo|clinica-alvora/);
  assert.ok(!sitemap.includes('https://www.orkestalo.com/aviso-de-privacidad/'));
  assert.match(await read('public/aviso-de-privacidad/index.html'), /name="robots" content="noindex,follow"/);
});

test('new pages only link to files and routes generated in public output', async () => {
  const { projects, services } = await import('../src/rebrand/data.mjs');
  const pages = ['index.html', 'proyectos/index.html', 'contacto/index.html', 'aviso-de-privacidad/index.html',
    ...projects.filter(({ status }) => status === 'published').map(({ slug }) => `proyectos/${slug}/index.html`),
    ...services.map(({ slug }) => `servicios/${slug}/index.html`)];
  for (const page of pages) {
    const html = await read(`public/${page}`);
    for (const [, raw] of html.matchAll(/(?:href|src)="(\/[^"#?]*)(?:[?#][^"]*)?"/g)) {
      const target = raw.endsWith('/') ? `public${raw}index.html` : `public${raw}`;
      await assert.doesNotReject(access(new URL(`../${target}`, import.meta.url)), `${page} → ${raw}`);
    }
  }
});

test('production serves only the new site and redirects retired pages', async () => {
  const retired = [
    'agentes-ia-claude.html', 'automatizacion-ia-para-empresas.html', 'automatizacion-n8n.html',
    'automatizacion-whatsapp-negocios.html', 'casos-de-uso.html', 'integraciones-mercado-pago.html',
    'orquestacion-agentes.html', 'por-que-orkesta.html', 'preguntas-frecuentes.html',
    'procesamiento-documentos-ia.html', 'sobre-orkesta.html',
  ];
  const rootHtml = (await readdir(new URL('../', import.meta.url)))
    .filter((name) => name.endsWith('.html') && !['index.html', 'design-system.html', 'index-hero-bg.html'].includes(name));
  assert.deepEqual(rootHtml, []);
  const publicHtml = (await readdir(new URL('../public/', import.meta.url))).filter((name) => name.endsWith('.html'));
  assert.deepEqual(publicHtml, ['index.html']);

  const assets = await readdir(new URL('../public/assets/', import.meta.url));
  assert.deepEqual(new Set(assets), new Set(['site.js', 'rebrand.js', 'rebrand.css', 'measurement.js', 'measurement-consent.js', 'consultorio.js', 'consultorio.css', 'survey.js', 'dashboard-view.js', 'dashboard-view.css']));
  const buildAssets = await readdir(new URL('../assets/', import.meta.url));
  assert.deepEqual(new Set(buildAssets), new Set(['site.js', 'rebrand.js', 'rebrand.css', 'measurement.js', 'measurement-consent.js', 'consultorio.js', 'consultorio.css', 'survey.js', 'dashboard-view.js', 'dashboard-view.css']));
  await assert.rejects(access(new URL('../src/generated/', import.meta.url)));

  const config = JSON.parse(await read('vercel.json'));
  const destinations = new Set(['/', '/proyectos/', '/servicios/automatizacion-ia/']);
  for (const name of [...retired, 'automatizacion-ia-pymes-latam.html']) {
    const redirect = config.redirects.find(({ source }) => source === `/${name}`);
    assert.ok(redirect, `missing redirect for ${name}`);
    assert.equal(redirect.permanent, true);
    assert.ok(destinations.has(redirect.destination), `${name} redirects outside the new site`);
  }

  const publishedText = `${await read('public/sitemap.xml')}\n${await read('public/llms.txt')}`;
  for (const name of retired) assert.ok(!publishedText.includes(name), `${name} is still advertised`);
  assert.ok(!publishedText.includes('llms-full.txt'));
  await assert.rejects(access(new URL('../public/llms-full.txt', import.meta.url)));
});
