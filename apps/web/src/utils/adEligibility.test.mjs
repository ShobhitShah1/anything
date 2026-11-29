import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adInsertIndices, injectFeedAd } from './adEligibility.ts';

test('injectFeedAd places ads deterministically without replacing items', () => {
  const items = Array.from({ length: 12 }, (_, idx) => ({ id: `item-${idx}` }));
  const disabled = injectFeedAd(items, false, 0.5);
  assert.equal(disabled.adIndices.length, 0);
  assert.equal(disabled.entries.length, 12);

  const enabled = injectFeedAd(items, true, 0.5);
  assert.ok(enabled.adIndices.length >= 1);
  assert.equal(enabled.entries.length, items.length + enabled.adIndices.length);
  assert.deepEqual(
    enabled.entries.filter((entry) => entry.kind === 'item').map((entry) => entry.id),
    items.map((item) => item.id),
  );
  assert.deepEqual(adInsertIndices(0, 0.5), []);
});
