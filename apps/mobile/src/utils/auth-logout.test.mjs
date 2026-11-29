import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(
  readFileSync(new URL('../services/auth.ts', import.meta.url), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
).outputText;

function sessionHarness({
  stored,
  legacyStored,
  previous = true,
  expo = false,
  googleFailure = false,
  storageRemoveFailure = false,
  signInIdToken = 'google-id-token',
  fetchImpl,
} = {}) {
  const events = [];
  const fetchCalls = [];
  const store = new Map();

  if (stored) store.set('anything_firebase_auth_v1:api-1:app-1', JSON.stringify(stored));
  if (legacyStored) store.set('firebase:authUser:api-1:[DEFAULT]', JSON.stringify(legacyStored));

  let configured = false;
  const exports = {};

  runInNewContext(source, {
    exports,
    AbortController,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    Date,
    process: { env: { EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID: 'test-web-client' } },
    require(name) {
      if (name === './firebase-app') {
        return {
          firebaseApp: {
            options: {
              apiKey: 'api-1',
              authDomain: 'proj.firebaseapp.com',
              projectId: 'proj-1',
              appId: 'app-1',
            },
          },
        };
      }
      if (name === '@react-native-async-storage/async-storage') {
        return {
          __esModule: true,
          default: {
            getItem: async (key) => store.get(key) ?? null,
            setItem: async (key, value) => {
              store.set(key, value);
            },
            removeItem: async (key) => {
              if (key.startsWith('anything_firebase_auth_v1:')) {
                events.push('firebase-out');
                if (storageRemoveFailure) throw new Error('Firebase sign-out failed');
              }
              store.delete(key);
            },
          },
        };
      }
      if (name === 'expo/fetch') {
        return {
          fetch: async (url, init) => {
            fetchCalls.push({ url, init });
            if (fetchImpl) return fetchImpl(url, init);

            return new Response(JSON.stringify({}), { status: 200 });
          },
        };
      }
      if (name === 'expo-constants')
        return { __esModule: true, default: { appOwnership: expo ? 'expo' : null } };
      if (name === 'react-native') return { Platform: { OS: 'android' } };
      if (name === '@react-native-google-signin/google-signin') {
        events.push('google-import');

        return {
          isSuccessResponse: (res) => res?.type === 'success',
          GoogleSignin: {
            configure(options) {
              assert.equal(options.webClientId, 'test-web-client');
              events.push('configure');
              configured = true;
            },
            hasPlayServices: async () => true,
            signIn: async () => ({ type: 'success', data: { idToken: signInIdToken } }),
            hasPreviousSignIn: () => previous,
            signOut: async () => {
              if (!configured) throw new Error('apiClient is null - call configure() first');
              events.push('google-out');
              if (googleFailure) throw new Error('Google cleanup failed');
            },
          },
        };
      }
      throw new Error(`Unexpected module: ${name}`);
    },
  });

  const waitHydrated = () =>
    new Promise((resolve) => {
      const unsub = exports.onAuthStateChanged(exports.auth, (user) => {
        unsub();
        resolve(user);
      });
    });

  return {
    auth: exports.auth,
    login: exports.login,
    logout: exports.logout,
    onAuthStateChanged: exports.onAuthStateChanged,
    waitHydrated,
    store,
    events,
    fetchCalls,
  };
}

test('logout after a cold-start restored session configures Google before native sign-out', async () => {
  const app = sessionHarness({
    stored: {
      uid: 'restored-user',
      email: 'u@example.com',
      displayName: 'Test User',
      photoURL: null,
      idToken: 'tok-1',
      refreshToken: 'ref-1',
      expiresAt: Date.now() + 300_000,
    },
  });

  const restored = await app.waitHydrated();

  assert.equal(restored?.uid, 'restored-user');
  await app.logout();
  assert.equal(app.auth.currentUser, null);
  assert.deepEqual(app.events, ['firebase-out', 'google-import', 'configure', 'google-out']);
});

test('migrates legacy firebase/auth AsyncStorage session without forcing re-login', async () => {
  const app = sessionHarness({
    legacyStored: {
      uid: 'legacy-user',
      email: 'legacy@example.com',
      displayName: 'Legacy',
      photoURL: 'https://example.com/p.png',
      stsTokenManager: {
        accessToken: 'legacy-access',
        refreshToken: 'legacy-refresh',
        expirationTime: Date.now() + 600_000,
      },
    },
  });

  const restored = await app.waitHydrated();

  assert.equal(restored?.uid, 'legacy-user');
  assert.equal(restored?.photoURL, 'https://example.com/p.png');
  assert.equal(await restored.getIdToken(), 'legacy-access');
  assert.ok(app.store.has('anything_firebase_auth_v1:api-1:app-1'));
});

test('logout works without a cached Google account and in Expo Go', async () => {
  for (const options of [{ previous: false }, { expo: true }]) {
    const app = sessionHarness({
      ...options,
      stored: { uid: 'u', idToken: 't', refreshToken: 'r', expiresAt: Date.now() + 300_000 },
    });

    await app.waitHydrated();
    await app.logout();
    assert.equal(app.auth.currentUser, null);
    assert.ok(!app.events.includes('google-out'));
    if (options.expo) assert.deepEqual(app.events, ['firebase-out']);
  }
});

test('Google cleanup failure cannot leave the Firebase session signed in', async () => {
  const app = sessionHarness({
    googleFailure: true,
    stored: { uid: 'u', idToken: 't', refreshToken: 'r', expiresAt: Date.now() + 300_000 },
  });

  await app.waitHydrated();
  await assert.rejects(app.logout(), /Google cleanup failed/);
  assert.equal(app.auth.currentUser, null);
});

test('a Firebase sign-out failure is surfaced before touching the Google session', async () => {
  const app = sessionHarness({
    storageRemoveFailure: true,
    stored: { uid: 'u', idToken: 't', refreshToken: 'r', expiresAt: Date.now() + 300_000 },
  });

  await app.waitHydrated();
  await assert.rejects(app.logout(), /Firebase sign-out failed/);
  assert.ok(app.auth.currentUser);
  assert.deepEqual(app.events, ['firebase-out']);
});

test('login exchanges native Google idToken via Firebase Identity Toolkit REST without web redirect', async () => {
  const seen = [];
  const app = sessionHarness({
    fetchImpl: async (url) => {
      if (url.includes('accounts:signInWithIdp')) {
        return new Response(
          JSON.stringify({
            localId: 'fb-uid-1',
            idToken: 'fb-id-token-1',
            refreshToken: 'fb-refresh-1',
            expiresIn: '3600',
            email: 'user@example.com',
            displayName: 'Alex',
            photoUrl: 'https://example.com/a.png',
          }),
          { status: 200 },
        );
      }

      return new Response(
        JSON.stringify({
          id_token: 'fb-id-token-2',
          refresh_token: 'fb-refresh-2',
          expires_in: '3600',
        }),
        { status: 200 },
      );
    },
  });

  await app.waitHydrated();
  const unsub = app.onAuthStateChanged(app.auth, (u) => seen.push(u?.uid ?? null));

  await app.login();
  assert.equal(app.auth.currentUser?.uid, 'fb-uid-1');
  assert.equal(app.auth.currentUser?.displayName, 'Alex');
  assert.equal(app.auth.currentUser?.photoURL, 'https://example.com/a.png');
  assert.equal(seen.at(-1), 'fb-uid-1');
  assert.ok(
    app.fetchCalls[0].url.includes('identitytoolkit.googleapis.com/v1/accounts:signInWithIdp'),
  );
  assert.equal(await app.auth.currentUser.getIdToken(), 'fb-id-token-1');
  assert.equal(app.fetchCalls.length, 1);
  assert.equal(await app.auth.currentUser.getIdToken(true), 'fb-id-token-2');
  assert.ok(app.fetchCalls[1].url.includes('securetoken.googleapis.com/v1/token'));
  unsub();
});

test('revoked refresh token clears session while transient network error preserves restored user', async () => {
  let failMode = 'network';
  const app = sessionHarness({
    stored: {
      uid: 'u-1',
      email: null,
      displayName: null,
      photoURL: null,
      idToken: 'expired',
      refreshToken: 'ref-1',
      expiresAt: 1,
    },
    fetchImpl: async () => {
      if (failMode === 'network') throw new Error('Network offline');

      return new Response(JSON.stringify({ error: { message: 'INVALID_REFRESH_TOKEN' } }), {
        status: 400,
      });
    },
  });

  await app.waitHydrated();
  await assert.rejects(app.auth.currentUser.getIdToken(), /Network offline/);
  assert.equal(app.auth.currentUser?.uid, 'u-1');

  failMode = 'revoked';
  await assert.rejects(app.auth.currentUser.getIdToken(), /session expired/i);
  assert.equal(app.auth.currentUser, null);
});
