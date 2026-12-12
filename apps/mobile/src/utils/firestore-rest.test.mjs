import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import {
  decodeFirestoreFields,
  encodeFirestoreFields,
  firestoreDocumentPath,
} from './firestore-rest.ts';
import { isCloudEntry } from '../shared/utils/cloudSync.ts';

test('Firestore REST encoding and decoding round-trip all CloudEntry shapes', () => {
  const entries = [
    {
      kind: 'folder',
      id: 'folder-1',
      deleted: false,
      data: { id: 'folder-1', name: 'Ideas', createdAt: 1730000000000, parentId: undefined },
    },
    {
      kind: 'item',
      id: 'item/with/slash',
      deleted: false,
      data: {
        id: 'item/with/slash',
        type: 'note',
        title: 'Test note',
        content: 'Body',
        tags: ['work', 'ideas'],
        isPinned: true,
        createdAt: 1730000000123,
        attachments: [{ url: 'https://example.com/a.png', aspectRatio: 1.5 }],
        checklist: [{ id: 'c1', text: 'Check', completed: false }],
      },
    },
    { kind: 'item', id: 'deleted-1', deleted: true, data: null },
  ];

  for (const entry of entries) {
    const encoded = encodeFirestoreFields(entry);
    const decoded = decodeFirestoreFields(encoded);

    assert.equal(decoded.kind, entry.kind);
    assert.equal(decoded.id, entry.id);
    assert.equal(decoded.deleted, entry.deleted);
    if (entry.deleted) assert.equal(decoded.data, null);
    else assert.equal(decoded.data.createdAt, entry.data.createdAt);
  }

  assert.equal(
    firestoreDocumentPath('proj-1', 'user-1', 'item-item%2Fwith%2Fslash'),
    'projects/proj-1/databases/(default)/documents/users/user-1/collection/item-item%2Fwith%2Fslash',
  );
});

test('cloudStore paginates, refreshes auth, commits, and backs off quota-limited reads', async () => {
  const source = ts.transpileModule(
    readFileSync(new URL('../services/cloud-store.ts', import.meta.url), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
  ).outputText;
  const calls = [];
  const tokenCalls = [];
  const entryOne = {
    kind: 'folder',
    id: 'f1',
    deleted: false,
    data: { id: 'f1', name: 'One', createdAt: 100 },
  };
  const entryTwo = {
    kind: 'folder',
    id: 'f2',
    deleted: false,
    data: { id: 'f2', name: 'Two', createdAt: 200 },
  };
  let pageRequests = 0;
  let now = 0;
  let foreground;
  let quotaExceeded = false;
  const exports = {};

  runInNewContext(source, {
    exports,
    URLSearchParams,
    AbortController,
    AbortSignal,
    TextEncoder,
    Date: { now: () => now },
    setInterval: () => 1,
    clearInterval: () => {},
    process: { env: { EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'proj-1' } },
    require(name) {
      if (name === 'react-native')
        return {
          AppState: {
            currentState: 'active',
            addEventListener: (_event, listener) => {
              foreground = () => listener('active');

              return { remove: () => {} };
            },
          },
        };
      if (name === 'expo/fetch')
        return {
          fetch: async (url, init) => {
            calls.push({ url, init });
            if (init.method === 'GET') {
              pageRequests += 1;
              if (quotaExceeded)
                return {
                  ok: false,
                  status: 429,
                  json: async () => ({ error: { status: 'RESOURCE_EXHAUSTED' } }),
                };
              if (pageRequests === 1) return { ok: false, status: 401, json: async () => ({}) };
              if (pageRequests === 2)
                return {
                  ok: true,
                  status: 200,
                  json: async () => ({
                    documents: [{ fields: encodeFirestoreFields(entryOne) }],
                    nextPageToken: 'next-page',
                  }),
                };

              return {
                ok: true,
                status: 200,
                json: async () => ({
                  documents: [{ fields: encodeFirestoreFields(entryTwo) }],
                }),
              };
            }

            return { ok: true, status: 200, json: async () => ({}) };
          },
        };
      if (name === './auth')
        return {
          auth: {
            currentUser: {
              uid: 'u1',
              getIdToken: async (force) => {
                tokenCalls.push(Boolean(force));

                return force ? 'fresh-token' : 'stale-token';
              },
            },
          },
        };
      if (name === './firebase-app') return { firebaseApp: { options: { projectId: 'proj-1' } } };
      if (name === '../shared/utils/cloudSync') return { isCloudEntry };
      if (name === '../utils/firestore-rest')
        return { decodeFirestoreFields, encodeFirestoreFields, firestoreDocumentPath };
      throw new Error(`Unexpected module ${name}`);
    },
  });

  const store = exports.cloudStore('u1', async () => {});
  const snapshots = [];
  const errors = [];
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const stop = store.watch((entries) => snapshots.push(entries), (error) => errors.push(error));
  await tick();

  assert.equal(snapshots[0].length, 2);
  assert.deepEqual(tokenCalls.slice(0, 2), [false, true]);
  assert.equal(calls[1].init.headers.Authorization, 'Bearer fresh-token');

  await store.write([entryOne]);
  const commit = calls.at(-1);

  assert.ok(commit.url.endsWith(':commit'));
  assert.equal(commit.init.method, 'POST');
  assert.equal(
    JSON.parse(commit.init.body).writes[0].update.name,
    'projects/proj-1/databases/(default)/documents/users/u1/collection/folder-f1',
  );

  const reads = pageRequests;
  now += 30_000;
  foreground();
  await tick();
  assert.equal(pageRequests, reads);

  now += 270_000;
  quotaExceeded = true;
  foreground();
  await tick();
  assert.equal(pageRequests, reads + 1);
  assert.equal(errors.at(-1)?.quotaExhausted, true);
  stop();

  // Reconnecting or returning to the foreground during the backoff must not read again.
  const stopRetry = store.watch((entries) => snapshots.push(entries), (error) => errors.push(error));
  foreground();
  await tick();
  assert.equal(pageRequests, reads + 1);

  now += 15 * 60_000;
  quotaExceeded = false;
  foreground();
  await tick();
  assert.equal(pageRequests, reads + 2);
  assert.equal(snapshots.length, 2);
  stopRetry();
});
