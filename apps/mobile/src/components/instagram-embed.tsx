import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { useCollection } from '../state/collection';
import {
  allowInstagramEmbedNavigation,
  INSTAGRAM_EMBED_BASE_URL,
  fetchInstagramEmbed,
  instagramEmbedDocument,
} from '../shared/utils/instagramEmbed';

export function InstagramEmbed({ url }: { url: string }) {
  const { colors } = useCollection();
  const [attempt, setAttempt] = useState(0);
  const [html, setHtml] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!attempt) return;

    let active = true;
    void fetchInstagramEmbed(url)
      .then((value) => {
        if (active) setHtml(value);
      })
      .catch((problem: unknown) => {
        if (active)
          setError(
            problem instanceof Error ? problem.message : 'Instagram preview is unavailable.',
          );
      });

    return () => {
      active = false;
    };
  }, [attempt, url]);

  const load = () => {
    setError(undefined);
    setHtml(undefined);
    setAttempt((value) => value + 1);
  };

  const loading = attempt > 0 && !html && !error;

  return (
    <View style={{ gap: 10 }}>
      <Text allowFontScaling={false} style={{ color: colors.muted, fontSize: 12 }}>
        INSTAGRAM · LIVE PREVIEW
      </Text>
      {html && !error ? (
        <>
          <WebView
            source={{ html: instagramEmbedDocument(html), baseUrl: INSTAGRAM_EMBED_BASE_URL }}
            containerStyle={{ flex: 0, height: 520, borderRadius: 12, overflow: 'hidden' }}
            style={{ backgroundColor: '#fff' }}
            originWhitelist={['*']}
            onShouldStartLoadWithRequest={(request) =>
              allowInstagramEmbedNavigation(request.url, url)
            }
            javaScriptEnabled
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction
            nestedScrollEnabled
            incognito
            sharedCookiesEnabled={false}
            thirdPartyCookiesEnabled={false}
            allowFileAccess={false}
            allowFileAccessFromFileURLs={false}
            allowUniversalAccessFromFileURLs={false}
            mixedContentMode="never"
            setSupportMultipleWindows={false}
            onError={() =>
              setError('Instagram could not load the preview. Open the original post instead.')
            }
          />
          <Text allowFontScaling={false} style={{ color: colors.muted, fontSize: 12 }}>
            Content is provided by Instagram and may change or become unavailable.
          </Text>
        </>
      ) : (
        <>
          <Text allowFontScaling={false} style={{ color: colors.muted, fontSize: 14 }}>
            {error ||
              'Load the public post directly from Instagram. Your saved link stays on this device or in your synced collection.'}
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={loading}
            accessibilityState={{ disabled: loading, busy: loading }}
            onPress={load}
            style={{
              minHeight: 44,
              alignSelf: 'flex-start',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
            }}
          >
            {loading && <ActivityIndicator size="small" color={colors.ink} />}
            <Text
              allowFontScaling={false}
              style={{ color: colors.ink, fontWeight: '600', fontSize: 14 }}
            >
              {loading ? 'Loading Instagram…' : error ? 'Try preview again' : 'Load public post'}
            </Text>
          </Pressable>
        </>
      )}
    </View>
  );
}
