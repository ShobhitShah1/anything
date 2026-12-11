import type { SavedItem } from '../types';

export type InlineMarkdownToken =
  | { kind: 'text'; text: string }
  | { kind: 'bold'; text: string }
  | { kind: 'italic'; text: string }
  | { kind: 'strike'; text: string }
  | { kind: 'code'; text: string };

const INLINE_MARKDOWN_PATTERN =
  /!\[([^\]\n]*)\]\([^)\n]+\)|\[([^\]\n]+)\]\([^)\n]+\)|`([^`\n]+)`|\*\*([^*\n]+)\*\*|__([^_\n]+)__|~~([^~\n]+)~~|\*([^*\s][^*\n]*?[^*\s]|[^*\s])\*|(?<![\p{L}\p{N}_])_([^_\s][^_\n]*?[^_\s]|[^_\s])_(?![\p{L}\p{N}_])/gu;

export function parseInlineMarkdown(value: string): InlineMarkdownToken[] {
  const tokens: InlineMarkdownToken[] = [];
  let cursor = 0;

  for (const match of value.matchAll(INLINE_MARKDOWN_PATTERN)) {
    const start = match.index ?? 0;

    if (start > cursor) tokens.push({ kind: 'text', text: value.slice(cursor, start) });
    if (match[1] !== undefined) tokens.push({ kind: 'text', text: match[1] });
    else if (match[2] !== undefined) tokens.push({ kind: 'text', text: match[2] });
    else if (match[3] !== undefined) tokens.push({ kind: 'code', text: match[3] });
    else if (match[4] !== undefined) tokens.push({ kind: 'bold', text: match[4] });
    else if (match[5] !== undefined) tokens.push({ kind: 'bold', text: match[5] });
    else if (match[6] !== undefined) tokens.push({ kind: 'strike', text: match[6] });
    else if (match[7] !== undefined) tokens.push({ kind: 'italic', text: match[7] });
    else if (match[8] !== undefined) tokens.push({ kind: 'italic', text: match[8] });
    cursor = start + match[0].length;
  }

  if (cursor < value.length) tokens.push({ kind: 'text', text: value.slice(cursor) });

  return tokens.length ? tokens : [{ kind: 'text', text: value }];
}

export function stripMarkdownFormatting(value: string): string {
  const withoutPrefixes = value
    .replace(/^\uFEFF/, '')
    .trimStart()
    .replace(/^(?:#{1,6}\s+|>\s+|[-*+]\s+|\d+\.\s+)/, '');

  return parseInlineMarkdown(withoutPrefixes)
    .map((token) => token.text)
    .join('')
    .trim();
}

export function markdownTitleFromContent(content: string, maxLength = 90): string {
  const firstLine =
    content
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .find(Boolean) || '';
  const cleaned = stripMarkdownFormatting(firstLine);

  return cleaned.slice(0, maxLength).trim();
}

export function markdownTitleMatchesContent(title: string, content: string): boolean {
  const plainTitle = stripMarkdownFormatting(title);

  if (!plainTitle) return true;

  const firstLine =
    content
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/u)
      .map((line) => line.trim())
      .find(Boolean) || '';
  const plainOpening = stripMarkdownFormatting(firstLine);

  if (!plainOpening) return false;

  const trimmedTitle = plainTitle.replace(/…$/, '');

  return (
    plainTitle === plainOpening ||
    (plainTitle.length >= 85 && plainOpening.startsWith(trimmedTitle))
  );
}

export function noteTitleFromContent(content: string): string {
  const firstLine = content.trim().split(/\r?\n/u, 1)[0]?.trim() || '';

  return firstLine
    ? firstLine.length > 72
      ? `${firstLine.slice(0, 69).trimEnd()}…`
      : firstLine
    : 'Note';
}

export function noteBodyAfterTitle(content: string, title: string): string {
  return noteTitleFromContent(content) === title
    ? content.trimStart().split(/\r?\n/u).slice(1).join('\n').trim()
    : content;
}

export function getItemTitle(item: SavedItem): string {
  if (item.type === 'note' && (!item.title.trim() || item.title.trim().toLowerCase() === 'note'))
    return noteTitleFromContent(item.content || '');

  if (
    item.type === 'reddit_post' &&
    (!item.title.trim() ||
      ['reddit', 'reddit post', item.subreddit.toLowerCase()].includes(
        item.title.trim().toLowerCase(),
      ))
  ) {
    const slug = item.postUrl.match(/\/comments\/[^/]+\/([^/?#]+)/i)?.[1];

    if (slug) {
      let title = slug;

      try {
        title = decodeURIComponent(title);
      } catch {
        // Keep the URL slug readable even if it contains malformed escapes.
      }

      const readable = title
        .replace(/[-_]+/g, ' ')
        .trim()
        .replace(/^./, (value) => value.toUpperCase());

      return readable || 'Reddit post';
    }

    return 'Reddit post';
  }

  if (item.type !== 'link' || (item.title.trim() && !/^https?:\/\/\S+$/i.test(item.title.trim())))
    return item.title;
  try {
    return new URL(item.url).hostname.replace(/^www\./, '');
  } catch {
    return item.domain || 'Saved link';
  }
}
