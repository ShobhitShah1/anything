export function confirmedFreeAccount(
  usagePaid: boolean | undefined,
  billingActive: boolean | undefined,
) {
  // AI usage can be unavailable or report free fallback access during a billing outage.
  return usagePaid !== true && billingActive === false;
}

export function canShowAds({
  shareOnly = false,
  authReady,
  uid,
  pro,
  adsEligible,
}: {
  shareOnly?: boolean;
  authReady: boolean;
  uid?: string | null;
  pro: boolean;
  adsEligible: boolean;
}) {
  if (shareOnly || !authReady || pro) return false;
  if (!uid) return true;

  return adsEligible;
}

export const INTERSTITIAL_FIRST_DELAY_MS = 45_000;
export const INTERSTITIAL_COOLDOWN_MS = 180_000;
export const INTERSTITIAL_MIN_ACTIONS = 3;

export const FEED_AD_MIN_FIRST_INDEX = 2;
export const FEED_AD_MIN_GAP = 6;
export const FEED_AD_MAX_COUNT = 5;

function slotFraction(seed: number, slot: number) {
  const s = Number.isFinite(seed) ? Math.abs(seed) : 0;
  const n = Math.floor(s * 1_000_000) + slot * 37_199 + 17;

  return ((Math.imul(n, 2_654_435_761) >>> 0) % 1_000_000) / 1_000_000;
}

export function adInsertIndices(
  itemCount: number,
  seed: number,
  minFirstIndex = FEED_AD_MIN_FIRST_INDEX,
  minGap = FEED_AD_MIN_GAP,
  maxAds = FEED_AD_MAX_COUNT,
) {
  if (itemCount <= 0 || maxAds <= 0) return [];
  if (itemCount <= minFirstIndex) return [itemCount];

  const indices: number[] = [];
  let start = minFirstIndex;

  for (let slot = 0; slot < maxAds && start <= itemCount; slot++) {
    const end = Math.min(itemCount, start + 3);
    const pos = start + Math.floor(slotFraction(seed, slot) * (end - start + 1));

    indices.push(pos);
    start = pos + minGap;
  }

  return indices;
}

export function adInsertIndex(itemCount: number, seed: number, minIndex = FEED_AD_MIN_FIRST_INDEX) {
  return adInsertIndices(itemCount, seed, minIndex, FEED_AD_MIN_GAP, 1)[0] ?? -1;
}

export type FeedEntry<T> = { kind: 'item'; id: string; item: T } | { kind: 'ad'; id: string };

export function injectFeedAd<T extends { id: string }>(
  items: readonly T[],
  showAd: boolean,
  seed: number,
) {
  const entries: FeedEntry<T>[] = items.map((item) => ({ kind: 'item', id: item.id, item }));

  if (!showAd) return { entries, adIndex: -1, adIndices: [] as number[] };

  const adIndices = adInsertIndices(items.length, seed);

  adIndices.forEach((itemPos, slot) => {
    entries.splice(itemPos + slot, 0, { kind: 'ad', id: `__native_ad_${slot}__` });
  });

  return { entries, adIndex: adIndices[0] ?? -1, adIndices };
}

export function shouldShowInterstitial({
  enabled,
  loaded,
  showing,
  now,
  sessionStartedAt,
  lastShownAt,
  actionsSinceLast,
  firstDelayMs = INTERSTITIAL_FIRST_DELAY_MS,
  cooldownMs = INTERSTITIAL_COOLDOWN_MS,
  minActions = INTERSTITIAL_MIN_ACTIONS,
}: {
  enabled: boolean;
  loaded: boolean;
  showing: boolean;
  now: number;
  sessionStartedAt: number;
  lastShownAt: number;
  actionsSinceLast: number;
  firstDelayMs?: number;
  cooldownMs?: number;
  minActions?: number;
}) {
  if (!enabled || !loaded || showing) return false;
  if (actionsSinceLast < minActions) return false;
  if (now - sessionStartedAt < firstDelayMs) return false;
  if (lastShownAt > 0 && now - lastShownAt < cooldownMs) return false;

  return true;
}
