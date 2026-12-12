import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { collection, doc, getFirestore, onSnapshot, writeBatch } from 'firebase/firestore';
import { firebaseConfig } from './firebaseConfig';
import type { CloudEntry, CloudStore } from './cloudSync';
import { isCloudEntry } from './cloudSync';

if (!firebaseConfig)
  throw new Error('Google sign-in is not configured yet. You can continue on this device.');
const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export { onAuthStateChanged };
export function login() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, provider);
}
export const logout = () => signOut(auth);

function workerSyncUrl(): string | null {
  const configured = import.meta.env.VITE_CLOUDFLARE_WORKER_URL?.trim();
  if (!configured) return null;
  try {
    const url = new URL(configured);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    return `${url.origin}/sync`;
  } catch {
    return null;
  }
}

const MIGRATED_KEY_PREFIX = 'anything_d1_migrated_';
const unconfiguredSyncUrls = new Set<string>();
const migratedAccounts = new Set<string>();

function isLegacyRetired(uid: string): boolean {
  if (migratedAccounts.has(uid)) return true;
  try {
    if (localStorage.getItem(`${MIGRATED_KEY_PREFIX}${uid}`) === '1') {
      migratedAccounts.add(uid);
      return true;
    }
  } catch {
    // Ignore storage read errors.
  }
  return false;
}

function retireLegacyFirestore(uid: string) {
  if (migratedAccounts.has(uid)) return;
  migratedAccounts.add(uid);
  try {
    localStorage.setItem(`${MIGRATED_KEY_PREFIX}${uid}`, '1');
  } catch {
    // Ignore storage write errors.
  }
}

export function cloudStore(uid: string): CloudStore {
  const syncUrl = workerSyncUrl();

  const firestoreStore = (): CloudStore => {
    const db = getFirestore(app);
    const records = collection(db, 'users', uid, 'collection');
    let receivedServer = false;
    return {
      watch(receive, fail) {
        return onSnapshot(
          records,
          { includeMetadataChanges: true },
          (snapshot) => {
            // A stale cache must never be mistaken for an empty server collection.
            if (!receivedServer && snapshot.metadata.fromCache) return;
            receivedServer = true;
            receive(snapshot.docs.map((record) => record.data() as CloudEntry));
          },
          fail,
        );
      },
      async write(entries) {
        let batch = writeBatch(db);
        let bytes = 0;
        for (const entry of entries) {
          if (!isCloudEntry(entry))
            throw new Error(
              'One save has an unsupported format. Your local collection is unchanged; export a backup before editing it.',
            );
          const size = new TextEncoder().encode(JSON.stringify(entry)).length;
          if (size > 900_000)
            throw new Error(
              'One save is too large for cloud sync. It is still saved on this device. Use an image link instead of a large uploaded image.',
            );
          if (bytes + size > 5_000_000) {
            await batch.commit();
            batch = writeBatch(db);
            bytes = 0;
          }
          batch.set(doc(records, `${entry.kind}-${encodeURIComponent(entry.id)}`), entry);
          bytes += size;
        }
        await batch.commit();
      },
    };
  };

  if (!syncUrl || (!isLegacyRetired(uid) && unconfiguredSyncUrls.has(syncUrl)))
    return firestoreStore();

  const known = new Map<string, CloudEntry>();
  let cursor = 0;
  let hydrated = false;
  let fallback: CloudStore | null = null;
  const entryKey = (entry: Pick<CloudEntry, 'kind' | 'id'>) => `${entry.kind}:${entry.id}`;

  const authFetch = async (url: string, init: RequestInit, signal: AbortSignal) => {
    const run = async (forceRefresh: boolean) => {
      const user = auth.currentUser;
      if (!user || user.uid !== uid) throw new Error('Sign in to sync your collection.');
      const token = await user.getIdToken(forceRefresh);
      return fetch(url, {
        ...init,
        headers: { ...init.headers, Authorization: `Bearer ${token}` },
        signal,
      });
    };
    let response = await run(false);
    if (response.status === 401) response = await run(true);
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        error?: string;
        message?: string;
      } | null;
      const err = new Error(body?.message || `Cloud sync returned HTTP ${response.status}.`) as Error & {
        status?: number;
        code?: string;
      };
      err.status = response.status;
      err.code = typeof body?.error === 'string' ? body.error : '';
      throw err;
    }
    return response;
  };

  return {
    watch(receive, fail) {
      let stopped = false;
      let stopFallback: (() => void) | undefined;
      let inflight: AbortController | null = null;
      let nextReadAt = 0;

      const refresh = () => {
        if (stopped || fallback || inflight || Date.now() < nextReadAt) return;
        const controller = new AbortController();
        inflight = controller;
        void (async () => {
          let changed = false;
          let hasMore = false;
          do {
            const response = await authFetch(
              `${syncUrl}?since=${cursor}`,
              { method: 'GET' },
              AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
            );
            const data = (await response.json()) as {
              entries?: CloudEntry[];
              cursor?: number;
              hasMore?: boolean;
              migrated?: boolean;
            };
            const delta = Array.isArray(data.entries) ? data.entries : [];
            for (const entry of delta) {
              known.set(entryKey(entry), entry);
              changed = true;
            }
            if (typeof data.cursor === 'number' && data.cursor > cursor) cursor = data.cursor;
            hasMore = data.hasMore === true && delta.length > 0;
            if (!hasMore && data.migrated === true) retireLegacyFirestore(uid);
          } while (hasMore);
          const first = !hydrated;
          hydrated = true;
          nextReadAt = Date.now() + 60_000;
          if (!stopped && (first || changed)) receive([...known.values()]);
        })()
          .catch((error: unknown) => {
            if (stopped || controller.signal.aborted) return;
            const status = (error as { status?: number } | null)?.status;
            if ((status === 404 || status === 501) && !isLegacyRetired(uid)) {
              unconfiguredSyncUrls.add(syncUrl);
              fallback = firestoreStore();
              stopFallback = fallback.watch(receive, fail);
              return;
            }
            nextReadAt = Date.now() + (status === 429 ? 15 * 60_000 : 60_000);
            fail(error);
          })
          .finally(() => {
            if (inflight === controller) inflight = null;
          });
      };

      refresh();
      const timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') refresh();
      }, 60_000);
      const onVisible = () => {
        if (document.visibilityState === 'visible') refresh();
      };
      document.addEventListener('visibilitychange', onVisible);

      return () => {
        stopped = true;
        window.clearInterval(timer);
        document.removeEventListener('visibilitychange', onVisible);
        inflight?.abort();
        stopFallback?.();
      };
    },
    async write(entries) {
      if (fallback || unconfiguredSyncUrls.has(syncUrl)) {
        await (fallback ?? firestoreStore()).write(entries);
        return;
      }
      for (const entry of entries) {
        if (!isCloudEntry(entry))
          throw new Error(
            'One save has an unsupported format. Your local collection is unchanged; export a backup before editing it.',
          );
        const size = new TextEncoder().encode(JSON.stringify(entry)).length;
        if (size > 900_000)
          throw new Error(
            'One save is too large for cloud sync. It is still saved on this device. Use an image link instead of a large uploaded image.',
          );
      }
      const batch: CloudEntry[] = [];
      let bytes = 0;
      const flush = async () => {
        if (!batch.length) return;
        const payload = batch.splice(0, batch.length);
        bytes = 0;
        await authFetch(
          syncUrl,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ entries: payload }),
          },
          AbortSignal.timeout(15_000),
        );
        for (const entry of payload) known.set(entryKey(entry), entry);
      };
      try {
        for (const entry of entries) {
          const size = new TextEncoder().encode(JSON.stringify(entry)).length;
          if (batch.length >= 100 || bytes + size > 5_000_000) await flush();
          batch.push(entry);
          bytes += size;
        }
        await flush();
      } catch (error) {
        const status = (error as { status?: number } | null)?.status;
        if ((status === 404 || status === 501) && !isLegacyRetired(uid)) {
          unconfiguredSyncUrls.add(syncUrl);
          fallback = firestoreStore();
          await fallback.write(entries);
          return;
        }
        throw error;
      }
    },
  };
}
