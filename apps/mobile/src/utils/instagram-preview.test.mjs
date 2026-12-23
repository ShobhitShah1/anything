import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instagramMediaUrl } from '../shared/utils/instagram.ts';
import {
  fetchLinkPreview,
  normalizeUrl,
  applyLinkPreview,
} from '../shared/utils/fetchPreview.ts';
import { parseSocialUrl } from '../shared/utils/storage.ts';
import { findDuplicateItem } from '../shared/utils/clipboard.ts';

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

test('fetches and deduplicates public reel metadata with tracking and cookies omitted', async (t) => {
  const canonical = 'https://www.instagram.com/reel/native12/';
  const fetch = t.mock.method(globalThis, 'fetch', async (value, options) => {
    assert.equal(value, canonical);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');

    return new Response(`<head>
      <script>const ignore = '<meta property="og:title" content="Script text">';</script>
      <meta content="${canonical}" property="og:url">
      <meta property="og:title" content="Public reel &amp; preview">
      <meta property="og:description" content="Caption &#x1F680;">
      <meta property="og:image" content="https://scontent.cdninstagram.com/cover.jpg?x=1&amp;y=2">
    </head>`);
  });
  const first = fetchLinkPreview(`${canonical}?igsh=remove`);
  assert.equal(fetchLinkPreview(canonical), first);
  const preview = await first;
  assert.equal(preview.publisher, 'Instagram');
  assert.equal(preview.title, 'Public reel & preview');
  assert.equal(preview.description, 'Caption 🚀');
  assert.equal(preview.imageUrl, 'https://scontent.cdninstagram.com/cover.jpg?x=1&y=2');
  assert.equal(fetch.mock.callCount(), 1);
  const item = {
    type: 'instagram_post',
    title: 'Instagram reel',
    caption: 'My note',
    postUrl: canonical,
  };
  assert.equal(applyLinkPreview(item, preview).caption, 'My note');
  assert.equal(applyLinkPreview(item, preview).imageUrl, preview.imageUrl);
  assert.equal(applyLinkPreview(item, preview).title, preview.title);
});

test('unavailable or unrelated pages leave a usable saved Instagram link', async (t) => {
  const fetch = t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(`<head>
    <meta property="og:url" content="https://www.instagram.com/accounts/login/">
    <meta property="og:image" content="https://scontent.cdninstagram.com/login.jpg">
  </head>`),
  );
  const preview = await fetchLinkPreview('https://www.instagram.com/p/private12/');
  assert.match(preview.error, /public preview/);
  assert.equal(preview.imageUrl, undefined);
  assert.equal(preview.title, 'Instagram post');
  assert.equal((await fetchLinkPreview('https://www.instagram.com/profile/')).error, undefined);
  assert.equal(fetch.mock.callCount(), 1);
});
