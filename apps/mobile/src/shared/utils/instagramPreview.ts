import { instagramMediaUrl } from './instagram.ts';

const entityValues: Record<string, string> = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"',
};

function decodeAttribute(value: string): string {
  return value.replace(
    /&(#x[\da-f]+|#\d+|amp|apos|gt|lt|nbsp|quot);/gi,
    (whole, entity: string) => {
      const key = entity.toLowerCase();
      if (!key.startsWith('#')) return entityValues[key] || whole;
      const code = key.startsWith('#x') ? parseInt(key.slice(2), 16) : Number(key.slice(1));

      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    },
  );
}

function instagramImage(value?: string): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      /(?:^|\.)(?:cdninstagram\.com|fbcdn\.net)$/.test(url.hostname)
    )
      return url.href;
  } catch {
    return undefined;
  }
}

export async function fetchInstagramPreview(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    signal,
    credentials: 'omit',
    redirect: 'error',
    headers: { Accept: 'text/html' },
  });
  if (response.status === 429) throw new Error('Instagram is busy. Try again shortly.');
  if (!response.ok) throw new Error('This Instagram preview is unavailable.');

  const head = (await response.text()).slice(0, 512 * 1024).split(/<\/head\s*>/i, 1)[0];
  const metadata = new Map<string, string>();
  // Read published link-preview tags only. Scripts, page content, and embed HTML are never used.
  const markup = head.replace(/<!--[^]*?-->|<script\b[^>]*>[^]*?<\/script\s*>/gi, '');
  for (const tag of markup.matchAll(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const attributes = new Map<string, string>();
    for (const [, name, doubleQuoted, singleQuoted] of tag[0].matchAll(
      /\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
    )) {
      attributes.set(name.toLowerCase(), decodeAttribute(doubleQuoted ?? singleQuoted).trim());
    }
    const key = attributes.get('property') || attributes.get('name');
    const content = attributes.get('content');
    if (key && content && !metadata.has(key)) metadata.set(key, content);
  }

  const title = metadata.get('og:title');
  const description = metadata.get('og:description');
  const imageUrl =
    instagramImage(metadata.get('og:image')) || instagramImage(metadata.get('twitter:image'));
  if (instagramMediaUrl(metadata.get('og:url') || '') !== url || (!description && !imageUrl)) {
    throw new Error('This Instagram post does not have a public preview.');
  }

  return { title: title?.slice(0, 300), description: description?.slice(0, 2200), imageUrl };
}
