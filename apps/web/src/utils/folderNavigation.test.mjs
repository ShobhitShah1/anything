import assert from 'node:assert/strict';
import { test } from 'node:test';
import { folderNavigationEntries } from './folderNavigation.ts';

const folder = (id, name, parentId) => ({ id, name, parentId, createdAt: 0 });

test('horizontal folder navigation keeps all nested folders in parent-first order, with distinct paths', () => {
  const folders = [
    folder('child', 'Ideas', 'work'),
    folder('work', 'Work'),
    folder('home', 'Home'),
    folder('other', 'Ideas', 'home'),
    ...Array.from({ length: 6 }, (_, i) => folder(`deep-${i}`, `Level ${i}`, i ? `deep-${i - 1}` : 'child')),
  ];
  const entries = folderNavigationEntries(folders);
  assert.deepEqual(entries.map(({ folder }) => folder.id), [
    'work', 'child', 'deep-0', 'deep-1', 'deep-2', 'deep-3', 'deep-4', 'deep-5', 'home', 'other',
  ]);
  assert.equal(entries[1].parentPath, 'Work');
  assert.equal(entries.at(-1).parentPath, 'Home');
  assert.match(entries[7].parentPath, /Work \/ Ideas \/ Level 0.*Level 4$/);
});

test('missing parents and circular imported folders remain selectable exactly once', () => {
  const folders = [
    folder('orphan', 'Orphan', 'missing'),
    folder('a', 'A', 'b'),
    folder('b', 'B', 'a'),
    folder('self', 'Self', 'self'),
  ];
  assert.deepEqual(folderNavigationEntries(folders).map(({ folder }) => folder.id), [
    'orphan', 'a', 'b', 'self',
  ]);
  assert.deepEqual(folderNavigationEntries([]), []);
});
