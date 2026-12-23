import { BlurTargetView } from 'expo-blur';
import { useScrollHeader } from '../../components/use-scroll-header';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import {
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  Share,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  withTiming,
} from 'react-native-reanimated';
import Image from 'react-native-fast-image';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DeleteSheet } from '../../components/delete-sheet';
import { AdaptiveImage } from '../../components/adaptive-image';
import { ImageCarousel } from '../../components/image-carousel';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { MarkdownContent } from '../../components/markdown-content';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Pin,
  Search,
  Share2,
  Trash2,
  X,
} from 'lucide-react-native';
import { useCollection } from '../../state/collection';
import { Action, IconButton } from '../../components/ui';
import { imageSet, itemImage, itemText, itemUrl, linkPlatform, typeLabel } from '../../utils/item';
import {
  getItemTitle,
  markdownTitleMatchesContent,
  noteBodyAfterTitle,
  parseInlineMarkdown,
} from '../../shared/utils/itemTitle';
import { openLink } from '../../utils/open-link';
import { linkifyText } from '../../utils/linkify-text';
import { downloadImage } from '../../utils/download-image';
import { captureScroll } from '../../utils/capture-scroll';
import { fonts, radius, space, type } from '../../theme';
import { codePreviewMarkdown, languageFromPath } from '../../utils/code-format';
import { CollectionAd } from '../../components/collection-ad';
import { getHighlightStyle, renderHighlightedTextNodes } from '../../components/highlighted-text';
import { noteAdTransition } from '../../services/ads';
import { readLocalCredential, type LocalCredential } from '../../utils/local-credentials';
import { countMatchesInText, evaluateItemSearch, parseSearchQuery } from '../../utils/search';
import { haptic } from '../../utils/haptics';

export default function ItemDetail() {
  const { id, q } = useLocalSearchParams<{ id: string; q?: string }>();
  const state = useCollection();
  const { colors, dark, data, setError } = state;
  const enrich = state.enrich;
  const item = data.items.find((item) => item.id === id);
  const screenTitle = item?.type === 'note' ? 'Thought' : item ? typeLabel(item) : 'Your find';
  const noteWordCount =
    item?.type === 'note' ? item.content.trim().split(/\s+/u).filter(Boolean).length : 0;
  const { targetRef, topInset, onScroll, options: headerOptions } = useScrollHeader(screenTitle);
  const [deleting, setDeleting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [revealedId, setRevealedId] = useState<string>();
  const [actionsHidden, setActionsHidden] = useState(false);
  const [activeCodePath, setActiveCodePath] = useState('');
  const [searchQuery, setSearchQuery] = useState(typeof q === 'string' ? q : '');
  const [prevRouteKey, setPrevRouteKey] = useState(`${id ?? ''}:${q ?? ''}`);
  const routeKey = `${id ?? ''}:${q ?? ''}`;
  if (routeKey !== prevRouteKey) {
    setPrevRouteKey(routeKey);
    if (typeof q === 'string') setSearchQuery(q);
    setActiveCodePath('');
  }
  const [findOpen, setFindOpen] = useState(false);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [credentialRecord, setCredentialRecord] = useState<{
    id: string;
    record: LocalCredential | null;
  } | null>(null);
  const credentialDetails =
    item?.type === 'credential' && credentialRecord?.id === item.id
      ? credentialRecord.record
      : null;
  const { width: windowWidth } = useWindowDimensions();
  const galleryWidth = Math.min(windowWidth, 720) - space.lg * 2;
  const scrollViewRef = useRef<ScrollViewInstance>(null);
  const contentGroupY = useRef(0);
  const codeSectionY = useRef(0);
  const codeLinesY = useRef(0);
  const matchAnchors = useRef<Record<string, number>>({});
  const autoScrolledKeyRef = useRef('');
  const scrollState = useRef({ offset: 0, travel: 0, hidden: false });
  const requestedSocialPreview = useRef<string | null>(null);
  const deletedRef = useRef(false);
  const reducedMotion = useReducedMotion();

  const parsedQuery = useMemo(() => parseSearchQuery(searchQuery), [searchQuery]);
  const itemEvaluation = useMemo(
    () => (item && searchQuery.trim() ? evaluateItemSearch(item, parsedQuery) : undefined),
    [item, parsedQuery, searchQuery],
  );
  const highlightTerms = itemEvaluation?.matched
    ? itemEvaluation.terms
    : parsedQuery.highlightTerms;
  const terms = highlightTerms.length ? highlightTerms : undefined;

  const autoScrollTarget = useMemo(() => {
    if (!item || !terms) return undefined;
    const titleStr = getItemTitle(item);
    const hasHeaderOrTitleHit = countMatchesInText(titleStr, terms) > 0;
    if (hasHeaderOrTitleHit) return undefined;

    if (item.type === 'code') {
      if (item.description && countMatchesInText(item.description, terms) > 0) return 'description';
      const files = item.files?.length
        ? item.files
        : [{ path: 'snippet', code: item.code, language: item.language }];
      const activeFile =
        files.find((f) => f.path === activeCodePath) ||
        files.find(
          (f) => countMatchesInText(f.code, terms) > 0 || countMatchesInText(f.path, terms) > 0,
        ) ||
        files[0];
      if (activeFile) {
        const lineIndex = activeFile.code
          .split(/\r?\n/u)
          .findIndex((line) => countMatchesInText(line, terms) > 0);
        if (lineIndex >= 0) return `code-line-${lineIndex}`;
      }

      return undefined;
    }

    if (item.type === 'note' && item.checklist?.length) {
      const bodyStr = noteBodyAfterTitle(item.content, titleStr);
      if (bodyStr && countMatchesInText(bodyStr, terms) > 0) return 'body';
      const checkHit = item.checklist.find((check) => countMatchesInText(check.text, terms) > 0);
      if (checkHit) return `checklist-${checkHit.id}`;
    }

    if (item.tags.some((tag) => countMatchesInText(`#${tag}`, terms) > 0)) return 'tags';

    return 'body';
  }, [activeCodePath, item, terms]);

  useEffect(() => {
    if (!item || !terms || !autoScrollTarget) return;
    const scrollKey = `${item.id}:${searchQuery}`;
    if (autoScrolledKeyRef.current === scrollKey) return;
    autoScrolledKeyRef.current = scrollKey;

    const timer = setTimeout(() => {
      const y = matchAnchors.current[autoScrollTarget];
      if (y !== undefined && y > 180) {
        scrollViewRef.current?.scrollTo({
          y: Math.max(0, y - topInset - 28),
          animated: true,
        });
      }
    }, 280);

    return () => clearTimeout(timer);
  }, [autoScrollTarget, item, searchQuery, terms, topInset]);

  useEffect(() => {
    return () => {
      if (!deletedRef.current) noteAdTransition();
    };
  }, []);
  const revealed = revealedId === id;
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (item?.type !== 'credential') {
      return;
    }

    let active = true;

    void readLocalCredential(item.id)
      .then((record) => {
        if (!active) return;
        setCredentialRecord({ id: item.id, record });
        if (!record) setError('This on-device credential could not be found.');
      })
      .catch((error: unknown) => {
        if (active) setError(error instanceof Error ? error.message : 'Could not open credential.');
      });

    return () => {
      active = false;
    };
  }, [item?.id, item?.type, setError]);
  useEffect(() => {
    if (
      !item ||
      !(item.type === 'instagram_post' || (item.type === 'reddit_post' && !item.content.trim())) ||
      item.imageUrl ||
      requestedSocialPreview.current === item.id
    )
      return;

    requestedSocialPreview.current = item.id;
    void enrich([item]);
  }, [item, enrich]);
  const handleScroll = useCallback(
    (event: Parameters<typeof onScroll>[0]) => {
      onScroll(event);

      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      const next = captureScroll(
        scrollState.current,
        contentOffset.y,
        contentSize.height - layoutMeasurement.height,
      );

      if (next.hidden !== scrollState.current.hidden) setActionsHidden(next.hidden);
      scrollState.current = next;
    },
    [onScroll],
  );
  const actionBarStyle = useAnimatedStyle(
    () => ({
      opacity: withTiming(actionsHidden ? 0 : 1, { duration: reducedMotion ? 0 : 150 }),
      transform: [
        {
          translateY: withTiming(actionsHidden ? insets.bottom + 84 : 0, {
            duration: reducedMotion ? 0 : 180,
            easing: Easing.bezier(0.23, 1, 0.32, 1),
          }),
        },
      ],
    }),
    [actionsHidden, insets.bottom, reducedMotion],
  );

  if (!item)
    return (
      <View style={{ padding: 30, gap: 18 }}>
        <Text allowFontScaling={false} style={{ color: colors.ink }}>
          This save is no longer in your collection.
        </Text>
        <Action title="Back to collection" onPress={() => router.replace('/')} />
      </View>
    );

  const image = itemImage(item);
  const images = imageSet(item);
  const url = itemUrl(item);
  const platform = url ? linkPlatform(url) : undefined;
  const title = getItemTitle(item);
  const text =
    item.type === 'secret'
      ? ''
      : item.type === 'note'
        ? noteBodyAfterTitle(item.content, title)
        : itemText(item);
  const codeFiles =
    item.type === 'code'
      ? item.files?.length
        ? item.files.map((file) => ({ ...file, language: languageFromPath(file.path) }))
        : [{ path: 'snippet', code: item.code, language: item.language }]
      : [];
  const activeCodeFile =
    codeFiles.find((file) => file.path === activeCodePath) ||
    (terms
      ? codeFiles.find(
          (file) =>
            countMatchesInText(file.code, terms) > 0 || countMatchesInText(file.path, terms) > 0,
        )
      : undefined) ||
    codeFiles.find((file) => file.code.trim()) ||
    codeFiles[0];
  const social =
    item.type === 'x_post' || item.type === 'instagram_post' || item.type === 'reddit_post';
  const showTitle =
    (item.type === 'reddit_post' || item.type === 'instagram_post' || !social) &&
    (item.type !== 'image' ||
      (!!item.title.trim() &&
        item.title.trim().toLowerCase() !== 'image' &&
        item.title.trim() !== item.caption?.trim())) &&
    (item.type !== 'markdown' || !markdownTitleMatchesContent(title, item.content)) &&
    !(item.type === 'code' && title.trim().toLowerCase() === typeLabel(item).toLowerCase()) &&
    !(item.type === 'secret' && title.trim().toLowerCase() === typeLabel(item).toLowerCase());
  const titleTokens = item.type === 'markdown' ? parseInlineMarkdown(title) : null;
  const renderedTitle =
    titleTokens && titleTokens.some((token) => token.kind !== 'text' || token.text !== title)
      ? titleTokens.map((token, index) =>
          token.kind === 'text' ? (
            renderHighlightedTextNodes(token.text, terms, dark)
          ) : (
            <Text
              key={index}
              allowFontScaling={false}
              style={{
                fontWeight: token.kind === 'bold' ? '700' : undefined,
                fontStyle: token.kind === 'italic' ? 'italic' : undefined,
                textDecorationLine: token.kind === 'strike' ? 'line-through' : undefined,
                fontFamily: token.kind === 'code' ? fonts.mono : undefined,
              }}
            >
              {renderHighlightedTextNodes(token.text, terms, dark)}
            </Text>
          ),
        )
      : renderHighlightedTextNodes(title, terms, dark);

  const headerSubtitle =
    item.type === 'code'
      ? activeCodeFile?.path || title
      : item.type === 'x_post'
        ? item.authorName || `@${item.authorHandle}`
        : item.type === 'reddit_post'
          ? `${item.subreddit}${item.author ? ` · u/${item.author.replace(/^u\//, '')}` : ''}`
          : item.type === 'link'
            ? item.domain
            : item.type === 'secret'
              ? 'Protected value'
              : item.type === 'image'
                ? `${images.length} ${images.length === 1 ? 'photo' : 'photos'}`
                : item.type === 'note'
                  ? item.checklist?.length
                    ? `${item.checklist.length} ${item.checklist.length === 1 ? 'task' : 'tasks'}`
                    : `${noteWordCount} ${noteWordCount === 1 ? 'word' : 'words'}`
                  : typeLabel(item);

  const codeLines =
    item.type === 'code' && terms && activeCodeFile ? activeCodeFile.code.split(/\r?\n/u) : [];

  const matchTargets: string[] = [];
  let totalMatches = 0;
  if (terms) {
    const headerHits = countMatchesInText(headerSubtitle, terms);
    if (headerHits > 0) {
      totalMatches += headerHits;
      matchTargets.push('header');
    }
    if (showTitle) {
      const titleHits = countMatchesInText(title, terms);
      if (titleHits > 0) {
        totalMatches += titleHits;
        matchTargets.push('title');
      }
    }
    if (item.type === 'code') {
      if (item.description) {
        const descHits = countMatchesInText(item.description, terms);
        if (descHits > 0) {
          totalMatches += descHits;
          matchTargets.push('description');
        }
      }
      codeLines.forEach((line, lineIndex) => {
        const lineHits = countMatchesInText(line, terms);
        if (lineHits > 0) {
          totalMatches += lineHits;
          matchTargets.push(`code-line-${lineIndex}`);
        }
      });
    } else if (item.type === 'secret') {
      const secretHits =
        (item.username ? countMatchesInText(item.username, terms) : 0) +
        (item.notes ? countMatchesInText(item.notes, terms) : 0);
      if (secretHits > 0) {
        totalMatches += secretHits;
        matchTargets.push('body');
      }
    } else if (item.type === 'credential') {
      if (credentialDetails) {
        const credHits =
          countMatchesInText(credentialDetails.website, terms) +
          countMatchesInText(credentialDetails.username, terms) +
          countMatchesInText(credentialDetails.notes, terms);
        if (credHits > 0) {
          totalMatches += credHits;
          matchTargets.push('body');
        }
      }
    } else if (item.type === 'markdown') {
      const mdHits = countMatchesInText(item.content, terms);
      if (mdHits > 0) {
        totalMatches += mdHits;
        matchTargets.push('body');
      }
    } else if (item.type === 'image') {
      if (text && text.trim() !== title.trim()) {
        const capHits = countMatchesInText(text, terms);
        if (capHits > 0) {
          totalMatches += capHits;
          matchTargets.push('body');
        }
      }
    } else if (text && text.trim() !== title.trim()) {
      const bodyHits = countMatchesInText(text, terms);
      if (bodyHits > 0) {
        totalMatches += bodyHits;
        matchTargets.push('body');
      }
    }

    if (item.type === 'note' && item.checklist?.length) {
      for (const check of item.checklist) {
        const checkHits = countMatchesInText(check.text, terms);
        if (checkHits > 0) {
          totalMatches += checkHits;
          matchTargets.push(`checklist-${check.id}`);
        }
      }
    }

    if (item.tags.length) {
      const tagHits = item.tags.reduce((sum, tag) => sum + countMatchesInText(`#${tag}`, terms), 0);
      if (tagHits > 0) {
        totalMatches += tagHits;
        matchTargets.push('tags');
      }
    }
  }

  const clampedMatchIndex =
    matchTargets.length > 0 ? Math.min(activeMatchIndex, matchTargets.length - 1) : 0;

  const scrollToTarget = (targetKey: string) => {
    const y = matchAnchors.current[targetKey];
    if (y === undefined) return;
    scrollViewRef.current?.scrollTo({ y: Math.max(0, y - topInset - 28), animated: true });
  };

  const stepMatch = (delta: 1 | -1) => {
    if (!matchTargets.length) return;
    const nextIndex = (clampedMatchIndex + delta + matchTargets.length) % matchTargets.length;
    setActiveMatchIndex(nextIndex);
    scrollToTarget(matchTargets[nextIndex]);
  };

  const toggleReveal = () => {
    if (revealed) {
      setRevealedId(undefined);

      return;
    }
    haptic.tick();
    setRevealedId(id);
  };

  const copy = async () => {
    try {
      if (item.type === 'credential' && !credentialDetails?.password)
        throw new Error('This credential is unavailable on this device.');
      await Clipboard.setStringAsync(
        item.type === 'credential'
          ? credentialDetails!.password
          : url || (item.type === 'code' ? activeCodeFile?.code : itemText(item)) || item.title,
      );
      state.setNotice('Copied');
    } catch (error) {
      state.setError((error as Error).message);
    }
  };
  const renderLinkedText = (value: string, style: ComponentProps<typeof Text>['style']) => (
    <Text allowFontScaling={false} selectable style={style}>
      {linkifyText(value).map((segment, index) =>
        segment.href ? (
          <Text
            key={`${segment.href}-${index}`}
            allowFontScaling={false}
            accessibilityRole="link"
            onPress={() =>
              void openLink(segment.href!).catch((error) => state.setError(error.message))
            }
            style={{ color: colors.ink, textDecorationLine: 'underline' }}
          >
            {renderHighlightedTextNodes(segment.text, terms, dark)}
          </Text>
        ) : (
          renderHighlightedTextNodes(segment.text, terms, dark)
        ),
      )}
    </Text>
  );

  return (
    <BlurTargetView ref={targetRef} style={{ flex: 1, backgroundColor: colors.canvas }}>
      <Stack.Screen
        options={{
          ...headerOptions,
          title: screenTitle,
          headerRight: () => (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={findOpen ? 'Hide find in save' : 'Find in save'}
                onPress={() => setFindOpen((current) => !current)}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <Search
                  size={19}
                  color={findOpen || terms ? colors.accent : colors.ink}
                  strokeWidth={1.6}
                />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Delete find"
                onPress={() => setDeleting(true)}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
              >
                <Trash2 size={19} color={colors.danger} strokeWidth={1.6} />
              </Pressable>
            </View>
          ),
        }}
      />
      <ScrollView
        ref={scrollViewRef}
        style={{ flex: 1 }}
        contentInsetAdjustmentBehavior="never"
        onScroll={handleScroll}
        scrollEventThrottle={16}
        scrollIndicatorInsets={{ top: topInset }}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: space.lg,
          paddingTop: topInset + 8,
          gap: space.lg,
          paddingBottom: (terms || findOpen ? 168 : 112) + insets.bottom,
          maxWidth: 720,
          width: '100%',
          alignSelf: 'center',
        }}
      >
        <View
          onLayout={({ nativeEvent }) => {
            matchAnchors.current.header = nativeEvent.layout.y;
          }}
          style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
            {item.type === 'x_post' && !!item.authorAvatar && (
              <Image
                source={{ uri: item.authorAvatar }}
                objectFit="cover"
                style={{ width: 38, height: 38, borderRadius: 19 }}
              />
            )}
            <View style={{ gap: 4, flex: 1 }}>
              <Text
                allowFontScaling={false}
                numberOfLines={1}
                style={
                  item.type === 'code'
                    ? {
                        color: colors.ink,
                        fontSize: 14,
                        fontFamily: fonts.mono,
                        fontWeight: '500',
                      }
                    : { color: colors.ink, fontSize: 14, fontWeight: '500' }
                }
              >
                {renderHighlightedTextNodes(headerSubtitle, terms, dark)}
              </Text>
              <Text allowFontScaling={false} style={{ ...type.caption, color: colors.muted }}>
                Saved{' '}
                {new Date(item.createdAt).toLocaleDateString(undefined, {
                  month: 'long',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row' }}>
            <IconButton
              label={item.isPinned ? 'Unpin' : 'Pin'}
              icon={Pin}
              active={item.isPinned}
              onPress={() =>
                void state.pin(item.id).catch((error) => state.setError(error.message))
              }
            />
          </View>
        </View>
        {!!image && images.length > 1 ? (
          <ImageCarousel
            key={id}
            photos={images}
            width={galleryWidth}
            sharedTransitionTag={`photo:${item.id}`}
          />
        ) : !!image ? (
          <AdaptiveImage
            key={image}
            sharedTransitionTag={`photo:${item.id}`}
            width={galleryWidth}
            animateLayout={false}
            uri={image}
            ratio={images[0]?.ratio || item.mediaAspectRatio}
            priority="high"
            style={{
              borderRadius: radius.card,
              backgroundColor: 'transparent',
              overflow: 'hidden',
            }}
          />
        ) : null}
        {(showTitle ||
          (text && text.trim() !== title.trim()) ||
          item.type === 'secret' ||
          item.tags.length > 0) && (
          <View
            onLayout={({ nativeEvent }) => {
              contentGroupY.current = nativeEvent.layout.y;
            }}
            style={{
              gap: 16,
            }}
          >
            {showTitle && (
              <Text
                allowFontScaling={false}
                selectable
                onLayout={({ nativeEvent }) => {
                  matchAnchors.current.title = contentGroupY.current + nativeEvent.layout.y;
                }}
                style={{
                  color: colors.ink,
                  fontSize: item.type === 'note' ? 32 : 26,
                  fontFamily: item.type === 'note' ? fonts.editorial : undefined,
                  fontWeight: item.type === 'note' ? '400' : '500',
                  letterSpacing: -0.8,
                  lineHeight: item.type === 'note' ? 40 : 34,
                }}
              >
                {renderedTitle}
              </Text>
            )}
            {item.type === 'image' ? (
              text ? (
                <View
                  onLayout={({ nativeEvent }) => {
                    matchAnchors.current.body = contentGroupY.current + nativeEvent.layout.y;
                  }}
                  style={{ gap: 7, paddingTop: 2 }}
                >
                  <Text
                    allowFontScaling={false}
                    style={{ ...type.caption, color: colors.muted, letterSpacing: 0.8 }}
                  >
                    CAPTION
                  </Text>
                  {renderLinkedText(text, {
                    color: colors.ink,
                    fontSize: 17,
                    lineHeight: 26,
                  })}
                </View>
              ) : null
            ) : item.type === 'credential' ? (
              <View style={{ gap: 20 }}>
                <Text allowFontScaling={false} style={{ ...type.caption, color: colors.muted }}>
                  STORED ONLY ON THIS DEVICE · NEVER SYNCED OR SENT TO AI
                </Text>
                {credentialDetails ? (
                  <>
                    <View style={{ gap: 6 }}>
                      <Text
                        allowFontScaling={false}
                        style={{ ...type.caption, color: colors.muted }}
                      >
                        WEBSITE
                      </Text>
                      <Text
                        allowFontScaling={false}
                        accessibilityRole="link"
                        onPress={() =>
                          void openLink(credentialDetails.website).catch((error) =>
                            state.setError(error.message),
                          )
                        }
                        style={{ color: colors.ink, textDecorationLine: 'underline' }}
                      >
                        {renderHighlightedTextNodes(credentialDetails.website, terms, dark)}
                      </Text>
                    </View>
                    {!!credentialDetails.username && (
                      <View style={{ gap: 6 }}>
                        <Text
                          allowFontScaling={false}
                          style={{ ...type.caption, color: colors.muted }}
                        >
                          USERNAME
                        </Text>
                        <Text allowFontScaling={false} selectable style={{ color: colors.ink }}>
                          {renderHighlightedTextNodes(credentialDetails.username, terms, dark)}
                        </Text>
                      </View>
                    )}
                    <View style={{ gap: 6 }}>
                      <Text
                        allowFontScaling={false}
                        style={{ ...type.caption, color: colors.muted }}
                      >
                        PASSWORD
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <Text
                          allowFontScaling={false}
                          selectable={revealed}
                          accessibilityLabel={
                            revealed ? credentialDetails.password : 'Hidden password'
                          }
                          style={{
                            flex: 1,
                            color: colors.ink,
                            fontFamily: fonts.mono,
                            fontSize: 17,
                            letterSpacing: revealed ? 0 : 2.5,
                          }}
                        >
                          {revealed ? credentialDetails.password : '••••••••••••'}
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={revealed ? 'Hide password' : 'Reveal password'}
                          accessibilityState={{ expanded: revealed }}
                          onPress={toggleReveal}
                          style={{
                            minHeight: 44,
                            minWidth: 44,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {revealed ? (
                            <EyeOff size={16} color={colors.ink} />
                          ) : (
                            <Eye size={16} color={colors.ink} />
                          )}
                        </Pressable>
                      </View>
                    </View>
                    {!!credentialDetails.notes && (
                      <View
                        onLayout={({ nativeEvent }) => {
                          matchAnchors.current.body = contentGroupY.current + nativeEvent.layout.y;
                        }}
                        style={{ gap: 6 }}
                      >
                        <Text
                          allowFontScaling={false}
                          style={{ ...type.caption, color: colors.muted }}
                        >
                          NOTE
                        </Text>
                        <Text allowFontScaling={false} selectable style={{ color: colors.ink }}>
                          {renderHighlightedTextNodes(credentialDetails.notes, terms, dark)}
                        </Text>
                      </View>
                    )}
                  </>
                ) : (
                  <Text allowFontScaling={false} style={{ color: colors.muted }}>
                    Loading this device’s credential…
                  </Text>
                )}
              </View>
            ) : item.type === 'secret' ? (
              <View
                style={{
                  padding: 20,
                  borderRadius: radius.group,
                  backgroundColor: colors.paper,
                  gap: 16,
                }}
              >
                <Text
                  allowFontScaling={false}
                  style={{ ...type.caption, color: colors.muted, letterSpacing: 1.1 }}
                >
                  SECRET VALUE
                </Text>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    padding: 8,
                    paddingLeft: 14,
                    borderRadius: 16,
                    backgroundColor: colors.canvas,
                  }}
                >
                  <Text
                    allowFontScaling={false}
                    selectable={revealed}
                    accessibilityLabel={revealed ? item.secretValue : 'Hidden secret'}
                    style={{
                      flex: 1,
                      color: colors.ink,
                      fontFamily: fonts.mono,
                      fontSize: 17,
                      lineHeight: 25,
                      letterSpacing: revealed ? 0 : 2.5,
                    }}
                  >
                    {revealed ? item.secretValue : '••••••••••••'}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={revealed ? 'Hide secret' : 'Reveal secret'}
                    accessibilityState={{ expanded: revealed }}
                    onPress={toggleReveal}
                    style={{
                      minHeight: 44,
                      minWidth: 44,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {revealed ? (
                      <EyeOff size={16} color={colors.ink} strokeWidth={1.7} />
                    ) : (
                      <Eye size={16} color={colors.ink} strokeWidth={1.7} />
                    )}
                  </Pressable>
                </View>
                {!!item.username && (
                  <View style={{ gap: 5 }}>
                    <Text
                      allowFontScaling={false}
                      style={{ ...type.caption, color: colors.muted, letterSpacing: 0.8 }}
                    >
                      USERNAME
                    </Text>
                    <Text allowFontScaling={false} selectable style={{ color: colors.ink }}>
                      {renderHighlightedTextNodes(item.username, terms, dark)}
                    </Text>
                  </View>
                )}
                {!!item.notes && (
                  <View
                    onLayout={({ nativeEvent }) => {
                      matchAnchors.current.body = contentGroupY.current + nativeEvent.layout.y;
                    }}
                    style={{ gap: 5 }}
                  >
                    <Text
                      allowFontScaling={false}
                      style={{ ...type.caption, color: colors.muted, letterSpacing: 0.8 }}
                    >
                      NOTES
                    </Text>
                    <Text
                      allowFontScaling={false}
                      selectable
                      style={{ color: colors.ink, lineHeight: 22 }}
                    >
                      {renderHighlightedTextNodes(item.notes, terms, dark)}
                    </Text>
                  </View>
                )}
              </View>
            ) : item.type === 'code' ? (
              <View
                onLayout={({ nativeEvent }) => {
                  codeSectionY.current = contentGroupY.current + nativeEvent.layout.y;
                }}
                style={{ gap: 12 }}
              >
                {!!item.description && (
                  <Text
                    allowFontScaling={false}
                    selectable
                    onLayout={({ nativeEvent }) => {
                      matchAnchors.current.description =
                        codeSectionY.current + nativeEvent.layout.y;
                    }}
                    style={{ color: colors.muted, fontSize: 15, lineHeight: 23 }}
                  >
                    {renderHighlightedTextNodes(item.description, terms, dark)}
                  </Text>
                )}
                {codeFiles.length > 1 && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{
                      gap: 4,
                      borderBottomWidth: 0.5,
                      borderBottomColor: colors.line,
                    }}
                  >
                    {codeFiles.map((file) => (
                      <Pressable
                        key={file.path}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: file.path === activeCodeFile.path }}
                        onPress={() => setActiveCodePath(file.path)}
                        style={{
                          minHeight: 42,
                          justifyContent: 'center',
                          paddingHorizontal: 10,
                          borderBottomWidth: file.path === activeCodeFile.path ? 2 : 0,
                          borderBottomColor: colors.accent,
                        }}
                      >
                        <Text
                          allowFontScaling={false}
                          numberOfLines={1}
                          style={{
                            color: file.path === activeCodeFile.path ? colors.ink : colors.muted,
                            fontFamily: fonts.mono,
                            fontSize: 11,
                          }}
                        >
                          {renderHighlightedTextNodes(file.path, terms, dark)}
                        </Text>
                      </Pressable>
                    ))}
                  </ScrollView>
                )}
                {terms ? (
                  <View
                    onLayout={({ nativeEvent }) => {
                      codeLinesY.current = codeSectionY.current + nativeEvent.layout.y;
                    }}
                    style={{
                      backgroundColor: colors.paper,
                      borderWidth: 0.75,
                      borderColor: colors.line,
                      borderRadius: radius.sm,
                      paddingVertical: 12,
                    }}
                  >
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <View style={{ minWidth: galleryWidth - 2, paddingHorizontal: 12, gap: 2 }}>
                        {codeLines.map((line, lineIndex) => {
                          const lineMatches = countMatchesInText(line, terms) > 0;
                          const isCurrentTarget =
                            matchTargets[clampedMatchIndex] === `code-line-${lineIndex}`;

                          return (
                            <View
                              key={lineIndex}
                              onLayout={({ nativeEvent }) => {
                                if (lineMatches) {
                                  matchAnchors.current[`code-line-${lineIndex}`] =
                                    codeLinesY.current + nativeEvent.layout.y;
                                }
                              }}
                              style={{
                                flexDirection: 'row',
                                alignItems: 'flex-start',
                                gap: 10,
                                paddingHorizontal: 4,
                                paddingVertical: 1,
                                borderRadius: 4,
                                backgroundColor: isCurrentTarget
                                  ? dark
                                    ? '#2e2612'
                                    : '#fdf4cf'
                                  : 'transparent',
                              }}
                            >
                              <Text
                                allowFontScaling={false}
                                style={{
                                  width: 28,
                                  textAlign: 'right',
                                  color: lineMatches ? colors.accent : colors.muted,
                                  fontFamily: fonts.mono,
                                  fontSize: 11,
                                  lineHeight: 20,
                                  fontVariant: ['tabular-nums'],
                                }}
                              >
                                {lineIndex + 1}
                              </Text>
                              <Text
                                allowFontScaling={false}
                                selectable
                                style={{
                                  color: colors.ink,
                                  fontFamily: fonts.mono,
                                  fontSize: 13,
                                  lineHeight: 20,
                                }}
                              >
                                {line ? renderHighlightedTextNodes(line, terms, dark) : ' '}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    </ScrollView>
                  </View>
                ) : (
                  <MarkdownContent
                    text={codePreviewMarkdown(activeCodeFile.language, activeCodeFile.code)}
                  />
                )}
              </View>
            ) : item.type === 'markdown' ? (
              <View
                onLayout={({ nativeEvent }) => {
                  matchAnchors.current.body = contentGroupY.current + nativeEvent.layout.y;
                }}
              >
                <MarkdownContent text={item.content} highlightTerms={terms} />
              </View>
            ) : (
              !!text &&
              text.trim() !== title.trim() && (
                <View
                  onLayout={({ nativeEvent }) => {
                    matchAnchors.current.body = contentGroupY.current + nativeEvent.layout.y;
                  }}
                >
                  {renderLinkedText(text, {
                    color: colors.ink,
                    fontSize: 17,
                    lineHeight: 29,
                  })}
                </View>
              )
            )}
            {item.type === 'reddit_post' && !text.trim() && !image && (
              <Text
                allowFontScaling={false}
                style={{ color: colors.muted, fontSize: 14, lineHeight: 22 }}
              >
                Post details are unavailable in the preview. Open Reddit to view the full post.
              </Text>
            )}
            {item.type === 'note' &&
              item.checklist?.map((check) => (
                <Pressable
                  key={check.id}
                  onLayout={({ nativeEvent }) => {
                    matchAnchors.current[`checklist-${check.id}`] =
                      contentGroupY.current + nativeEvent.layout.y;
                  }}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: check.completed }}
                  onPress={() => {
                    haptic.tick();
                    void state
                      .save({
                        ...item,
                        checklist: item.checklist!.map((value) =>
                          value.id === check.id ? { ...value, completed: !value.completed } : value,
                        ),
                      })
                      .catch((error) => state.setError(error.message));
                  }}
                  style={{
                    flexDirection: 'row',
                    gap: 12,
                    paddingVertical: 10,
                    minHeight: 48,
                    alignItems: 'center',
                  }}
                >
                  {check.completed ? (
                    <Check size={20} color={colors.accent} />
                  ) : (
                    <Circle size={20} color={colors.muted} />
                  )}
                  <Text
                    allowFontScaling={false}
                    style={{
                      flex: 1,
                      color: colors.ink,
                      fontSize: 16,
                      textDecorationLine: check.completed ? 'line-through' : 'none',
                    }}
                  >
                    {renderHighlightedTextNodes(check.text, terms, dark)}
                  </Text>
                </Pressable>
              ))}
            {!!item.tags.length && (
              <View
                onLayout={({ nativeEvent }) => {
                  matchAnchors.current.tags = contentGroupY.current + nativeEvent.layout.y;
                }}
                style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}
              >
                {item.tags.map((tag) => {
                  const tagHighlighted = !!terms && countMatchesInText(`#${tag}`, terms) > 0;

                  return (
                    <View
                      key={tag}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 7,
                        borderRadius: radius.pill,
                        backgroundColor: colors.soft,
                        borderWidth: tagHighlighted ? 1 : 0,
                        borderColor: tagHighlighted ? colors.accent : 'transparent',
                      }}
                    >
                      <Text allowFontScaling={false} style={{ color: colors.muted, ...type.small }}>
                        {renderHighlightedTextNodes(
                          `#${tag}`,
                          terms,
                          dark,
                          getHighlightStyle(dark),
                        )}
                      </Text>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        )}
        {state.showAds && item.type !== 'secret' && item.type !== 'credential' && (
          <CollectionAd colors={colors} compact flush />
        )}
      </ScrollView>
      {(!!terms || findOpen) && (
        <KeyboardStickyView
          pointerEvents="box-none"
          offset={{
            closed: actionsHidden ? -14 : -84,
            opened: insets.bottom - 12,
          }}
          style={{
            position: 'absolute',
            left: space.lg,
            right: space.lg,
            bottom: insets.bottom,
            alignItems: 'center',
          }}
        >
          <View
            style={{
              width: '100%',
              maxWidth: 520,
              minHeight: 50,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingLeft: 16,
              paddingRight: 8,
              paddingVertical: 6,
              borderRadius: radius.pill,
              backgroundColor: colors.paper,
              borderWidth: 0.75,
              borderColor: colors.line,
              boxShadow: colors.editorShadow,
            }}
          >
            <Search size={16} color={colors.accent} strokeWidth={1.7} />
            {findOpen ? (
              <TextInput
                allowFontScaling={false}
                autoFocus
                value={searchQuery}
                onChangeText={(value) => {
                  setSearchQuery(value);
                  setActiveMatchIndex(0);
                }}
                onSubmitEditing={() => {
                  if (matchTargets.length > 0) stepMatch(1);
                }}
                placeholder="Find in this save…"
                placeholderTextColor={colors.searchPlaceholder}
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="search"
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 36,
                  color: colors.ink,
                  fontSize: 15,
                  paddingVertical: 0,
                  textAlignVertical: 'center',
                  includeFontPadding: false,
                }}
              />
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Edit find query"
                onPress={() => setFindOpen(true)}
                style={{ flex: 1, minWidth: 0, height: 36, justifyContent: 'center' }}
              >
                <Text
                  allowFontScaling={false}
                  numberOfLines={1}
                  style={{ color: colors.ink, fontSize: 15, fontWeight: '500' }}
                >
                  {searchQuery.trim()}
                </Text>
              </Pressable>
            )}
            {!!terms && (
              <View
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: radius.pill,
                  backgroundColor: colors.soft,
                }}
              >
                <Text
                  allowFontScaling={false}
                  style={{
                    ...type.caption,
                    color: totalMatches > 0 ? colors.ink : colors.muted,
                    fontVariant: ['tabular-nums'],
                    includeFontPadding: false,
                  }}
                >
                  {totalMatches > 0
                    ? `${clampedMatchIndex + 1}/${matchTargets.length} (${totalMatches})`
                    : '0 matches'}
                </Text>
              </View>
            )}
            {matchTargets.length > 1 && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Previous match"
                  onPress={() => stepMatch(-1)}
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <ChevronUp size={17} color={colors.ink} strokeWidth={1.8} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Next match"
                  onPress={() => stepMatch(1)}
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <ChevronDown size={17} color={colors.ink} strokeWidth={1.8} />
                </Pressable>
              </View>
            )}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear match highlights"
              onPress={() => {
                setSearchQuery('');
                setFindOpen(false);
                setActiveMatchIndex(0);
              }}
              style={{
                width: 34,
                height: 34,
                borderRadius: 17,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <X size={16} color={colors.muted} strokeWidth={1.8} />
            </Pressable>
          </View>
        </KeyboardStickyView>
      )}
      <Animated.View
        pointerEvents={actionsHidden ? 'none' : 'auto'}
        style={[
          {
            position: 'absolute',
            bottom: 0,
            left: 0,
            right: 0,
            backgroundColor: colors.paper,
            borderTopWidth: 0.5,
            borderTopColor: colors.line,
            paddingHorizontal: 12,
            paddingTop: 10,
            paddingBottom: insets.bottom + 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          },
          actionBarStyle,
        ]}
      >
        <IconButton
          label={
            item.type === 'credential'
              ? 'Copy password'
              : item.type === 'secret'
                ? 'Copy secret'
                : 'Copy'
          }
          icon={Copy}
          onPress={() => void copy()}
        />
        {!!image && (
          <IconButton
            label="Download image"
            icon={Download}
            disabled={downloading}
            onPress={() => {
              setDownloading(true);
              void downloadImage(image)
                .then((saved) => {
                  if (saved) state.setNotice('Image saved to folder');
                })
                .catch((error) => state.setError(error.message))
                .finally(() => setDownloading(false));
            }}
          />
        )}
        {item.type !== 'secret' && item.type !== 'credential' && (
          <IconButton
            label="Share"
            icon={Share2}
            onPress={() => {
              void Share.share({ message: url || itemText(item) || item.title }).catch((error) =>
                state.setError(error.message),
              );
            }}
          />
        )}
        <View style={{ flex: 1 }}>
          <Action
            title={
              url
                ? platform
                  ? `Open in ${platform}`
                  : 'Open link'
                : item.type === 'credential'
                  ? 'Edit credential'
                  : item.type === 'secret'
                    ? 'Edit secret'
                    : 'Edit find'
            }
            secondary
            icon={url ? ExternalLink : Edit3}
            onPress={() => {
              if (!url) {
                router.push({ pathname: '/capture', params: { id } });

                return;
              }
              void openLink(url).catch((error) => state.setError(error.message));
            }}
          />
        </View>
      </Animated.View>
      <DeleteSheet
        open={deleting}
        title="Let this find go?"
        description={
          state.enabled
            ? 'This also deletes it from your synced collection. This cannot be undone.'
            : 'This save will be deleted from this device. This cannot be undone.'
        }
        onDismiss={() => setDeleting(false)}
        onConfirm={async () => {
          deletedRef.current = true;
          await state.remove(item.id);
          router.back();
        }}
      />
    </BlurTargetView>
  );
}
