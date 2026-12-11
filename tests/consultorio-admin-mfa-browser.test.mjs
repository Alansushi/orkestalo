import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

for (const enrolled of [true, false]) {
  test(`admin without a second factor is asked for the authenticator (${enrolled ? 'already enrolled' : 'first enrollment'})`, { skip: process.platform !== 'darwin' }, async () => {
    const browser = await chromium.launch({ executablePath:chrome, headless:true, args:['--no-sandbox'] });
    try {
      const page = await browser.newPage();
      const html = await readFile(new URL('../public/consultorio/index.html', import.meta.url), 'utf8');
      const js = await readFile(new URL('../public/assets/consultorio.js', import.meta.url), 'utf8');
      const css = await readFile(new URL('../public/assets/consultorio.css', import.meta.url), 'utf8');
      const errors = [], calls = []; let verified = false;
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(() => sessionStorage.setItem('consultorio_session', JSON.stringify({ access_token:'aal1-token' })));
      await page.route('**/*', async route => {
        const url = new URL(route.request().url()), method = route.request().method();
        if (url.pathname === '/consultorio/') return route.fulfill({ contentType:'text/html', body:html });
        if (url.pathname === '/assets/consultorio.js') return route.fulfill({ contentType:'application/javascript', body:js });
        if (url.pathname === '/assets/consultorio.css') return route.fulfill({ contentType:'text/css', body:css });
        if (url.pathname === '/api/consultorio-misc') return route.fulfill({ json:{ url:'https://auth.test', key:'public' } });
        if (url.host === 'auth.test') {
          calls.push(`${method} ${url.pathname} ${route.request().headers().authorization}`);
          if (url.pathname === '/auth/v1/user') return route.fulfill({ json:{ factors:enrolled ? [{ id:'factor-1', factor_type:'totp', status:'verified' }] : [{ id:'stale', factor_type:'totp', status:'unverified' }] } });
          if (url.pathname === '/auth/v1/factors/stale' && method === 'DELETE') return route.fulfill({ json:{} });
          if (url.pathname === '/auth/v1/factors' && method === 'POST') return route.fulfill({ json:{ id:'factor-1', totp:{ qr_code:'data:image/svg+xml;base64,dGVzdA==', secret:'ABCDEF' } } });
          if (url.pathname === '/auth/v1/factors/factor-1/challenge') return route.fulfill({ json:{ id:'challenge-1' } });
          if (url.pathname === '/auth/v1/factors/factor-1/verify') { assert.deepEqual(JSON.parse(route.request().postData()), { challenge_id:'challenge-1', code:'123456' }); verified = true; return route.fulfill({ json:{ access_token:'aal2-token', refresh_token:'r' } }); }
          return route.fulfill({ status:404, json:{} });
        }
        if (url.pathname === '/api/consultorio' && url.searchParams.get('action') === 'clinics') return route.fulfill({ json:{ clinics:[] } });
        if (url.pathname === '/api/consultorio' && url.searchParams.get('action') === 'admin-list') {
          return verified && route.request().headers().authorization === 'Bearer aal2-token' ? route.fulfill({ json:{ invitations:[] } }) : route.fulfill({ status:403, json:{ error:'Activa la verificación en dos pasos para administrar', mfa:'required' } });
        }
        return route.fulfill({ status:404, body:'' });
      });
      await page.goto('https://clinic.test/consultorio/');
      await page.locator('#admin-mfa').waitFor({ state:'visible' });
      assert.equal(await page.locator('#admin-panel').isVisible(), false);
      if (!enrolled) { await page.locator('#admin-mfa-secret:has-text("ABCDEF")').waitFor(); assert.equal(await page.locator('#admin-mfa-setup').isVisible(), true); assert.ok(calls.some(call => call.startsWith('DELETE /auth/v1/factors/stale'))); }
      else { while (!calls.length) await new Promise(resolve => setTimeout(resolve, 20)); await new Promise(resolve => setTimeout(resolve, 150)); assert.equal(await page.locator('#admin-mfa-setup').isVisible(), false); }
      assert.ok(calls.every(call => call.endsWith('Bearer aal1-token')));
      await page.locator('#admin-mfa-form [name="code"]').fill('123456');
      await page.locator('#admin-mfa-form button').click();
      await page.locator('#admin-panel').waitFor({ state:'visible' });
      assert.equal(await page.locator('#admin-mfa').isVisible(), false);
      assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem('consultorio_session')).access_token), 'aal2-token');
      assert.deepEqual(errors, []);
    } finally { await browser.close(); }
  });
}
