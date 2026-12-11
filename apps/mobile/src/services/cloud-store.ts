import { AppState } from 'react-native';
import { fetch } from 'expo/fetch';
import { auth } from './auth';
import { firebaseApp } from './firebase-app';
import { isCloudEntry, type CloudEntry, type CloudStore } from '../shared/utils/cloudSync';
import {
  decodeFirestoreFields,
  encodeFirestoreFields,
  firestoreDocumentPath,
  type FirestoreDocument,
} from '../utils/firestore-rest';

const FIRESTORE_POLL_MS = 30_000;
const FIRESTORE_TIMEOUT_MS = 15_000;

export class CloudSyncError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function tokenFor(uid: string, forceRefresh = false): Promise<string> {
  const user = auth?.currentUser;

  if (!user || user.uid !== uid) throw new Error('Sign in to sync your collection.');

  return user.getIdToken(forceRefresh);
}

async function firestoreFetch(
  uid: string,
  url: string,
  init: RequestInit,
  signal: AbortSignal,
): Promise<Response> {
  const run = async (forceRefresh: boolean) => {
    const token = await tokenFor(uid, forceRefresh);

    return fetch(url, {
      ...init,
      headers: {
        ...init.headers,
        Authorization: `Bearer ${token}`,
      },
      signal,
    });
  };

  let response = await run(false);

  if (response.status === 401) response = await run(true);

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const code = typeof body?.error?.status === 'string' ? body.error.status : '';
    const message =
      (body && typeof body.error?.message === 'string' && body.error.message) ||
      `Cloud sync returned HTTP ${response.status}.`;

    throw new CloudSyncError(message, response.status, code);
  }

  return response;
}

export function cloudStore(uid: string, durable: () => Promise<void>): CloudStore {
  const projectId =
    firebaseApp?.options.projectId || process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || '';

  if (!firebaseApp || !projectId) throw new Error('Firebase is not configured.');

  const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
  const collectionUrl = `${baseUrl}/users/${encodeURIComponent(uid)}/collection`;

  const listEntries = async (signal: AbortSignal): Promise<CloudEntry[]> => {
    const entries: CloudEntry[] = [];
    let pageToken = '';

    do {
      const params = new URLSearchParams({ pageSize: '300' });

      if (pageToken) params.set('pageToken', pageToken);

      const response = await firestoreFetch(
        uid,
        `${collectionUrl}?${params.toString()}`,
        { method: 'GET' },
        AbortSignal.any([signal, AbortSignal.timeout(FIRESTORE_TIMEOUT_MS)]),
      );
      const data = (await response.json()) as {
        documents?: FirestoreDocument[];
        nextPageToken?: string;
      };

      for (const document of data.documents || []) {
        if (document.fields)
          entries.push(decodeFirestoreFields(document.fields) as unknown as CloudEntry);
      }

      pageToken = data.nextPageToken || '';
    } while (pageToken);

    return entries;
  };

  return {
    watch(receive, fail) {
      let stopped = false;
      let inflight: AbortController | null = null;
      let timer: ReturnType<typeof setInterval> | null = null;

      const refresh = () => {
        if (stopped || inflight) return;

        const controller = new AbortController();

        inflight = controller;
        void listEntries(controller.signal)
          .then((entries) => {
            if (!stopped) receive(entries);
          })
          .catch((error) => {
            if (!stopped && !controller.signal.aborted) fail(error);
          })
          .finally(() => {
            if (inflight === controller) inflight = null;
          });
      };

      refresh();
      timer = setInterval(() => {
        if (AppState.currentState === 'active') refresh();
      }, FIRESTORE_POLL_MS);

      const appStateSub = AppState.addEventListener('change', (nextState) => {
        if (nextState === 'active') refresh();
      });

      return () => {
        stopped = true;
        if (timer) clearInterval(timer);
        appStateSub.remove();
        inflight?.abort();
      };
    },
    async write(entries) {
      await durable();
      if (!entries.length) return;

      const writes: {
        update: { name: string; fields: ReturnType<typeof encodeFirestoreFields> };
      }[] = [];
      let bytes = 0;

      const flushBatch = async () => {
        if (!writes.length) return;

        const payload = writes.splice(0, writes.length);

        bytes = 0;
        await firestoreFetch(
          uid,
          `${baseUrl}:commit`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ writes: payload }),
          },
          AbortSignal.timeout(FIRESTORE_TIMEOUT_MS),
        );
      };

      for (const entry of entries) {
        if (!isCloudEntry(entry))
          throw new Error('An unsupported save cannot be synced. Local saves are safe.');

        const size = new TextEncoder().encode(JSON.stringify(entry)).length;

        if (size > 900_000)
          throw new Error(
            'An image is too large for Firestore. It remains on your device. Use an image link to sync it.',
          );
        if (bytes + size > 5_000_000) await flushBatch();

        writes.push({
          update: {
            name: firestoreDocumentPath(
              projectId,
              uid,
              `${entry.kind}-${encodeURIComponent(entry.id)}`,
            ),
            fields: encodeFirestoreFields(entry as unknown as Record<string, unknown>),
          },
        });
        bytes += size;
      }

      await flushBatch();
    },
  };
}
