import {
  AccessError,
  allowance,
  entitlementId,
  finish,
  hasEntitlement,
  reserve,
  type Usage,
} from './access.ts';
import { createGroq, parseKeys, validateMessages, type AiMessage } from './groq.ts';
import { firebase, type FirebaseEnv } from './firebase.ts';
import { handlePreview } from './preview.ts';
import {
  d1Storage,
  normalizeBlogSlug,
  validateSyncBatch,
  validateSyncEntry,
  type SyncEntry,
} from './storage.ts';

export type Env = FirebaseEnv & {
  DB?: D1Database;
  GROQ_API_KEYS: string;
  REVENUECAT_SECRET_API_KEY: string;
  ALLOW_SANDBOX_PURCHASES?: string;
  ADMIN_CONSOLE_ORIGINS?: string;
  APP_ORIGINS?: string;
};
let engine: ReturnType<typeof createGroq> | undefined;
let configuration = '';
const consoleOwnerUid = '28J4d7cdG9W7az1zZu6x4O5INbp1';

async function subscription(uid: string, env: Env, fetchImpl: typeof fetch = fetch) {
  const response = await fetchImpl(
    `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(uid)}`,
    {
      headers: { Authorization: `Bearer ${env.REVENUECAT_SECRET_API_KEY}` },
      signal: AbortSignal.timeout(8000),
    },
  );
  if (response.status === 404)
    return { paid: false, expiresAt: null, gracePeriodExpiresAt: null, productIdentifier: null };
  if (!response.ok)
    throw new AccessError(
      'billing_unavailable',
      'Could not verify your subscription. Please try again.',
      503,
    );
  const result = (await response.json()) as {
    subscriber?: {
      entitlements?: Record<
        string,
        {
          expires_date?: string | null;
          grace_period_expires_date?: string | null;
          product_identifier?: string;
        }
      >;
    };
  };
  const entitlement = result.subscriber?.entitlements?.[entitlementId];
  return {
    paid: hasEntitlement(result.subscriber, Date.now(), env.ALLOW_SANDBOX_PURCHASES === 'true'),
    expiresAt: entitlement?.expires_date ?? null,
    gracePeriodExpiresAt: entitlement?.grace_period_expires_date ?? null,
    productIdentifier: entitlement?.product_identifier ?? null,
  };
}

async function readJsonBody(request: Request, maxBytes: number, tooLargeMessage: string) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json'))
    throw new AccessError('invalid_request', 'Send the request as JSON.', 400);
  const reader = request.body?.getReader();
  if (!reader) throw new AccessError('invalid_request', 'Invalid JSON request.', 400);
  let raw = '';
  let bytes = 0;
  const decoder = new TextDecoder();
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) {
        raw += decoder.decode();
        break;
      }
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) throw new AccessError('invalid_request', tooLargeMessage, 413);
      raw += decoder.decode(chunk.value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new AccessError('invalid_request', 'Invalid JSON request.', 400);
  }
}

const json = (body: object, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

function parseOrigins(raw?: string) {
  return (raw || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

function isBlogPreviewOrigin(origin: string) {
  return (
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
    /^https:\/\/[a-z0-9-]+\.anything\.pages\.dev$/.test(origin)
  );
}

export default {
  async fetch(
    request: Request,
    env: Env,
    context: Pick<ExecutionContext, 'waitUntil'>,
  ): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const isSyncRoute = path === '/sync' || path === '/sync/admin';
    const isBlogViewsRoute = path === '/blog/views';
    const origin = request.headers.get('Origin');
    const allowedOrigins =
      isSyncRoute || isBlogViewsRoute
        ? [...new Set([...parseOrigins(env.APP_ORIGINS), ...parseOrigins(env.ADMIN_CONSOLE_ORIGINS)])]
        : parseOrigins(env.ADMIN_CONSOLE_ORIGINS);
    const originAllowed =
      !!origin && (allowedOrigins.includes(origin) || (isBlogViewsRoute && isBlogPreviewOrigin(origin)));
    const corsHeaders = originAllowed
      ? {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods':
            isSyncRoute || isBlogViewsRoute ? 'GET, POST, OPTIONS' : 'POST, OPTIONS',
          'Access-Control-Allow-Headers': isBlogViewsRoute
            ? 'Content-Type'
            : 'Authorization, Content-Type',
          'Access-Control-Max-Age': '86400',
          Vary: 'Origin',
        }
      : undefined;
    const withCors = (response: Response) => {
      if (!corsHeaders) return response;
      const headers = new Headers(response.headers);
      for (const [key, value] of Object.entries(corsHeaders)) headers.set(key, value);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    };
    const reply = (body: object, status = 200) => withCors(json(body, status));
    if (request.method === 'OPTIONS')
      return originAllowed
        ? new Response(null, { status: 204, headers: corsHeaders })
        : new Response(null, { status: 403 });
    if (path === '/preview') {
      if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
      return withCors(await handlePreview(request, env));
    }
    const fb = firebase(env);
    const d1 = env.DB ? d1Storage(env.DB) : undefined;
    if (isBlogViewsRoute) {
      if (!d1) {
        return reply(
          { error: 'views_unavailable', message: 'Page view storage is not configured.' },
          503,
        );
      }
      try {
        if (request.method === 'GET') {
          const slugParam = url.searchParams.get('slug');
          if (slugParam !== null) {
            const slug = normalizeBlogSlug(slugParam);
            const views = await d1.getBlogViews(slug);
            return reply({ slug, views });
          }
          return reply({ counts: await d1.listBlogViews() });
        }
        if (request.method === 'POST') {
          const body = (await readJsonBody(
            request,
            4096,
            'Send a valid blog view payload.',
          )) as { slug?: unknown };
          const slug = normalizeBlogSlug(body?.slug);
          const views = await d1.incrementBlogView(slug, Date.now());
          return reply({ slug, views });
        }
        return reply({ error: 'method_not_allowed' }, 405);
      } catch (error) {
        const known = error instanceof AccessError;
        return reply(
          {
            error: known ? error.code : 'unavailable',
            message: known ? error.message : 'Blog view counter is temporarily unavailable.',
          },
          known ? error.status : 503,
        );
      }
    }
    const hasFirestoreAdmin = !!(env.FIREBASE_PROJECT_ID && env.FIREBASE_SERVICE_ACCOUNT);
    const legacyUsage = async (uid: string): Promise<Usage | null> => {
      if (!hasFirestoreAdmin) return {};
      try {
        const result = await fb.read(uid);
        return result.updateTime ? result.usage : {};
      } catch {
        return null;
      }
    };
    const readUsage = async (uid: string): Promise<Usage> => {
      if (!d1) return (await fb.read(uid)).usage;
      const current = await d1.readUsage(uid);
      if (current.exists) return current.usage;
      const legacy = await legacyUsage(uid);
      if (legacy) {
        // Seed even empty 404 results so this account never queries Firestore aiUsage again.
        await d1.seedUsage(uid, legacy);
        return (await d1.readUsage(uid)).usage;
      }
      return current.usage;
    };
    const updateUsage = async (uid: string, update: (usage: Usage) => Usage) => {
      if (!d1) {
        await fb.update(uid, update);
        return;
      }
      await d1.updateUsage(uid, update, () => legacyUsage(uid));
    };
    const authenticate = async () => {
      const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
      if (!token)
        throw new AccessError(
          'sign_in_required',
          'Sign in to continue.',
          401,
        );
      return fb.identify(token);
    };

    if (isSyncRoute) {
      let stage = 'authentication';
      try {
        const uid = await authenticate();
        if (!d1)
          throw new AccessError(
            'sync_unconfigured',
            'Cloud sync database is not configured.',
            501,
          );
        if (path === '/sync/admin') {
          if (request.method !== 'GET') return reply({ error: 'method_not_allowed' }, 405);
          if (uid !== consoleOwnerUid)
            throw new AccessError('admin_required', 'Owner access is required.', 403);
          stage = 'sync_admin_read';
          return reply({ entries: await d1.listAdminEntries(500) });
        }
        if (request.method === 'GET') {
          stage = 'sync_read';
          const rawSince = Number(url.searchParams.get('since') || '0');
          const since = Number.isFinite(rawSince) && rawSince > 0 ? Math.floor(rawSince) : 0;
          const migration = hasFirestoreAdmin
            ? await d1.getFirestoreMigrationState(uid)
            : { importedAt: 1, lastAttemptAt: 0 };
          let migrated = migration.importedAt > 0;
          const now = Date.now();
          if (
            hasFirestoreAdmin &&
            !migrated &&
            now - migration.lastAttemptAt >= 15 * 60_000
          ) {
            await d1.markFirestoreAttempt(uid, now);
            try {
              const legacy = await fb.listCollection(uid);
              const imported: SyncEntry[] = [];
              for (const record of legacy) {
                try {
                  imported.push(validateSyncEntry(record));
                } catch {
                  // Skip unsupported legacy documents during one-time migration.
                }
              }
              if (imported.length) await d1.seedSyncEntries(uid, imported);
              await d1.markFirestoreImported(uid, Date.now());
              migrated = true;
            } catch {
              // Never block D1 sync if Firestore is out of quota or unavailable; retries after cooldown.
            }
          }
          return reply({ ...(await d1.listSyncEntries(uid, since)), migrated });
        }
        if (request.method === 'POST') {
          stage = 'sync_write';
          const body = (await readJsonBody(
            request,
            6_000_000,
            'Send fewer items in each sync batch.',
          )) as { entries?: unknown };
          const entries = validateSyncBatch(body?.entries);
          const cursor = await d1.upsertSyncEntries(uid, entries);
          return reply({ cursor });
        }
        return reply({ error: 'method_not_allowed' }, 405);
      } catch (error) {
        const known = error instanceof AccessError;
        console.warn('Sync request failed', {
          stage,
          code: known ? error.code : 'unavailable',
          d1Configured: !!d1,
        });
        return reply(
          {
            error: known ? error.code : 'unavailable',
            message: known ? error.message : 'Cloud sync is temporarily unavailable.',
          },
          known ? error.status : 503,
        );
      }
    }

    if (path !== '/ai') return reply({ error: 'not_found' }, 404);
    if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
    let uid = '';
    let stage = 'authentication';
    let reservation: { id: string; paid: boolean; at: number } | undefined;
    let settled = false;
    const settle = async (success: boolean) => {
      if (!reservation || settled) return;
      const current = reservation;
      await updateUsage(uid, (usage) =>
        finish(usage, current.paid, current.id, current.at, success),
      );
      settled = true;
    };
    try {
      const token = request.headers.get('Authorization')?.match(/^Bearer (.+)$/)?.[1];
      if (!token)
        throw new AccessError(
          'sign_in_required',
          'Sign in to use your three free AI responses.',
          401,
        );
      uid = await fb.identify(token);
      const body = (await readJsonBody(request, 170_000, 'Send a shorter AI request.')) as {
        action?: string;
        uid?: string;
        messages?: unknown;
        search?: boolean;
      };
      if (!body || !['status', 'generate', 'admin_status'].includes(body.action || ''))
        throw new AccessError('invalid_request', 'Invalid AI request.', 400);
      if (body.action === 'admin_status') {
        if (uid !== consoleOwnerUid)
          throw new AccessError('admin_required', 'Owner access is required.', 403);
        if (typeof body.uid !== 'string' || !/^[^/]{1,128}$/.test(body.uid))
          throw new AccessError('invalid_request', 'Choose a valid account.', 400);
        stage = 'usage_storage';
        const usage = await readUsage(body.uid);
        stage = 'subscription_verification';
        const billing = await subscription(body.uid, env);
        return reply({ ...allowance(usage, billing.paid, Date.now()), subscription: billing });
      }
      let messages: AiMessage[] = [];
      if (body.action === 'generate') {
        if (
          !Array.isArray(body.messages) ||
          body.messages.some(
            (m: unknown) =>
              !m || typeof m !== 'object' || typeof (m as AiMessage).content !== 'string',
          )
        )
          throw new AccessError('invalid_request', 'Invalid AI messages.', 400);
        messages = body.messages.map((m: AiMessage) => ({
          role: m.role,
          content: m.content,
        }));
        try {
          validateMessages(messages);
        } catch (error) {
          throw new AccessError('invalid_request', (error as Error).message, 400);
        }
      }
      stage = 'usage_storage';
      const [usageResult, billingResult] = await Promise.allSettled([
        readUsage(uid),
        subscription(uid, env),
      ]);
      let billing: Awaited<ReturnType<typeof subscription>> = {
        paid: false,
        expiresAt: null,
        gracePeriodExpiresAt: null,
        productIdentifier: null,
      };
      if (billingResult.status === 'fulfilled') billing = billingResult.value;
      const paid = billing.paid;
      const storageAvailable = usageResult.status === 'fulfilled';
      const usage: Usage = storageAvailable ? usageResult.value : {};

      if (!storageAvailable && !paid) throw usageResult.reason;
      if (billingResult.status === 'rejected') {
        stage = 'subscription_verification';
        if (!allowance(usage, false, Date.now()).remaining) throw billingResult.reason;
      }
      if (body.action === 'status')
        return reply({ ...allowance(usage, paid, Date.now()), subscription: billing });
      if (storageAvailable) {
        stage = 'usage_reservation';
        let at = Date.now();
        const id = crypto.randomUUID();
        try {
          await updateUsage(uid, (value) => {
            at = Date.now();
            return reserve(value, paid, id, at);
          });
          reservation = { id, paid, at };
        } catch (error) {
          // Paid subscribers must not be blocked by transient usage storage errors.
          if (!paid || error instanceof AccessError) throw error;
        }
      }
      stage = 'provider_configuration';
      if (!engine || configuration !== env.GROQ_API_KEYS) {
        engine = createGroq(parseKeys(env.GROQ_API_KEYS));
        configuration = env.GROQ_API_KEYS;
      }
      const client = engine;
      const encoder = new TextEncoder();
      let closed = false;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const send = (event: unknown) => {
            if (closed) return;
            try {
              controller.enqueue(
                encoder.encode(
                  `data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`,
                ),
              );
            } catch {
              closed = true;
            }
          };
          context.waitUntil(
            (async () => {
              let previous = '';
              let paintedAt = 0;
              const publish = (content: string) => {
                if (content.length === previous.length) return;
                send({
                  choices: [{ delta: { content: content.slice(previous.length) } }],
                });
                previous = content;
                paintedAt = Date.now();
              };
              try {
                const answer = await client.chat(
                  messages,
                  body.search !== false,
                  AbortSignal.timeout(70_000),
                  (content) => {
                    if (!previous || Date.now() - paintedAt >= 40) publish(content);
                  },
                );
                publish(answer.content);
                await settle(true);
                send({
                  choices: [
                    {
                      delta: {},
                      finish_reason: answer.truncated ? 'length' : 'stop',
                    },
                  ],
                });
                send('[DONE]');
              } catch {
                console.warn('AI generation failed', { stage: 'provider_stream' });
                try {
                  await settle(false);
                } catch {
                  console.error('AI reservation release failed');
                }
                send({
                  error: {
                    message: 'AI generation failed. Your partial draft is kept.',
                  },
                });
              } finally {
                if (!closed) controller.close();
                closed = true;
              }
            })(),
          );
        },
        cancel() {
          closed = true;
        },
      });
      return withCors(
        new Response(stream, {
          headers: {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-store',
          },
        }),
      );
    } catch (error) {
      try {
        await settle(false);
      } catch {
        console.error('AI reservation release failed');
      }
      const known = error instanceof AccessError;
      console.warn('AI request failed', {
        stage,
        code: known ? error.code : 'unavailable',
        firebaseProjectConfigured: !!env.FIREBASE_PROJECT_ID,
        firebaseApiKeyConfigured: !!env.FIREBASE_API_KEY,
        serviceAccountConfigured: !!env.FIREBASE_SERVICE_ACCOUNT,
        d1Configured: !!d1,
        groqKeysConfigured: !!env.GROQ_API_KEYS,
        billingKeyConfigured: !!env.REVENUECAT_SECRET_API_KEY,
      });
      return reply(
        {
          error: known ? error.code : 'unavailable',
          message: known ? error.message : 'AI is temporarily unavailable. Please try again.',
        },
        known ? error.status : 503,
      );
    }
  },
};
