/** Only canonical Instagram media permalinks are eligible for official embedding. */
const instagramHosts = new Set(['instagram.com', 'www.instagram.com', 'm.instagram.com']);

function instagramUrl(value: string): URL | undefined {
  try {
    const url = new URL(
      /^https?:\/\//i.test(value.trim()) ? value.trim() : `https://${value.trim()}`,
    );
    if (
      !instagramHosts.has(url.hostname) ||
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.port
    )
      return undefined;

    return url;
  } catch {
    return undefined;
  }
}

export function isInstagramUrl(value: string) {
  return Boolean(instagramUrl(value));
}

export function instagramMediaUrl(value: string): string | undefined {
  const url = instagramUrl(value);
  // Instagram also shares username-prefixed permalinks. Do not treat profile,
  // story, share redirect, or arbitrary paths as posts.
  if (!url || /^\/(?:share|stories|accounts|explore|direct)\//i.test(url.pathname))
    return undefined;
  const match = url.pathname.match(
    /^\/(?:[a-zA-Z0-9_.]+\/)?(p|reel|tv)\/([A-Za-z0-9_-]{1,128})\/?$/,
  );
  if (!match) return undefined;

  return `https://www.instagram.com/${match[1]}/${match[2]}/`;
}

export function instagramMediaTitle(value: string) {
  const path = instagramMediaUrl(value);

  return path?.includes('/reel/') ? 'Instagram reel' : path ? 'Instagram post' : 'Instagram';
}
