import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFolderPathMap,
  buildGlobalSearchDocuments,
  evaluateItemSearch,
  findMatchRanges,
  injectMarkdownHighlights,
  matchesItemSearch,
  parseSearchQuery,
  splitHighlightSegments,
} from './search.ts';

const folders = [
  { id: 'f1', name: 'Engineering', createdAt: 1 },
  { id: 'f2', name: 'React', parentId: 'f1', createdAt: 2 },
];

const folderMap = buildFolderPathMap(folders);

const sampleNote = {
  id: 'n1',
  type: 'note',
  title: 'Weekend Errands',
  content: 'Weekend Errands\nPick up fresh café beans on Sunday.',
  checklist: [
    { id: 'c1', text: 'Buy oat milk', completed: false },
    { id: 'c2', text: 'Replace bike brake pads', completed: true },
  ],
  createdAt: 100,
  isPinned: false,
  tags: ['home', 'grocery'],
  folderId: 'f2',
};

const sampleCode = {
  id: 'c1',
  type: 'code',
  title: 'Auth helper',
  description: 'Verifies Firebase JWT signatures cleanly',
  code: 'export function verifyJwt() {}',
  language: 'typescript',
  files: [
    { path: 'src/index.ts', code: 'export const ready = true;', language: 'typescript' },
    { path: 'src/crypto/verifyToken.ts', code: 'export function verifySignature() {}', language: 'typescript' },
  ],
  createdAt: 200,
  isPinned: true,
  tags: ['auth'],
};

const sampleReddit = {
  id: 'r1',
  type: 'reddit_post',
  title: 'Local LLM benchmark',
  subreddit: 'r/LocalLLaMA',
  author: 'quant_dev',
  flair: 'Discussion',
  content: 'Testing 4-bit quantization throughput on mobile.',
  postUrl: 'https://reddit.com/r/LocalLLaMA/comments/abc/local_llm',
  createdAt: 300,
  isPinned: false,
  tags: ['ai'],
};

test('matches words across title, checklist, description, nested folders, code files, and social metadata', () => {
  assert.equal(matchesItemSearch(sampleNote, 'weekend milk', folderMap), true);
  assert.equal(matchesItemSearch(sampleNote, 'cafe', folderMap), true);
  assert.equal(matchesItemSearch(sampleNote, 'engineering', folderMap), true);
  assert.equal(matchesItemSearch(sampleNote, '#grocery brake', folderMap), true);
  assert.equal(matchesItemSearch(sampleNote, 'weekend missingword', folderMap), false);

  assert.equal(matchesItemSearch(sampleCode, 'firebase signatures', folderMap), true);
  assert.equal(matchesItemSearch(sampleCode, 'verifyToken verifySignature', folderMap), true);
  assert.equal(matchesItemSearch(sampleCode, 'type:code jwt', folderMap), true);
  assert.equal(matchesItemSearch(sampleCode, 'type:note jwt', folderMap), false);

  assert.equal(matchesItemSearch(sampleReddit, 'localllama quant_dev throughput', folderMap), true);
});

test('evaluateItemSearch surfaces match context for hidden fields like checklists and secondary files', () => {
  const noteResult = evaluateItemSearch(sampleNote, parseSearchQuery('oat'), folderMap);
  assert.equal(noteResult.matched, true);
  assert.equal(noteResult.context?.label, 'Checklist');
  assert.match(noteResult.context?.snippet || '', /Buy oat milk/i);

  const codeResult = evaluateItemSearch(sampleCode, parseSearchQuery('verifySignature'), folderMap);
  assert.equal(codeResult.matched, true);
  assert.equal(codeResult.context?.label, 'src/crypto/verifyToken.ts');
});

test('splitHighlightSegments handles accents, case-insensitivity, and overlapping terms accurately', () => {
  assert.deepEqual(findMatchRanges('Fresh café beans', ['cafe']), [{ start: 6, end: 10 }]);
  assert.deepEqual(splitHighlightSegments('Buy oat milk today', ['milk', 'oat']), [
    { text: 'Buy ', highlighted: false },
    { text: 'oat', highlighted: true },
    { text: ' ', highlighted: false },
    { text: 'milk', highlighted: true },
    { text: ' today', highlighted: false },
  ]);
});

test('injectMarkdownHighlights highlights prose and link labels without breaking code blocks or URLs', () => {
  const md = [
    '# Search Guide',
    'Read [the search docs](https://example.com/search) and `searchCode()` or https://example.com/search.',
    '```ts',
    'const search = "do not corrupt";',
    '```',
  ].join('\n');

  const out = injectMarkdownHighlights(md, ['search']);
  assert.ok(out.includes('# ==Search== Guide'));
  assert.ok(out.includes('[the ==search== docs](https://example.com/search)'));
  assert.ok(out.includes('`searchCode()`'));
  assert.ok(out.includes('https://example.com/search.'));
  assert.ok(out.includes('const search = "do not corrupt";'));
});

test('buildGlobalSearchDocuments excludes secret and credential items for OS privacy', () => {
  const docs = buildGlobalSearchDocuments(
    [
      sampleNote,
      {
        id: 's1',
        type: 'secret',
        title: 'Prod API',
        category: 'api_key',
        secretValue: 'sk-super-secret',
        createdAt: 400,
        isPinned: false,
        tags: ['prod'],
      },
      {
        id: 'cr1',
        type: 'credential',
        title: 'Bank login',
        createdAt: 500,
        isPinned: false,
        tags: [],
      },
    ],
    folders,
  );

  assert.equal(docs.length, 1);
  assert.equal(docs[0].id, 'n1');
  assert.equal(docs[0].deepLink, 'anything://item/n1');
  assert.match(docs[0].body, /oat milk/);
});

test('supports typo-tolerant matching on longer tokens and surfaces corrected terms for highlighting', () => {
  const misspelled = evaluateItemSearch(sampleCode, parseSearchQuery('signatres'), folderMap);
  assert.equal(misspelled.matched, true);
  assert.ok(misspelled.terms.includes('signatures'));

  const fuzzyShortUnrelated = evaluateItemSearch(sampleCode, parseSearchQuery('apple'), folderMap);
  assert.equal(fuzzyShortUnrelated.matched, false);
});
