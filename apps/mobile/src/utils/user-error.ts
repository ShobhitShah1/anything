const HIDDEN_ERROR_CODES = new Set([
  'resource_exhausted',
  'resource-exhausted',
  'quota_exceeded',
  'quota-exceeded',
  'rate_limit_exceeded',
  'rate-limit-exceeded',
  'rate_limited',
  'rate-limited',
  'too_many_requests',
  'too-many-requests',
  'too_many_attempts_try_later',
  'too-many-attempts-try-later',
  'unavailable',
  'deadline_exceeded',
  'deadline-exceeded',
  'internal',
  'aborted',
  'auth_unavailable',
  'billing_unavailable',
]);

const HIDDEN_STATUS_CODES = new Set([429, 500, 502, 503, 504]);

const HIDDEN_ERROR_PATTERNS = [
  /quota/i,
  /resource[_ -]?exhausted/i,
  /rate[_ -]?limit/i,
  /too[_ -]?many[_ -]?(?:requests|attempts)/i,
  /\b(?:usage|rate|request|api|daily|monthly|storage|write|read) limit(?:s)?(?: exceeded| reached)?\b/i,
  /\blimit exceeded\b/i,
  /\breturned HTTP \d{3}\b/i,
  /\bHTTP\s*(?:429|5\d{2})\b/i,
  /\b(?:service|temporarily)\s+unavailable\b/i,
  /deadline[_ -]?exceeded/i,
  /cloud sync is taking longer than expected/i,
  /missing or insufficient permissions/i,
  /permission[_ -]?denied/i,
  /could not authorize usage storage/i,
  /missing storage authorization/i,
  /could not load ai usage/i,
  /could not save ai usage/i,
  /invalid usage storage response/i,
];

function normalizedCode(code: unknown): string {
  if (typeof code !== 'string') return '';

  return code
    .trim()
    .toLowerCase()
    .replace(/^(?:auth|firestore|storage|functions)\//, '');
}

export function isHiddenErrorMessage(message: string): boolean {
  const trimmed = message.trim();

  if (!trimmed) return false;

  return HIDDEN_ERROR_PATTERNS.some((pattern) => pattern.test(trimmed));
}

export function isHiddenServiceError(error: unknown): boolean {
  if (!error) return false;

  if (typeof error === 'string') return isHiddenErrorMessage(error);

  if (typeof error === 'object') {
    const record = error as { status?: unknown; code?: unknown; message?: unknown };

    if (typeof record.status === 'number' && HIDDEN_STATUS_CODES.has(record.status)) return true;

    const code = normalizedCode(record.code);

    if (code && HIDDEN_ERROR_CODES.has(code)) return true;

    if (typeof record.message === 'string' && isHiddenErrorMessage(record.message)) return true;
  }

  return false;
}

export function visibleErrorMessage(error: unknown, fallback = ''): string {
  if (!error) return '';
  if (typeof error !== 'string' && isHiddenServiceError(error)) return '';

  const raw = typeof error === 'string' ? error : error instanceof Error ? error.message : fallback;

  if (!raw) return '';

  const lines = raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !isHiddenErrorMessage(line));

  return lines.join('\n');
}
