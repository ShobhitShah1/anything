import type { Folder, SavedItem } from '../shared/types';
import {
  getItemTitle,
  markdownTitleMatchesContent,
  noteBodyAfterTitle,
  stripMarkdownFormatting,
} from '../shared/utils/itemTitle.ts';
import { itemUrl, linkPlatform, typeLabel } from './item.ts';

export type TextRange = { start: number; end: number };
export type HighlightSegment = { text: string; highlighted: boolean };

export type ParsedSearchQuery = {
  raw: string;
  normalized: string;
  tokens: string[];
  tagTokens: string[];
  typeTokens: string[];
  highlightTerms: string[];
};

export type SearchField = {
  kind:
    | 'title'
    | 'folder'
    | 'tags'
    | 'type'
    | 'description'
    | 'checklist'
    | 'code'
    | 'file'
    | 'link'
    | 'author'
    | 'body';
  label: string;
  weight: number;
  text: string;
  previewable?: boolean;
};

export type SearchMatchContext = {
  kind: SearchField['kind'];
  label: string;
  snippet: string;
  fromHiddenField: boolean;
};

export type SearchMatchResult = {
  matched: boolean;
  score: number;
  terms: string[];
  context?: SearchMatchContext;
};

export type GlobalSearchDocument = {
  id: string;
  title: string;
  subtitle: string;
  body: string;
  typeLabel: string;
  tags: string[];
  folderName: string;
  deepLink: string;
  isPinned: boolean;
  createdAt: number;
};

const TYPE_ALIASES: Record<string, SavedItem['type'][]> = {
  note: ['note'],
  notes: ['note'],
  thought: ['note'],
  thoughts: ['note'],
  markdown: ['markdown'],
  md: ['markdown'],
  skill: ['markdown'],
  code: ['code'],
  snippet: ['code'],
  link: ['link'],
  links: ['link'],
  url: ['link'],
  image: ['image'],
  images: ['image'],
  photo: ['image'],
  photos: ['image'],
  x: ['x_post'],
  twitter: ['x_post'],
  x_post: ['x_post'],
  reddit: ['reddit_post'],
  reddit_post: ['reddit_post'],
  instagram: ['instagram_post'],
  ig: ['instagram_post'],
  instagram_post: ['instagram_post'],
  secret: ['secret'],
  credential: ['credential'],
};

export function normalizeSearchText(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
}

export function buildFolderPathMap(folders: readonly Folder[]): Map<string, string> {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const cache = new Map<string, string>();

  const resolve = (id: string, seen = new Set<string>()): string => {
    if (cache.has(id)) return cache.get(id)!;
    if (seen.has(id)) return '';
    const folder = byId.get(id);
    if (!folder) return '';
    seen.add(id);
    const parent = folder.parentId ? resolve(folder.parentId, seen) : '';
    const path = parent ? `${parent} / ${folder.name}` : folder.name;
    cache.set(id, path);

    return path;
  };

  for (const folder of folders) resolve(folder.id);

  return cache;
}

export function parseSearchQuery(rawQuery: string): ParsedSearchQuery {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return {
      raw: rawQuery,
      normalized: '',
      tokens: [],
      tagTokens: [],
      typeTokens: [],
      highlightTerms: [],
    };
  }

  const tokens: string[] = [];
  const tagTokens: string[] = [];
  const typeTokens: string[] = [];
  const highlightSet = new Set<string>();

  const partPattern = /"([^"]+)"|(\S+)/g;
  for (const match of trimmed.matchAll(partPattern)) {
    const quoted = match[1];
    const word = match[2];

    if (quoted !== undefined) {
      const normalizedPhrase = normalizeSearchText(quoted).replace(/\s+/g, ' ').trim();
      if (normalizedPhrase) {
        tokens.push(normalizedPhrase);
        highlightSet.add(normalizedPhrase);
      }
      continue;
    }

    if (!word) continue;
    const normalizedWord = normalizeSearchText(word);
    if (!normalizedWord) continue;

    if (normalizedWord.startsWith('type:') && normalizedWord.length > 5) {
      const kind = normalizedWord.slice(5);
      if (TYPE_ALIASES[kind]) {
        typeTokens.push(kind);
        continue;
      }
    }

    if (normalizedWord.startsWith('#') && normalizedWord.length > 1) {
      const bareTag = normalizedWord.slice(1);
      tagTokens.push(bareTag);
      highlightSet.add(bareTag);
      highlightSet.add(normalizedWord);
      continue;
    }

    tokens.push(normalizedWord);
    highlightSet.add(normalizedWord);
  }

  const highlightTerms = [...highlightSet].sort((a, b) => b.length - a.length);

  return {
    raw: rawQuery,
    normalized: normalizeSearchText(trimmed).replace(/\s+/g, ' '),
    tokens,
    tagTokens,
    typeTokens,
    highlightTerms,
  };
}

function pushField(fields: SearchField[], field: SearchField) {
  const cleaned = field.text.trim();
  if (!cleaned) return;
  fields.push({ ...field, text: cleaned });
}

export function extractSearchFields(
  item: SavedItem,
  folderPathMap?: ReadonlyMap<string, string>,
): SearchField[] {
  const fields: SearchField[] = [];
  const computedTitle = getItemTitle(item);
  const rawTitle = item.title?.trim() || '';
  const plainTitle =
    item.type === 'markdown' ? stripMarkdownFormatting(computedTitle) : computedTitle;

  pushField(fields, { kind: 'title', label: 'Title', weight: 10, text: plainTitle, previewable: true });
  if (rawTitle && normalizeSearchText(rawTitle) !== normalizeSearchText(plainTitle)) {
    pushField(fields, { kind: 'title', label: 'Title', weight: 9, text: rawTitle, previewable: true });
  }

  if (item.folderId && folderPathMap) {
    const folderPath = folderPathMap.get(item.folderId);
    if (folderPath) {
      pushField(fields, { kind: 'folder', label: 'Folder', weight: 6, text: folderPath });
    }
  }

  if (item.tags.length) {
    pushField(fields, {
      kind: 'tags',
      label: 'Tags',
      weight: 8,
      text: item.tags.map((tag) => `#${tag}`).join(' '),
    });
  }

  const kindLabel = typeLabel(item);
  const kindAliases =
    item.type === 'note'
      ? `${kindLabel} thought`
      : item.type === 'x_post'
        ? `${kindLabel} twitter`
        : item.type === 'markdown' && item.isSkill
          ? `${kindLabel} skill`
          : kindLabel;
  pushField(fields, { kind: 'type', label: 'Type', weight: 3, text: kindAliases });

  switch (item.type) {
    case 'note': {
      const body = noteBodyAfterTitle(item.content, computedTitle);
      if (body) {
        pushField(fields, {
          kind: 'body',
          label: 'Note',
          weight: 5,
          text: body,
          previewable: true,
        });
      }
      if (item.content && item.content !== body) {
        pushField(fields, { kind: 'body', label: 'Note', weight: 5, text: item.content });
      }
      if (item.checklist?.length) {
        for (const check of item.checklist) {
          pushField(fields, {
            kind: 'checklist',
            label: 'Checklist',
            weight: 6.5,
            text: check.text,
          });
        }
      }
      break;
    }

    case 'markdown': {
      const lines = item.content
        .split(/\r?\n/u)
        .map((line) => stripMarkdownFormatting(line))
        .filter(Boolean)
        .join('\n');
      pushField(fields, {
        kind: 'body',
        label: 'Markdown',
        weight: 5.5,
        text: lines,
        previewable: !markdownTitleMatchesContent(item.title, item.content),
      });
      if (item.content !== lines) {
        pushField(fields, { kind: 'body', label: 'Markdown source', weight: 4, text: item.content });
      }
      break;
    }

    case 'code': {
      if (item.description) {
        pushField(fields, {
          kind: 'description',
          label: 'Description',
          weight: 7.5,
          text: item.description,
          previewable: true,
        });
      }
      if (item.language) {
        pushField(fields, { kind: 'file', label: 'Language', weight: 5, text: item.language });
      }
      if (item.files?.length) {
        for (const file of item.files) {
          pushField(fields, { kind: 'file', label: 'File', weight: 7, text: file.path });
          if (file.language) {
            pushField(fields, { kind: 'file', label: 'Language', weight: 4, text: file.language });
          }
          pushField(fields, {
            kind: 'code',
            label: file.path || 'Code',
            weight: 5,
            text: file.code,
          });
        }
      } else {
        pushField(fields, { kind: 'code', label: 'Code', weight: 5, text: item.code });
      }
      break;
    }

    case 'link': {
      if (item.description) {
        pushField(fields, {
          kind: 'description',
          label: 'Description',
          weight: 6.5,
          text: item.description,
          previewable: true,
        });
      }
      const platform = linkPlatform(item.url);
      pushField(fields, {
        kind: 'link',
        label: 'Source',
        weight: 6,
        text: [item.domain, platform].filter(Boolean).join(' '),
        previewable: true,
      });
      pushField(fields, { kind: 'link', label: 'URL', weight: 4.5, text: item.url });
      break;
    }

    case 'image': {
      if (item.caption) {
        pushField(fields, {
          kind: 'description',
          label: 'Caption',
          weight: 7,
          text: item.caption,
          previewable: true,
        });
      }
      if (/^https?:/i.test(item.imageUrl)) {
        pushField(fields, { kind: 'link', label: 'Image URL', weight: 3.5, text: item.imageUrl });
      }
      if (item.dimensions) {
        pushField(fields, { kind: 'description', label: 'Size', weight: 2, text: item.dimensions });
      }
      break;
    }

    case 'x_post': {
      pushField(fields, {
        kind: 'author',
        label: 'Author',
        weight: 7,
        text: `${item.authorName} @${item.authorHandle.replace(/^@+/, '')}`,
        previewable: true,
      });
      pushField(fields, {
        kind: 'body',
        label: 'Post',
        weight: 5.5,
        text: item.content,
        previewable: true,
      });
      pushField(fields, { kind: 'link', label: 'URL', weight: 4, text: item.postUrl });
      break;
    }

    case 'reddit_post': {
      pushField(fields, {
        kind: 'author',
        label: 'Post info',
        weight: 7,
        text: `${item.subreddit} u/${item.author.replace(/^u\//, '')} ${item.flair || ''}`,
        previewable: true,
      });
      pushField(fields, {
        kind: 'body',
        label: 'Post',
        weight: 5.5,
        text: item.content,
        previewable: true,
      });
      pushField(fields, { kind: 'link', label: 'URL', weight: 4, text: item.postUrl });
      break;
    }

    case 'instagram_post': {
      pushField(fields, {
        kind: 'author',
        label: 'Author',
        weight: 7,
        text: `@${item.handle.replace(/^@+/, '')}`,
        previewable: true,
      });
      pushField(fields, {
        kind: 'body',
        label: 'Caption',
        weight: 5.5,
        text: item.caption,
        previewable: true,
      });
      if (item.postUrl) {
        pushField(fields, { kind: 'link', label: 'URL', weight: 4, text: item.postUrl });
      }
      break;
    }

    case 'secret': {
      pushField(fields, {
        kind: 'type',
        label: 'Category',
        weight: 5,
        text: item.category.replace(/_/g, ' '),
      });
      if (item.username) {
        pushField(fields, {
          kind: 'author',
          label: 'Username',
          weight: 6,
          text: item.username,
        });
      }
      if (item.notes) {
        pushField(fields, {
          kind: 'description',
          label: 'Notes',
          weight: 5,
          text: item.notes,
        });
      }
      break;
    }

    case 'credential':
      break;
  }

  return fields;
}

function isWordBoundaryChar(ch: string | undefined): boolean {
  return !ch || !/[\p{L}\p{N}_]/u.test(ch);
}

function buildSnippetAroundMatch(text: string, terms: readonly string[], maxLength = 104): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= maxLength) return singleLine;

  const ranges = findMatchRanges(singleLine, terms);
  if (!ranges.length) return `${singleLine.slice(0, maxLength - 1).trimEnd()}…`;

  const first = ranges[0];
  const center = Math.floor((first.start + first.end) / 2);
  let start = Math.max(0, center - Math.floor(maxLength * 0.4));
  let end = Math.min(singleLine.length, start + maxLength);

  if (end - start < maxLength) {
    start = Math.max(0, end - maxLength);
  }

  if (start > 0) {
    const nextSpace = singleLine.indexOf(' ', start);
    if (nextSpace > start && nextSpace < first.start && nextSpace - start < 14) {
      start = nextSpace + 1;
    }
  }
  if (end < singleLine.length) {
    const prevSpace = singleLine.lastIndexOf(' ', end);
    if (prevSpace > first.end && end - prevSpace < 14) {
      end = prevSpace;
    }
  }

  const prefix = start > 0 ? '…' : '';
  const suffix = end < singleLine.length ? '…' : '';

  return `${prefix}${singleLine.slice(start, end).trim()}${suffix}`;
}

function boundedEditDistance(a: string, b: string, maxDist: number): number {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;

  let prev = Array.from({ length: lenB + 1 }, (_, j) => j);
  let curr = new Array<number>(lenB + 1);
  let prevPrev = new Array<number>(lenB + 1);

  for (let i = 1; i <= lenA; i++) {
    curr[0] = i;
    let rowMin = curr[0];

    for (let j = 1; j <= lenB; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, prevPrev[j - 2] + 1);
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }

    if (rowMin > maxDist) return maxDist + 1;
    const swap = prevPrev;
    prevPrev = prev;
    prev = curr;
    curr = swap;
  }

  return prev[lenB];
}

function findFuzzyWordMatch(normalizedText: string, token: string): { word: string; distance: number } | undefined {
  if (token.length < 5 || /[\s/]/u.test(token)) return undefined;
  const maxDist = token.length >= 8 ? 2 : 1;
  const words = normalizedText.match(/[\p{L}\p{N}_]{4,}/gu);
  if (!words?.length) return undefined;

  let best: { word: string; distance: number } | undefined;
  for (const word of words) {
    if (Math.abs(word.length - token.length) > maxDist) continue;
    // Skip unrelated words when first characters differ and token is short.
    if (maxDist === 1 && word[0] !== token[0] && word[1] !== token[1]) continue;
    const dist = boundedEditDistance(token, word, maxDist);
    if (dist <= maxDist && (!best || dist < best.distance)) {
      best = { word, distance: dist };
      if (dist === 1) break;
    }
  }

  return best;
}

export function evaluateItemSearch(
  item: SavedItem,
  parsed: ParsedSearchQuery,
  folderPathMap?: ReadonlyMap<string, string>,
): SearchMatchResult {
  if (!parsed.tokens.length && !parsed.tagTokens.length && !parsed.typeTokens.length) {
    return { matched: true, score: 0, terms: [] };
  }

  if (parsed.typeTokens.length) {
    const matchesAnyType = parsed.typeTokens.some((token) =>
      TYPE_ALIASES[token]?.includes(item.type),
    );
    if (!matchesAnyType) return { matched: false, score: 0, terms: [] };
  }

  const normalizedTags = item.tags.map((tag) => normalizeSearchText(tag));
  for (const tagToken of parsed.tagTokens) {
    const foundTag = normalizedTags.some((tag) => tag.includes(tagToken));
    if (!foundTag) return { matched: false, score: 0, terms: [] };
  }

  const fields = extractSearchFields(item, folderPathMap);
  const normalizedFields = fields.map((field) => ({
    field,
    normalized: normalizeSearchText(field.text),
  }));

  let totalScore = parsed.tagTokens.length * 10 + parsed.typeTokens.length * 4;
  let bestField: SearchField | undefined;
  let bestFieldScore = -1;
  const matchedHighlightTerms = new Set(parsed.highlightTerms);

  for (const token of parsed.tokens) {
    let tokenMatched = false;
    let tokenBestScore = 0;

    for (const { field, normalized } of normalizedFields) {
      const idx = normalized.indexOf(token);
      if (idx === -1) continue;

      tokenMatched = true;

      const atWordStart = isWordBoundaryChar(normalized[idx - 1]);
      const atWordEnd = isWordBoundaryChar(normalized[idx + token.length]);
      const boundaryBonus = (atWordStart ? 3 : 0) + (atWordEnd ? 2 : 0);
      const exactFieldBonus = normalized === token ? 6 : 0;
      const candidateScore = field.weight + boundaryBonus + exactFieldBonus;

      if (candidateScore > tokenBestScore) tokenBestScore = candidateScore;

      const contextPriority =
        candidateScore + (field.kind === 'title' ? 0 : 1.5);
      if (contextPriority > bestFieldScore) {
        bestFieldScore = contextPriority;
        bestField = field;
      }
    }

    if (!tokenMatched) {
      for (const { field, normalized } of normalizedFields) {
        const fuzzy = findFuzzyWordMatch(normalized, token);
        if (!fuzzy) continue;

        tokenMatched = true;
        matchedHighlightTerms.add(fuzzy.word);
        const candidateScore = Math.max(1, field.weight * 0.45 - fuzzy.distance);
        if (candidateScore > tokenBestScore) tokenBestScore = candidateScore;

        const contextPriority = candidateScore + (field.kind === 'title' ? 0 : 1.5);
        if (contextPriority > bestFieldScore) {
          bestFieldScore = contextPriority;
          bestField = field;
        }
      }
    }

    if (!tokenMatched) {
      return { matched: false, score: 0, terms: [] };
    }

    totalScore += tokenBestScore;
  }

  const effectiveTerms = [...matchedHighlightTerms].sort((a, b) => b.length - a.length);

  if (parsed.tokens.length > 1 && parsed.normalized) {
    for (const { field, normalized } of normalizedFields) {
      if (normalized.includes(parsed.normalized)) {
        totalScore += field.weight * 2;
        if (field.kind !== 'title') bestField = field;
        break;
      }
    }
  }

  const contextField = bestField;
  const firstContextMatchStart = contextField
    ? findMatchRanges(contextField.text, effectiveTerms)[0]?.start ?? 0
    : 0;
  const alreadyVisibleInPreview =
    !!contextField?.previewable &&
    contextField.kind !== 'tags' &&
    contextField.kind !== 'folder' &&
    contextField.kind !== 'checklist' &&
    firstContextMatchStart < 85;
  const shouldShowContext =
    !!contextField && contextField.kind !== 'title' && !alreadyVisibleInPreview;

  const context: SearchMatchContext | undefined =
    contextField && shouldShowContext
      ? {
          kind: contextField.kind,
          label: contextField.label,
          snippet: buildSnippetAroundMatch(contextField.text, effectiveTerms),
          fromHiddenField: !contextField.previewable,
        }
      : undefined;

  return {
    matched: true,
    score: totalScore,
    terms: effectiveTerms,
    context,
  };
}

export function matchesItemSearch(
  item: SavedItem,
  rawQuery: string,
  folderPathMap?: ReadonlyMap<string, string>,
): boolean {
  const parsed = parseSearchQuery(rawQuery);

  return evaluateItemSearch(item, parsed, folderPathMap).matched;
}

export function findMatchRanges(text: string, rawTerms: readonly string[]): TextRange[] {
  if (!text || !rawTerms.length) return [];

  const cleanTerms = [...new Set(rawTerms.map((t) => normalizeSearchText(t).trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length);
  if (!cleanTerms.length) return [];

  let normalized = '';
  const origStarts: number[] = [];
  const origEnds: number[] = [];

  for (let i = 0; i < text.length; ) {
    const codePoint = text.codePointAt(i)!;
    const unitLen = codePoint > 0xffff ? 2 : 1;
    const ch = text.slice(i, i + unitLen);
    const norm = ch.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();

    for (let j = 0; j < norm.length; j += 1) {
      normalized += norm[j];
      origStarts.push(i);
      origEnds.push(i + unitLen);
    }

    i += unitLen;
  }

  if (!normalized) return [];

  const rawRanges: TextRange[] = [];
  for (const term of cleanTerms) {
    let from = 0;
    while (from <= normalized.length - term.length) {
      const idx = normalized.indexOf(term, from);
      if (idx === -1) break;
      const start = origStarts[idx];
      const end = origEnds[idx + term.length - 1];
      if (start !== undefined && end !== undefined && end > start) {
        rawRanges.push({ start, end });
      }
      from = idx + Math.max(1, term.length);
    }
  }

  if (!rawRanges.length) return [];

  rawRanges.sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: TextRange[] = [rawRanges[0]];

  for (let i = 1; i < rawRanges.length; i += 1) {
    const prev = merged[merged.length - 1];
    const next = rawRanges[i];
    if (next.start <= prev.end) {
      prev.end = Math.max(prev.end, next.end);
    } else {
      merged.push({ ...next });
    }
  }

  return merged;
}

export function splitHighlightSegments(
  text: string,
  terms: readonly string[],
): HighlightSegment[] {
  const ranges = findMatchRanges(text, terms);
  if (!ranges.length) return [{ text, highlighted: false }];

  const segments: HighlightSegment[] = [];
  let cursor = 0;

  for (const range of ranges) {
    if (range.start > cursor) {
      segments.push({ text: text.slice(cursor, range.start), highlighted: false });
    }
    segments.push({ text: text.slice(range.start, range.end), highlighted: true });
    cursor = range.end;
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), highlighted: false });
  }

  return segments;
}

export function countMatchesInText(text: string, terms: readonly string[]): number {
  return findMatchRanges(text, terms).length;
}

function highlightPlainProse(prose: string, terms: readonly string[]): string {
  const urlPattern = /https?:\/\/[^\s<>()]+/gi;
  const parts: string[] = [];
  let cursor = 0;

  const highlightChunk = (chunk: string) => {
    if (!chunk) return '';

    return splitHighlightSegments(chunk, terms)
      .map((seg) => (seg.highlighted ? `==${seg.text}==` : seg.text))
      .join('');
  };

  for (const match of prose.matchAll(urlPattern)) {
    const start = match.index ?? 0;
    if (start > cursor) parts.push(highlightChunk(prose.slice(cursor, start)));
    parts.push(match[0]);
    cursor = start + match[0].length;
  }

  if (cursor < prose.length) parts.push(highlightChunk(prose.slice(cursor)));

  return parts.join('');
}

function highlightLineProse(line: string, terms: readonly string[]): string {
  // Preserve inline code (`...`), markdown links/images ([label](url)), existing ==highlight==, and HTML tags.
  const tokenPattern =
    /(`+[^`]*`+)|(!?\[[^\]]*\]\([^)]*\))|(==[^=\n]+==)|(<[^>\n]+>)/g;
  let out = '';
  let cursor = 0;

  for (const match of line.matchAll(tokenPattern)) {
    const idx = match.index ?? 0;
    if (idx > cursor) {
      out += highlightPlainProse(line.slice(cursor, idx), terms);
    }

    if (match[2] !== undefined) {
      const full = match[2];
      const bracketClose = full.indexOf('](');
      if (bracketClose > 0 && !full.startsWith('![')) {
        const label = full.slice(1, bracketClose);
        const rest = full.slice(bracketClose);
        out += `[${highlightPlainProse(label, terms)}${rest}`;
      } else {
        out += full;
      }
    } else {
      out += match[0];
    }

    cursor = idx + match[0].length;
  }

  if (cursor < line.length) {
    out += highlightPlainProse(line.slice(cursor), terms);
  }

  return out;
}

/**
 * Safely wraps matched search terms in `==term==` for EnrichedMarkdownText
 * without corrupting fenced code blocks, inline code, URLs, or existing highlights.
 */
export function injectMarkdownHighlights(markdown: string, terms: readonly string[]): string {
  if (!markdown || !terms.length) return markdown;

  const lines = markdown.split('\n');
  let activeFenceChar: '`' | '~' | null = null;
  let activeFenceLength = 0;

  return lines
    .map((line) => {
      const trimmed = line.trimStart();
      const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);

      if (fenceMatch) {
        const marker = fenceMatch[1];
        const markerChar = marker[0] as '`' | '~';
        if (!activeFenceChar) {
          activeFenceChar = markerChar;
          activeFenceLength = marker.length;

          return line;
        }
        if (
          activeFenceChar === markerChar &&
          marker.length >= activeFenceLength &&
          trimmed.slice(marker.length).trim() === ''
        ) {
          activeFenceChar = null;
          activeFenceLength = 0;

          return line;
        }
      }

      if (activeFenceChar) return line;

      return highlightLineProse(line, terms);
    })
    .join('\n');
}

export function buildGlobalSearchDocuments(
  items: readonly SavedItem[],
  folders: readonly Folder[],
): GlobalSearchDocument[] {
  const folderPathMap = buildFolderPathMap(folders);
  const documents: GlobalSearchDocument[] = [];

  for (const item of items) {
    // Never export secrets or device credentials into OS search indexes.
    if (item.type === 'secret' || item.type === 'credential') continue;

    const title = getItemTitle(item) || typeLabel(item);
    const folderName = item.folderId ? folderPathMap.get(item.folderId) || '' : '';
    const fields = extractSearchFields(item, folderPathMap);

    const bodyParts: string[] = [];
    for (const field of fields) {
      if (field.kind === 'title') continue;
      bodyParts.push(field.text);
    }

    const body = bodyParts.join(' · ').replace(/\s+/g, ' ').trim().slice(0, 2000);
    const url = itemUrl(item);
    const kind = typeLabel(item);
    const subtitleParts = [kind, folderName, url ? item.type === 'link' ? item.domain : undefined : undefined]
      .filter(Boolean)
      .join(' · ');

    documents.push({
      id: item.id,
      title: title.slice(0, 180),
      subtitle: subtitleParts || kind,
      body,
      typeLabel: kind,
      tags: item.tags,
      folderName,
      deepLink: `anything://item/${encodeURIComponent(item.id)}`,
      isPinned: item.isPinned,
      createdAt: item.createdAt,
    });
  }

  return documents;
}
