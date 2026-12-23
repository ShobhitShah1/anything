import { instagramMediaUrl } from './instagram.ts';

export const INSTAGRAM_EMBED_BASE_URL = 'https://anything.universallabs.space/';
const OEMBED_ENDPOINT = 'https://graph.facebook.com/v27.0/instagram_oembed';
const CACHE_TTL = 60_000;
const MAX_HTML_LENGTH = 100_000;
const cache = new Map<string, { html: string; expires: number }>();
const pending = new Map<string, Promise<string>>();
let retryAfter = 0;

function retryDelay(value: string | null) {
  if (value) {
    const seconds = Number(value);
    const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
    if (Number.isFinite(delay) && delay > 0) return delay;
  }

  return 60_000;
}

function cooldownMessage() {
  return 'Instagram is temporarily rate limited. Your link is saved; try again later.';
}

/**
 * Meta's oEmbed endpoint is for displaying the official embed, not extracting
 * detached captions, account data, photos, videos, or engagement counts.
 * Keep its HTML in memory briefly and never sync or persist it.
 */
export function fetchInstagramEmbed(value: string): Promise<string> {
  const url = instagramMediaUrl(value);
  if (!url) return Promise.reject(new Error('Use a direct Instagram post or reel link.'));
  const cached = cache.get(url);
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached.html);
  const running = pending.get(url);
  if (running) return running;
  if (Date.now() < retryAfter) return Promise.reject(new Error(cooldownMessage()));

  const request = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const params = new URLSearchParams({
        url,
        hidecaption: 'false',
        omitscript: 'false',
      });
      const response = await fetch(`${OEMBED_ENDPOINT}?${params}`, {
        signal: controller.signal,
        credentials: 'omit',
        redirect: 'error',
        headers: { Accept: 'application/json' },
      });
      let data: {
        html?: unknown;
        provider_name?: unknown;
        error?: { code?: number };
      } = {};
      try {
        data = (await response.json()) || {};
      } catch {
        // A non-JSON error must not become an HTML preview.
      }
      if (response.status === 429 || [4, 17, 32, 613].includes(data.error?.code ?? 0)) {
        retryAfter = Date.now() + retryDelay(response.headers.get('Retry-After'));
        throw new Error(cooldownMessage());
      }
      if (!response.ok || data.error)
        throw new Error(
          'Instagram could not display this post. It may be private, removed, or embedding may be disabled.',
        );
      if (
        data.provider_name !== 'Instagram' ||
        typeof data.html !== 'string' ||
        !data.html.trim() ||
        data.html.length > MAX_HTML_LENGTH
      )
        throw new Error('Instagram did not return a usable embed.');
      cache.delete(url);
      cache.set(url, { html: data.html, expires: Date.now() + CACHE_TTL });
      if (cache.size > 12) cache.delete(cache.keys().next().value!);

      return data.html;
    } catch (error) {
      if (controller.signal.aborted)
        throw new Error('Instagram preview timed out. Your link is still saved.');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  })().finally(() => pending.delete(url));
  pending.set(url, request);

  return request;
}

/** No app credentials, user content, or native message bridge are passed into this document. */
export function instagramEmbedDocument(embedHtml: string) {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src https://www.instagram.com https://platform.instagram.com; style-src 'unsafe-inline'; img-src https://www.instagram.com https://*.cdninstagram.com https://*.fbcdn.net data:; frame-src https://www.instagram.com https://platform.instagram.com; connect-src https://www.instagram.com https://platform.instagram.com; base-uri 'none'; form-action 'none'">
<style>body{margin:0;background:#fff;width:100%;} .instagram-media{min-width:0!important;max-width:100%!important;width:100%!important;margin:0!important;}</style>
</head><body>${embedHtml}</body></html>`;
}

export function allowInstagramEmbedNavigation(value: string, permalink: string) {
  if (value === 'about:blank' || value === INSTAGRAM_EMBED_BASE_URL) return true;
  try {
    const target = new URL(value);
    const canonical = instagramMediaUrl(permalink);
    if (
      !canonical ||
      !['https://www.instagram.com', 'https://platform.instagram.com'].includes(target.origin)
    )
      return false;
    const prefix = new URL(canonical).pathname;

    return [
      `${prefix}embed`,
      `${prefix}embed/`,
      `${prefix}embed/captioned`,
      `${prefix}embed/captioned/`,
    ].includes(target.pathname);
  } catch {
    return false;
  }
}
