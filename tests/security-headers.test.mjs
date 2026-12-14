import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';

const publicDir = new URL('../public/', import.meta.url);
async function htmlFiles(dir = publicDir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const next = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
    if (entry.isDirectory()) out.push(...await htmlFiles(next));
    else if (entry.name.endsWith('.html')) out.push(next);
  }
  return out;
}

test('no public HTML contains inline executable scripts or inline event handlers', async () => {
  const files = await htmlFiles();
  assert.ok(files.length > 10);
  for (const file of files) {
    const html = await readFile(file, 'utf8');
    for (const [, attributes, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (/type="application\/ld\+json"/.test(attributes)) continue;
      assert.match(attributes, /\ssrc="\/assets\/[^"]+"/, `${file.pathname} has an inline script`);
      assert.equal(body.trim(), '', `${file.pathname} has a script with src and inline code`);
    }
    assert.doesNotMatch(html, /<[a-z][^>]*\son[a-z]+\s*=/i, `${file.pathname} has an inline event handler`);
    assert.doesNotMatch(html, /javascript:/i, `${file.pathname} has a javascript: URL`);
  }
});

test('CSP is enforced (not report-only) and allows only same-origin scripts plus the Supabase auth host', async () => {
  const config = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const headers = config.headers.find(({ source }) => source === '/(.*)').headers;
  assert.equal(headers.some(({ key }) => key.toLowerCase() === 'content-security-policy-report-only'), false);
  const csp = headers.find(({ key }) => key === 'Content-Security-Policy')?.value;
  assert.ok(csp, 'Content-Security-Policy header is missing');
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /connect-src 'self' https:\/\/[a-z0-9]+\.supabase\.co;/);
  assert.doesNotMatch(csp, /script-src[^;]*unsafe/);
});

test('the dashboard script ships as one narrow public asset', async () => {
  const html = await readFile(new URL('../public/medicion/index.html', import.meta.url), 'utf8');
  assert.match(html, /<script type="module" src="\/assets\/dashboard\.js"><\/script>/);
  await readFile(new URL('../public/assets/dashboard.js', import.meta.url), 'utf8');
});
