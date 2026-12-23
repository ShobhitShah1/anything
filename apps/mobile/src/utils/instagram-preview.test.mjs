import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instagramMediaUrl } from '../shared/utils/instagram.ts';
import {
  getImmediateLinkPreview,
  fetchLinkPreview,
  normalizeUrl,
} from '../shared/utils/fetchPreview.ts';
import { parseSocialUrl } from '../shared/utils/storage.ts';
import { findDuplicateItem } from '../shared/utils/clipboard.ts';
import {
  allowInstagramEmbedNavigation,
  fetchInstagramEmbed,
  instagramEmbedDocument,
  INSTAGRAM_EMBED_BASE_URL,
} from '../shared/utils/instagramEmbed.ts';

test('canonicalizes real media URLs without guessing an author or transmitting tracking parameters', () => {
  assert.equal(
    normalizeUrl('https://www.instagram.com/p/AbC_12/?igsh=secret#comment'),
    'https://www.instagram.com/p/AbC_12/',
  );
  assert.equal(
    instagramMediaUrl('instagram.com/creator/reel/X-yZ?utm_source=ig'),
    'https://www.instagram.com/reel/X-yZ/',
  );
  assert.equal(
    instagramMediaUrl('https://m.instagram.com/tv/Legacy12'),
    'https://www.instagram.com/tv/Legacy12/',
  );
  const info = parseSocialUrl('https://instagram.com/reel/abc123?igsh=abc');
  assert.equal(info.detectedType, 'instagram_post');
  assert.equal(info.extractedInfo.title, 'Instagram reel');
  assert.equal(info.extractedInfo.handle, undefined);
  for (const url of [
    'https://www.instagram.com/profile/',
    'https://www.instagram.com/stories/p/123/',
    'https://www.instagram.com/share/reel/abc/',
    'https://www.instagram.com/p/abc/extra',
    'https://instagram.com.evil.example/p/abc',
    'https://evil@instagram.com/p/abc',
    'https://instagram.com:8080/p/abc',
  ]) {
    assert.equal(instagramMediaUrl(url), undefined, url);
    assert.equal(parseSocialUrl(url).detectedType, 'link', url);
  }
  const item = { id: 'one', postUrl: 'https://instagram.com/p/AbC_12/?igsh=old' };
  assert.equal(findDuplicateItem('https://www.instagram.com/p/AbC_12/?igsh=new', [item]), item);
});

test('saving Instagram URLs is local and does not invoke generic preview providers', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected request');
  });
  const post = await fetchLinkPreview('https://www.instagram.com/reel/preview12/?igsh=ignored');
  assert.equal(post.title, 'Instagram reel');
  assert.equal(post.publisher, 'Instagram');
  assert.equal(post.author, undefined);
  assert.equal(post.imageUrl, undefined);
  assert.equal(post.error, undefined);
  assert.equal(getImmediateLinkPreview('https://www.instagram.com/reel/preview12/').url, post.url);
  assert.equal((await fetchLinkPreview('https://instagram.com/profile/')).title, 'Instagram');
  assert.equal(fetch.mock.callCount(), 0);
});

test('uses official tokenless oEmbed for display, shares concurrent requests and does not extract fields', async (t) => {
  const html =
    '<blockquote class="instagram-media">Official post</blockquote><script async src="//platform.instagram.com/en_US/embeds.js"></script>';
  const fetch = t.mock.method(globalThis, 'fetch', async (value, options) => {
    const request = new URL(value);
    assert.equal(request.origin, 'https://graph.facebook.com');
    assert.equal(request.pathname, '/v27.0/instagram_oembed');
    assert.equal(request.searchParams.get('url'), 'https://www.instagram.com/p/embed12/');
    assert.equal(request.searchParams.has('access_token'), false);
    assert.equal(request.searchParams.get('hidecaption'), 'false');
    assert.equal(options.credentials, 'omit');

    return Response.json({ provider_name: 'Instagram', html, author_name: 'ignored' });
  });
  const first = fetchInstagramEmbed('https://instagram.com/p/embed12/?igsh=remove');
  assert.equal(fetchInstagramEmbed('https://www.instagram.com/p/embed12/'), first);
  assert.equal(await first, html);
  assert.equal(await fetchInstagramEmbed('https://instagram.com/p/embed12/'), html);
  assert.equal(fetch.mock.callCount(), 1);
  const document = instagramEmbedDocument(html);
  assert.match(document, /Content-Security-Policy/);
  assert.match(
    document,
    /script-src https:\/\/www\.instagram\.com https:\/\/platform\.instagram\.com/,
  );
  assert.ok(document.includes(html));
});

test('unavailable, private, and malformed responses are not replaced by scraper output', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 100 } }, { status: 400 }),
  );
  await assert.rejects(fetchInstagramEmbed('https://instagram.com/p/private12/'), /private/);
  await assert.rejects(fetchInstagramEmbed('https://instagram.com/share/reel/redirect/'), /direct/);
  assert.equal(fetch.mock.callCount(), 1);
  fetch.mock.mockImplementation(async () =>
    Response.json({ provider_name: 'Other', html: '<html/>' }),
  );
  await assert.rejects(
    fetchInstagramEmbed('https://instagram.com/p/wrong-provider/'),
    /usable embed/,
  );
});

test('embed navigation is limited to the same media, not scripts, sign-in or arbitrary destinations', () => {
  const post = 'https://www.instagram.com/p/abc/';
  assert.equal(allowInstagramEmbedNavigation(INSTAGRAM_EMBED_BASE_URL, post), true);
  assert.equal(
    allowInstagramEmbedNavigation('https://www.instagram.com/p/abc/embed/captioned/?x=1', post),
    true,
  );
  for (const url of [
    'https://www.instagram.com/p/another/embed/',
    'https://www.instagram.com/accounts/login/',
    'https://www.instagram.com/p/abc/',
    'https://instagram.com.evil.example/p/abc/embed/',
    'file:///private',
    'javascript:alert(1)',
  ])
    assert.equal(allowInstagramEmbedNavigation(url, post), false, url);
});

test('rate limits are respected without retrying or switching providers', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ error: { code: 4 } }, { status: 429, headers: { 'Retry-After': '120' } }),
  );
  await assert.rejects(fetchInstagramEmbed('https://instagram.com/p/rate12/'), /rate limited/);
  await assert.rejects(fetchInstagramEmbed('https://instagram.com/p/another12/'), /rate limited/);
  assert.equal(fetch.mock.callCount(), 1);
});
