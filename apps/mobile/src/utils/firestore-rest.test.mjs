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

test('cloudStore paginates reads, refreshes 401 tokens, and commits batches via REST', async () => {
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
  const exports = {};

  runInNewContext(source, {
    exports,
    URLSearchParams,
    AbortController,
    AbortSignal,
    TextEncoder,
    setInterval: () => 1,
    clearInterval: () => {},
    process: { env: { EXPO_PUBLIC_FIREBASE_PROJECT_ID: 'proj-1' } },
    require(name) {
      if (name === 'react-native')
        return {
          AppState: {
            currentState: 'active',
            addEventListener: () => ({ remove: () => {} }),
          },
        };
      if (name === 'expo/fetch')
        return {
          fetch: async (url, init) => {
            calls.push({ url, init });
            if (init.method === 'GET') {
              pageRequests += 1;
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
  const received = await new Promise((resolve, reject) => {
    const stop = store.watch(
      (entries) => {
        stop();
        resolve(entries);
      },
      (err) => {
        stop();
        reject(err);
      },
    );
  });

  assert.equal(received.length, 2);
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
});
