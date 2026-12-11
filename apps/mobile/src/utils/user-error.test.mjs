import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isHiddenServiceError, visibleErrorMessage } from './user-error.ts';

test('hides quota, rate-limit, resource-exhausted, and raw HTTP backend errors', () => {
  const hidden = [
    'Quota exceeded.',
    'QUOTA_EXCEEDED',
    'RESOURCE_EXHAUSTED',
    'Resource has been exhausted (e.g. check quota).',
    'Too many requests',
    'TOO_MANY_ATTEMPTS_TRY_LATER',
    'Rate limit exceeded.',
    'Cloud sync returned HTTP 429.',
    'AI server returned HTTP 503. Please try again.',
    'Token refresh returned HTTP 500.',
    'Firebase sign-in returned HTTP 429.',
    'AI is temporarily unavailable. Please try again.',
    'Cloud sync is taking longer than expected. Check your connection, Firestore database and private rules, then retry. Local saves are safe.',
    { status: 429, message: 'Request throttled' },
    { code: 'RESOURCE_EXHAUSTED', message: 'Limit hit' },
    { code: 'firestore/resource-exhausted', message: 'Something else' },
    { code: 'auth/too-many-requests', message: 'Blocked' },
  ];

  for (const error of hidden) {
    assert.equal(isHiddenServiceError(error), true);
    assert.equal(visibleErrorMessage(error), '');
  }
});

test('preserves actionable user errors and filters only hidden lines from combined messages', () => {
  assert.equal(visibleErrorMessage('Save failed'), 'Save failed');
  assert.equal(
    visibleErrorMessage('File sharing is unavailable on this device.'),
    'File sharing is unavailable on this device.',
  );
  assert.equal(
    visibleErrorMessage('Your session expired. Sign in again to continue.'),
    'Your session expired. Sign in again to continue.',
  );
  assert.equal(
    visibleErrorMessage('Quota exceeded.\nPlans are unavailable right now.'),
    'Plans are unavailable right now.',
  );
});
