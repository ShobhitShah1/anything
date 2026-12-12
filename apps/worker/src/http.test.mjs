import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from './index.ts';
import { firebase, encodeUsage, decodeUsage } from './firebase.ts';

const pair = await crypto.subtle.generateKey(
  {
    name: 'RSASSA-PKCS1-v1_5',
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: 'SHA-256',
  },
  true,
  ['sign', 'verify'],
);
const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`;
const env = {
  FIREBASE_PROJECT_ID: 'test-project',
  FIREBASE_API_KEY: 'public-test',
  FIREBASE_SERVICE_ACCOUNT: JSON.stringify({
    project_id: 'test-project',
    client_email: 'worker@test-project.iam.gserviceaccount.com',
    private_key: pem,
  }),
  GROQ_API_KEYS: 'gsk_test1234567890123',
  REVENUECAT_SECRET_API_KEY: 'test-secret',
  ADMIN_CONSOLE_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5173,http://127.0.0.1:5174',
};
const request = (action = 'generate', token = 'valid') =>
  new Request('https://example.com/ai', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      action,
      messages: [{ role: 'user', content: 'Write a note' }],
    }),
  });
const event = (content, finish_reason = null) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason }] })}\n\n`;

let fixture = 0;
function upstream(initial = {}) {
  env.GROQ_API_KEYS = `gsk_case${++fixture}abcdefghijklmnop`;
  let fields = initial === null ? null : encodeUsage(initial);
  let version = 1;
  let calls = 0;
  let fail = false;
  const mock = async (input, options) => {
    const url = new URL(String(input));
    if (url.hostname === 'identitytoolkit.googleapis.com') {
      const token = JSON.parse(options.body).idToken;
      return ['valid', 'owner'].includes(token)
        ? Response.json({
            users: [
              {
                localId: token === 'owner' ? '28J4d7cdG9W7az1zZu6x4O5INbp1' : 'uid',
                providerUserInfo: [{ providerId: 'google.com' }],
              },
            ],
          })
        : Response.json({ error: {} }, { status: 400 });
    }
    if (url.hostname === 'oauth2.googleapis.com')
      return Response.json({ access_token: 'server-token', expires_in: 3600 });
    if (url.hostname === 'api.revenuecat.com') {
      if (url.pathname.endsWith('/target-user'))
        return Response.json({
          subscriber: {
            entitlements: {
              anything_pro: {
                expires_date: '2030-01-01T00:00:00Z',
                grace_period_expires_date: null,
                product_identifier: 'pro_monthly',
              },
            },
            subscriptions: { pro_monthly: { is_sandbox: false } },
          },
        });
      return Response.json({ subscriber: { entitlements: {} } });
    }
    if (url.hostname === 'firestore.googleapis.com') {
      if (options.method === 'PATCH') {
        if (
          fields
            ? url.searchParams.get('currentDocument.updateTime') !== String(version)
            : url.searchParams.get('currentDocument.exists') !== 'false'
        )
          return Response.json({ error: { status: 'FAILED_PRECONDITION' } }, { status: 412 });
        fields = JSON.parse(options.body).fields;
        version++;
      }
      return fields
        ? Response.json({ fields, updateTime: String(version) })
        : Response.json({ error: { status: 'NOT_FOUND' } }, { status: 404 });
    }
    if (url.hostname === 'api.groq.com') {
      calls++;
      if (fail) return new Response('', { status: 500 });
      return new Response(event('A useful draft.') + event('', 'stop') + 'data: [DONE]\n\n', {
        headers: { 'Content-Type': 'text/event-stream' },
      });
    }
    throw new Error('Unexpected endpoint');
  };
  return {
    mock,
    usage: () => decodeUsage(fields || {}),
    calls: () => calls,
    fail: () => {
      fail = true;
    },
  };
}
async function invoke(req) {
  const pending = [];
  const response = await worker.fetch(req, env, {
    waitUntil: (task) => pending.push(task),
  });
  const text = await response.text();
  await Promise.all(pending);
  return { response, text };
}

test('admin CORS preflight allows only configured console origins', async () => {
  const allowed = await invoke(
    new Request('https://example.com/ai', {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type',
      },
    }),
  );
  assert.equal(allowed.response.status, 204);
  assert.equal(
    allowed.response.headers.get('Access-Control-Allow-Origin'),
    'http://localhost:5173',
  );

  const screenshotOrigin = await invoke(
    new Request('https://example.com/ai', {
      method: 'OPTIONS',
      headers: { Origin: 'http://127.0.0.1:5174' },
    }),
  );
  assert.equal(screenshotOrigin.response.status, 204);
  assert.equal(
    screenshotOrigin.response.headers.get('Access-Control-Allow-Origin'),
    'http://127.0.0.1:5174',
  );
  assert.equal(allowed.response.headers.get('Access-Control-Allow-Methods'), 'POST, OPTIONS');

  const blocked = await invoke(
    new Request('https://example.com/ai', {
      method: 'OPTIONS',
      headers: { Origin: 'https://unlisted.example' },
    }),
  );
  assert.equal(blocked.response.status, 403);
});

test('admin status response includes CORS headers for an allowed console origin', async (t) => {
  const source = upstream();
  t.mock.method(globalThis, 'fetch', source.mock);
  const result = await invoke(
    new Request('https://example.com/ai', {
      method: 'POST',
      headers: {
        Origin: 'http://127.0.0.1:5173',
        Authorization: 'Bearer valid',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action: 'status' }),
    }),
  );
  assert.equal(result.response.status, 200);
  assert.equal(result.response.headers.get('Access-Control-Allow-Origin'), 'http://127.0.0.1:5173');
  assert.equal(JSON.parse(result.text).remaining, 3);
});

test('admin account status returns verified subscription expiry and remaining quota only to owner', async (t) => {
  const source = upstream({ freeUsed: 2 });
  t.mock.method(globalThis, 'fetch', source.mock);
  const makeRequest = (token) =>
    new Request('https://example.com/ai', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'admin_status', uid: 'target-user' }),
    });

  const denied = await invoke(makeRequest('valid'));
  assert.equal(denied.response.status, 403);
  assert.equal(JSON.parse(denied.text).error, 'admin_required');

  const result = await invoke(makeRequest('owner'));
  const value = JSON.parse(result.text);
  assert.equal(result.response.status, 200);
  assert.equal(value.paid, true);
  assert.equal(value.remaining, 100);
  assert.equal(value.subscription.expiresAt, '2030-01-01T00:00:00Z');
  assert.equal(value.subscription.productIdentifier, 'pro_monthly');
});

test('worker denies absent and invalid identity before generation', async (t) => {
  const source = upstream();
  t.mock.method(globalThis, 'fetch', source.mock);
  for (const token of ['', 'forged'])
    assert.equal((await invoke(request('generate', token))).response.status, 401);
  assert.equal(source.calls(), 0);
  assert.equal((await invoke(new Request('https://example.com/ai'))).response.status, 405);
});
test('three successful responses are enforced through Firestore, then a paywall response', async (t) => {
  const source = upstream();
  t.mock.method(globalThis, 'fetch', source.mock);
  for (let i = 0; i < 3; i++) {
    const result = await invoke(request());
    assert.equal(result.response.status, 200);
    assert.match(result.text, /A useful draft/);
    assert.match(result.text, /\[DONE\]/);
  }
  assert.equal(source.usage().freeUsed, 3);
  assert.equal(source.calls(), 3);
  const denied = await invoke(request());
  assert.equal(denied.response.status, 402);
  assert.equal(JSON.parse(denied.text).error, 'subscription_required');
});
test('parallel requests cannot spend the final free response twice', async (t) => {
  const source = upstream({ freeUsed: 2 });
  t.mock.method(globalThis, 'fetch', source.mock);
  const responses = await Promise.all(Array.from({ length: 4 }, () => invoke(request())));
  assert.equal(responses.filter((r) => r.response.status === 200).length, 1);
  assert.equal(source.usage().freeUsed, 3);
  assert.equal(source.calls(), 1);
});
test('failed upstream generation releases the reservation and preserves free allowance', async (t) => {
  const source = upstream();
  source.fail();
  t.mock.method(globalThis, 'fetch', source.mock);
  const result = await invoke(request());
  assert.match(result.text, /error/);
  assert.equal(source.usage().freeUsed, 0);
  assert.equal(source.usage().pending, null);
});
test('Firestore field mapping preserves quota and reservation data', () => {
  const value = {
    freeUsed: 3,
    paidUsed: 7,
    month: '2026-10',
    pending: { id: 'request', until: 12345 },
  };
  assert.deepEqual(decodeUsage(encodeUsage(value)), value);
});
test('Firestore writes retry a stale revision instead of overwriting another request', async () => {
  let writes = 0;
  let reads = 0;
  const source = upstream();
  const mock = async (input, options) => {
    if (String(input).includes('firestore.googleapis.com')) {
      if (options.method === 'PATCH' && ++writes === 1)
        return Response.json({ error: { status: 'ABORTED' } }, { status: 409 });
      if (!options.method) reads++;
    }
    return source.mock(input, options);
  };
  await firebase(env, mock).update('uid', (usage) => ({
    ...usage,
    freeUsed: (usage.freeUsed || 0) + 1,
  }));
  assert.equal(writes, 2);
  assert.equal(reads, 2);
  assert.equal(source.usage().freeUsed, 1);
});

test('new-account document creation uses a precondition and retries creation races', async () => {
  const source = upstream(null);
  const client = firebase(env, source.mock);
  await Promise.all(
    [1, 2].map(() =>
      client.update('uid', (usage) => ({
        ...usage,
        freeUsed: (usage.freeUsed || 0) + 1,
      })),
    ),
  );
  assert.equal(source.usage().freeUsed, 2);
});
test('oversized requests stop before provider or quota writes', async (t) => {
  const source = upstream();
  t.mock.method(globalThis, 'fetch', source.mock);
  const response = await invoke(
    new Request('https://example.com/ai', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid',
        'Content-Type': 'application/json',
      },
      body: 'x'.repeat(170001),
    }),
  );
  assert.equal(response.response.status, 413);
  assert.equal(source.calls(), 0);
  assert.equal(source.usage().freeUsed, 0);
});
test('response text arrives progressively, and success is charged before the terminal event', async (t) => {
  const source = upstream();
  const encoder = new TextEncoder();
  let complete;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(event('First')));
      complete = () => {
        controller.enqueue(
          encoder.encode(event(' second') + event('', 'stop') + 'data: [DONE]\n\n'),
        );
        controller.close();
      };
    },
  });
  t.mock.method(globalThis, 'fetch', async (url, init) =>
    String(url).includes('api.groq.com')
      ? new Response(body, { headers: { 'Content-Type': 'text/event-stream' } })
      : source.mock(url, init),
  );
  const pending = [];
  const response = await worker.fetch(request(), env, {
    waitUntil: (task) => pending.push(task),
  });
  const reader = response.body.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  assert.match(first, /First/);
  assert.equal(source.usage().freeUsed, 0);
  assert.ok(source.usage().pending);
  complete();
  let rest = '';
  while (true) {
    const next = await reader.read();
    if (next.done) break;
    rest += new TextDecoder().decode(next.value);
  }
  await Promise.all(pending);
  assert.match(rest, /second/);
  assert.match(rest, /\[DONE\]/);
  assert.equal(source.usage().freeUsed, 1);
  assert.equal(source.usage().pending, null);
});

test('a verified store subscription unlocks the paid quota and never spends free allowance', async (t) => {
  const source = upstream({ freeUsed: 3 });
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    if (new URL(String(input)).hostname === 'api.revenuecat.com')
      return Response.json({
        subscriber: {
          entitlements: {
            anything_pro: {
              product_identifier: 'pro_monthly',
              expires_date: new Date(Date.now() + 86400000).toISOString(),
            },
          },
          subscriptions: { pro_monthly: { is_sandbox: false } },
        },
      });
    return source.mock(input, options);
  });
  const status = await invoke(request('status'));
  assert.equal(status.response.status, 200);
  assert.equal(JSON.parse(status.text).paid, true);
  assert.equal(JSON.parse(status.text).limit, 100);
  const answer = await invoke(request());
  assert.equal(answer.response.status, 200);
  assert.equal(source.usage().paidUsed, 1);
  assert.equal(source.usage().freeUsed, 3);
});

test('sandbox subscriptions cannot grant production access, and billing outages do not spend quota', async (t) => {
  const source = upstream({ freeUsed: 3 });
  let unavailable = false;
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    if (new URL(String(input)).hostname === 'api.revenuecat.com')
      return unavailable
        ? new Response('', { status: 503 })
        : Response.json({
            subscriber: {
              entitlements: {
                anything_pro: { product_identifier: 'test_pro', expires_date: null },
              },
              subscriptions: { test_pro: { is_sandbox: true } },
            },
          });
    return source.mock(input, options);
  });
  const sandbox = await invoke(request());
  assert.equal(sandbox.response.status, 402);
  assert.equal(source.calls(), 0);
  unavailable = true;
  const outage = await invoke(request());
  assert.equal(outage.response.status, 503);
  assert.equal(JSON.parse(outage.text).error, 'billing_unavailable');
  assert.equal(source.usage().freeUsed, 3);
  assert.equal(source.calls(), 0);
});

test('expiry and renewal are rechecked on each request without trusting a stale app flag', async (t) => {
  const source = upstream({
    freeUsed: 3,
    paidUsed: 5,
    month: new Date().toISOString().slice(0, 7),
  });
  let active = true;
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    if (new URL(String(input)).hostname === 'api.revenuecat.com')
      return Response.json({
        subscriber: {
          entitlements: {
            anything_pro: {
              product_identifier: 'monthly',
              expires_date: new Date(Date.now() + (active ? 86400000 : -86400000)).toISOString(),
            },
          },
          subscriptions: { monthly: { is_sandbox: false } },
        },
      });
    return source.mock(input, options);
  });
  assert.equal(JSON.parse((await invoke(request('status'))).text).paid, true);
  active = false;
  assert.equal(JSON.parse((await invoke(request('status'))).text).paid, false);
  assert.equal((await invoke(request())).response.status, 402);
  active = true;
  const renewed = JSON.parse((await invoke(request('status'))).text);
  assert.equal(renewed.paid, true);
  assert.equal(renewed.used, 5);
  assert.equal(source.calls(), 0);
});

function createMemoryD1() {
  const aiUsage = new Map();
  const entries = new Map();
  const migrations = new Map();
  const blogViews = new Map();

  const statement = (sql, params = []) => {
    const exec = () => {
      if (sql.startsWith('CREATE TABLE IF NOT EXISTS blog_views')) {
        return { changes: 0 };
      }
      if (sql.startsWith('SELECT slug, views FROM blog_views')) {
        return { results: [...blogViews.values()].map(({ slug, views }) => ({ slug, views })) };
      }
      if (sql.startsWith('SELECT views FROM blog_views WHERE slug = ?')) {
        const row = blogViews.get(params[0]);
        return { first: row ? { views: row.views } : null };
      }
      if (sql.startsWith('INSERT INTO blog_views')) {
        const [slug, updated_at] = params;
        const existing = blogViews.get(slug);
        const views = (existing?.views ?? 0) + 1;
        blogViews.set(slug, { slug, views, updated_at });
        return { first: { views }, changes: 1 };
      }
      if (sql.startsWith('SELECT free_used, paid_used')) {
        const row = aiUsage.get(params[0]);
        return { first: row ? { ...row } : null, results: row ? [{ ...row }] : [] };
      }
      if (sql.startsWith('INSERT OR IGNORE INTO ai_usage')) {
        const [uid, free_used, paid_used, month, pending_id, pending_until] = params;
        if (aiUsage.has(uid)) return { changes: 0 };
        aiUsage.set(uid, { uid, free_used, paid_used, month, pending_id, pending_until, updated_at: 1 });
        return { changes: 1 };
      }
      if (sql.startsWith('UPDATE ai_usage')) {
        const [free_used, paid_used, month, pending_id, pending_until, nextVersion, uid, version] =
          params;
        const row = aiUsage.get(uid);
        if (!row || row.updated_at !== version) return { changes: 0 };
        aiUsage.set(uid, {
          uid,
          free_used,
          paid_used,
          month,
          pending_id,
          pending_until,
          updated_at: nextVersion,
        });
        return { changes: 1 };
      }
      if (sql.startsWith('SELECT firestore_imported_at, last_attempt_at FROM sync_migrations')) {
        const row = migrations.get(params[0]);
        return { first: row ? { ...row } : null };
      }
      if (sql.startsWith('INSERT INTO sync_migrations (uid, firestore_imported_at, last_attempt_at) VALUES (?, 0, ?)')) {
        const [uid, last_attempt_at] = params;
        const existing = migrations.get(uid);
        migrations.set(uid, {
          uid,
          firestore_imported_at: existing?.firestore_imported_at ?? 0,
          last_attempt_at,
        });
        return { changes: 1 };
      }
      if (sql.startsWith('INSERT INTO sync_migrations (uid, firestore_imported_at, last_attempt_at) VALUES (?, ?, ?)')) {
        const [uid, firestore_imported_at, last_attempt_at] = params;
        migrations.set(uid, { uid, firestore_imported_at, last_attempt_at });
        return { changes: 1 };
      }
      if (sql.startsWith('SELECT COALESCE(MAX(updated_at), 0)')) {
        const uid = params[0];
        let max_ts = 0;
        for (const row of entries.values()) {
          if (row.uid === uid && row.updated_at > max_ts) max_ts = row.updated_at;
        }
        return { first: { max_ts } };
      }
      if (sql.startsWith('INSERT OR IGNORE INTO collection_entries')) {
        const [uid, entry_key, kind, id, deleted, data_json, updated_at] = params;
        const key = `${uid}\0${entry_key}`;
        if (entries.has(key)) return { changes: 0 };
        entries.set(key, { uid, entry_key, kind, id, deleted, data_json, updated_at });
        return { changes: 1 };
      }
      if (sql.startsWith('INSERT INTO collection_entries')) {
        const [uid, entry_key, kind, id, deleted, data_json, updated_at] = params;
        const key = `${uid}\0${entry_key}`;
        const existing = entries.get(key);
        if (
          existing &&
          existing.deleted === deleted &&
          (existing.data_json ?? '') === (data_json ?? '')
        )
          return { changes: 0 };
        entries.set(key, { uid, entry_key, kind, id, deleted, data_json, updated_at });
        return { changes: 1 };
      }
      if (sql.startsWith('SELECT kind, id, deleted, data_json, updated_at FROM collection_entries')) {
        const [uid, since, limit] = params;
        const results = [...entries.values()]
          .filter((row) => row.uid === uid && row.updated_at > since)
          .sort((a, b) => a.updated_at - b.updated_at)
          .slice(0, limit);
        return { results };
      }
      if (sql.startsWith('SELECT uid, kind, id, data_json, updated_at FROM collection_entries')) {
        const [limit] = params;
        const results = [...entries.values()]
          .filter((row) => row.deleted === 0)
          .sort((a, b) => b.updated_at - a.updated_at)
          .slice(0, limit);
        return { results };
      }
      throw new Error(`Unhandled SQL: ${sql}`);
    };
    return {
      _exec: exec,
      bind: (...next) => statement(sql, next),
      first: async () => exec().first ?? null,
      all: async () => ({ results: exec().results ?? [] }),
      run: async () => ({ meta: { changes: exec().changes ?? 0 } }),
    };
  };

  return {
    aiUsage,
    entries,
    prepare: (sql) => statement(sql),
    batch: async (stmts) => stmts.map((s) => ({ meta: { changes: s._exec().changes ?? 0 } })),
  };
}

test('paid users are not blocked when usage storage is unavailable', async (t) => {
  const source = upstream();
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(String(input));
    if (url.hostname === 'firestore.googleapis.com')
      return Response.json({ error: { status: 'RESOURCE_EXHAUSTED' } }, { status: 429 });
    if (url.hostname === 'api.revenuecat.com')
      return Response.json({
        subscriber: {
          entitlements: {
            anything_pro: {
              product_identifier: 'pro_monthly',
              expires_date: new Date(Date.now() + 86400000).toISOString(),
            },
          },
          subscriptions: { pro_monthly: { is_sandbox: false } },
        },
      });
    return source.mock(input, options);
  });
  const status = await invoke(request('status'));
  assert.equal(status.response.status, 200);
  assert.equal(JSON.parse(status.text).paid, true);
  assert.equal(JSON.parse(status.text).remaining, 100);

  const generate = await invoke(request('generate'));
  assert.equal(generate.response.status, 200);
  assert.match(generate.text, /A useful draft\./);
  assert.equal(source.calls(), 1);
});

test('D1 storage enforces AI usage and provides incremental /sync without blocking on Firestore quota', async (t) => {
  const db = createMemoryD1();
  const source = upstream();
  let firestoreReads = 0;
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(String(input));
    if (url.hostname === 'firestore.googleapis.com') {
      firestoreReads += 1;
      return Response.json({ error: { status: 'RESOURCE_EXHAUSTED' } }, { status: 429 });
    }
    return source.mock(input, options);
  });

  const runWithD1 = async (req) => {
    const pending = [];
    const response = await worker.fetch(
      req,
      { ...env, DB: db, APP_ORIGINS: 'https://anything.universallabs.space' },
      { waitUntil: (task) => pending.push(task) },
    );
    const text = await response.text();
    await Promise.all(pending);
    return { response, text };
  };

  // Initial sync succeeds even when Firestore returns 429 quota exceeded.
  const initial = await runWithD1(
    new Request('https://example.com/sync?since=0', {
      method: 'GET',
      headers: {
        Origin: 'https://anything.universallabs.space',
        Authorization: 'Bearer valid',
      },
    }),
  );
  assert.equal(initial.response.status, 200);
  assert.equal(
    initial.response.headers.get('Access-Control-Allow-Origin'),
    'https://anything.universallabs.space',
  );
  assert.deepEqual(JSON.parse(initial.text), {
    entries: [],
    cursor: 0,
    hasMore: false,
    migrated: false,
  });
  assert.equal(firestoreReads, 1);

  // Writing items stores them in D1 and advances the cursor.
  const note = {
    kind: 'item',
    id: 'n1',
    deleted: false,
    data: { id: 'n1', type: 'note', title: 'Hello', content: 'World', createdAt: 1000 },
  };
  const write = await runWithD1(
    new Request('https://example.com/sync', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid', 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: [note] }),
    }),
  );
  assert.equal(write.response.status, 200);
  const { cursor } = JSON.parse(write.text);
  assert.ok(cursor > 0);

  // Duplicate entries in a single batch or repeated identical writes never duplicate rows in D1.
  await runWithD1(
    new Request('https://example.com/sync', {
      method: 'POST',
      headers: { Authorization: 'Bearer valid', 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: [note, note] }),
    }),
  );
  assert.equal(db.entries.size, 1);

  // Delta sync at previous cursor returns only new entries, and at latest cursor returns empty.
  const all = JSON.parse(
    (
      await runWithD1(
        new Request('https://example.com/sync?since=0', {
          method: 'GET',
          headers: { Authorization: 'Bearer valid' },
        }),
      )
    ).text,
  );
  assert.equal(all.entries.length, 1);
  assert.equal(all.entries[0].id, 'n1');
  assert.equal(firestoreReads, 1); // Cooldown prevents hammering Firestore while quota is exhausted.

  const delta = JSON.parse(
    (
      await runWithD1(
        new Request(`https://example.com/sync?since=${cursor}`, {
          method: 'GET',
          headers: { Authorization: 'Bearer valid' },
        }),
      )
    ).text,
  );
  assert.deepEqual(delta, { entries: [], cursor, hasMore: false, migrated: false });

  // Admin sync endpoint requires owner UID.
  const deniedAdmin = await runWithD1(
    new Request('https://example.com/sync/admin', {
      method: 'GET',
      headers: { Authorization: 'Bearer valid' },
    }),
  );
  assert.equal(deniedAdmin.response.status, 403);

  const ownerAdmin = await runWithD1(
    new Request('https://example.com/sync/admin', {
      method: 'GET',
      headers: { Authorization: 'Bearer owner' },
    }),
  );
  assert.equal(ownerAdmin.response.status, 200);
  assert.equal(JSON.parse(ownerAdmin.text).entries.length, 1);

  // AI free usage enforcement runs purely on D1 without touching Firestore.
  for (let i = 0; i < 3; i++) {
    const res = await runWithD1(request('generate'));
    assert.equal(res.response.status, 200);
  }
  const fourth = await runWithD1(request('generate'));
  assert.equal(fourth.response.status, 402);
});

test('recovered Firestore saves merge into D1 without overwriting newer D1 edits', async (t) => {
  const db = createMemoryD1();
  const source = upstream();
  let now = 2_000_000;
  t.mock.method(Date, 'now', () => now);
  let firestoreQuota = true;
  let firestoreReads = 0;
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(String(input));
    if (url.hostname === 'firestore.googleapis.com') {
      firestoreReads += 1;
      if (firestoreQuota)
        return Response.json({ error: { status: 'RESOURCE_EXHAUSTED' } }, { status: 429 });
      return Response.json({
        documents: [
          {
            fields: {
              kind: { stringValue: 'item' },
              id: { stringValue: 'n1' },
              deleted: { booleanValue: false },
              data: {
                mapValue: {
                  fields: {
                    id: { stringValue: 'n1' },
                    type: { stringValue: 'note' },
                    title: { stringValue: 'Old Firestore Title' },
                    content: { stringValue: 'Old body' },
                    createdAt: { integerValue: '500' },
                  },
                },
              },
            },
          },
          {
            fields: {
              kind: { stringValue: 'item' },
              id: { stringValue: 'old-only' },
              deleted: { booleanValue: false },
              data: {
                mapValue: {
                  fields: {
                    id: { stringValue: 'old-only' },
                    type: { stringValue: 'note' },
                    title: { stringValue: 'Legacy Save' },
                    content: { stringValue: 'From Firestore' },
                    createdAt: { integerValue: '400' },
                  },
                },
              },
            },
          },
        ],
      });
    }
    return source.mock(input, options);
  });

  const runWithD1 = async (req) => {
    const pending = [];
    const response = await worker.fetch(req, { ...env, DB: db }, { waitUntil: (p) => pending.push(p) });
    const text = await response.text();
    await Promise.all(pending);
    return { response, text };
  };

  // While Firestore is down, user writes an updated version of n1 to D1.
  await runWithD1(
    new Request('https://example.com/sync?since=0', {
      method: 'GET',
      headers: { Authorization: 'Bearer valid' },
    }),
  );
  const { cursor } = JSON.parse(
    (
      await runWithD1(
        new Request('https://example.com/sync', {
          method: 'POST',
          headers: { Authorization: 'Bearer valid', 'Content-Type': 'application/json' },
          body: JSON.stringify({
            entries: [
              {
                kind: 'item',
                id: 'n1',
                deleted: false,
                data: { id: 'n1', type: 'note', title: 'Newer D1 Title', content: 'Updated', createdAt: 500 },
              },
            ],
          }),
        }),
      )
    ).text,
  );

  // Firestore recovers after the 15-minute cooldown; incremental poll receives old-only and preserves n1.
  firestoreQuota = false;
  now += 15 * 60_000;
  const recovered = JSON.parse(
    (
      await runWithD1(
        new Request(`https://example.com/sync?since=${cursor}`, {
          method: 'GET',
          headers: { Authorization: 'Bearer valid' },
        }),
      )
    ).text,
  );
  assert.deepEqual(
    recovered.entries.map((entry) => entry.id),
    ['old-only'],
  );
  assert.equal(recovered.migrated, true);

  const full = JSON.parse(
    (
      await runWithD1(
        new Request('https://example.com/sync?since=0', {
          method: 'GET',
          headers: { Authorization: 'Bearer valid' },
        }),
      )
    ).text,
  );
  const byId = Object.fromEntries(full.entries.map((entry) => [entry.id, entry]));
  assert.equal(byId.n1.data.title, 'Newer D1 Title');
  assert.equal(byId['old-only'].data.title, 'Legacy Save');
  assert.equal(full.migrated, true);
  assert.equal(firestoreReads, 2); // Marked imported once; subsequent full reads never touch Firestore.

  // Zero-usage accounts with a 404 in Firestore aiUsage are seeded into D1 and never query Firestore again.
  let usageReads = 0;
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(String(input));
    if (url.hostname === 'firestore.googleapis.com' && url.pathname.includes('/aiUsage/')) {
      usageReads += 1;
      return Response.json({ error: { status: 'NOT_FOUND' } }, { status: 404 });
    }
    return source.mock(input, options);
  });
  await runWithD1(request('status'));
  await runWithD1(request('status'));
  assert.equal(usageReads, 1);
});

test('/blog/views increments, lists, and validates public article view counts in D1', async () => {
  const db = createMemoryD1();
  const runViews = async (req) => {
    const response = await worker.fetch(
      req,
      { ...env, DB: db, APP_ORIGINS: 'https://anything.universallabs.space' },
      { waitUntil: () => {} },
    );
    return { response, data: await response.json() };
  };

  const preflight = await worker.fetch(
    new Request('https://example.com/blog/views', {
      method: 'OPTIONS',
      headers: { Origin: 'https://anything.universallabs.space' },
    }),
    { ...env, DB: db, APP_ORIGINS: 'https://anything.universallabs.space' },
    { waitUntil: () => {} },
  );
  assert.equal(preflight.status, 204);
  assert.equal(
    preflight.headers.get('Access-Control-Allow-Origin'),
    'https://anything.universallabs.space',
  );

  const firstHit = await runViews(
    new Request('https://example.com/blog/views', {
      method: 'POST',
      headers: {
        Origin: 'https://anything.universallabs.space',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ slug: 'attention-residue-and-context-switching-research.html' }),
    }),
  );
  assert.equal(firstHit.response.status, 200);
  assert.deepEqual(firstHit.data, {
    slug: 'attention-residue-and-context-switching-research',
    views: 1,
  });

  const secondHit = await runViews(
    new Request('https://example.com/blog/views', {
      method: 'POST',
      headers: {
        Origin: 'http://127.0.0.1:5182',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ slug: 'attention-residue-and-context-switching-research' }),
    }),
  );
  assert.equal(secondHit.response.status, 200);
  assert.equal(
    secondHit.response.headers.get('Access-Control-Allow-Origin'),
    'http://127.0.0.1:5182',
  );
  assert.equal(secondHit.data.views, 2);

  const single = await runViews(
    new Request(
      'https://example.com/blog/views?slug=attention-residue-and-context-switching-research',
      { method: 'GET' },
    ),
  );
  assert.equal(single.response.status, 200);
  assert.deepEqual(single.data, {
    slug: 'attention-residue-and-context-switching-research',
    views: 2,
  });

  const all = await runViews(new Request('https://example.com/blog/views', { method: 'GET' }));
  assert.equal(all.response.status, 200);
  assert.deepEqual(all.data, {
    counts: { 'attention-residue-and-context-switching-research': 2 },
  });

  const invalid = await runViews(
    new Request('https://example.com/blog/views', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug: '../secret' }),
    }),
  );
  assert.equal(invalid.response.status, 400);
  assert.equal(invalid.data.error, 'invalid_request');
});
