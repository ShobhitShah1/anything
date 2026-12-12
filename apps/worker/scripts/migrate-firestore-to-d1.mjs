import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decodeFields, decodeUsage } from '../src/firebase.ts';
import { entryKey, validateSyncEntry } from '../src/storage.ts';

const workerDir = path.resolve(import.meta.dirname, '..');
const repoDir = path.resolve(workerDir, '../..');

function findServiceAccountPath() {
  const arg = process.argv[2];
  if (arg) return path.resolve(process.cwd(), arg);
  const match = readdirSync(repoDir).find((name) =>
    /^anything-.*firebase-adminsdk-.*\.json$/i.test(name),
  );
  if (!match)
    throw new Error(
      'Pass the Firebase service account JSON path: node scripts/migrate-firestore-to-d1.mjs <path-to-service-account.json>',
    );
  return path.join(repoDir, match);
}

async function getAccessToken(account) {
  const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const der = Buffer.from(account.private_key.replace(/-----[^-]+-----|\s/g, ''), 'base64');
  const key = await crypto.subtle.importKey(
    'pkcs8',
    der,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`;
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(unsigned),
  );
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${Buffer.from(signature).toString('base64url')}`,
    }),
  });
  if (!response.ok) throw new Error(`Google OAuth failed (${response.status})`);
  const { access_token } = await response.json();
  return access_token;
}

const sqlText = (value) => `'${String(value).replace(/'/g, "''")}'`;
const sqlNullableText = (value) => (value == null ? 'NULL' : sqlText(value));

async function listAllDocuments(baseUrl, token, pathSuffix) {
  const docs = [];
  let pageToken = '';
  do {
    const params = new URLSearchParams({ pageSize: '300' });
    if (pageToken) params.set('pageToken', pageToken);
    const response = await fetch(`${baseUrl}/${pathSuffix}?${params.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Firestore read failed (${response.status}): ${body}`);
    }
    const data = await response.json();
    docs.push(...(data.documents || []));
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return docs;
}

async function runCollectionGroupQuery(baseUrl, token) {
  const docs = [];
  let startAfterName = '';
  while (true) {
    const query = {
      from: [{ collectionId: 'collection', allDescendants: true }],
      orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
      limit: 500,
      ...(startAfterName
        ? { startAt: { values: [{ referenceValue: startAfterName }], before: false } }
        : {}),
    };
    const response = await fetch(`${baseUrl}:runQuery`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ structuredQuery: query }),
    });
    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Firestore collectionGroup query failed (${response.status}): ${body}`);
    }
    const rows = await response.json();
    const pageDocs = rows.map((row) => row.document).filter(Boolean);
    docs.push(...pageDocs);
    if (pageDocs.length < 500) break;
    startAfterName = pageDocs[pageDocs.length - 1].name;
  }
  return docs;
}

const saPath = findServiceAccountPath();
const account = JSON.parse(readFileSync(saPath, 'utf8'));
const token = await getAccessToken(account);
const baseUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/databases/(default)/documents`;

console.log('Reading Firestore aiUsage and collection records...');
const [usageDocs, collectionDocs] = await Promise.all([
  listAllDocuments(baseUrl, token, 'aiUsage'),
  runCollectionGroupQuery(baseUrl, token),
]);

const statements = [];
const now = Date.now();
const importedUids = new Set();

for (const doc of usageDocs) {
  const uid = decodeURIComponent(doc.name.split('/').pop() || '');
  if (!uid) continue;
  const usage = decodeUsage(doc.fields || {});
  statements.push(
    `INSERT OR IGNORE INTO ai_usage (uid, free_used, paid_used, month, pending_id, pending_until, updated_at) VALUES (${sqlText(uid)}, ${Number(usage.freeUsed || 0)}, ${Number(usage.paidUsed || 0)}, ${sqlText(usage.month || '')}, NULL, NULL, 1);`,
  );
}

let skipped = 0;
collectionDocs.forEach((doc, index) => {
  const parts = doc.name.split('/');
  const usersIdx = parts.lastIndexOf('users');
  const uid = usersIdx >= 0 ? decodeURIComponent(parts[usersIdx + 1] || '') : '';
  if (!uid) return;
  try {
    const entry = validateSyncEntry(decodeFields(doc.fields || {}));
    importedUids.add(uid);
    statements.push(
      `INSERT OR IGNORE INTO collection_entries (uid, entry_key, kind, id, deleted, data_json, updated_at) VALUES (${sqlText(uid)}, ${sqlText(entryKey(entry))}, ${sqlText(entry.kind)}, ${sqlText(entry.id)}, ${entry.deleted ? 1 : 0}, ${entry.deleted ? 'NULL' : sqlNullableText(JSON.stringify(entry.data))}, ${now + index});`,
    );
  } catch {
    skipped += 1;
  }
});

for (const uid of importedUids) {
  statements.push(
    `INSERT INTO sync_migrations (uid, firestore_imported_at, last_attempt_at) VALUES (${sqlText(uid)}, ${now}, ${now}) ON CONFLICT(uid) DO UPDATE SET firestore_imported_at = excluded.firestore_imported_at, last_attempt_at = excluded.last_attempt_at;`,
  );
}

console.log(
  `Prepared ${usageDocs.length} aiUsage rows and ${collectionDocs.length - skipped} collection entries across ${importedUids.size} users (${skipped} skipped).`,
);

if (!statements.length) {
  console.log('Nothing to import.');
  process.exit(0);
}

const tmpDir = path.join(workerDir, '.wrangler');
if (!existsSync(tmpDir)) mkdirSync(tmpDir, { recursive: true });
const sqlFile = path.join(tmpDir, `firestore-export-${now}.sql`);

try {
  // Chunk execution so large collections stay comfortably within Wrangler D1 file limits.
  const chunkSize = 250;
  for (let i = 0; i < statements.length; i += chunkSize) {
    writeFileSync(sqlFile, statements.slice(i, i + chunkSize).join('\n'), 'utf8');
    execFileSync(
      process.platform === 'win32' ? 'npx.cmd' : 'npx',
      ['wrangler', 'd1', 'execute', 'anything-db', '--remote', '--file', sqlFile],
      { cwd: workerDir, stdio: 'inherit', env: { ...process.env, CI: 'true' } },
    );
  }
  console.log('Firestore -> D1 import finished.');
} finally {
  rmSync(sqlFile, { force: true });
}
