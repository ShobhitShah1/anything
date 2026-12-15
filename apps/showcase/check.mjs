import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { safeWebUrl, safeEmail, legalReady } from './public/shared.js';
import { policyNames, renderLegalPage } from './render-legal.mjs';
const root = resolve(import.meta.dirname, 'public');
const config = JSON.parse(
  (await readFile(resolve(root, 'site-config.json'), 'utf8')).replace(/^\uFEFF/, ''),
);
assert.equal(safeWebUrl('javascript:alert(1)'), null);
assert.equal(safeWebUrl('https://user:password@example.com'), null);
assert.equal(safeWebUrl('http://example.com'), null);
assert.equal(safeWebUrl('https://example.com/app'), 'https://example.com/app');
assert.equal(safeEmail('hello@example.com\r\nBcc:other@example.com'), null);
assert.equal(safeEmail('hello@example.com'), 'hello@example.com');
assert.equal(legalReady({ legal: { publicationReady: true }, operator: {} }), false);
if (config.legal.publicationReady)
  assert.ok(legalReady(config), 'Release policies require operator identity, country and contact.');
for (const value of Object.values(config.links))
  if (value) assert.ok(safeWebUrl(value), 'Public links must be credential-free HTTPS URLs.');
for (const page of ['privacy', 'terms', 'permissions', 'delete-account'])
  assert.ok(config.pages[page]?.sections?.length);
for (const [key, title] of Object.entries(policyNames)) {
  const html = await readFile(resolve(root, `${key}.html`), 'utf8');
  assert.equal(
    html,
    renderLegalPage(config, key),
    `Run node apps/showcase/render-legal.mjs after editing ${key} policy settings.`,
  );
  assert.ok(html.includes(`<h1>${title.replaceAll('&', '&amp;')}</h1>`));
  assert.ok(!html.includes('Enable JavaScript to read'));
}
const untrusted = structuredClone(config);
untrusted.pages.privacy.sections[0].paragraphs = ['<script>alert("unsafe")</script>'];
untrusted.pages.privacy.sections[0].link = { href: 'javascript:alert(1)', label: 'Unsafe' };
const escaped = renderLegalPage(untrusted, 'privacy');
assert.ok(escaped.includes('&lt;script&gt;'));
assert.ok(!escaped.includes('<script>') && !escaped.includes('javascript:'));
const deletion = structuredClone(config);
deletion.operator.privacyEmail = 'privacy@example.com';
deletion.legal.accountDeletionRequestsEnabled = false;
assert.ok(!renderLegalPage(deletion, 'delete-account').includes('?subject='));
deletion.legal.accountDeletionRequestsEnabled = true;
assert.ok(
  renderLegalPage(deletion, 'delete-account').includes('mailto:privacy@example.com?subject='),
);
async function listHtmlFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) files.push(...(await listHtmlFiles(full)));
    else if (entry.name.endsWith('.html')) files.push(full);
  }
  return files;
}

for (const fullPath of await listHtmlFiles(root)) {
  const html = await readFile(fullPath, 'utf8');
  assert.match(html, /<title>/);
  assert.match(html, /name="viewport"/);
  const canonicalMatch = html.match(/<link[^>]*rel="canonical"[^>]*href="([^"]+)"/i);
  if (canonicalMatch) {
    assert.ok(
      !canonicalMatch[1].endsWith('.html'),
      `${fullPath}: canonical URL should use extensionless Pretty URL: ${canonicalMatch[1]}`,
    );
  }
  for (const [, reference] of html.matchAll(/(?:href|src)="([^"#]+)"/g)) {
    if (/^(https?:|mailto:|data:)/.test(reference)) continue;
    const cleanRef = reference.split(/[?#]/)[0];
    let targetPath;
    if (cleanRef === '/') continue;
    if (cleanRef.startsWith('/about/')) {
      targetPath = resolve(root, cleanRef.slice('/about/'.length) || '.');
    } else if (cleanRef.startsWith('/')) {
      continue;
    } else {
      targetPath = resolve(dirname(fullPath), cleanRef);
    }
    const exists = async (p) => {
      try {
        const info = await stat(p);
        return info.isFile() || info.isDirectory();
      } catch {
        return false;
      }
    };

    assert.ok(
      (await exists(targetPath)) || (await exists(`${targetPath}.html`)),
      `${fullPath}: missing ${reference}`,
    );
  }
}
console.log('Website checks passed: links/assets, policy completeness gates, URL/email safety.');
console.log(
  legalReady(config)
    ? 'Legal release flag enabled; operator must still review policy accuracy.'
    : 'Legal pages remain explicitly draft until release details are configured.',
);
