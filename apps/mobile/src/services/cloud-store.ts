import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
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

const FIRESTORE_TIMEOUT_MS = 15_000;
const FIRESTORE_RETRY_MS = 60_000;
const FIRESTORE_MIN_POLL_MS = 5 * 60_000;
const FIRESTORE_MAX_POLL_MS = 30 * 60_000;
const FIRESTORE_QUOTA_RETRY_MS = 15 * 60_000;
const WORKER_POLL_MS = 2 * 60_000;
const WORKER_BATCH_LIMIT = 100;
const MIGRATED_KEY_PREFIX = 'anything_d1_migrated_';
let readQuotaRetryAt = 0;
const unconfiguredSyncUrls = new Set<string>();
const migratedAccounts = new Set<string>();

export class CloudSyncError extends Error {
  status: number;
  code: string;
  constructor(message: string, status: number, code = '') {
    super(message);
    this.status = status;
    this.code = code;
  }

  get quotaExhausted() {
    return (
      this.status === 429 ||
      this.code === 'RESOURCE_EXHAUSTED' ||
      this.code === 'quota_exceeded'
    );
  }
}

function workerSyncUrl(): string | null {
  const configured = process.env.EXPO_PUBLIC_AI_URL?.trim();

  if (!configured) return null;
  try {
    const url = new URL(configured);

    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.pathname !== '/ai' ||
      url.search ||
      url.hash
    )
      return null;

    return `${url.origin}/sync`;
  } catch {
    return null;
  }
}

async function tokenFor(uid: string, forceRefresh = false): Promise<string> {
  const user = auth?.currentUser;

  if (!user || user.uid !== uid) throw new Error('Sign in to sync your collection.');

  return user.getIdToken(forceRefresh);
}

async function authenticatedFetch(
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
    const code =
      typeof body?.error?.status === 'string'
        ? body.error.status
        : typeof body?.error === 'string'
          ? body.error
          : '';
    const message =
      (body && typeof body.error?.message === 'string' && body.error.message) ||
      (body && typeof body.message === 'string' && body.message) ||
      `Cloud sync returned HTTP ${response.status}.`;

    throw new CloudSyncError(message, response.status, code);
  }

  return response;
}

export function cloudStore(uid: string, durable: () => Promise<void>): CloudStore {
  const syncUrl = workerSyncUrl();
  const projectId =
    firebaseApp?.options.projectId || process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || '';
  const hasFirestore = !!(firebaseApp && projectId);

  if (!syncUrl && !hasFirestore) throw new Error('Firebase is not configured.');

  const baseUrl = hasFirestore
    ? `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`
    : '';
  const collectionUrl = baseUrl ? `${baseUrl}/users/${encodeURIComponent(uid)}/collection` : '';
  const knownEntries = new Map<string, CloudEntry>();
  let cursor = 0;
  let hydratedWorker = false;

  const entryKey = (entry: Pick<CloudEntry, 'kind' | 'id'>) => `${entry.kind}:${entry.id}`;
  const migratedKey = `${MIGRATED_KEY_PREFIX}${uid}`;
  let migratedChecked = migratedAccounts.has(uid);

  const isLegacyRetired = async () => {
    if (migratedAccounts.has(uid)) return true;
    if (migratedChecked) return false;
    migratedChecked = true;
    try {
      if ((await AsyncStorage.getItem(migratedKey)) === '1') {
        migratedAccounts.add(uid);

        return true;
      }
    } catch {
      // Ignore storage read failures; Worker sync remains primary.
    }

    return false;
  };

  const retireLegacyFirestore = () => {
    if (migratedAccounts.has(uid)) return;
    migratedAccounts.add(uid);
    void AsyncStorage.setItem(migratedKey, '1').catch(() => {});
  };

  const listFirestoreEntries = async (signal: AbortSignal): Promise<CloudEntry[]> => {
    const entries: CloudEntry[] = [];
    let pageToken = '';

    do {
      const params = new URLSearchParams({ pageSize: '300' });

      if (pageToken) params.set('pageToken', pageToken);

      const response = await authenticatedFetch(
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

  const listWorkerEntries = async (
    signal: AbortSignal,
  ): Promise<{ entries: CloudEntry[]; changed: boolean }> => {
    let changed = false;
    let hasMore = false;

    do {
      const response = await authenticatedFetch(
        uid,
        `${syncUrl}?since=${cursor}`,
        { method: 'GET' },
        AbortSignal.any([signal, AbortSignal.timeout(FIRESTORE_TIMEOUT_MS)]),
      );
      const data = (await response.json()) as {
        entries?: CloudEntry[];
        cursor?: number;
        hasMore?: boolean;
        migrated?: boolean;
      };
      const delta = Array.isArray(data.entries) ? data.entries : [];

      for (const entry of delta) {
        knownEntries.set(entryKey(entry), entry);
        changed = true;
      }
      if (typeof data.cursor === 'number' && data.cursor > cursor) cursor = data.cursor;
      hasMore = data.hasMore === true && delta.length > 0;
      if (!hasMore && data.migrated === true) retireLegacyFirestore();
    } while (hasMore);

    const first = !hydratedWorker;

    hydratedWorker = true;

    return { entries: [...knownEntries.values()], changed: first || changed };
  };

  const usingWorker = () =>
    !!syncUrl && (migratedAccounts.has(uid) || !unconfiguredSyncUrls.has(syncUrl));

  const fallbackAllowed = async (error: unknown) =>
    error instanceof CloudSyncError &&
    (error.status === 404 || error.status === 501) &&
    hasFirestore &&
    !(await isLegacyRetired());

  const writeFirestore = async (entries: CloudEntry[]) => {
    const writes: {
      update: { name: string; fields: ReturnType<typeof encodeFirestoreFields> };
    }[] = [];
    let bytes = 0;

    const flushBatch = async () => {
      if (!writes.length) return;

      const payload = writes.splice(0, writes.length);

      bytes = 0;
      await authenticatedFetch(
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
      const size = new TextEncoder().encode(JSON.stringify(entry)).length;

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
  };

  const writeWorker = async (entries: CloudEntry[]) => {
    const batch: CloudEntry[] = [];
    let bytes = 0;

    const flushBatch = async () => {
      if (!batch.length) return;

      const payload = batch.splice(0, batch.length);

      bytes = 0;
      await authenticatedFetch(
        uid,
        syncUrl!,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ entries: payload }),
        },
        AbortSignal.timeout(FIRESTORE_TIMEOUT_MS),
      );
      for (const entry of payload) knownEntries.set(entryKey(entry), entry);
    };

    for (const entry of entries) {
      const size = new TextEncoder().encode(JSON.stringify(entry)).length;

      if (batch.length >= WORKER_BATCH_LIMIT || bytes + size > 5_000_000) await flushBatch();
      batch.push(entry);
      bytes += size;
    }

    await flushBatch();
  };

  return {
    watch(receive, fail) {
      let stopped = false;
      let inflight: AbortController | null = null;
      let nextReadAt = 0;

      const refresh = () => {
        const now = Date.now();

        if (stopped || inflight || now < nextReadAt) return;
        if (!usingWorker() && now < readQuotaRetryAt) {
          nextReadAt = readQuotaRetryAt;
          fail(new CloudSyncError('Cloud sync is temporarily paused.', 429));

          return;
        }

        const controller = new AbortController();

        inflight = controller;
        const readEntries = async () => {
          if (usingWorker()) {
            try {
              const result = await listWorkerEntries(controller.signal);

              nextReadAt = Date.now() + WORKER_POLL_MS;
              if (!stopped && result.changed) receive(result.entries);

              return;
            } catch (error) {
              if (await fallbackAllowed(error)) {
                unconfiguredSyncUrls.add(syncUrl!);
              } else {
                throw error;
              }
            }
          }

          const entries = await listFirestoreEntries(controller.signal);
          // Listing bills per document, including tombstones. Read larger collections less often.
          const pollDelay = Math.max(
            FIRESTORE_MIN_POLL_MS,
            Math.min(FIRESTORE_MAX_POLL_MS, entries.length * 6_000),
          );

          nextReadAt = Date.now() + pollDelay;
          if (!stopped) receive(entries);
        };

        void readEntries()
          .catch((error) => {
            if (stopped || controller.signal.aborted) return;
            if (error instanceof CloudSyncError && error.quotaExhausted) {
              if (!usingWorker()) {
                readQuotaRetryAt = Date.now() + FIRESTORE_QUOTA_RETRY_MS;
                nextReadAt = readQuotaRetryAt;
              } else {
                nextReadAt = Date.now() + FIRESTORE_QUOTA_RETRY_MS;
              }
            } else {
              nextReadAt = Date.now() + FIRESTORE_RETRY_MS;
            }
            fail(error);
          })
          .finally(() => {
            if (inflight === controller) inflight = null;
          });
      };

      refresh();
      const timer = setInterval(() => {
        if (AppState.currentState === 'active') refresh();
      }, FIRESTORE_RETRY_MS);

      const appStateSub = AppState.addEventListener('change', (nextState) => {
        if (nextState === 'active') refresh();
      });

      return () => {
        stopped = true;
        clearInterval(timer);
        appStateSub.remove();
        inflight?.abort();
      };
    },
    async write(entries) {
      await durable();
      if (!entries.length) return;

      for (const entry of entries) {
        if (!isCloudEntry(entry))
          throw new Error('An unsupported save cannot be synced. Local saves are safe.');

        const size = new TextEncoder().encode(JSON.stringify(entry)).length;

        if (size > 900_000)
          throw new Error(
            'An image is too large for cloud sync. It remains on your device. Use an image link to sync it.',
          );
      }

      if (usingWorker()) {
        try {
          await writeWorker(entries);

          return;
        } catch (error) {
          if (await fallbackAllowed(error)) {
            unconfiguredSyncUrls.add(syncUrl!);
          } else {
            throw error;
          }
        }
      }

      await writeFirestore(entries);
    },
  };
}
