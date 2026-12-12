import assert from 'node:assert/strict';
import test from 'node:test';
import {
  adInsertIndex,
  adInsertIndices,
  canShowAds,
  confirmedFreeAccount,
  FEED_AD_MAX_COUNT,
  FEED_AD_MIN_GAP,
  injectFeedAd,
  INTERSTITIAL_COOLDOWN_MS,
  INTERSTITIAL_FIRST_DELAY_MS,
  INTERSTITIAL_MIN_ACTIONS,
  shouldShowInterstitial,
} from './ad-eligibility.ts';

test('store-confirmed free accounts can see ads when AI status is unavailable', () => {
  assert.equal(confirmedFreeAccount(false, false), true);
  assert.equal(confirmedFreeAccount(true, false), false);
  assert.equal(confirmedFreeAccount(false, true), false);
  assert.equal(confirmedFreeAccount(false, undefined), false);
  assert.equal(confirmedFreeAccount(undefined, false), true);
  assert.equal(confirmedFreeAccount(undefined, true), false);
  assert.equal(confirmedFreeAccount(undefined, undefined), false);
});

test('ads are hidden for Pro users, share sheet, and pending auth, and shown for non-Pro users', () => {
  assert.equal(canShowAds({ authReady: false, uid: null, pro: false, adsEligible: false }), false);
  assert.equal(
    canShowAds({ shareOnly: true, authReady: true, uid: null, pro: false, adsEligible: true }),
    false,
  );
  assert.equal(canShowAds({ authReady: true, uid: 'u1', pro: true, adsEligible: true }), false);
  assert.equal(canShowAds({ authReady: true, uid: 'u1', pro: false, adsEligible: false }), false);
  assert.equal(canShowAds({ authReady: true, uid: 'u1', pro: false, adsEligible: true }), true);
  assert.equal(canShowAds({ authReady: true, uid: null, pro: false, adsEligible: false }), true);
});

test('interstitial gate enforces warmup, action count, cooldown, and eligibility', () => {
  const start = 10_000;
  const readyTime = start + INTERSTITIAL_FIRST_DELAY_MS;
  const base = {
    enabled: true,
    loaded: true,
    showing: false,
    now: readyTime,
    sessionStartedAt: start,
    lastShownAt: 0,
    actionsSinceLast: INTERSTITIAL_MIN_ACTIONS,
  };

  assert.equal(shouldShowInterstitial(base), true);
  assert.equal(shouldShowInterstitial({ ...base, enabled: false }), false);
  assert.equal(shouldShowInterstitial({ ...base, loaded: false }), false);
  assert.equal(shouldShowInterstitial({ ...base, showing: true }), false);
  assert.equal(
    shouldShowInterstitial({ ...base, actionsSinceLast: INTERSTITIAL_MIN_ACTIONS - 1 }),
    false,
  );
  assert.equal(shouldShowInterstitial({ ...base, now: readyTime - 1 }), false);
  assert.equal(
    shouldShowInterstitial({
      ...base,
      lastShownAt: readyTime,
      now: readyTime + INTERSTITIAL_COOLDOWN_MS - 1,
    }),
    false,
  );
  assert.equal(
    shouldShowInterstitial({
      ...base,
      lastShownAt: readyTime,
      now: readyTime + INTERSTITIAL_COOLDOWN_MS,
    }),
    true,
  );
});

test('feed ads inject at bounded random spaced positions and never on empty or Pro feeds', () => {
  const sample = Array.from({ length: 24 }, (_, idx) => ({ id: `i-${idx}` }));

  assert.equal(adInsertIndex(0, 0.5), -1);
  assert.equal(adInsertIndex(1, 0.5), 1);
  assert.equal(adInsertIndex(2, 0.5), 2);
  assert.ok(adInsertIndex(12, 0) >= 2 && adInsertIndex(12, 0) <= 5);

  const hidden = injectFeedAd(sample, false, 0.5);

  assert.equal(hidden.adIndex, -1);
  assert.equal(hidden.adIndices.length, 0);
  assert.equal(hidden.entries.length, 24);

  const shown = injectFeedAd(sample, true, 0.42);

  assert.ok(shown.adIndices.length >= 2 && shown.adIndices.length <= FEED_AD_MAX_COUNT);
  for (let i = 1; i < shown.adIndices.length; i++) {
    assert.ok(shown.adIndices[i] - shown.adIndices[i - 1] >= FEED_AD_MIN_GAP);
  }
  assert.equal(shown.entries.length, sample.length + shown.adIndices.length);
  assert.equal(shown.entries[0].kind, 'item');
  assert.equal(shown.entries[1].kind, 'item');
  assert.deepEqual(
    shown.entries.filter((entry) => entry.kind === 'ad').map((entry) => entry.id),
    shown.adIndices.map((_, slot) => `__native_ad_${slot}__`),
  );

  const huge = Array.from({ length: 100 }, (_, idx) => ({ id: `h-${idx}` }));

  assert.equal(adInsertIndices(huge.length, 0.7).length, FEED_AD_MAX_COUNT);
});
