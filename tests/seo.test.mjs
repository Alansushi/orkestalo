import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { projects, services } from '../src/rebrand/data.mjs';

const origin = 'https://www.orkestalo.com';
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const routePaths = ['/', '/proyectos/', '/contacto/', '/aviso-de-privacidad/',
  ...projects.filter(({ status }) => status === 'published').map(({ slug }) => `/proyectos/${slug}/`),
  ...services.map(({ slug }) => `/servicios/${slug}/`)];
const htmlPath = (route) => route === '/' ? 'public/index.html' : `public${route}index.html`;

test('every public page has a direct self canonical and parseable, date-free JSON-LD', async () => {
  for (const route of routePaths) {
    const html = await read(htmlPath(route));
    const canonical = [...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)];
    assert.equal(canonical.length, 1, route);
    assert.equal(canonical[0][1], `${origin}${route}`, route);
    assert.doesNotMatch(html, /hreflang=/, route);
    assert.doesNotMatch(html, /https:\/\/orkestalo\.com(?:\/|["#?])/, route);
    const nodes = [];
    for (const [, block] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
      const schema = JSON.parse(block);
      assert.doesNotMatch(block, /"date(?:Published|Modified)"/, route);
      for (const node of schema['@graph'] ?? [schema]) {
        nodes.push(node);
        if (node['@type'] === 'Service') assert.deepEqual(node.provider, { '@id': `${origin}/#org` }, route);
      }
    }
    if (nodes.some((node) => node.provider?.['@id'] === `${origin}/#org` || node.publisher?.['@id'] === `${origin}/#org`)) {
      assert.ok(nodes.some((node) => node['@type'] === 'Organization' && node['@id'] === `${origin}/#org`), route);
    }
  }
});

test('sitemap lists only the indexable self-canonical pages without alternates or dates', async () => {
  const sitemap = await read('public/sitemap.xml');
  assert.doesNotMatch(sitemap, /lastmod|hreflang|changefreq|priority|https:\/\/orkestalo\.com\//);
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);
  assert.equal(new Set(urls).size, urls.length);
  assert.deepEqual(new Set(urls), new Set(routePaths.filter((route) => route !== '/aviso-de-privacidad/').map((route) => `${origin}${route}`)));
  for (const url of urls) assert.equal((await read(htmlPath(new URL(url).pathname))).includes(`<link rel="canonical" href="${url}"`), true, url);
  assert.match(await read('public/robots.txt'), /Sitemap: https:\/\/www\.orkestalo\.com\/sitemap\.xml/);
});

test('service detail schema matches Spanish content present without JavaScript', async () => {
  for (const service of services) {
    const html = await read(`public/servicios/${service.slug}/index.html`);
    for (const phrase of [service.name.es, service.scope.es, service.conditions.es, ...service.deliverables.es]) assert.ok(html.includes(phrase), `${service.slug}: ${phrase}`);
    assert.ok(html.includes(`data-en="${service.scope.en}`), service.slug);
  }
});

test('indexable pages expose WebSite, breadcrumbs, bounded meta and social metadata', async () => {
  for (const route of routePaths.filter((route) => route !== '/aviso-de-privacidad/')) {
    const html = await read(htmlPath(route));
    const nodes = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(([, block]) => JSON.parse(block)['@graph']);
    assert.ok(nodes.some((node) => node['@type'] === 'WebSite' && node['@id'] === `${origin}/#website`), route);
    const crumbs = nodes.find((node) => node['@type'] === 'BreadcrumbList');
    if (route === '/') assert.equal(crumbs, undefined, route);
    else {
      assert.ok(crumbs, route);
      assert.equal(crumbs.itemListElement[0].item, `${origin}/`, route);
      assert.equal(crumbs.itemListElement.at(-1).item, `${origin}${route}`, route);
    }
    const description = html.match(/<meta name="description" content="([^"]+)"/)[1];
    assert.ok(description.length >= 50 && description.length <= 160, `${route}: description ${description.length}`);
    assert.ok(html.match(/<title>([^<]+)<\/title>/)[1].length <= 70, `${route}: title length`);
    for (const tag of ['og:site_name', 'og:locale', 'og:image:alt', 'twitter:title', 'twitter:image']) assert.match(html, new RegExp(`(?:property|name)="${tag}"`), `${route}: ${tag}`);
  }
});

test('home FAQPage schema mirrors the visible questions and answers', async () => {
  const html = await read('public/index.html');
  const faq = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(([, block]) => JSON.parse(block)['@graph']).find((node) => node['@type'] === 'FAQPage');
  assert.ok(faq && faq.mainEntity.length >= 3);
  for (const { name, acceptedAnswer } of faq.mainEntity) {
    assert.ok(html.includes(`data-es="${name}"`), name);
    assert.ok(html.includes(`data-es="${acceptedAnswer.text}"`), name);
  }
});

test('project pages describe the case in schema without dates or invented claims', async () => {
  for (const { slug, name, url } of projects.filter(({ status }) => status === 'published')) {
    const html = await read(`public/proyectos/${slug}/index.html`);
    const work = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].flatMap(([, block]) => JSON.parse(block)['@graph']).find((node) => node['@type'] === 'CreativeWork');
    assert.equal(work.workExample.url, url, slug);
    assert.deepEqual(work.creator, { '@id': `${origin}/#org` }, slug);
    assert.match(work.image, new RegExp(`^${origin}/media/projects/`), slug);
    assert.doesNotMatch(JSON.stringify(work), /aggregateRating|review|sameAs/, slug);
  }
});
