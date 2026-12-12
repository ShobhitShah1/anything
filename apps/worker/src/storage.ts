import { AccessError, type Usage } from './access.ts';

export type SyncEntry = {
  kind: 'item' | 'folder';
  id: string;
  deleted: boolean;
  data: Record<string, unknown> | null;
};

const MAX_SYNC_ENTRY_BYTES = 900_000;
const MAX_SYNC_BATCH = 100;

export function normalizeBlogSlug(raw: unknown): string {
  if (typeof raw !== 'string')
    throw new AccessError('invalid_request', 'Provide a valid blog article slug.', 400);
  const slug = raw
    .trim()
    .replace(/^\/+/, '')
    .replace(/\.html$/i, '')
    .toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,120}$/.test(slug))
    throw new AccessError('invalid_request', 'Invalid blog article slug.', 400);
  return slug;
}

function rowToUsage(row: Record<string, unknown>): Usage {
  const pendingId = typeof row.pending_id === 'string' ? row.pending_id : '';
  const pendingUntil = Number(row.pending_until || 0);
  return {
    freeUsed: Number(row.free_used || 0),
    paidUsed: Number(row.paid_used || 0),
    month: typeof row.month === 'string' ? row.month : '',
    pending: pendingId ? { id: pendingId, until: pendingUntil } : null,
  };
}

export function validateSyncEntry(value: unknown): SyncEntry {
  if (!value || typeof value !== 'object')
    throw new AccessError('invalid_request', 'Invalid sync entry.', 400);
  const entry = value as Record<string, unknown>;
  if (
    (entry.kind !== 'item' && entry.kind !== 'folder') ||
    typeof entry.id !== 'string' ||
    !entry.id ||
    entry.id.length > 500 ||
    typeof entry.deleted !== 'boolean'
  )
    throw new AccessError('invalid_request', 'Invalid sync entry.', 400);
  if (entry.deleted) {
    if (entry.data !== null)
      throw new AccessError('invalid_request', 'Deleted sync entry must have null data.', 400);
    return { kind: entry.kind, id: entry.id, deleted: true, data: null };
  }
  if (!entry.data || typeof entry.data !== 'object' || Array.isArray(entry.data))
    throw new AccessError('invalid_request', 'Sync entry is missing data.', 400);
  const data = entry.data as Record<string, unknown>;
  if (data.id !== entry.id || data.type === 'credential')
    throw new AccessError('invalid_request', 'Unsupported sync entry.', 400);
  const serialized = JSON.stringify(data);
  if (new TextEncoder().encode(serialized).length > MAX_SYNC_ENTRY_BYTES)
    throw new AccessError(
      'payload_too_large',
      'An item is too large for cloud sync. Local saves are safe.',
      413,
    );
  return { kind: entry.kind, id: entry.id, deleted: false, data };
}

export function validateSyncBatch(entries: unknown): SyncEntry[] {
  if (!Array.isArray(entries))
    throw new AccessError('invalid_request', 'Sync payload must include entries.', 400);
  if (entries.length > MAX_SYNC_BATCH)
    throw new AccessError('invalid_request', `Send at most ${MAX_SYNC_BATCH} sync entries per request.`, 400);
  return entries.map(validateSyncEntry);
}

export function entryKey(entry: Pick<SyncEntry, 'kind' | 'id'>): string {
  return `${entry.kind}:${entry.id}`;
}

export function d1Storage(db: D1Database) {
  async function readUsage(uid: string): Promise<{ usage: Usage; exists: boolean; version: number }> {
    const row = await db
      .prepare(
        'SELECT free_used, paid_used, month, pending_id, pending_until, updated_at FROM ai_usage WHERE uid = ?',
      )
      .bind(uid)
      .first<Record<string, unknown>>();
    if (!row) return { usage: {}, exists: false, version: 0 };
    let blogViewsReady: Promise<void> | undefined;
  async function ensureBlogViewsTable() {
    if (!blogViewsReady) {
      blogViewsReady = db
        .prepare(
          'CREATE TABLE IF NOT EXISTS blog_views (slug TEXT PRIMARY KEY, views INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)',
        )
        .run()
        .then(() => undefined)
        .catch((error) => {
          blogViewsReady = undefined;
          throw error;
        });
    }
    await blogViewsReady;
  }

  return {
      usage: rowToUsage(row),
      exists: true,
      version: Number(row.updated_at || 0),
    };
  }

  async function seedUsage(uid: string, usage: Usage) {
    await db
      .prepare(
        'INSERT OR IGNORE INTO ai_usage (uid, free_used, paid_used, month, pending_id, pending_until, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1)',
      )
      .bind(
        uid,
        usage.freeUsed || 0,
        usage.paidUsed || 0,
        usage.month || '',
        usage.pending?.id ?? null,
        usage.pending?.until ?? null,
      )
      .run();
  }

  async function writeSyncBatch(uid: string, entries: SyncEntry[], sql: string): Promise<number> {
    const unique = [...new Map(entries.map((entry) => [entryKey(entry), entry])).values()];
    const maxRow = await db
      .prepare('SELECT COALESCE(MAX(updated_at), 0) AS max_ts FROM collection_entries WHERE uid = ?')
      .bind(uid)
      .first<{ max_ts: number }>();
    let cursor = Number(maxRow?.max_ts || 0);
    if (!unique.length) return cursor;
    const base = Math.max(Date.now(), cursor + 1);
    const statements = unique.map((entry, index) => {
      const updatedAt = base + index;
      cursor = updatedAt;
      return db
        .prepare(sql)
        .bind(
          uid,
          entryKey(entry),
          entry.kind,
          entry.id,
          entry.deleted ? 1 : 0,
          entry.deleted ? null : JSON.stringify(entry.data),
          updatedAt,
        );
    });
    // D1 batch accepts up to ~100 statements comfortably; validateSyncBatch caps at 100, and seeding splits larger imports.
    for (let offset = 0; offset < statements.length; offset += MAX_SYNC_BATCH) {
      await db.batch(statements.slice(offset, offset + MAX_SYNC_BATCH));
    }
    return cursor;
  }

  let blogViewsReady: Promise<void> | undefined;
  async function ensureBlogViewsTable() {
    if (!blogViewsReady) {
      blogViewsReady = db
        .prepare(
          'CREATE TABLE IF NOT EXISTS blog_views (slug TEXT PRIMARY KEY, views INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)',
        )
        .run()
        .then(() => undefined)
        .catch((error) => {
          blogViewsReady = undefined;
          throw error;
        });
    }
    await blogViewsReady;
  }

  return {
    readUsage,
    seedUsage,
    async updateUsage(
      uid: string,
      update: (usage: Usage) => Usage,
      fallbackRead?: () => Promise<Usage | null>,
    ) {
      let checkedFallback = false;
      for (let attempt = 0; attempt < 5; attempt++) {
        let current = await readUsage(uid);
        if (!current.exists && fallbackRead && !checkedFallback) {
          checkedFallback = true;
          const legacy = await fallbackRead().catch(() => null);
          if (legacy) {
            await seedUsage(uid, legacy);
            current = await readUsage(uid);
          }
        }
        const next = update(current.usage);
        if (next === current.usage) return;
        if (!current.exists) {
          const result = await db
            .prepare(
              'INSERT OR IGNORE INTO ai_usage (uid, free_used, paid_used, month, pending_id, pending_until, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1)',
            )
            .bind(
              uid,
              next.freeUsed || 0,
              next.paidUsed || 0,
              next.month || '',
              next.pending?.id ?? null,
              next.pending?.until ?? null,
            )
            .run();
          if ((result.meta?.changes || 0) > 0) return;
          continue;
        }
        const result = await db
          .prepare(
            'UPDATE ai_usage SET free_used = ?, paid_used = ?, month = ?, pending_id = ?, pending_until = ?, updated_at = ? WHERE uid = ? AND updated_at = ?',
          )
          .bind(
            next.freeUsed || 0,
            next.paidUsed || 0,
            next.month || '',
            next.pending?.id ?? null,
            next.pending?.until ?? null,
            current.version + 1,
            uid,
            current.version,
          )
          .run();
        if ((result.meta?.changes || 0) > 0) return;
      }
      throw new AccessError(
        'busy',
        'Another AI request is updating your account. Please try again.',
        409,
      );
    },
    async getFirestoreMigrationState(uid: string): Promise<{ importedAt: number; lastAttemptAt: number }> {
      const row = await db
        .prepare('SELECT firestore_imported_at, last_attempt_at FROM sync_migrations WHERE uid = ?')
        .bind(uid)
        .first<{ firestore_imported_at: number; last_attempt_at: number }>();
      let blogViewsReady: Promise<void> | undefined;
  async function ensureBlogViewsTable() {
    if (!blogViewsReady) {
      blogViewsReady = db
        .prepare(
          'CREATE TABLE IF NOT EXISTS blog_views (slug TEXT PRIMARY KEY, views INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)',
        )
        .run()
        .then(() => undefined)
        .catch((error) => {
          blogViewsReady = undefined;
          throw error;
        });
    }
    await blogViewsReady;
  }

  return {
        importedAt: Number(row?.firestore_imported_at || 0),
        lastAttemptAt: Number(row?.last_attempt_at || 0),
      };
    },
    async markFirestoreAttempt(uid: string, at: number) {
      await db
        .prepare(
          'INSERT INTO sync_migrations (uid, firestore_imported_at, last_attempt_at) VALUES (?, 0, ?) ON CONFLICT(uid) DO UPDATE SET last_attempt_at = excluded.last_attempt_at',
        )
        .bind(uid, at)
        .run();
    },
    async markFirestoreImported(uid: string, at: number) {
      await db
        .prepare(
          'INSERT INTO sync_migrations (uid, firestore_imported_at, last_attempt_at) VALUES (?, ?, ?) ON CONFLICT(uid) DO UPDATE SET firestore_imported_at = excluded.firestore_imported_at, last_attempt_at = excluded.last_attempt_at',
        )
        .bind(uid, at, at)
        .run();
    },
    async seedSyncEntries(uid: string, entries: SyncEntry[]) {
      await writeSyncBatch(
        uid,
        entries,
        'INSERT OR IGNORE INTO collection_entries (uid, entry_key, kind, id, deleted, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
      );
    },
    async listSyncEntries(uid: string, since: number, limit = 500) {
      const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
      const result = await db
        .prepare(
          'SELECT kind, id, deleted, data_json, updated_at FROM collection_entries WHERE uid = ? AND updated_at > ? ORDER BY updated_at ASC LIMIT ?',
        )
        .bind(uid, since, safeLimit + 1)
        .all<{
          kind: 'item' | 'folder';
          id: string;
          deleted: number;
          data_json: string | null;
          updated_at: number;
        }>();
      const rows = result.results || [];
      const hasMore = rows.length > safeLimit;
      const page = hasMore ? rows.slice(0, safeLimit) : rows;
      const entries: SyncEntry[] = page.map((row) => ({
        kind: row.kind,
        id: row.id,
        deleted: row.deleted === 1,
        data: row.deleted === 1 || !row.data_json ? null : (JSON.parse(row.data_json) as Record<string, unknown>),
      }));
      const cursor = page.length ? Number(page[page.length - 1].updated_at) : since;
      let blogViewsReady: Promise<void> | undefined;
  async function ensureBlogViewsTable() {
    if (!blogViewsReady) {
      blogViewsReady = db
        .prepare(
          'CREATE TABLE IF NOT EXISTS blog_views (slug TEXT PRIMARY KEY, views INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)',
        )
        .run()
        .then(() => undefined)
        .catch((error) => {
          blogViewsReady = undefined;
          throw error;
        });
    }
    await blogViewsReady;
  }

  return { entries, cursor, hasMore };
    },
    async upsertSyncEntries(uid: string, entries: SyncEntry[]) {
      return writeSyncBatch(
        uid,
        entries,
        "INSERT INTO collection_entries (uid, entry_key, kind, id, deleted, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(uid, entry_key) DO UPDATE SET kind = excluded.kind, id = excluded.id, deleted = excluded.deleted, data_json = excluded.data_json, updated_at = excluded.updated_at WHERE collection_entries.deleted != excluded.deleted OR coalesce(collection_entries.data_json, '') != coalesce(excluded.data_json, '')",
      );
    },
    async listAdminEntries(limit = 500) {
      const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
      const result = await db
        .prepare(
          'SELECT uid, kind, id, data_json, updated_at FROM collection_entries WHERE deleted = 0 ORDER BY updated_at DESC LIMIT ?',
        )
        .bind(safeLimit)
        .all<{
          uid: string;
          kind: 'item' | 'folder';
          id: string;
          data_json: string | null;
          updated_at: number;
        }>();
      return (result.results || []).map((row) => ({
        uid: row.uid,
        kind: row.kind,
        id: row.id,
        data: row.data_json ? (JSON.parse(row.data_json) as Record<string, unknown>) : {},
        updatedAt: Number(row.updated_at || 0),
      }));
    },
    async listBlogViews(): Promise<Record<string, number>> {
      await ensureBlogViewsTable();
      const result = await db
        .prepare('SELECT slug, views FROM blog_views')
        .all<{ slug: string; views: number }>();
      const counts: Record<string, number> = {};
      for (const row of result.results || []) {
        if (row.slug) counts[row.slug] = Number(row.views || 0);
      }
      return counts;
    },
    async getBlogViews(slug: string): Promise<number> {
      await ensureBlogViewsTable();
      const row = await db
        .prepare('SELECT views FROM blog_views WHERE slug = ?')
        .bind(slug)
        .first<{ views: number }>();
      return Number(row?.views || 0);
    },
    async incrementBlogView(slug: string, now = Date.now()): Promise<number> {
      await ensureBlogViewsTable();
      const row = await db
        .prepare(
          'INSERT INTO blog_views (slug, views, updated_at) VALUES (?, 1, ?) ON CONFLICT(slug) DO UPDATE SET views = blog_views.views + 1, updated_at = excluded.updated_at RETURNING views',
        )
        .bind(slug, now)
        .first<{ views: number }>();
      return Number(row?.views || 0);
    },
  };
}
