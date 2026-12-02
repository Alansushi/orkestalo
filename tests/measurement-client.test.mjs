import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

const source = await readFile(new URL('../src/measurement/client.js', import.meta.url), 'utf8');
async function browser({ consent = 'accepted', beacon = () => true, site = 'dra-ana-mora', pathname = '/', now = () => Date.now(), search = '?utm_source=google&utm_campaign=noviembre&patient=dolor', referrer = '', hostname, innerWidth, innerHeight, scrollY, webdriver, elements, computedStyle } = {}) {
  const values = new Map([['dental-cookie-consent-v2', consent], ['orkesta-measurement-consent-v1', consent], ['cami-analytics-consent-v1', consent]]);
  const handlers = {};
  const windowHandlers = {};
  const payloads = [];
  const revocations = [];
  const observers = [];
  let serial = 0;
  const context = {
    URL, URLSearchParams, Blob, TextEncoder, Uint8Array,
    Date: class extends Date { static now() { return now(); } },
    crypto: { randomUUID: () => `00000000-0000-4000-8000-${String(++serial).padStart(12,'0')}`, subtle: webcrypto.subtle },
    navigator: { webdriver, sendBeacon: (url, blob) => { (String(url).includes('action=revoke') ? revocations : payloads).push(blob.text()); return beacon(url, blob); } },
    location: { search, pathname, hostname },
    localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) },
    ...(computedStyle ? { getComputedStyle: computedStyle } : {}),
    sessionStorage: { getItem: key => values.get(key) || null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) },
    document: {
      currentScript: { src: 'https://www.orkestalo.com/assets/measurement.js', dataset: { site, consentKey: site === 'orkesta' ? 'orkesta-measurement-consent-v1' : site === 'engranes-cami' ? 'cami-analytics-consent-v1' : 'dental-cookie-consent-v2' } },
      referrer,
      addEventListener: (name, fn) => { handlers[name] = fn; },
      getElementById: id => elements?.[id] ?? null,
      querySelectorAll: () => Object.values(elements || {}).filter(el => el.dataset?.measureSection),
    },
    window: { addEventListener: (name, fn) => { windowHandlers[name] = fn; }, innerWidth, innerHeight, scrollY, ...(elements ? { IntersectionObserver: true } : {}) },
    ...(elements ? { IntersectionObserver: class { constructor(callback, options) { observers.push({ callback, options, unobserved: [] }); this.state = observers.at(-1); } observe() {} unobserve(el) { this.state.unobserved.push(el); } } } : {}),
  };
  await runInNewContext(source, context);
  return { context, handlers, windowHandlers, payloads, revocations, values, observers };
}

test('collector sends campaign source without patient URL or clinical fields and deduplicates contact clicks', async () => {
  const { handlers, payloads } = await browser();
  const link = { getAttribute: () => 'https://wa.me/521234567890', dataset: {} };
  handlers.click({ target: { closest: () => link } });
  handlers.click({ target: { closest: () => link } });
  const events = (await Promise.all(payloads)).map(x => JSON.parse(x).events[0]);
  assert.equal(events.length, 3);
  assert.deepEqual(events.map(x => x.name), ['page_view','contact_click','contact_click']);
  assert.equal(events[1].id, events[2].id);
  assert.equal(events[0].utm_source, 'google');
  assert.match(events[0].utm_campaign, /^cmp_[a-f0-9]{16}$/);
  assert.equal(events.every(x => x.path === '/' && !JSON.stringify(x).includes('dolor')), true);
  assert.match(events[0].attribution_ref, /^[0-9a-f-]{36}$/);
  assert.equal(events[0].attribution_ref, events[1].attribution_ref);
});

test('route navigation records only public categories and consent withdrawal removes attribution', async () => {
  const { context, payloads, revocations, values } = await browser();
  context.window.orkestaMeasurement.page('/servicios?patient=Ana');
  context.window.orkestaMeasurement.page('/paciente/privado');
  let events = (await Promise.all(payloads)).map(x => JSON.parse(x).events[0]);
  assert.deepEqual(events.map(x => x.path), ['/', '/servicios']);
  values.set('dental-cookie-consent-v2', 'rejected');
  context.window.orkestaMeasurement.page('/');
  assert.equal(payloads.length, 2);
  assert.equal(values.has('orkesta_measure_dra-ana-mora:ref'), false);
  assert.equal(revocations.length, 1);
  assert.equal(JSON.parse(await revocations[0]).reference, events[0].attribution_ref);
});

test('collector does not start without consent or when network fails', async () => {
  const denied = await browser({ consent: 'rejected' });
  assert.equal(denied.payloads.length, 0);
  assert.equal(denied.handlers.click, undefined);
  const failure = await browser({ beacon: () => { throw new Error('offline'); } });
  assert.doesNotThrow(() => failure.handlers.click({ target: { closest: () => ({ getAttribute: () => 'tel:5512345678', dataset: {} }) } }));
});

test('consent withdrawal immediately sends revocation without another click', async () => {
  const { windowHandlers, values, revocations } = await browser();
  values.set('dental-cookie-consent-v2', 'rejected');
  windowHandlers['site-consent-changed']();
  assert.equal(revocations.length, 1);
});

test('Orkesta tracks current public pages with increasing order across navigation and reload', async () => {
  const { context, payloads } = await browser({ site: 'orkesta', pathname: '/proyectos/' });
  context.window.orkestaMeasurement.page('/proyectos/grafik/?folio=private#detail');
  context.window.orkestaMeasurement.page('/contacto/');
  context.window.orkestaMeasurement.page('/pedido/?folio=private');
  await runInNewContext(source, context);
  const events = (await Promise.all(payloads)).map(x => JSON.parse(x).events[0]);
  assert.deepEqual(events.map(x => x.path), ['/proyectos/', '/proyectos/grafik/', '/contacto/', '/proyectos/']);
  assert.deepEqual(events.map(x => x.page_order), [1, 2, 3, 4]);
  assert.equal(events.every(x => !JSON.stringify(x).includes('private')), true);
});

test('a page restored from browser history records another ordered page view', async () => {
  const { context, windowHandlers, payloads } = await browser({ site: 'orkesta', pathname: '/proyectos/' });
  context.location.pathname = '/contacto/';
  windowHandlers.pageshow({ persisted: true });
  const events = (await Promise.all(payloads)).map(x => JSON.parse(x).events[0]);
  assert.deepEqual(events.map(x => [x.path, x.page_order]), [['/proyectos/', 1], ['/contacto/', 2]]);
});

test('CAMI collector sends only predefined actions, paths and labels', async () => {
  let time = 100000;
  const { context, payloads } = await browser({ site: 'engranes-cami', pathname: '/cotizar', now: () => time });
  context.window.orkestaMeasurement.track('form_error', { label: 'email', path: '/cotizar?name=Ana' });
  context.window.orkestaMeasurement.track('quote_draft', { label: 'form' });
  context.window.orkestaMeasurement.track('quote_draft', { label: 'form' });
  time += 2001;
  context.window.orkestaMeasurement.track('quote_draft', { label: 'form' });
  context.window.orkestaMeasurement.track('product_interest', { label: 'engranes-rectos', path: '/' });
  context.window.orkestaMeasurement.track('product_interest', { label: 'pieza-Ana' });
  context.window.orkestaMeasurement.page('/nosotros?email=ana@example.com');
  context.window.orkestaMeasurement.page('/private/Ana');
  const events = (await Promise.all(payloads)).map(x => JSON.parse(x).events[0]);
  assert.deepEqual(events.map(x => x.name), ['page_view','form_error','quote_draft','quote_draft','quote_draft','product_interest','page_view']);
  assert.equal(events[2].id, events[3].id);
  assert.notEqual(events[3].id, events[4].id);
  assert.deepEqual(events.filter(x => x.name === 'page_view').map(x => x.page_order), [1,2]);
  assert.equal(events.every(x => !JSON.stringify(x).includes('Ana') && !JSON.stringify(x).includes('example.com')), true);
});

const sent = async page => (await Promise.all(page.payloads)).map(x => JSON.parse(x).events[0]);

test('AI assistants are recognised from utm_source and from the referrer, never as Google or as an internal jump', async () => {
  assert.equal((await sent(await browser({ search: '?utm_source=chatgpt.com' })))[0].utm_source, 'chatgpt');
  assert.equal((await sent(await browser({ search: '?utm_source=ChatGPT.com' })))[0].utm_source, 'chatgpt');
  assert.equal((await sent(await browser({ search: '?utm_source=unknown-site.example' })))[0].utm_source, undefined);
  for (const [referrer, expected] of [
    ['https://www.perplexity.ai/search?q=dentista', 'perplexity'], ['https://chatgpt.com/', 'chatgpt'], ['https://gemini.google.com/app', 'gemini'],
    ['https://copilot.microsoft.com/', 'copilot'], ['https://claude.ai/', 'claude'], ['https://www.google.com.mx/', 'google'], ['https://l.instagram.com/?u=x', 'instagram'],
    ['https://m.facebook.com/', 'facebook'], ['https://www.youtube.com/watch', 'youtube'], ['https://linktr.ee/ana', 'linktree'], ['https://blog.example.org/post', 'other'],
  ]) assert.equal((await sent(await browser({ search: '', referrer })))[0].referrer_host, expected, referrer);
  const internal = await sent(await browser({ search: '', referrer: 'https://www.draanamora.com.mx/preguntas-frecuentes', hostname: 'www.draanamora.com.mx' }));
  assert.equal(internal[0].referrer_host, undefined);
});

test('device class follows the viewport buckets used by GRAFIK and is omitted when unknown', async () => {
  for (const [width, expected] of [[390, 'mobile'], [639, 'mobile'], [640, 'tablet'], [959, 'tablet'], [960, 'desktop'], [1440, 'desktop'], [undefined, undefined]]) {
    assert.equal((await sent(await browser({ innerWidth: width })))[0].device, expected, String(width));
  }
});

test('internal tests are flagged by automation, qa_ campaigns or the local switch, and never by normal visits', async () => {
  assert.equal((await sent(await browser()))[0].test, undefined);
  assert.equal((await sent(await browser({ webdriver: true })))[0].test, true);
  assert.equal((await sent(await browser({ search: '?utm_campaign=qa_auditoria_2026_12' })))[0].test, true);
  assert.equal((await sent(await browser({ search: '?utm_campaign=qa-revision' })))[0].test, true);
  assert.equal((await sent(await browser({ search: '?utm_campaign=qatar_promo' })))[0].test, undefined);
  const first = await browser({ search: '?orkesta_test=1' });
  assert.equal((await sent(first))[0].test, true);
  assert.equal(first.values.get('orkesta-test'), '1');
  first.context.location.search = '?orkesta_test=0';
  const second = await browser({ search: '?orkesta_test=0' });
  assert.equal((await sent(second))[0].test, undefined);
});

test('a link location is deduced from its context when the page gives no label, and an explicit valid label wins', async () => {
  const link = (href, { dataset = {}, closest = () => null, top, fixed = false } = {}) => ({ getAttribute: () => href, dataset, closest: selector => closest(selector), getBoundingClientRect: () => ({ top }), nodeType: 1, parentElement: null, fixed });
  const click = async (element, options = {}) => {
    const page = await browser({ innerHeight: 800, scrollY: 0, computedStyle: node => ({ position: node.fixed ? 'fixed' : 'static' }), ...options });
    page.handlers.click({ target: { closest: () => element } });
    return (await sent(page)).at(-1);
  };
  const wa = 'https://wa.me/525512345678';
  assert.equal((await click(link(wa, { top: 3000, fixed: true }))).label, 'floating');
  assert.equal((await click(link(wa, { top: 3000, closest: s => s === 'footer' ? {} : null }))).label, 'footer');
  assert.equal((await click(link(wa, { top: 3000, closest: s => /nav/.test(s) ? {} : null }))).label, 'nav');
  assert.equal((await click(link(wa, { top: 3000, closest: s => s === '[data-measure-form]' ? {} : null }))).label, 'form');
  assert.equal((await click(link(wa, { top: 3000, closest: s => s === '[data-measure-section]' ? { dataset: { measureSection: 'booking' } } : null }))).label, 'booking');
  assert.equal((await click(link(wa, { top: 120 }))).label, 'hero');
  assert.equal((await click(link(wa, { top: 120 }), { scrollY: 3000 })).label, 'other');
  assert.equal((await click(link(wa, { top: 3000, dataset: { measureLabel: 'services' }, closest: s => s === 'footer' ? {} : null }))).label, 'services');
  assert.equal((await click(link(wa, { top: 3000, dataset: { measureLabel: 'Dra. Ana' }, closest: s => s === 'footer' ? {} : null }))).label, 'footer');
  assert.equal((await click(link('#agenda', { top: 3000, closest: s => s === 'footer' ? {} : null }))).label, 'footer');
  assert.equal((await click(link('#agenda', { top: 3000 }))).name, 'agenda_click');
});

test('maps, api.whatsapp.com, phone and email links are contact channels on every site', async () => {
  const channelOf = async href => {
    const page = await browser({ innerHeight: 800 });
    page.handlers.click({ target: { closest: () => ({ getAttribute: () => href, dataset: {} }) } });
    return (await sent(page)).find(x => x.name === 'contact_click')?.channel;
  };
  for (const [href, expected] of [
    ['https://www.google.com/maps/place/Consultorio', 'map'], ['https://maps.app.goo.gl/abc123', 'map'], ['https://maps.google.com/?q=x', 'map'],
    ['https://api.whatsapp.com/send?phone=525512345678', 'whatsapp'], ['https://wa.me/525512345678?text=Hola', 'whatsapp'], ['tel:+525512345678', 'phone'], ['mailto:hola@example.com', 'email'],
    ['https://www.google.com/search?q=maps', undefined], ['https://example.com/', undefined],
  ]) assert.equal(await channelOf(href), expected, href);
});

test('sections taller than the screen are counted once half a screen of them has been seen', async () => {
  const section = label => ({ dataset: { measureSection: label } });
  const elements = { servicios: section(), agenda: section() };
  const page = await browser({ elements, innerHeight: 844 });
  assert.deepEqual([...page.observers[0].options.threshold], [0, 0.1, 0.25, 0.5]);
  assert.equal(elements.servicios.dataset.measureSection, 'services');
  assert.equal(elements.agenda.dataset.measureSection, 'booking');
  const { callback } = page.observers[0];
  callback([{ isIntersecting: true, intersectionRatio: 0.05, intersectionRect: { height: 90 }, target: elements.servicios }]);
  assert.equal(page.payloads.length, 1, 'a sliver of a tall section is not a view');
  assert.equal(page.observers[0].unobserved.length, 0);
  callback([{ isIntersecting: true, intersectionRatio: 0.17, intersectionRect: { height: 440 }, target: elements.servicios }]);
  callback([{ isIntersecting: true, intersectionRatio: 0.5, intersectionRect: { height: 330 }, target: elements.agenda }]);
  callback([{ isIntersecting: false, intersectionRatio: 0, intersectionRect: { height: 0 }, target: elements.agenda }]);
  const events = await sent(page);
  assert.deepEqual(events.map(x => [x.name, x.label]), [['page_view', undefined], ['section_view', 'services'], ['section_view', 'booking']]);
  callback([{ isIntersecting: true, intersectionRatio: 0.6, intersectionRect: { height: 500 }, target: elements.servicios }]);
  assert.equal((await sent(page)).length, 3, 'each section is reported once per tab session');
});

test('finer section labels replace the old catch-all about label', async () => {
  const names = ['por-que', 'como-funciona', 'testimonios', 'credenciales', 'productos', 'preguntas-frecuentes', 'contacto'];
  const elements = Object.fromEntries(names.map(name => [name, { dataset: {} }]));
  await browser({ elements });
  assert.deepEqual(names.map(name => elements[name].dataset.measureSection), ['why', 'how', 'testimonials', 'credentials', 'products', 'faq', 'contact']);
});
