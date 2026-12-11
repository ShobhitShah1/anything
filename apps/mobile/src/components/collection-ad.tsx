import { useEffect, useRef, useState } from 'react';
import { Image, Text, View } from 'react-native';
import {
  NativeAd,
  NativeAdView,
  NativeAsset,
  NativeAssetType,
  NativeMediaView,
} from 'react-native-google-mobile-ads';
import {
  acquireNativeAd,
  ensureAdsReady,
  isAdsReady,
  nativeAdUnitId,
  subscribeAdsReady,
  takePreloadedNativeAd,
} from '../services/ads';
import { radius, type Palette } from '../theme';
import { cardWidths } from '../utils/card-widths';

export function CollectionAd({
  colors,
  width,
  list = false,
  compact = false,
  flush = false,
  slotKey,
}: {
  colors: Palette;
  width?: number;
  list?: boolean;
  compact?: boolean;
  flush?: boolean;
  slotKey?: string;
}) {
  const adUnitId = nativeAdUnitId();
  const [consentReady, setConsentReady] = useState(() => isAdsReady());
  const ready = consentReady || isAdsReady();

  useEffect(() => {
    if (!adUnitId || ready) return;

    let active = true;
    const unsub = subscribeAdsReady((value) => {
      if (active && value) setConsentReady(true);
    });

    void ensureAdsReady().then((value) => {
      if (active && value) setConsentReady(true);
    });

    return () => {
      active = false;
      unsub();
    };
  }, [adUnitId, ready]);

  if (!adUnitId) return null;

  return (
    <LoadedCollectionAd
      key={slotKey}
      adUnitId={adUnitId}
      consentReady={ready}
      colors={colors}
      width={width}
      list={list}
      compact={compact}
      flush={flush}
    />
  );
}

function LoadedCollectionAd({
  adUnitId,
  consentReady,
  colors,
  width,
  list,
  compact,
  flush,
}: {
  adUnitId: string;
  consentReady: boolean;
  colors: Palette;
  width?: number;
  list: boolean;
  compact: boolean;
  flush: boolean;
}) {
  const [nativeAd, setNativeAd] = useState<NativeAd | null>(() =>
    consentReady ? takePreloadedNativeAd(adUnitId) : null,
  );
  const adRef = useRef<NativeAd | null>(nativeAd);

  useEffect(() => {
    return () => {
      adRef.current?.destroy();
      adRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!consentReady) return;
    if (adRef.current && adRef.current.adUnitId === adUnitId) return;

    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    const loadAd = () => {
      if (!active) return;
      void acquireNativeAd(adUnitId)
        .then((ad) => {
          if (!active) {
            ad.destroy();

            return;
          }
          adRef.current?.destroy();
          adRef.current = ad;
          setNativeAd(ad);
        })
        .catch(() => {
          if (!active || attempts >= 1) return;
          attempts += 1;
          retryTimer = setTimeout(loadAd, 15_000);
        });
    };

    loadAd();

    return () => {
      active = false;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [adUnitId, consentReady]);

  if (!nativeAd) return null;

  const horizontal = list || compact;
  const resolvedWidth = width ? cardWidths(width, list, true).width : undefined;
  const narrow = !!resolvedWidth && resolvedWidth < 230;
  const wrapperStyle = resolvedWidth
    ? { width: resolvedWidth, margin: flush ? 0 : 6 }
    : {
        width: '100%' as const,
        maxWidth: 720,
        alignSelf: 'center' as const,
        marginVertical: flush ? 0 : 6,
      };

  const cardStyle = {
    overflow: 'hidden' as const,
    borderRadius: radius.card,
    borderCurve: 'continuous' as const,
    backgroundColor: colors.paper,
    borderWidth: 0.5,
    borderColor: colors.line,
  };

  return (
    <View style={[wrapperStyle, cardStyle]}>
      <NativeAdView
        nativeAd={nativeAd}
        style={
          horizontal
            ? { width: '100%', flexDirection: 'row', alignItems: 'center', minHeight: 124 }
            : { width: '100%' }
        }
      >
        <NativeMediaView
          style={
            horizontal
              ? { width: 124, height: 124, backgroundColor: colors.canvas }
              : {
                  width: '100%',
                  height: narrow ? 124 : 172,
                  backgroundColor: colors.canvas,
                }
          }
        />
        <View
          style={
            horizontal
              ? { flex: 1, minWidth: 0, paddingHorizontal: 13, paddingVertical: 11, gap: 5 }
              : {
                  paddingHorizontal: narrow ? 12 : 16,
                  paddingTop: narrow ? 10 : 14,
                  paddingBottom: narrow ? 12 : 16,
                  gap: narrow ? 6 : 8,
                }
          }
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <View
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, minWidth: 0 }}
            >
              {!!nativeAd.icon?.url && (
                <NativeAsset assetType={NativeAssetType.ICON}>
                  <Image
                    source={{ uri: nativeAd.icon.url }}
                    style={{
                      width: narrow || horizontal ? 18 : 22,
                      height: narrow || horizontal ? 18 : 22,
                      borderRadius: 5,
                    }}
                  />
                </NativeAsset>
              )}
              {nativeAd.advertiser ? (
                <NativeAsset assetType={NativeAssetType.ADVERTISER}>
                  <Text
                    allowFontScaling={false}
                    numberOfLines={1}
                    style={{
                      color: colors.muted,
                      fontSize: narrow || horizontal ? 11 : 12,
                      flexShrink: 1,
                    }}
                  >
                    {nativeAd.advertiser}
                  </Text>
                </NativeAsset>
              ) : null}
            </View>
            <Text
              allowFontScaling={false}
              style={{
                flexShrink: 0,
                minWidth: 26,
                minHeight: 18,
                paddingHorizontal: 7,
                paddingVertical: 2,
                borderRadius: radius.pill,
                backgroundColor: colors.soft,
                color: colors.accent,
                fontSize: 10.5,
                lineHeight: 14,
                fontWeight: '700',
                textAlign: 'center',
                textAlignVertical: 'center',
                overflow: 'hidden',
              }}
            >
              Ad
            </Text>
          </View>
          <NativeAsset assetType={NativeAssetType.HEADLINE}>
            <Text
              allowFontScaling={false}
              numberOfLines={2}
              style={{
                color: colors.ink,
                fontSize: narrow || horizontal ? 14 : 16,
                lineHeight: narrow || horizontal ? 19 : 22,
                fontWeight: '600',
              }}
            >
              {nativeAd.headline}
            </Text>
          </NativeAsset>
          {!!nativeAd.body && (
            <NativeAsset assetType={NativeAssetType.BODY}>
              <Text
                allowFontScaling={false}
                numberOfLines={horizontal ? 1 : narrow ? 2 : 3}
                style={{
                  color: colors.muted,
                  fontSize: narrow || horizontal ? 12 : 13,
                  lineHeight: narrow || horizontal ? 16 : 19,
                }}
              >
                {nativeAd.body}
              </Text>
            </NativeAsset>
          )}
          {!!nativeAd.callToAction && (
            <View style={{ paddingTop: horizontal ? 2 : 4, alignItems: 'flex-start' }}>
              <NativeAsset assetType={NativeAssetType.CALL_TO_ACTION}>
                <View
                  style={
                    horizontal
                      ? { paddingVertical: 2 }
                      : {
                          minHeight: narrow ? 30 : 34,
                          paddingHorizontal: narrow ? 11 : 14,
                          paddingVertical: narrow ? 5 : 7,
                          borderRadius: radius.pill,
                          backgroundColor: colors.soft,
                          justifyContent: 'center',
                        }
                  }
                >
                  <Text
                    allowFontScaling={false}
                    numberOfLines={1}
                    style={{
                      color: colors.accent,
                      fontSize: narrow || horizontal ? 12 : 13,
                      fontWeight: '600',
                    }}
                  >
                    {nativeAd.callToAction} ↗
                  </Text>
                </View>
              </NativeAsset>
            </View>
          )}
        </View>
      </NativeAdView>
    </View>
  );
}
