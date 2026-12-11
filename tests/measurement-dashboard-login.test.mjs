import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { setSession } from '../src/server/measurement-auth.js';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const view = await readFile(new URL('../src/measurement/dashboard-view.js', import.meta.url), 'utf8');
const dashboardScript = await readFile(new URL('../src/measurement/dashboard.js', import.meta.url), 'utf8');
const viewCss = await readFile(new URL('../src/measurement/dashboard-view.css', import.meta.url), 'utf8');

test('CAMI guest sees only their site and no invitation controls', { skip: process.platform !== 'darwin' }, async () => {
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    const html = await readFile(new URL('../src/measurement/dashboard.html', import.meta.url), 'utf8');
    await page.route('**/*', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/assets/dashboard-view.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: view });
      if (path === '/assets/dashboard.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: dashboardScript });
      if (path === '/assets/dashboard-view.css') return route.fulfill({ status: 200, contentType: 'text/css', body: viewCss });
      if (path === '/medicion/') return route.fulfill({ status: 200, contentType: 'text/html', body: html });
      if (path === '/api/measurement-dashboard') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ role: 'viewer', sites: [{ id: 'cami', slug: 'engranes-cami', name: 'Engranes CAMI', active: false }], daily: [], sources: [], actions: [], channels: [], connections: [], external: [], funnel: [] }) });
      return route.fulfill({ status: 404 });
    });
    await page.goto('https://measurement.test/medicion/');
    await page.locator('#results').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#chooser').isVisible(), false);
    assert.equal(await page.locator('#invites').isVisible(), false);
    assert.equal(await page.locator('#historical-analytics').isVisible(), false);
    assert.match(await page.locator('.mv-scope').innerText(), /Engranes CAMI/);
  } finally { await browser.close(); }
});

test('email code needs TOTP before opening the measurement dashboard', { skip: process.platform !== 'darwin' }, async () => {
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const html = await readFile(new URL('../src/measurement/dashboard.html', import.meta.url), 'utf8');
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/assets/dashboard-view.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: view });
      if (url.pathname === '/assets/dashboard.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: dashboardScript });
      if (url.pathname === '/assets/dashboard-view.css') return route.fulfill({ status: 200, contentType: 'text/css', body: viewCss });
      if (url.pathname === '/medicion/') return route.fulfill({ status: 200, contentType: 'text/html', body: html });
      if (url.pathname === '/api/measurement-dashboard') {
        const authenticated = route.request().headers().cookie?.includes('orkesta_measurement_session=owner-token');
        return route.fulfill({ status: authenticated ? 200 : 401, contentType: 'application/json', body: JSON.stringify({ sites: [], daily: [], sources: [], connections: [], external: [], contacts: [] }) });
      }
      if (url.pathname === '/api/measurement-session') {
        const headers = {};
        if (route.request().method() === 'PATCH') setSession({ setHeader: (key, value) => { headers[key] = value; } }, 'owner-token', 3600);
        return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify({ ok: true, type: 'signup', mfa: 'verify', factorId: 'factor-id' }) });
      }
      return route.fulfill({ status: 404 });
    });
    await page.goto('https://measurement.test/medicion/');
    await page.locator('input[name="email"]').fill('owner@example.com');
    await page.getByRole('button', { name: 'Enviar código' }).click();
    await page.locator('input[name="code"]').fill('123456');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.locator('#mfa').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#results').isVisible(), false);
    await page.locator('input[name="totp"]').fill('123456');
    await page.getByRole('button', { name: 'Verificar autenticador' }).click();
    await page.locator('#results').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#historical-analytics').isVisible(), true);
    assert.deepEqual(errors, []);
    assert.equal(await page.locator('#results').isVisible(), true);
    assert.equal(await page.locator('#verify').isVisible(), false);
  } finally {
    await browser.close();
  }
});

test('first login shows authenticator setup before opening the dashboard', { skip: process.platform !== 'darwin' }, async () => {
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    const html = await readFile(new URL('../src/measurement/dashboard.html', import.meta.url), 'utf8');
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/assets/dashboard-view.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: view });
      if (url.pathname === '/assets/dashboard.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: dashboardScript });
      if (url.pathname === '/assets/dashboard-view.css') return route.fulfill({ status: 200, contentType: 'text/css', body: viewCss });
      if (url.pathname === '/medicion/') return route.fulfill({ status: 200, contentType: 'text/html', body: html });
      if (url.pathname === '/api/measurement-dashboard') {
        const authorized = route.request().headers().cookie?.includes('orkesta_measurement_session=owner-token');
        return route.fulfill({ status: authorized ? 200 : 401, contentType: 'application/json', body: JSON.stringify({ sites: [], daily: [], sources: [], connections: [], external: [], contacts: [] }) });
      }
      if (url.pathname === '/api/measurement-session') {
        const method = route.request().method();
        const body = route.request().postDataJSON();
        if (method === 'POST' && body.action === 'enroll') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ factorId: 'factor-id', secret: 'SETUPSECRET', qr: '' }) });
        if (method === 'PUT') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ mfa: 'enroll' }) });
        if (method === 'PATCH') {
          const headers = {};
          setSession({ setHeader: (key, value) => { headers[key] = value; } }, 'owner-token', 3600);
          return route.fulfill({ status: 200, headers, contentType: 'application/json', body: '{}' });
        }
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ type: 'signup' }) });
      }
      return route.fulfill({ status: 404 });
    });
    await page.goto('https://measurement.test/medicion/');
    await page.locator('input[name="email"]').fill('owner@example.com');
    await page.getByRole('button', { name: 'Enviar código' }).click();
    await page.locator('input[name="code"]').fill('123456');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.locator('#mfa-setup').waitFor({ state: 'visible' });
    assert.match(await page.locator('#mfa-setup').innerText(), /SETUPSECRET/);
    assert.equal(await page.locator('#results').isVisible(), false);
    await page.locator('input[name="totp"]').fill('654321');
    await page.getByRole('button', { name: 'Verificar autenticador' }).click();
    await page.locator('#results').waitFor({ state: 'visible' });
  } finally { await browser.close(); }
});

test('expired email verification lets the owner restart login', { skip: process.platform !== 'darwin' }, async () => {
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    const html = await readFile(new URL('../src/measurement/dashboard.html', import.meta.url), 'utf8');
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/assets/dashboard-view.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: view });
      if (url.pathname === '/assets/dashboard.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: dashboardScript });
      if (url.pathname === '/assets/dashboard-view.css') return route.fulfill({ status: 200, contentType: 'text/css', body: viewCss });
      if (url.pathname === '/medicion/') return route.fulfill({ status: 200, contentType: 'text/html', body: html });
      if (url.pathname === '/api/measurement-dashboard') return route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
      if (url.pathname === '/api/measurement-session') {
        if (route.request().method() === 'PUT') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ mfa: 'verify', factorId: 'factor-id' }) });
        if (route.request().method() === 'PATCH') return route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ type: 'signup' }) });
      }
      return route.fulfill({ status: 404 });
    });
    await page.goto('https://measurement.test/medicion/');
    await page.locator('input[name="email"]').fill('owner@example.com');
    await page.getByRole('button', { name: 'Enviar código' }).click();
    await page.locator('input[name="code"]').fill('123456');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.locator('#mfa').waitFor({ state: 'visible' });
    await page.locator('input[name="totp"]').fill('123456');
    await page.getByRole('button', { name: 'Verificar autenticador' }).click();
    assert.equal(await page.getByRole('button', { name: 'Solicitar otro código por correo' }).isVisible(), true);
    await page.getByRole('button', { name: 'Solicitar otro código por correo' }).click();
    await page.locator('#login').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#login').isVisible(), true);
    assert.equal(await page.locator('#mfa').isVisible(), false);
  } finally { await browser.close(); }
});

test('presentation isolates one site and empty sites never show invented zeroes', { skip: process.platform !== 'darwin' }, async () => {
  const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage();
    const html = await readFile(new URL('../src/measurement/dashboard.html', import.meta.url), 'utf8');
    const data = {
      sites: [{ id: 'ana', slug: 'dra-ana-mora', name: 'Dra. Ana Mora', active: true }, { id: 'fernanda', slug: 'dra-fernanda-suaste', name: 'Dra. Fernanda Suaste', active: false }],
      daily: [{ site_id: 'ana', day: '2026-11-15', visits: 12, contact_clicks: 3, form_submits: 1 }],
      sources: [{ site_id: 'ana', source: 'google', medium: 'organic', campaign: null, visits: 12, contact_clicks: 3 }],
      funnel: [],
      actions: [{ site_id: 'ana', day: '2026-11-15', path: '/preguntas-frecuentes', name: 'section_view', label: 'faq', events: 4 }, { site_id: 'ana', day: '2026-11-15', path: '/', name: 'agenda_click', label: 'booking', events: 2 }],
      pages: [{ site_id: 'ana', day: '2026-11-15', path: '/', page_views: 14, visits: 12 }, { site_id: 'fernanda', day: '2026-11-15', path: '/', page_views: 2, visits: 2 }],
      transitions: [{ site_id: 'ana', day: '2026-11-15', from_path: '/', to_path: '/preguntas-frecuentes', transitions: 3 }],
      external: [{ site_id: 'ana', day: '2026-11-15', provider: 'search_console', campaign_ref: null, metric: 'clicks', value: 7 }],
      connections: [{ site_id: 'ana', provider: 'search_console', last_synced_at: '2026-11-15T12:00:00Z', last_error: null }],
    };
    let loggedIn = true;
    await page.context().addCookies([{ name: 'orkesta_measurement_session', value: 'owner-token', domain: 'measurement.test', path: '/' }]);
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/assets/dashboard-view.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: view });
      if (url.pathname === '/assets/dashboard.js') return route.fulfill({ status: 200, contentType: 'text/javascript', body: dashboardScript });
      if (url.pathname === '/assets/dashboard-view.css') return route.fulfill({ status: 200, contentType: 'text/css', body: viewCss });
      if (url.pathname === '/medicion/') return route.fulfill({ status: 200, contentType: 'text/html', body: html });
      if (url.pathname === '/api/measurement-dashboard') return route.fulfill({ status: loggedIn ? 200 : 401, contentType: 'application/json', body: JSON.stringify(data) });
      if (url.pathname === '/api/measurement-session') { if (route.request().method() === 'DELETE') loggedIn = false; return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }); }
      return route.fulfill({ status: 404 });
    });
    await page.goto('https://measurement.test/medicion/');
    assert.match(await page.locator('.mv-card').filter({ hasText: 'Páginas visitadas' }).innerText(), /Dra\. Ana Mora/);
    assert.match(await page.locator('.mv-card').filter({ hasText: 'Páginas visitadas' }).innerText(), /Dra\. Fernanda Suaste/);
    await page.locator('#site').selectOption('ana');
    assert.match(await page.locator('.mv-grid').innerText(), /12/);
    assert.match(await page.locator('.mv-grid').innerText(), /Reservas verificadas\s*Aún sin datos/);
    assert.match(await page.locator('.mv-card').filter({ hasText: 'Páginas visitadas' }).innerText(), /14/);
    assert.match(await page.locator('.mv-card').filter({ hasText: 'Entre páginas' }).innerText(), /preguntas-frecuentes/);
    assert.match(await page.locator('.mv-card').filter({ hasText: 'Rutas y acciones' }).innerText(), /preguntas-frecuentes/);
    assert.match(await page.locator('.mv-card').filter({ hasText: 'Rutas y acciones' }).innerText(), /agenda_click/);
    assert.match(await page.locator('.mv-card').filter({ hasText: 'Métricas importadas' }).innerText(), /Google Search Console/);
    await page.getByRole('button', { name: 'Presentar este sitio' }).click();
    assert.equal(await page.locator('#site').isVisible(), false);
    assert.doesNotMatch(await page.locator('body').innerText(), /Fernanda Suaste/);
    assert.match(await page.locator('body').innerText(), /Dra\. Ana Mora/);
    await page.getByRole('button', { name: 'Salir de presentación' }).click();
    assert.equal(await page.locator('#site').isVisible(), true);
    await page.locator('#site').selectOption('fernanda');
    assert.match(await page.locator('.mv-grid').innerText(), /Aún sin datos/);
    assert.match(await page.locator('.mv-grid').innerText(), /Reservas verificadas/);
    assert.match(await page.locator('#results').innerText(), /inactiva/i);
    assert.doesNotMatch(await page.locator('.mv-badge').innerText(), /aún no mide/i);
    await page.setViewportSize({ width: 375, height: 812 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.locator('#site').focus();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'site');
    await page.getByRole('button', { name: 'Cerrar sesión' }).click();
    await page.locator('#results').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#results').isVisible(), false);
    assert.equal(await page.locator('#login').isVisible(), true);
  } finally {
    await browser.close();
  }
});
