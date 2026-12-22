import type { SavedItem } from '../types';

export function matchesSaveSearch(item: SavedItem, query: string): boolean {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return true;

  const parts: string[] = [item.title || '', ...(item.tags || []), item.type];
  if ('content' in item && item.content) parts.push(item.content);
  if ('description' in item && item.description) parts.push(item.description);
  if ('caption' in item && item.caption) parts.push(item.caption);
  if ('url' in item && item.url) parts.push(item.url);
  if ('domain' in item && item.domain) parts.push(item.domain);
  if ('postUrl' in item && item.postUrl) parts.push(item.postUrl);
  if ('authorName' in item && item.authorName) parts.push(item.authorName);
  if ('authorHandle' in item && item.authorHandle) parts.push(item.authorHandle);
  if ('subreddit' in item && item.subreddit) parts.push(item.subreddit);
  if ('author' in item && item.author) parts.push(item.author);
  if ('flair' in item && item.flair) parts.push(item.flair);
  if ('handle' in item && item.handle) parts.push(item.handle);
  if ('language' in item && item.language) parts.push(item.language);
  if ('code' in item && item.code) parts.push(item.code);
  if ('username' in item && item.username) parts.push(item.username);
  if ('notes' in item && item.notes) parts.push(item.notes);
  if ('category' in item && item.category) parts.push(item.category.replace(/_/g, ' '));
  if ('checklist' in item && item.checklist?.length) {
    parts.push(...item.checklist.map((entry) => entry.text));
  }
  if ('files' in item && item.files?.length) {
    for (const file of item.files) {
      parts.push(file.path, file.language, file.code);
    }
  }

  const haystack = parts.join(' ').toLowerCase();
  const tokens = trimmed.split(/\s+/u).filter(Boolean);
  return tokens.every((token) =>
    token.startsWith('#') && token.length > 1
      ? item.tags?.some((tag) => tag.toLowerCase().includes(token.slice(1))) || haystack.includes(token)
      : haystack.includes(token),
  );
}

export function itemText(item: SavedItem): string {
  switch (item.type) {
    case 'code':
      return item.code;
    case 'secret':
      return item.secretValue;
    case 'credential':
      return '';
    case 'image':
      return item.caption || '';
    case 'link':
      return item.description || '';
    case 'instagram_post':
      return item.caption;
    default:
      return item.content;
  }
}

export function itemUrl(item: SavedItem): string | undefined {
  return 'url' in item
    ? item.url
    : 'postUrl' in item
      ? item.postUrl
      : item.type === 'image' && /^https?:/.test(item.imageUrl)
        ? item.imageUrl
        : undefined;
}

export function linkPlatform(value: string): string | undefined {
  let hostname: string;

  try {
    hostname = new URL(value).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return undefined;
  }

  const platforms: Record<string, string> = {
    'x.com': 'X',
    'twitter.com': 'X',
    'instagram.com': 'Instagram',
    'reddit.com': 'Reddit',
    'youtube.com': 'YouTube',
    'youtu.be': 'YouTube',
    'tiktok.com': 'TikTok',
    'facebook.com': 'Facebook',
    'threads.net': 'Threads',
    'linkedin.com': 'LinkedIn',
    'pinterest.com': 'Pinterest',
    'twitch.tv': 'Twitch',
    'spotify.com': 'Spotify',
    'github.com': 'GitHub',
  };

  return Object.entries(platforms).find(
    ([domain]) => hostname === domain || hostname.endsWith(`.${domain}`),
  )?.[1];
}

export function itemImage(item: SavedItem): string | undefined {
  return (
    item.attachments?.[0]?.url ||
    ('imageUrl' in item ? item.imageUrl : item.type === 'link' ? item.previewImage : undefined)
  );
}

export function imageSet(item: SavedItem): { url: string; aspectRatio?: number }[] {
  if (item.attachments?.length) {
    return item.attachments;
  }
  if (item.type === 'image') {
    const list: { url: string; aspectRatio?: number }[] = [];
    if (item.imageUrl) {
      list.push({ url: item.imageUrl, aspectRatio: item.mediaAspectRatio });
    }
    if (item.additionalImages?.length) {
      list.push(...item.additionalImages);
    }
    return list;
  }
  if ('imageUrl' in item && item.imageUrl) {
    return [{ url: item.imageUrl, aspectRatio: item.mediaAspectRatio }];
  }
  if (item.type === 'link' && item.previewImage) {
    return [{ url: item.previewImage, aspectRatio: item.mediaAspectRatio }];
  }
  return [];
}

export function typeLabel(item: SavedItem): string {
  return {
    x_post: 'X post',
    reddit_post: 'Reddit',
    instagram_post: 'Instagram',
    link: 'Link',
    image: 'Image',
    note: 'Note',
    code: 'Code',
    markdown: 'Markdown',
    secret: 'Secret',
    credential: 'Credential',
  }[item.type];
}

export async function downloadImageFile(url: string, filename = 'anything-image'): Promise<boolean> {
  if (!url) return false;
  const safeName = filename.replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '') || 'image';

  if (url.startsWith('data:')) {
    const link = document.createElement('a');
    link.href = url;
    const ext = url.match(/^data:image\/([a-z0-9+]+);/i)?.[1]?.replace('jpeg', 'jpg') || 'png';
    link.download = `${safeName}.${ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    return true;
  }

  try {
    const response = await fetch(url, { mode: 'cors' });
    if (!response.ok) throw new Error('Download failed');
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const ext = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png';
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `${safeName}.${ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    return true;
  } catch {
    window.open(url, '_blank', 'noopener,noreferrer');
    return false;
  }
}
