export const FEED_AD_MIN_FIRST_INDEX = 2;
export const FEED_AD_MIN_GAP = 6;
export const FEED_AD_MAX_COUNT = 5;

function slotFraction(seed: number, slot: number): number {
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
): number[] {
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

export type FeedEntry<T> = { kind: 'item'; id: string; item: T } | { kind: 'ad'; id: string; slot: number };

export function injectFeedAd<T extends { id: string }>(
  items: readonly T[],
  showAd: boolean,
  seed: number,
): { entries: FeedEntry<T>[]; adIndices: number[] } {
  const entries: FeedEntry<T>[] = items.map((item) => ({ kind: 'item', id: item.id, item }));

  if (!showAd || items.length === 0) return { entries, adIndices: [] };

  const adIndices = adInsertIndices(items.length, seed);

  adIndices.forEach((itemPos, slot) => {
    entries.splice(itemPos + slot, 0, { kind: 'ad', id: `__web_ad_${slot}__`, slot });
  });

  return { entries, adIndices };
}
