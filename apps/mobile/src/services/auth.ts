import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { fetch } from 'expo/fetch';
import { Platform } from 'react-native';
import { firebaseApp } from './firebase-app';

const TOKEN_REFRESH_BUFFER_MS = 60_000;
const AUTH_TIMEOUT_MS = 15_000;
const PERMANENT_TOKEN_ERRORS = new Set([
  'TOKEN_EXPIRED',
  'USER_DISABLED',
  'USER_NOT_FOUND',
  'INVALID_REFRESH_TOKEN',
  'INVALID_GRANT_TYPE',
  'MISSING_REFRESH_TOKEN',
]);

export type User = {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
};

type StoredSession = {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  idToken: string;
  refreshToken: string;
  expiresAt: number;
};

type AuthListener = (user: User | null) => void;
type AuthErrorListener = (error: Error) => void;

type AuthSubscription = {
  next: AuthListener;
  onError?: AuthErrorListener;
};

export type AuthClient = {
  currentUser: User | null;
};

type AuthState = {
  apiKey: string;
  storageKey: string;
  legacyStorageKey: string;
  client: AuthClient;
  session: StoredSession | null;
  hydrated: boolean;
  hydrationError: Error | null;
  hydratePromise: Promise<void>;
  refreshPromise: Promise<string> | null;
  listeners: Set<AuthSubscription>;
};

function parseSession(raw: string | null): StoredSession | null {
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;

    if (!parsed || typeof parsed !== 'object') return null;

    if (
      typeof parsed.uid === 'string' &&
      parsed.uid &&
      typeof parsed.refreshToken === 'string' &&
      parsed.refreshToken
    ) {
      return {
        uid: parsed.uid,
        email: typeof parsed.email === 'string' ? parsed.email : null,
        displayName: typeof parsed.displayName === 'string' ? parsed.displayName : null,
        photoURL: typeof parsed.photoURL === 'string' ? parsed.photoURL : null,
        idToken: typeof parsed.idToken === 'string' ? parsed.idToken : '',
        refreshToken: parsed.refreshToken,
        expiresAt: typeof parsed.expiresAt === 'number' ? parsed.expiresAt : 0,
      };
    }

    // Migrate persisted sessions saved by firebase/auth ReactNative persistence.
    const sts = parsed.stsTokenManager as Record<string, unknown> | undefined;

    if (
      typeof parsed.uid === 'string' &&
      parsed.uid &&
      sts &&
      typeof sts.refreshToken === 'string' &&
      sts.refreshToken
    ) {
      return {
        uid: parsed.uid,
        email: typeof parsed.email === 'string' ? parsed.email : null,
        displayName: typeof parsed.displayName === 'string' ? parsed.displayName : null,
        photoURL: typeof parsed.photoURL === 'string' ? parsed.photoURL : null,
        idToken: typeof sts.accessToken === 'string' ? sts.accessToken : '',
        refreshToken: sts.refreshToken,
        expiresAt: typeof sts.expirationTime === 'number' ? sts.expirationTime : 0,
      };
    }
  } catch {
    return null;
  }

  return null;
}

function authErrorMessage(body: unknown, fallback: string): { code: string; message: string } {
  if (body && typeof body === 'object') {
    const err = (body as { error?: unknown }).error;

    if (err && typeof err === 'object') {
      const msg = (err as { message?: unknown }).message;

      if (typeof msg === 'string' && msg) {
        const code = msg.split(':')[0].trim();

        return { code, message: friendlyAuthMessage(code) || msg };
      }
    }
  }

  return { code: '', message: fallback };
}

function friendlyAuthMessage(code: string): string | null {
  switch (code) {
    case 'USER_DISABLED':
      return 'This Google account has been disabled in Firebase.';
    case 'OPERATION_NOT_ALLOWED':
      return 'Google sign-in is not enabled for this Firebase project.';
    case 'INVALID_IDP_RESPONSE':
      return 'Google sign-in could not be verified. Check the project OAuth configuration.';
    case 'TOKEN_EXPIRED':
    case 'USER_NOT_FOUND':
    case 'INVALID_REFRESH_TOKEN':
      return 'Your session expired. Sign in again to continue.';
    default:
      return null;
  }
}

async function fetchJsonWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), AUTH_TIMEOUT_MS);

  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function createAuthState(): AuthState | null {
  if (!firebaseApp) return null;

  const { apiKey, appId } = firebaseApp.options;
  const storageKey = `anything_firebase_auth_v1:${apiKey}:${appId}`;
  const legacyStorageKey = `firebase:authUser:${apiKey}:[DEFAULT]`;
  const client: AuthClient = { currentUser: null };

  const state: AuthState = {
    apiKey,
    storageKey,
    legacyStorageKey,
    client,
    session: null,
    hydrated: false,
    hydrationError: null,
    hydratePromise: Promise.resolve(),
    refreshPromise: null,
    listeners: new Set(),
  };

  const notify = () => {
    for (const sub of state.listeners) {
      sub.next(state.client.currentUser);
    }
  };

  const persistSession = async (next: StoredSession | null) => {
    if (next) {
      await AsyncStorage.setItem(state.storageKey, JSON.stringify(next));
    } else {
      await AsyncStorage.removeItem(state.storageKey);
      await AsyncStorage.removeItem(state.legacyStorageKey).catch(() => {});
    }
  };

  const refreshIdToken = async (targetSession: StoredSession): Promise<string> => {
    if (state.refreshPromise) return state.refreshPromise;

    state.refreshPromise = (async () => {
      const response = await fetchJsonWithTimeout(
        `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(state.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(targetSession.refreshToken)}`,
        },
      );
      const body = await response.json().catch(() => null);

      if (!response.ok) {
        const { code, message } = authErrorMessage(
          body,
          `Token refresh returned HTTP ${response.status}.`,
        );

        if (PERMANENT_TOKEN_ERRORS.has(code) && state.session === targetSession) {
          state.session = null;
          state.client.currentUser = null;
          await persistSession(null).catch(() => {});
          notify();
        }

        throw new Error(message);
      }

      const data = body as Record<string, unknown> | null;
      const nextIdToken = typeof data?.id_token === 'string' ? data.id_token : '';
      const nextRefreshToken =
        typeof data?.refresh_token === 'string' && data.refresh_token
          ? data.refresh_token
          : targetSession.refreshToken;
      const expiresSec = Number(data?.expires_in ?? 3600);

      if (!nextIdToken) throw new Error('Firebase returned an empty ID token.');

      const updated: StoredSession = {
        ...targetSession,
        idToken: nextIdToken,
        refreshToken: nextRefreshToken,
        expiresAt: Date.now() + (Number.isFinite(expiresSec) ? expiresSec * 1000 : 3_600_000),
      };

      // Do not overwrite if the user signed out or changed accounts while refreshing.
      if (state.session === targetSession) {
        state.session = updated;
        state.client.currentUser = toUser(updated);
        await persistSession(updated).catch(() => {});
      }

      return nextIdToken;
    })().finally(() => {
      state.refreshPromise = null;
    });

    return state.refreshPromise;
  };

  const toUser = (session: StoredSession): User => ({
    uid: session.uid,
    email: session.email,
    displayName: session.displayName,
    photoURL: session.photoURL,
    getIdToken: async (forceRefresh = false) => {
      const current = state.session;

      if (!current || current.uid !== session.uid) {
        throw new Error('Sign in to continue.');
      }

      if (
        !forceRefresh &&
        current.idToken &&
        Date.now() < current.expiresAt - TOKEN_REFRESH_BUFFER_MS
      ) {
        return current.idToken;
      }

      return refreshIdToken(current);
    },
  });

  state.hydratePromise = (async () => {
    try {
      const raw = await AsyncStorage.getItem(state.storageKey);
      let restored = parseSession(raw);

      if (!restored) {
        const legacyRaw = await AsyncStorage.getItem(state.legacyStorageKey);

        restored = parseSession(legacyRaw);
        if (restored) {
          await AsyncStorage.setItem(state.storageKey, JSON.stringify(restored)).catch(() => {});
        }
      }

      if (!state.session && restored) {
        state.session = restored;
        state.client.currentUser = toUser(restored);
      }
    } catch (error) {
      state.hydrationError =
        error instanceof Error ? error : new Error('Could not restore session.');
    } finally {
      state.hydrated = true;
      if (state.hydrationError) {
        for (const sub of state.listeners) {
          if (sub.onError) sub.onError(state.hydrationError);
          else sub.next(state.client.currentUser);
        }
      } else {
        notify();
      }
    }
  })();

  authInternals.set(state.client, { state, notify, persistSession, toUser });

  return state;
}

const authInternals = new WeakMap<
  AuthClient,
  {
    state: AuthState;
    notify: () => void;
    persistSession: (next: StoredSession | null) => Promise<void>;
    toUser: (session: StoredSession) => User;
  }
>();

const initialState = createAuthState();

export const auth: AuthClient | null = initialState?.client ?? null;

export function onAuthStateChanged(
  client: AuthClient,
  next: AuthListener,
  onError?: AuthErrorListener,
): () => void {
  const internal = authInternals.get(client);

  if (!internal) {
    next(client.currentUser);

    return () => {};
  }

  const { state } = internal;
  let active = true;

  const sub: AuthSubscription = {
    next: (user) => {
      if (active) next(user);
    },
    onError: onError
      ? (error) => {
          if (active) onError(error);
        }
      : undefined,
  };

  state.listeners.add(sub);

  if (state.hydrated) {
    if (state.hydrationError && onError) {
      onError(state.hydrationError);
    } else {
      next(client.currentUser);
    }
  }

  return () => {
    active = false;
    state.listeners.delete(sub);
  };
}

async function googleClient() {
  const client = await import('@react-native-google-signin/google-signin');

  // Restored sessions can exist before Google Sign-In has been configured in this process.
  client.GoogleSignin.configure({
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
  });

  return client;
}

export async function login() {
  if (!auth) throw new Error('Add your Firebase configuration to .env and restart Expo.');

  const internal = authInternals.get(auth);

  if (!internal) throw new Error('Add your Firebase configuration to .env and restart Expo.');

  if (Constants.appOwnership === 'expo') {
    throw new Error(
      'Google login needs a development build. Local saves work in Expo Go. See the mobile README.',
    );
  }

  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;

  if (Platform.OS === 'ios' && !process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID) {
    throw new Error(
      'Set the iOS OAuth client ID and GOOGLE_IOS_URL_SCHEME, then rebuild the iOS app.',
    );
  }
  if (!webClientId) {
    throw new Error(
      'Set EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID and register this app in the Firebase project.',
    );
  }

  const { GoogleSignin, isSuccessResponse } = await googleClient();

  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });

  const result = await GoogleSignin.signIn();

  if (!isSuccessResponse(result)) return;
  if (!result.data.idToken) {
    throw new Error(
      'Google returned no ID token. Check the OAuth client and Android SHA-1 fingerprint.',
    );
  }

  const { state, notify, persistSession, toUser } = internal;
  const response = await fetchJsonWithTimeout(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${encodeURIComponent(state.apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        postBody: `id_token=${encodeURIComponent(result.data.idToken)}&providerId=google.com`,
        requestUri: 'http://localhost',
        returnIdpCredential: true,
        returnSecureToken: true,
      }),
    },
  );
  const body = await response.json().catch(() => null);

  if (!response.ok) {
    const { message } = authErrorMessage(
      body,
      `Firebase sign-in returned HTTP ${response.status}.`,
    );

    throw new Error(message);
  }

  const data = body as Record<string, unknown> | null;
  const uid = typeof data?.localId === 'string' ? data.localId : '';
  const idToken = typeof data?.idToken === 'string' ? data.idToken : '';
  const refreshToken = typeof data?.refreshToken === 'string' ? data.refreshToken : '';
  const expiresSec = Number(data?.expiresIn ?? 3600);

  if (!uid || !idToken || !refreshToken) {
    throw new Error('Firebase returned an incomplete sign-in session.');
  }

  const nextSession: StoredSession = {
    uid,
    email: typeof data?.email === 'string' ? data.email : null,
    displayName: typeof data?.displayName === 'string' ? data.displayName : null,
    photoURL: typeof data?.photoUrl === 'string' ? data.photoUrl : null,
    idToken,
    refreshToken,
    expiresAt: Date.now() + (Number.isFinite(expiresSec) ? expiresSec * 1000 : 3_600_000),
  };

  await persistSession(nextSession);
  state.session = nextSession;
  state.client.currentUser = toUser(nextSession);
  state.hydrated = true;
  state.hydrationError = null;
  notify();
}

export async function logout() {
  if (auth) {
    const internal = authInternals.get(auth);

    if (internal) {
      const { state, notify, persistSession } = internal;

      await persistSession(null);
      state.session = null;
      state.client.currentUser = null;
      notify();
    } else {
      auth.currentUser = null;
    }
  }

  if (Constants.appOwnership !== 'expo') {
    const { GoogleSignin } = await googleClient();

    if (GoogleSignin.hasPreviousSignIn()) await GoogleSignin.signOut();
  }
}
