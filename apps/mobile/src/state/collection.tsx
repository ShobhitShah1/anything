import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type SetStateAction,
} from 'react';
import { AppState, Platform, useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import { randomUUID } from 'expo-crypto';
import AndroidLaunch from '../../modules/anything-launch';
import type { SavedItem } from '../shared/types';
import { startCollectionSync } from '../shared/utils/cloudSync';
import { createQuickCaptures } from '../shared/utils/quickCapture';
import { applyLinkPreview, fetchLinkPreview } from '../shared/utils/fetchPreview';
import { instagramMediaUrl, isInstagramUrl } from '../shared/utils/instagram';
import { auth, login, logout, onAuthStateChanged, type User } from '../services/auth';
import { cloudStore, CloudSyncError } from '../services/cloud-store';
import { palettes } from '../theme';
import { itemUrl } from '../utils/item';
import { loadText, saveText } from '../utils/device-storage';
import { GUEST_ITEM_LIMIT, guestLimitReached, GuestLimitError } from '../utils/guest-limit';
import { deleteLocalCredential } from '../utils/local-credentials';
import { canShowAds } from '../utils/ad-eligibility';
import { DEFAULT_FOLDERS, getFolderMeta } from '../shared/utils/storage';
import { isHiddenServiceError, visibleErrorMessage } from '../utils/user-error';

import {
  emptyCollection as empty,
  validateCollection,
  mergeQueuedCollection,
  prependSaves,
  removeCollectionItems,
  type CollectionData,
} from '../utils/collection-data';

const KEY = 'anything_native_v2';
const current = { current: empty };
const writes = { current: Promise.resolve() };
const sync: { current: ReturnType<typeof startCollectionSync> | null } = { current: null };
const collectionListeners = new Set<() => void>();
let hydrated = false;

function subscribeCollection(listener: () => void) {
  collectionListeners.add(listener);

  return () => collectionListeners.delete(listener);
}

function needsLinkPreviewRetry(item: SavedItem): boolean {
  if (item.type === 'link') {
    if (isInstagramUrl(item.url)) return !!instagramMediaUrl(item.url) && !item.previewImage;

    return (
      !item.description && (!item.title || [item.domain, item.url, 'Link'].includes(item.title))
    );
  }
  if (item.type === 'reddit_post') {
    return (
      !item.content &&
      (!item.title ||
        item.title === item.subreddit ||
        ['Reddit', 'reddit.com', 'Reddit post'].includes(item.title))
    );
  }
  if (item.type === 'x_post') {
    return !item.content || /^Post by @\w+ on X$|^Post on X$/u.test(item.content);
  }
  if (item.type === 'instagram_post') return !item.imageUrl;

  return false;
}

const collectionSnapshot = () => (hydrated ? current.current : null);

function publishCollection(data: CollectionData) {
  current.current = data;
  hydrated = true;
  collectionListeners.forEach((listener) => listener());
}

function useCollectionState(shareOnly: boolean) {
  const system = useColorScheme();
  const snapshot = useSyncExternalStore(
    subscribeCollection,
    collectionSnapshot,
    collectionSnapshot,
  );
  const data = snapshot ?? empty;
  const ready = snapshot !== null;
  const [error, setErrorState] = useState('');
  const setError = useCallback((next: SetStateAction<string>) => {
    setErrorState((current) => {
      const resolved = typeof next === 'function' ? next(current) : next;

      return visibleErrorMessage(resolved);
    });
  }, []);
  const [notice, setNotice] = useState('');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(!auth);
  const [busy, setBusy] = useState(false);
  const [signInPrompt, setSignInPrompt] = useState<'saves' | 'pro' | null>(null);
  const [membership, setMembership] = useState<{
    uid: string;
    active: boolean;
    adsEligible?: boolean;
  } | null>(null);
  const [devProUid, setDevProUid] = useState<string | null>(null);
  const [status, setStatus] = useState('local');
  const [attempt, setAttempt] = useState(0);
  const uid = user?.uid || '';
  const enabled = !!uid && data.syncUid === uid;
  const dark = data.theme === 'dark' || (data.theme === 'system' && system === 'dark');
  const colors = palettes[dark ? 'dark' : 'light'];
  const commit = useCallback(
    (update: (value: CollectionData) => CollectionData, beforePublish?: () => void) => {
      const task = writes.current
        .catch(() => {})
        .then(async () => {
          const previous = current.current;
          const next = update(previous);

          if (next === previous && !beforePublish) return;
          if (guestLimitReached(previous.items, next.items, !!auth?.currentUser)) {
            setNotice('');
            setSignInPrompt('saves');
            throw new GuestLimitError();
          }
          await saveText(AsyncStorage, KEY, JSON.stringify(next));
          try {
            beforePublish?.();
          } catch {
            // Animation preparation must not prevent publishing an already persisted collection.
          }
          publishCollection(next);
          if (next.items !== previous.items || next.folders !== previous.folders) {
            sync.current?.update(next);
          }
        });

      writes.current = task;
      void task.catch((error) => {
        if (error instanceof GuestLimitError) return;
        setError(
          `Could not save on this device: ${error.message}. Your previous collection is unchanged.`,
        );
      });

      return task;
    },
    [setError],
  );
  const reload = useCallback(async () => {
    const task = writes.current
      .catch(() => {})
      .then(async () => {
        const raw = await loadText(AsyncStorage, KEY);
        const parsed = raw
          ? validateCollection(JSON.parse(raw))
          : { ...empty, folders: DEFAULT_FOLDERS };
        const next =
          !parsed.folders.length && !parsed.items.length
            ? { ...parsed, folders: DEFAULT_FOLDERS }
            : parsed;

        publishCollection(next);
      });

    writes.current = task;
    try {
      await task;
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not read this collection.');
    }
  }, [setError]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Hydrate device storage before exposing the collection.
    if (!hydrated) void reload();
  }, [reload]);
  useEffect(
    () =>
      auth
        ? onAuthStateChanged(
            auth,
            (user) => {
              setUser(user);
              setMembership(null);
              setDevProUid(null);
              if (user) setSignInPrompt(null);
              setAuthReady(true);
            },
            (error) => {
              setError(error.message);
              setAuthReady(true);
            },
          )
        : undefined,
    [setError, setMembership],
  );
  useEffect(() => {
    if (shareOnly || !ready || !enabled) {
      return;
    }

    let disposed = false;
    let controller: ReturnType<typeof startCollectionSync> | null = null;
    const journal = current.current.journals[uid] || { pending: [] };
    const persistJournal = (patch: Partial<typeof journal>) => {
      void commit((value) => ({
        ...value,
        journals: {
          ...value.journals,
          [uid]: { ...(value.journals[uid] || { pending: [] }), ...patch },
        },
      }));
    };

    try {
      controller = startCollectionSync({
        initial: current.current,
        ...journal,
        store: cloudStore(uid, () => writes.current),
        persistPending: (pending) => persistJournal({ pending }),
        persistBaseline: (baseline) => persistJournal({ baseline }),
        apply: (collection) => {
          const before = current.current;

          if (!disposed)
            void commit((value) =>
              disposed ? value : { ...value, ...mergeQueuedCollection(before, value, collection) },
            );
        },
        status: (status, error) => {
          if (!disposed) {
            if (error instanceof CloudSyncError && error.quotaExhausted) {
              setStatus('quota');

              return;
            }
            setStatus(status);
            if (error && !isHiddenServiceError(error)) {
              const message = visibleErrorMessage(
                error,
                'Cloud sync failed. Check the database and rules, then retry.',
              );

              if (message) setError(message);
            }
          }
        },
      });
      sync.current = controller;
    } catch (error) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Report synchronous Firebase subscription setup failures.
      setStatus('error');
      setError(error instanceof Error ? error.message : 'Could not start sync.');
    }

    return () => {
      disposed = true;
      controller?.stop();
      sync.current = null;
    };
  }, [shareOnly, ready, uid, enabled, attempt, commit, setError]);

  const previewQueue = useRef<{ item: SavedItem; forceFresh: boolean }[]>([]);
  const previewWorkers = useRef(0);
  const previewRetriedAtRef = useRef(new Map<string, number>());

  const enrich = useCallback(
    (items: SavedItem[], forceFresh = false) => {
      previewQueue.current.push(
        ...items
          .filter((item) => 'url' in item || 'postUrl' in item)
          .map((item) => ({ item, forceFresh })),
      );

      const work = async () => {
        if (previewWorkers.current >= 2) return;
        previewWorkers.current++;
        try {
          while (previewQueue.current.length) {
            const { item, forceFresh } = previewQueue.current.shift()!;
            const url = 'url' in item ? item.url : 'postUrl' in item ? item.postUrl : undefined;

            if (!url) continue;

            previewRetriedAtRef.current.set(item.id, Date.now());
            const preview = await fetchLinkPreview(url, forceFresh);

            if (forceFresh && preview.error)
              setNotice('Preview unavailable. Your save is unchanged.');
            if (!preview.error)
              await commit((value) => ({
                ...value,
                items: value.items.map((existing) =>
                  existing.id === item.id && itemUrl(existing) === url
                    ? applyLinkPreview(existing, preview)
                    : existing,
                ),
              }));
          }
        } catch (error) {
          setError(error instanceof Error ? error.message : 'Could not update a preview.');
        } finally {
          previewWorkers.current--;
        }
      };

      void work();
      void work();
    },
    [commit, setError],
  );

  useEffect(() => {
    if (shareOnly || !ready) return;

    const runBackgroundRecovery = () => {
      if (AppState.currentState !== 'active') return;
      const now = Date.now();
      const all = current.current.items;
      const pendingLinks = all
        .filter((item) => {
          if (!needsLinkPreviewRetry(item)) return false;
          const lastTried = previewRetriedAtRef.current.get(item.id) ?? 0;

          return now - lastTried > 30_000;
        })
        .slice(0, 6);

      if (pendingLinks.length) {
        enrich(pendingLinks);
      }
    };

    const initialTimer = setTimeout(runBackgroundRecovery, 900);
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') runBackgroundRecovery();
    });

    return () => {
      clearTimeout(initialTimer);
      sub.remove();
    };
  }, [enrich, ready, shareOnly]);
  const capture = useCallback(
    async (text: string, linksOnly = false, folderId?: string, quiet = false) => {
      let created: SavedItem[] = [];

      await commit((value) => {
        const result = createQuickCaptures(text, value.items, linksOnly, folderId);
        const next = prependSaves(value, result.items, !quiet);

        if (quiet && guestLimitReached(value.items, next.items, !!auth?.currentUser)) {
          throw new GuestLimitError();
        }

        created = result.items;
        if (!quiet)
          setNotice(
            result.items.length
              ? `Saved ${result.items.length === 1 ? 'to your collection' : `${result.items.length} finds`}`
              : 'Already in your collection',
          );

        return next;
      });
      enrich(created);
    },
    [commit, enrich],
  );
  const save = useCallback(
    async (item: SavedItem) => {
      await commit((value) =>
        value.items.some((existing) => existing.id === item.id)
          ? {
              ...value,
              items: value.items.map((existing) => (existing.id === item.id ? item : existing)),
            }
          : prependSaves(value, [item]),
      );
      enrich([item]);
    },
    [commit, enrich],
  );
  const lastClipboard = useRef('');
  const canCaptureClipboard =
    !shareOnly &&
    ready &&
    authReady &&
    data.autoClipboard &&
    (!!uid || data.items.length < GUEST_ITEM_LIMIT);

  useEffect(() => {
    if (!canCaptureClipboard) return;

    let checking = false;
    let disposed = false;
    let recheck = false;
    const hasClipboardFocus = () =>
      AppState.currentState === 'active' && !AndroidLaunch?.isShareActivity?.();
    const check = async () => {
      if (disposed || !hasClipboardFocus()) return;
      if (checking) {
        recheck = true;

        return;
      }

      checking = true;
      try {
        const text = (await Clipboard.getStringAsync()).trim();

        if (!disposed && hasClipboardFocus() && text && text !== lastClipboard.current) {
          await capture(text, false, undefined, true);
          lastClipboard.current = text;
        }
      } catch {
        // Automatic clipboard checks stay quiet; persistence errors are reported by commit.
      } finally {
        checking = false;
        if (recheck) {
          recheck = false;
          void check();
        }
      }
    };
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    // Android can become active before its window regains clipboard access.
    const focusSubscription =
      Platform.OS === 'android'
        ? AppState.addEventListener('focus', () => void check())
        : undefined;

    void check();

    const timer = setInterval(() => void check(), 4000);

    return () => {
      disposed = true;
      clearInterval(timer);
      subscription.remove();
      focusSubscription?.remove();
    };
  }, [canCaptureClipboard, capture]);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => setNotice(''), 1800);

      return () => clearTimeout(timer);
    }
  }, [notice]);

  const accountAction = async (action: () => Promise<void>) => {
    if (busy || !authReady) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not connect your account.');
    } finally {
      setBusy(false);
    }
  };

  const pro =
    !!uid && ((membership?.uid === uid && membership.active) || (__DEV__ && devProUid === uid));
  const adsEligible = !!uid && membership?.uid === uid && membership.adsEligible === true;
  const showAds = !__DEV__ && canShowAds({ shareOnly, authReady, uid, pro, adsEligible });

  return {
    data,
    ready,
    error,
    setError,
    notice,
    setNotice,
    user,
    signInPrompt,
    setSignInPrompt,
    pro,
    adsEligible,
    showAds,
    devPro: __DEV__ && !!uid && devProUid === uid,
    setDevPro: (value: boolean) => setDevProUid(__DEV__ && value && uid ? uid : null),
    setMembership,
    busy: busy || !authReady,
    status: enabled ? status : 'local',
    enabled,
    dark,
    colors,
    commit,
    reload,
    capture,
    save,
    enrich,
    signIn: () =>
      accountAction(async () => {
        await login();

        const signedIn = auth?.currentUser;

        if (signedIn) await commit((value) => ({ ...value, syncUid: signedIn.uid }));
      }),
    signOut: () =>
      accountAction(async () => {
        await commit((value) => ({ ...value, syncUid: '' }));
        await logout();
      }),
    toggleSync: () => commit((value) => ({ ...value, syncUid: value.syncUid === uid ? '' : uid })),
    retrySync: () => {
      setError('');
      setAttempt((value) => value + 1);
    },
    remove: async (ids: string | readonly string[], beforePublish?: () => void) => {
      const removed = new Set(typeof ids === 'string' ? [ids] : ids);
      const credentialIds = current.current.items
        .filter((item) => item.type === 'credential' && removed.has(item.id))
        .map((item) => item.id);
      await commit((value) => removeCollectionItems(value, [...removed]), beforePublish);
      await Promise.all(credentialIds.map(deleteLocalCredential));
    },
    pin: (id: string) =>
      commit((value) => ({
        ...value,
        items: value.items.map((item) =>
          item.id === id ? { ...item, isPinned: !item.isPinned } : item,
        ),
      })),
    addFolder: async (name: string, parentId?: string) => {
      const id = randomUUID();
      const trimmed = name.trim();
      const meta = getFolderMeta(trimmed);

      await commit((value) => {
        if (parentId !== undefined && !value.folders.some((folder) => folder.id === parentId))
          throw new Error('That parent folder no longer exists.');

        return {
          ...value,
          folders: [
            ...value.folders,
            {
              id,
              name: trimmed,
              parentId,
              icon: meta.icon,
              color: meta.color,
              createdAt: Date.now(),
            },
          ],
        };
      });

      return id;
    },
  };
}

const CollectionContext = createContext<ReturnType<typeof useCollectionState> | null>(null);

export function CollectionProvider({
  children,
  shareOnly = false,
}: {
  children: ReactNode;
  shareOnly?: boolean;
}) {
  return <CollectionContext value={useCollectionState(shareOnly)}>{children}</CollectionContext>;
}
export function useCollection() {
  const context = use(CollectionContext);

  if (!context) throw new Error('Missing collection provider');

  return context;
}
