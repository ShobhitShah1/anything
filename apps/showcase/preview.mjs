import { renderLegalPages } from './render-legal.mjs';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
await renderLegalPages();
const root = resolve(import.meta.dirname, 'public');
const port = Number(process.env.PORT || 5182);
const localBlogViews = new Map();
const normalizeLocalSlug = (raw) => {
  if (typeof raw !== 'string') return '';
  const slug = raw
    .trim()
    .replace(/^\/+/, '')
    .replace(/\.html$/i, '')
    .toLowerCase();
  return /^[a-z0-9][a-z0-9-]{1,120}$/.test(slug) ? slug : '';
};
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};
createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(reqUrl.pathname);
    if (pathname === '/blog/views') {
      const sendJson = (status, body) =>
        res
          .writeHead(status, {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          })
          .end(JSON.stringify(body));
      if (req.method === 'GET') {
        const slugParam = reqUrl.searchParams.get('slug');
        if (slugParam !== null) {
          const slug = normalizeLocalSlug(slugParam);
          if (!slug) return sendJson(400, { error: 'invalid_request' });
          return sendJson(200, { slug, views: localBlogViews.get(slug) || 0 });
        }
        return sendJson(200, { counts: Object.fromEntries(localBlogViews) });
      }
      if (req.method === 'POST') {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const parsed = JSON.parse(raw || '{}');
        const slug = normalizeLocalSlug(parsed?.slug);
        if (!slug) return sendJson(400, { error: 'invalid_request' });
        const nextViews = (localBlogViews.get(slug) || 0) + 1;
        localBlogViews.set(slug, nextViews);
        return sendJson(200, { slug, views: nextViews });
      }
      return sendJson(405, { error: 'method_not_allowed' });
    }
    let target = resolve(root, `.${pathname}`);
    if (target !== root && !target.startsWith(root + sep)) {
      res.writeHead(403).end();
      return;
    }
    try {
      if ((await stat(target)).isDirectory()) target = resolve(target, 'index.html');
    } catch {
      target = `${target}.html`;
    }
    const data = await readFile(target);
    res
      .writeHead(200, {
        'Content-Type': types[extname(target)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      .end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
}).listen(port, '127.0.0.1', () => console.log(`Anything website: http://127.0.0.1:${port}`));
