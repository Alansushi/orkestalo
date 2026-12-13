import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';
import { projects, services } from '../src/rebrand/data.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const productionPages = [
  'index.html', 'proyectos/index.html', 'contacto/index.html', 'aviso-de-privacidad/index.html',
  ...projects.filter(({ status }) => status === 'published').map(({ slug }) => `proyectos/${slug}/index.html`),
  ...services.map(({ slug }) => `servicios/${slug}/index.html`),
];

test('public pages and brand assets consistently present Orkestalo', async () => {
  for (const route of productionPages) {
    const html = await read(`public/${route}`);
    assert.doesNotMatch(html, /\bOrkesta\b|\bORKESTA\b/, route);
    assert.match(html, /<title>[^<]+\| Orkestalo<\/title>/, route);
    assert.match(html, /"name":"Orkestalo"/, route);
    assert.match(html, /alt="Orkestalo"/, route);
    assert.match(html, /<footer[^>]*>[\s\S]*?logo-orkesta-inverse\.svg/, route);
  }
  for (const asset of ['logo-orkesta.svg', 'logo-orkesta-inverse.svg', 'media/orkesta-2/assets/brand/orkesta-lockup-horizontal-propuesta.svg', 'media/orkesta-2/assets/brand/orkesta-lockup-negativo.svg', 'media/orkesta-2/assets/social/orkesta-open-graph.svg']) {
    assert.match(await read(asset), />ORKESTALO<\/text>/, asset);
  }
  assert.match(await read('public/llms.txt'), /^# Orkestalo/m);
});

test('privacy notice and forms separate optional proposals from project messages', async () => {
  const [notice, contact] = await Promise.all([
    read('public/aviso-de-privacidad/index.html'), read('public/contacto/index.html'),
  ]);
  assert.doesNotMatch(notice, /<h2>Proveedores<\/h2>|Supabase|Vercel|Resend|Mercado Pago/);
  assert.match(notice, /alojamiento.*almacenamiento.*pagos.*avisos/s);
  assert.match(notice, /Alan Guerrero García/);
  assert.match(notice, /avisos de seguridad/);
  assert.match(notice, /otros proyectos o servicios/);
  assert.match(notice, /correo o WhatsApp/);
  assert.match(notice, /revocar.*info@orkestalo\.com/s);
  assert.match(contact, /WhatsApp \(opcional\)/);
  assert.match(contact, /name="marketingConsent" type="checkbox"/);
  assert.doesNotMatch(contact, /name="marketingConsent" type="checkbox"[^>]*required|name="marketingConsent" type="checkbox"[^>]*checked/);
  for (const page of [notice, contact]) {
    assert.match(page, /© Orkestalo/);
    assert.doesNotMatch(page, /Todos los derechos reservados/);
  }
});

test('every public page offers analytics consent and privacy notice explains withdrawal', async () => {
  for (const file of productionPages) {
    const html = await read(`public/${file}`);
    assert.match(html, /data-measure-consent/);
    assert.match(html, /data-measure-settings/);
    assert.match(html, /assets\/measurement-consent\.js/);
    assert.doesNotMatch(html, /<script[^>]+src="\/assets\/measurement\.js"/);
  }
  const notice = await read('public/aviso-de-privacidad/index.html');
  assert.match(notice, /90 días/);
  assert.match(notice, /retirar.*consentimiento/s);
  assert.match(notice, /rutas.*sin.*consultas/s);
});

test('the guided WhatsApp URL preserves source, situation, name and process', async () => {
  const { makeWhatsAppUrl } = await import('../src/contact.js');
  const url = makeWhatsAppUrl({
    source: '/servicios/automatizacion-ia/',
    situation: 'Quiero dejar de capturar datos a mano',
    name: 'María José',
    process: 'Recibir facturas\n y registrarlas en el ERP',
  });

  assert.equal(
    decodeURIComponent(url),
    'https://wa.me/525549713262?text=Página de origen: /servicios/automatizacion-ia/\nSituación: Quiero dejar de capturar datos a mano\nNombre: María José\nProceso: Recibir facturas y registrarlas en el ERP',
  );
});

test('WhatsApp links omit missing details instead of inventing them', async () => {
  const { makeWhatsAppUrl } = await import('../src/contact.js');
  const message = new URL(makeWhatsAppUrl({ source: '/contacto/' })).searchParams.get('text');
  assert.equal(message, 'Página de origen: /contacto/');
  assert.equal(new URL(makeWhatsAppUrl({ source: '/', situation: '  ', name: '\n' })).searchParams.get('text'), 'Página de origen: /');
});

test('project inquiry includes only supplied details in Spanish and English', async () => {
  const { makeProjectWhatsAppUrl } = await import('../src/contact.js');
  const input = {
    name: ' Ana  López ', type: 'sitio-web', description: ' Un sitio para mi estudio. ',
    phone: '+52 55 1234 5678', reference: 'grafik', budget: ' $20,000 ',
  };
  const spanish = new URL(makeProjectWhatsAppUrl(input, 'es')).searchParams.get('text');
  assert.match(spanish, /Hola, soy Ana López\./);
  assert.match(spanish, /sitio web/);
  assert.match(spanish, /Un sitio para mi estudio\./);
  assert.match(spanish, /Teléfono: \+52 55 1234 5678/);
  assert.match(spanish, /Referencia: grafik/);
  assert.match(spanish, /Presupuesto: \$20,000/);
  assert.doesNotMatch(spanish, /Correo:|Fecha:|Por definir|Formulario no disponible/);
  const english = new URL(makeProjectWhatsAppUrl({ ...input, email: 'ana@example.com', date: 'June 2027' }, 'en')).searchParams.get('text');
  assert.match(english, /Hi, I'm Ana López\./);
  assert.match(english, /Email: ana@example\.com/);
  assert.match(english, /Phone: \+52 55 1234 5678/);
  assert.match(english, /Preferred date: June 2027/);
  assert.doesNotMatch(english, /Por definir|Formulario no disponible/);
});

test('visual content inquiry names the selected project type in both languages', async () => {
  const { makeProjectWhatsAppUrl } = await import('../src/contact.js');
  const input = { name: 'Ana', type: 'contenido-visual', description: 'Fotos para lanzar el sitio y reels para redes.' };
  const spanish = new URL(makeProjectWhatsAppUrl(input, 'es')).searchParams.get('text');
  const english = new URL(makeProjectWhatsAppUrl(input, 'en')).searchParams.get('text');
  assert.match(spanish, /conversar sobre contenido visual para mi sitio o redes/);
  assert.match(english, /talk about visual content for my website or social media/);
});

test('all published pages load the new site bundle without browser Babel', async () => {
  for (const file of productionPages) {
    const html = await read(`public/${file}`);
    assert.doesNotMatch(html, /babel-standalone|text\/babel/i, file);
    assert.match(html, /<script defer src="\/assets\/rebrand\.js"><\/script>/, file);
    assert.doesNotMatch(html, /\.html(?:["?#])/, file);
  }
});

test('the build assembles only current root documents', async () => {
  const home = await read('public/index.html');
  const bundle = await read('public/assets/rebrand.js');
  const llms = await read('public/llms.txt');
  assert.match(home, /Ideas extraordinarias\. Experiencias digitales reales\./);
  assert.match(bundle, /\/_vercel\/insights\/script\.js/);
  assert.match(llms, /Proyectos/);
  assert.doesNotMatch(llms, /\.html(?:[\s)])/);
  for (const file of ['design-system.html', 'index-hero-bg.html', 'llms-full.txt', 'styles.css', 'og-image.png']) {
    await assert.rejects(access(new URL(`../public/${file}`, import.meta.url)), file);
  }
});
