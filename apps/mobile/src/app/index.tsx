import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  BackHandler,
  TextInput,
  type TextInputInstance,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewProps,
} from 'react-native';
import { FlashList, type FlashListRef, type ListRenderItem } from '@shopify/flash-list';
import Animated, {
  Easing,
  Extrapolation,
  interpolate,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { AnimatedFastImage, photoTransition } from '../components/adaptive-image';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { BlurTargetView } from 'expo-blur';
import { useScrollHeader } from '../components/use-scroll-header';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  CheckSquare,
  Trash2,
  X,
  Undo2,
  ArrowDownUp,
  Grid2X2,
  Rows3,
  Expand,
  Clipboard,
  Folder,
  Plus,
  UserRound,
  Crown,
} from 'lucide-react-native';
import * as ClipboardAPI from 'expo-clipboard';
import { useCollection } from '../state/collection';
import { Action, CollectionSearch, IconButton } from '../components/ui';
import { FilterChips } from '../components/filter-chips';
import { BrandMark } from '../components/brand-mark';
import { compactProWidth, PlusCard } from '../components/plus-card';
import { CardContextMenu } from '../components/card-context-menu';
import { SaveCard, type CardAnchor } from '../components/save-card';
import { CollectionCell, CollectionMotion } from '../components/collection-motion';
import {
  buildFolderPathMap,
  evaluateItemSearch,
  parseSearchQuery,
  type SearchMatchResult,
} from '../utils/search';
import { markdownTitleFromContent } from '../shared/utils/itemTitle';
import { draftItem } from '../utils/draft';
import { autoDetectClipboardContent } from '../shared/utils/clipboard';
import { captureScroll } from '../utils/capture-scroll';
import { captureFrame } from '../utils/capture-frame';
import { haptic } from '../utils/haptics';
import { useQuickAi } from '../components/use-quick-ai';
import { DeleteSheet } from '../components/delete-sheet';
import { toggleSelection, toggleVisibleSelection } from '../utils/selection';
import { QuickCaptureToolbar } from '../components/quick-capture-toolbar';
import { AiEditorLight } from '../components/ai-editor-light';
import { MarkdownContent } from '../components/markdown-content';
import { AiResponseStatus } from '../components/ai-response-status';
import { SaveProgress } from '../components/save-progress';
import { WelcomeScene } from '../components/welcome-scene';
import { CollectionAd } from '../components/collection-ad';
import { noteAdTransition } from '../services/ads';
import { injectFeedAd, type FeedEntry } from '../utils/ad-eligibility';
import type { SavedItem } from '../shared/types';
import { fonts, space, type } from '../theme';

const styles = StyleSheet.create({
  viewControlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 44,
  },
  sortButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
  },
  sortLabel: {
    ...type.small,
    includeFontPadding: false,
  },
  viewButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: -6,
  },
});

export default function Home() {
  const router = useRouter();
  const state = useCollection();
  const reducedMotion = useReducedMotion();
  const brandScrollProgress = useSharedValue(0);
  const updateBrandScroll = useCallback(
    (scrolled: boolean) => {
      brandScrollProgress.set(
        withTiming(scrolled ? 1 : 0, {
          duration: reducedMotion ? 0 : 260,
          easing: Easing.bezier(0.22, 1, 0.36, 1),
        }),
      );
    },
    [brandScrollProgress, reducedMotion],
  );
  const { targetRef, topInset, onScroll } = useScrollHeader(undefined, {
    customBlur: false,
    onScrolledChange: updateBrandScroll,
  });
  const { colors, data } = state;
  const { folder, q, focus } = useLocalSearchParams<{
    folder?: string;
    q?: string;
    focus?: string;
  }>();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboard = useReanimatedKeyboardAnimation();

  const [query, setQuery] = useState(typeof q === 'string' ? q : '');
  const [prevParamQ, setPrevParamQ] = useState(q);
  if (q !== prevParamQ) {
    setPrevParamQ(q);
    if (typeof q === 'string' && q.trim()) setQuery(q);
  }
  const [filter, setFilter] = useState('all');
  const [layout, setLayout] = useState('grid');
  const [sort, setSort] = useState<'newest' | 'oldest' | 'title'>('newest');
  const [viewHeight, setViewHeight] = useState(0);
  const [quickText, setQuickText] = useState('');
  const [captureOpen, setCaptureOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [controlsHeight, setControlsHeight] = useState(0);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deleteIds, setDeleteIds] = useState<readonly string[] | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [context, setContext] = useState<CardAnchor | null>(null);
  const [contextReady, setContextReady] = useState(false);
  const [adSeed] = useState(() => Math.random());

  const searchRef = useRef<TextInputInstance>(null);
  const quickRef = useRef<TextInputInstance>(null);
  const responseRef = useRef<ScrollViewInstance>(null);
  const followResponse = useRef(true);
  const listRef = useRef<FlashListRef<FeedEntry<SavedItem>>>(null);
  const requestedLayout = useRef(layout);
  const scrollState = useRef({ offset: 0, travel: 0, hidden: false });

  const liftedId = useSharedValue<string | null>(null);
  const motionEnabled = useSharedValue(false);
  const expanded = useSharedValue(false);
  const captureHidden = useSharedValue(false);
  const capturePinned = useSharedValue(false);
  const captureVisibility = useDerivedValue(() =>
    withTiming(captureHidden.get() && !capturePinned.get() ? 0 : 1, {
      duration: reducedMotion ? 0 : 150,
    }),
  );

  const ai = useQuickAi(captureOpen, quickText, setQuickText);
  const hasText = Boolean(quickText.trim());
  const quickCode = useMemo(
    () => hasText && autoDetectClipboardContent(quickText).type === 'code',
    [hasText, quickText],
  );
  const rendered =
    captureOpen &&
    !!ai.generated &&
    editingId !== ai.generated.id &&
    (!ai.enabled || ai.phase === 'streaming');
  const captureHeight = 58 + insets.bottom;

  useEffect(() => {
    followResponse.current = true;
  }, [ai.generated?.id]);

  const dismissCapture = useCallback(() => {
    quickRef.current?.blur();
    Keyboard.dismiss();
    setCaptureOpen(false);
  }, []);
  const focusQuickCapture = useCallback(() => {
    if (expanded.get()) quickRef.current?.focus();
  }, [expanded]);
  const aiWorking = ai.phase !== 'idle';
  const generationPhase = ai.phase === 'thinking' || ai.phase === 'streaming' ? ai.phase : 'idle';
  const generating = generationPhase !== 'idle';
  const startSelection = useCallback(
    (ids: string[] = []) => {
      dismissCapture();
      setSelectedIds(ids);
      setSelecting(true);
    },
    [dismissCapture],
  );
  const selectionMorph = useSharedValue(0);
  useEffect(() => {
    selectionMorph.set(
      withTiming(selecting ? 1 : 0, {
        duration: reducedMotion ? 0 : 240,
        easing: Easing.bezier(0.23, 1, 0.32, 1),
      }),
    );
  }, [reducedMotion, selecting, selectionMorph]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const toggleCard = useCallback(
    (id: string) => {
      if (!selecting) return;
      haptic.tick();
      setSelectedIds((current) => toggleSelection(current, id));
    },
    [selecting],
  );

  useEffect(() => {
    if (!selecting || deleteIds) return;

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelecting(false);

      return true;
    });

    return () => subscription.remove();
  }, [selecting, deleteIds]);

  const showContext = useCallback((anchor: CardAnchor) => {
    haptic.longPress();
    setContextReady(false);
    setContext(anchor);
  }, []);
  const previewReady = useCallback(() => {
    if (!context) return;
    liftedId.set(context.id);
    setContextReady(true);
  }, [context, liftedId]);
  const hiddenId = contextReady ? context?.id : undefined;
  const listExtraData = useMemo(
    () => ({ layout, hiddenId, selectedIds, selecting, query }),
    [layout, hiddenId, selectedIds, selecting, query],
  );
  // What's new in search sheet intentionally disabled.
  useEffect(() => {
    if (focus !== '1') return;
    const timer = setTimeout(() => searchRef.current?.focus(), 220);

    return () => clearTimeout(timer);
  }, [focus]);
  const contextItem = context ? data.items.find((item) => item.id === context.id) : undefined;
  const openCapture = (kind = filter) => {
    Keyboard.dismiss();
    router.push({
      pathname: '/capture',
      params: { ...(folder ? { folder } : {}), kind },
    });
  };
  const prepareTransition = () => {
    if (!reducedMotion) listRef.current?.prepareForLayoutAnimationRender();
    motionEnabled.set(!reducedMotion);
  };
  useEffect(() => {
    expanded.set(captureOpen);
    if (!captureOpen) return;

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      dismissCapture();

      return true;
    });

    return () => subscription.remove();
  }, [captureOpen, dismissCapture, expanded]);

  useEffect(() => {
    capturePinned.set(saving || captureOpen);
  }, [capturePinned, saving, captureOpen]);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      onScroll(event);

      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      const next = captureScroll(
        scrollState.current,
        contentOffset.y,
        contentSize.height - layoutMeasurement.height,
      );

      if (next.hidden !== scrollState.current.hidden) captureHidden.set(next.hidden);
      scrollState.current = next;
    },
    [captureHidden, onScroll],
  );

  const fullPanelHeight = Math.max(captureHeight, (viewHeight || height) - topInset);

  const expandProgress = useDerivedValue(() =>
    withTiming(expanded.get() ? 1 : 0, {
      duration: reducedMotion ? 0 : 240,
      easing: Easing.bezier(0.23, 1, 0.32, 1),
    }),
  );
  useAnimatedReaction(
    () => expanded.get() && expandProgress.get() >= 0.7,
    (readyToFocus, wasReady) => {
      if (readyToFocus && !wasReady) scheduleOnRN(focusQuickCapture);
    },
  );

  const homeHeaderStyle = useAnimatedStyle(() => {
    const p = expandProgress.get();

    return {
      opacity: interpolate(p, [0, 0.45], [1, 0], Extrapolation.CLAMP),
      transform: [{ translateY: reducedMotion ? 0 : -5 * Math.min(p / 0.45, 1) }],
    };
  });

  const brandNameStyle = useAnimatedStyle(() => {
    const scroll = brandScrollProgress.get();
    const expand = expandProgress.get();

    return {
      opacity: (1 - scroll) * interpolate(expand, [0, 0.45], [1, 0], Extrapolation.CLAMP),
      transform: [
        { translateX: interpolate(scroll, [0, 1], [0, -34]) },
        { translateY: reducedMotion ? 0 : -5 * Math.min(expand / 0.45, 1) },
      ],
    };
  });

  const captureHeaderStyle = useAnimatedStyle(() => {
    const opacity = interpolate(expandProgress.get(), [0.4, 1], [0, 1], Extrapolation.CLAMP);

    return {
      opacity,
      transform: [{ translateY: reducedMotion ? 0 : 5 * (1 - opacity) }],
    };
  });

  const scrollOffset = useDerivedValue(() =>
    withTiming(
      captureHidden.get() && !capturePinned.get() && !reducedMotion
        ? captureHeight + insets.bottom + 30
        : 0,
      { duration: reducedMotion ? 0 : 180, easing: Easing.bezier(0.23, 1, 0.32, 1) },
    ),
  );

  const frame = useDerivedValue(() =>
    captureFrame(
      captureHeight,
      fullPanelHeight,
      keyboard.height.get(),
      insets.bottom,
      keyboard.progress.get(),
      expandProgress.get(),
      0,
    ),
  );
  // Scrolling moves the panel without recalculating its clip or editor layout.
  const captureTranslation = useDerivedValue(() => keyboard.height.get() + scrollOffset.get());
  const captureWindowStyle = useAnimatedStyle(() => ({
    height: frame.get().windowHeight,
  }));
  const captureStyle = useAnimatedStyle(() => ({
    opacity: captureVisibility.get(),
    transform: [{ translateY: captureTranslation.get() }],
  }));
  const captureRevealStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: frame.get().revealOffset }],
  }));
  const captureBackdropStyle = useAnimatedStyle(() => ({ opacity: expandProgress.get() }));
  // Counter the clip's translation so the editor remains anchored while it is revealed.
  const captureEditorStyle = useAnimatedStyle(() => ({
    height: frame.get().editorHeight,
    paddingBottom: frame.get().paddingBottom,
    opacity: interpolate(expandProgress.get(), [0.18, 0.7], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: -frame.get().revealOffset }],
  }));
  const captureBarStyle = useAnimatedStyle(() => {
    const selection = selectionMorph.get();
    const bottomPad = frame.get().paddingBottom;

    return {
      height: 58 + bottomPad,
      paddingBottom: bottomPad,
      opacity:
        interpolate(expandProgress.get(), [0, 0.28], [1, 0], Extrapolation.CLAMP) *
        interpolate(selection, [0, 0.6], [1, 0], Extrapolation.CLAMP),
      transform: [{ translateY: reducedMotion ? 0 : 20 * selection }],
    };
  });

  const selectionHeight = 56;
  const selectionBottom = insets.bottom + 12;
  const shapeHeight = captureHeight + 4;
  const floatingShapeY = shapeHeight / 2 - 4 - selectionBottom - selectionHeight / 2;
  const selectionOffset = useDerivedValue(() => {
    const keyboardOffset = keyboard.height.get() + insets.bottom * keyboard.progress.get();

    return interpolate(
      selectionMorph.get(),
      [0, 1],
      [captureTranslation.get() - floatingShapeY, keyboardOffset],
    );
  });

  const selectionShapeStyle = useAnimatedStyle(() => {
    const progress = selectionMorph.get();
    const targetWidth = Math.min(520, width - 32);
    const activeBarHeight = 58 + frame.get().paddingBottom + 4;
    const barScaleOffset = interpolate(progress, [0, 1], [(shapeHeight - activeBarHeight) / 2, 0]);

    return {
      opacity: interpolate(progress, [0, 1], [captureVisibility.get(), 1]),
      borderRadius: interpolate(progress, [0, 1], [0, 32]),
      borderTopWidth: interpolate(progress, [0, 1], [0.5, 0]),
      transform: [
        { translateY: floatingShapeY + selectionOffset.get() + barScaleOffset },
        { scaleX: interpolate(progress, [0, 1], [(width + 4) / width, targetWidth / width]) },
        {
          scaleY: interpolate(
            progress,
            [0, 1],
            [activeBarHeight / shapeHeight, selectionHeight / shapeHeight],
          ),
        },
      ],
    };
  });

  const selectionBarStyle = useAnimatedStyle(() => ({
    opacity: interpolate(selectionMorph.get(), [0.25, 0.7], [0, 1], Extrapolation.CLAMP),
    transform: [{ translateY: selectionOffset.get() }],
  }));
  const captureProps = useAnimatedProps<ViewProps>(() => {
    const hidden = selecting || (captureHidden.get() && !capturePinned.get());

    return {
      pointerEvents: hidden ? 'none' : 'box-none',
      accessibilityElementsHidden: hidden,
      importantForAccessibility: hidden ? 'no-hide-descendants' : 'auto',
    };
  });

  const captureInset = selecting ? insets.bottom + 88 : captureHeight + 20;

  const columns = layout === 'grid' ? (width >= 800 ? 3 : width >= 350 ? 2 : 1) : 1;
  const cardColumnWidth =
    (Math.min(width, layout === 'focus' ? 680 : 1200) - space.md * 2) / columns;
  const listCards = layout === 'list';
  const folderPathMap = useMemo(() => buildFolderPathMap(data.folders), [data.folders]);
  const parsedQuery = useMemo(() => parseSearchQuery(query), [query]);
  const hasSearch =
    parsedQuery.tokens.length > 0 ||
    parsedQuery.tagTokens.length > 0 ||
    parsedQuery.typeTokens.length > 0;

  const { items, matchMap } = useMemo(() => {
    const results: SavedItem[] = [];
    const matches = new Map<string, SearchMatchResult>();

    for (const item of data.items) {
      if (folder && item.folderId !== folder) continue;
      if (filter === 'pinned' && !item.isPinned) continue;
      if (
        !['all', 'pinned'].includes(filter) &&
        item.type !== filter &&
        !(filter === 'link' && item.type.endsWith('_post'))
      )
        continue;

      if (!hasSearch) {
        results.push(item);
        continue;
      }

      const evaluation = evaluateItemSearch(item, parsedQuery, folderPathMap);
      if (evaluation.matched) {
        results.push(item);
        matches.set(item.id, evaluation);
      }
    }

    results.sort((a, b) => {
      const pinDiff = Number(b.isPinned) - Number(a.isPinned);
      if (pinDiff) return pinDiff;

      if (hasSearch) {
        const scoreDiff = (matches.get(b.id)?.score ?? 0) - (matches.get(a.id)?.score ?? 0);
        if (scoreDiff) return scoreDiff;
      }

      return sort === 'title'
        ? a.title.localeCompare(b.title)
        : sort === 'oldest'
          ? a.createdAt - b.createdAt
          : b.createdAt - a.createdAt;
    });

    return { items: results, matchMap: matches };
  }, [data.items, folder, filter, hasSearch, parsedQuery, folderPathMap, sort]);

  const renderCollectionEntry = useCallback<ListRenderItem<FeedEntry<SavedItem>>>(
    ({ item: entry }) => (
      <View style={{ alignItems: 'center' }}>
        {entry.kind === 'ad' ? (
          <CollectionAd
            colors={colors}
            width={cardColumnWidth}
            list={listCards}
            slotKey={entry.id}
          />
        ) : (
          <SaveCard
            item={entry.item}
            width={cardColumnWidth}
            list={listCards}
            hidden={hiddenId === entry.item.id}
            selecting={selecting}
            selected={selectedSet.has(entry.item.id)}
            onSelect={toggleCard}
            onMenu={showContext}
            searchQuery={hasSearch ? query : undefined}
            highlightTerms={
              hasSearch
                ? matchMap.get(entry.item.id)?.terms || parsedQuery.highlightTerms
                : undefined
            }
            matchContext={hasSearch ? matchMap.get(entry.item.id)?.context : undefined}
          />
        )}
      </View>
    ),
    [
      cardColumnWidth,
      colors,
      hasSearch,
      hiddenId,
      listCards,
      matchMap,
      parsedQuery.highlightTerms,
      query,
      selectedSet,
      selecting,
      showContext,
      toggleCard,
    ],
  );
  useEffect(() => {
    if (!motionEnabled.get()) return;
    const timer = setTimeout(() => motionEnabled.set(false), 340);

    return () => clearTimeout(timer);
  }, [items, layout, motionEnabled]);

  const showCollectionAd = state.showAds && !selecting && !query && items.length > 0;
  const feed = useMemo(
    () => injectFeedAd(items, showCollectionAd, adSeed),
    [items, showCollectionAd, adSeed],
  );

  const quickSave = async (draft?: string) => {
    if (saving) return;
    setSaving(true);
    try {
      state.setError('');

      const text = draft ?? (await ClipboardAPI.getStringAsync());
      const generated = ai.generated;

      if (generated && draft !== undefined) {
        const item = draftItem(
          'markdown',
          text,
          markdownTitleFromContent(text),
          undefined,
          () => generated.id,
        );

        await state.save({ ...item, folderId: folder });
        state.setNotice('Saved to your collection');
      } else await state.capture(text, false, folder);
      ai.reset();
      setQuickText('');
      dismissCapture();
      noteAdTransition();
    } catch (error) {
      state.setError(error instanceof Error ? error.message : 'Could not save these links.');
    } finally {
      setSaving(false);
    }
  };

  const quickSaveText = () => void quickSave(quickText);

  const handleEdit = useCallback(() => {
    setEditingId(rendered ? ai.generated!.id : null);
    if (rendered) requestAnimationFrame(() => quickRef.current?.focus());
    else Keyboard.dismiss();
  }, [rendered, ai.generated]);

  const collectionMotion = useMemo(
    () => ({ enabled: motionEnabled, ids: feed.entries.map((entry) => entry.id), liftedId }),
    [motionEnabled, feed.entries, liftedId],
  );

  const folderName = data.folders.find((value) => value.id === folder)?.name;

  const controls = (
    <View
      onLayout={({ nativeEvent }) => setControlsHeight(nativeEvent.layout.height)}
      style={{ paddingHorizontal: 6, paddingTop: 4, paddingBottom: 4, gap: 2 }}
    >
      <View>
        <CollectionSearch
          inputRef={searchRef}
          label={folderName ? `Search ${folderName}` : 'Search saves'}
          placeholder={folderName ? `Search ${folderName}\u2026` : 'Find it again\u2026'}
          value={query}
          onChangeText={setQuery}
          trailing={
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: 0,
                marginRight: -6,
              }}
            >
              <IconButton
                label={selecting ? 'Cancel selection' : 'Select multiple finds'}
                icon={selecting ? X : CheckSquare}
                active={selecting}
                onPress={() => (selecting ? setSelecting(false) : startSelection())}
              />
              <IconButton
                label="Browse folders"
                icon={Folder}
                active={!!folder}
                onPress={() => router.push('/folders')}
              />
            </View>
          }
        />
      </View>

      <FilterChips
        edgeInset={space.md + 6}
        value={filter}
        onSelect={(value) => {
          if (value === filter) return;
          prepareTransition();
          setFilter(value);
        }}
      />

      <View style={styles.viewControlsRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Change sort order"
          onPress={() => {
            prepareTransition();
            setSort((value) =>
              value === 'newest' ? 'oldest' : value === 'oldest' ? 'title' : 'newest',
            );
          }}
          style={styles.sortButton}
        >
          <ArrowDownUp size={15} color={colors.muted} />
          <Text allowFontScaling={false} style={[styles.sortLabel, { color: colors.muted }]}>
            {sort === 'newest' ? 'Latest first' : sort === 'oldest' ? 'Oldest first' : 'A to Z'}
          </Text>
        </Pressable>

        <View style={styles.viewButtons}>
          {[
            { value: 'grid', label: 'Grid view', Icon: Grid2X2 },
            { value: 'list', label: 'List view', Icon: Rows3 },
            { value: 'focus', label: 'Focus view', Icon: Expand },
          ].map(({ value, label, Icon }) => (
            <IconButton
              key={value}
              label={label}
              icon={Icon}
              active={layout === value}
              activeBackground={false}
              width={40}
              iconSize={value === 'focus' ? 18 : 20}
              hitSlop={2}
              onPress={() => {
                if (requestedLayout.current === value) return;
                requestedLayout.current = value;
                prepareTransition();
                setLayout(value);
              }}
            />
          ))}
        </View>
      </View>
    </View>
  );

  const showHeaderBackground = Boolean(data.items.length || captureOpen);
  const screenOptions = useMemo(
    () => ({
      title: 'anything.',
      headerShown: false,
    }),
    [],
  );

  const headerParts = useMemo(
    () => ({
      headerLeft: () => (
        <View style={{ height: 44, justifyContent: 'center', minWidth: 160 }}>
          {/* Home Brandmark Title */}
          <Animated.View
            pointerEvents={captureOpen ? 'none' : 'auto'}
            style={[
              { flexDirection: 'row', alignItems: 'center', position: 'absolute', left: 0 },
              homeHeaderStyle,
            ]}
          >
            <BrandMark size={30} />
          </Animated.View>
          <Animated.Text
            allowFontScaling={false}
            accessible={false}
            style={[
              {
                position: 'absolute',
                left: 34,
                color: colors.ink,
                fontSize: 20,
                fontWeight: '600',
                letterSpacing: -0.8,
              },
              brandNameStyle,
            ]}
          >
            anything.
          </Animated.Text>

          {/* Quick Add Header Title */}
          <Animated.View
            pointerEvents={captureOpen ? 'auto' : 'none'}
            style={[
              {
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                position: 'absolute',
                left: 0,
              },
              captureHeaderStyle,
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={dismissCapture}
              hitSlop={{ left: 10, right: 10 }}
              style={{ width: 24, height: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <ArrowLeft size={21} color={colors.ink} strokeWidth={1.7} />
            </Pressable>
            <Text
              allowFontScaling={false}
              accessibilityRole="header"
              numberOfLines={1}
              style={{
                flexShrink: 1,
                color: colors.ink,
                fontSize: 18,
                fontWeight: '500',
                lineHeight: 24,
                includeFontPadding: false,
              }}
            >
              New find
            </Text>
          </Animated.View>
        </View>
      ),
      headerRight: () => (
        <View
          style={{
            width: state.pro ? 44 : compactProWidth + 52,
            height: 44,
            alignItems: 'flex-end',
            justifyContent: 'center',
          }}
        >
          {/* Home Settings Icon */}
          <Animated.View
            pointerEvents={captureOpen ? 'none' : 'auto'}
            style={[
              StyleSheet.absoluteFill,
              { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'flex-end' },
              homeHeaderStyle,
            ]}
          >
            {!state.pro && <PlusCard compact active={!captureOpen} />}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                state.pro ? 'Account and settings, Pro member' : 'Account and settings'
              }
              onPress={() => router.push('/settings')}
              style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 18,
                  borderWidth: state.pro ? 2 : 0,
                  borderColor: '#E8B849',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {state.user?.photoURL ? (
                  <AnimatedFastImage
                    sharedTransitionTag="profile-avatar"
                    sharedTransitionStyle={photoTransition}
                    source={{ uri: state.user.photoURL }}
                    style={{
                      width: state.pro ? 28 : 32,
                      height: state.pro ? 28 : 32,
                      borderRadius: state.pro ? 14 : 16,
                    }}
                  />
                ) : (
                  <UserRound size={21} color={colors.ink} strokeWidth={1.5} />
                )}
              </View>
              {state.pro && (
                <Crown
                  size={15}
                  color="#C18C20"
                  fill="#F2C35B"
                  strokeWidth={1.4}
                  style={{ position: 'absolute', right: 0, bottom: 2 }}
                />
              )}
            </Pressable>
          </Animated.View>

          {/* Quick Add Undo Icon */}
          {ai.generated && (
            <Animated.View
              pointerEvents={captureOpen ? 'auto' : 'none'}
              style={[
                { position: 'absolute', right: 0, top: 0, width: 44, height: 44 },
                { alignItems: 'center', justifyContent: 'center' },
                captureHeaderStyle,
              ]}
            >
              <IconButton
                label="Restore original request"
                icon={Undo2}
                disabled={saving || aiWorking}
                onPress={ai.undo}
              />
            </Animated.View>
          )}
        </View>
      ),
    }),
    [
      ai.generated,
      ai.undo,
      aiWorking,
      brandNameStyle,
      captureHeaderStyle,
      captureOpen,
      colors.ink,
      dismissCapture,
      homeHeaderStyle,
      router,
      saving,
      state.pro,
      state.user,
    ],
  );

  const homeHeader = (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        height: topInset,
        paddingTop: insets.top,
        paddingHorizontal: 16,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: showHeaderBackground ? colors.canvas : 'transparent',
        zIndex: 20,
      }}
    >
      {headerParts.headerLeft()}
      {headerParts.headerRight()}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.canvas }}>
      <Stack.Screen options={screenOptions} />
      <BlurTargetView
        ref={targetRef}
        onLayout={({ nativeEvent }) => setViewHeight(nativeEvent.layout.height)}
        style={{ flex: 1, backgroundColor: colors.canvas }}
      >
        {data.items.length ? (
          <CollectionMotion value={collectionMotion}>
            <View
              style={{ flex: 1 }}
              accessibilityElementsHidden={captureOpen}
              importantForAccessibility={captureOpen ? 'no-hide-descendants' : 'auto'}
            >
              <FlashList
                ref={listRef}
                extraData={listExtraData}
                CellRendererComponent={CollectionCell}
                data={feed.entries}
                masonry
                numColumns={columns}
                maxItemsInRecyclePool={18}
                keyExtractor={(entry) => entry.id}
                getItemType={(entry) => (entry.kind === 'ad' ? 'native_ad' : entry.item.type)}
                contentInsetAdjustmentBehavior="never"
                onScroll={handleScroll}
                scrollEventThrottle={16}
                scrollIndicatorInsets={{ top: topInset }}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{
                  paddingHorizontal: space.md,
                  paddingTop: topInset,
                  paddingBottom: captureInset,
                }}
                style={{
                  width: '100%',
                  alignSelf: 'center',
                }}
                ListHeaderComponent={controls}
                renderItem={renderCollectionEntry}
                ListEmptyComponent={
                  <View
                    style={{
                      minHeight: Math.max(0, height - topInset - controlsHeight - captureInset),
                      paddingVertical: 24,
                      paddingHorizontal: 24,
                      width: '100%',
                      justifyContent: 'center',
                      alignItems: 'center',
                      gap: 12,
                    }}
                  >
                    <Text
                      allowFontScaling={false}
                      style={{
                        ...type.caption,
                        letterSpacing: 2,
                        color: colors.muted,
                        textAlign: 'center',
                      }}
                    >
                      {query ? 'SEARCH' : folderName ? 'YOUR FOLDER' : 'YOUR COLLECTION'}
                    </Text>
                    <Text
                      allowFontScaling={false}
                      style={{
                        ...type.title,
                        fontSize: 34,
                        lineHeight: 40,
                        fontFamily: fonts.editorial,
                        color: colors.ink,
                        textAlign: 'center',
                      }}
                    >
                      {query
                        ? 'No matching finds.'
                        : folderName
                          ? 'Your first find goes here.'
                          : filter === 'pinned'
                            ? 'Nothing pinned. Yet.'
                            : filter === 'note'
                              ? 'A thought starts here.'
                              : filter === 'image'
                                ? 'A little room for inspiration.'
                                : 'Your next find goes here.'}
                    </Text>
                    <Text
                      allowFontScaling={false}
                      style={{
                        ...type.small,
                        color: colors.muted,
                        textAlign: 'center',
                        maxWidth: 280,
                      }}
                    >
                      {query
                        ? 'Try a shorter search, or look through all your finds.'
                        : folderName
                          ? `Save something to ${folderName}, or move a find here from your collection.`
                          : filter === 'pinned'
                            ? 'Hold a card and choose Pin find to keep it close.'
                            : filter === 'note'
                              ? 'Save a note, an idea, or a line worth remembering.'
                              : filter === 'image'
                                ? 'Save an image you want to come back to.'
                                : 'Save something here, or try another filter.'}
                    </Text>
                    {!query && filter !== 'pinned' && (
                      <Action
                        title={filter === 'note' ? 'Write a note' : 'Save something'}
                        onPress={openCapture}
                      />
                    )}
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setQuery('');
                        setFilter('all');
                        router.setParams({ folder: '' });
                      }}
                      style={{
                        minHeight: 44,
                        paddingHorizontal: 14,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text allowFontScaling={false} style={{ color: colors.accent }}>
                        See all finds
                      </Text>
                    </Pressable>
                  </View>
                }
              />
            </View>
          </CollectionMotion>
        ) : (
          <View
            style={{ flex: 1 }}
            accessibilityElementsHidden={captureOpen}
            importantForAccessibility={captureOpen ? 'no-hide-descendants' : 'auto'}
          >
            <WelcomeScene
              onOpenCapture={() => openCapture('auto')}
              topInset={topInset}
              captureInset={captureInset}
              onScroll={handleScroll}
            />
          </View>
        )}

        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: -4,
              height: shapeHeight,
              zIndex: 5,
              backgroundColor: colors.paper,
              borderTopColor: colors.line,
            },
            selectionShapeStyle,
          ]}
        />

        <Animated.View
          pointerEvents={selecting ? 'none' : 'box-none'}
          collapsable={false}
          animatedProps={captureProps}
          accessibilityViewIsModal={captureOpen}
          style={[
            {
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              overflow: 'hidden',
              zIndex: 6,
            },
            captureWindowStyle,
            captureStyle,
          ]}
        >
          <Animated.View
            pointerEvents="box-none"
            style={[StyleSheet.absoluteFill, { overflow: 'hidden' }, captureRevealStyle]}
          >
            <Animated.View
              pointerEvents="none"
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: colors.canvas },
                captureBackdropStyle,
              ]}
            />
            <Animated.View
              pointerEvents={captureOpen ? 'auto' : 'none'}
              accessibilityElementsHidden={!captureOpen}
              importantForAccessibility={captureOpen ? 'auto' : 'no-hide-descendants'}
              style={[{ position: 'absolute', left: 0, right: 0, bottom: 0 }, captureEditorStyle]}
            >
              {captureOpen && (
                <AiEditorLight
                  active={ai.enabled || ['listening', 'starting', 'finishing'].includes(ai.phase)}
                  working={aiWorking}
                />
              )}
              <View
                style={{
                  flex: 1,
                  minHeight: 0,
                  flexDirection: 'row',
                  maxWidth: 720,
                  width: '100%',
                  alignSelf: 'center',
                }}
              >
                <TextInput
                  allowFontScaling={false}
                  ref={quickRef}
                  accessibilityLabel={
                    captureOpen && ai.enabled ? 'What should AI make?' : 'Quick add text'
                  }
                  placeholder={
                    captureOpen && ai.enabled ? 'What should I make?' : 'Keep something...'
                  }
                  placeholderTextColor={colors.muted}
                  value={quickText}
                  autoCorrect={false}
                  autoCapitalize="none"
                  selection={
                    ai.phase === 'streaming' || ai.phase === 'listening' || ai.phase === 'finishing'
                      ? { start: quickText.length, end: quickText.length }
                      : undefined
                  }
                  onChangeText={setQuickText}
                  editable={captureOpen && !saving && !aiWorking}
                  multiline
                  textAlignVertical="top"
                  style={{
                    display: rendered || generating ? 'none' : 'flex',
                    flex: 1,
                    minHeight: 0,
                    minWidth: 0,
                    paddingHorizontal: 20,
                    paddingVertical: quickCode ? 14 : 16,
                    fontFamily: quickCode ? fonts.mono : undefined,
                    backgroundColor: 'transparent',
                    fontSize: quickCode ? 14 : type.body.fontSize,
                    lineHeight: quickCode ? 23 : type.body.lineHeight,
                    includeFontPadding: false,
                    color: colors.ink,
                  }}
                />
                {(rendered || generating) && (
                  <ScrollView
                    ref={responseRef}
                    style={{ flex: 1 }}
                    contentContainerStyle={{ padding: 24, paddingTop: 28, paddingBottom: 32 }}
                    onScroll={({
                      nativeEvent: { contentOffset, contentSize, layoutMeasurement },
                    }) => {
                      followResponse.current =
                        contentOffset.y + layoutMeasurement.height >= contentSize.height - 64;
                    }}
                    scrollEventThrottle={100}
                    onContentSizeChange={() => {
                      if (ai.phase === 'streaming' && followResponse.current)
                        responseRef.current?.scrollToEnd({ animated: false });
                    }}
                  >
                    <AiResponseStatus
                      prompt={
                        generating && ai.phase === 'thinking'
                          ? quickText
                          : ai.generated?.prompt || ''
                      }
                      phase={generationPhase}
                    />
                    {ai.phase !== 'thinking' && (
                      <MarkdownContent text={quickText} streaming={ai.phase === 'streaming'} />
                    )}
                  </ScrollView>
                )}
              </View>
              <QuickCaptureToolbar
                ai={ai}
                hasText={hasText}
                saving={saving}
                rendered={rendered}
                onEdit={handleEdit}
                onSave={quickSaveText}
              />
            </Animated.View>
          </Animated.View>
          <Animated.View
            pointerEvents={captureOpen ? 'none' : 'auto'}
            accessibilityElementsHidden={captureOpen}
            importantForAccessibility={captureOpen ? 'no-hide-descendants' : 'auto'}
            style={[
              {
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                flexDirection: 'row',
                maxWidth: 720,
                marginHorizontal: 'auto',
              },
              captureBarStyle,
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open full capture screen"
              disabled={saving}
              onPress={() => openCapture()}
              style={{ width: 54, minHeight: 58, alignItems: 'center', justifyContent: 'center' }}
            >
              <Plus size={22} color={colors.accent} strokeWidth={1.5} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Keep something"
              accessibilityState={{ disabled: saving, expanded: captureOpen }}
              disabled={saving}
              onPress={() => setCaptureOpen(true)}
              style={{ flex: 1, minWidth: 0, justifyContent: 'center' }}
            >
              <Text
                allowFontScaling={false}
                numberOfLines={1}
                style={{
                  ...type.body,
                  includeFontPadding: false,
                  color: quickText ? colors.ink : colors.muted,
                }}
              >
                {quickText || 'Keep something...'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Paste and save clipboard"
              accessibilityState={{ disabled: saving, busy: saving }}
              disabled={saving}
              onPress={() => void quickSave()}
              style={{
                paddingHorizontal: 18,
                minHeight: 58,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {saving ? (
                <SaveProgress color={colors.accent} />
              ) : (
                <Clipboard size={19} color={colors.accent} strokeWidth={1.6} />
              )}
            </Pressable>
          </Animated.View>
        </Animated.View>

        <Animated.View
          pointerEvents={selecting ? 'box-none' : 'none'}
          accessibilityElementsHidden={!selecting}
          importantForAccessibility={selecting ? 'auto' : 'no-hide-descendants'}
          style={[
            {
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: selectionBottom,
              alignItems: 'center',
              paddingHorizontal: 16,
              zIndex: 10,
            },
            selectionBarStyle,
          ]}
        >
          <View
            style={{
              width: '100%',
              maxWidth: 520,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              padding: 6,
              borderRadius: 32,
              backgroundColor: 'transparent',
            }}
          >
            <IconButton label="Cancel selection" icon={X} onPress={() => setSelecting(false)} />
            <Text
              allowFontScaling={false}
              accessibilityLiveRegion="polite"
              numberOfLines={1}
              style={{ ...type.small, color: colors.ink, flex: 1 }}
            >
              {selectedIds.length} selected
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Toggle selection of all visible finds"
              disabled={!items.length}
              onPress={() =>
                setSelectedIds((current) =>
                  toggleVisibleSelection(
                    current,
                    items.map((item) => item.id),
                  ),
                )
              }
              style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 }}
            >
              <Text allowFontScaling={false} style={{ ...type.small, color: colors.muted }}>
                {items.length && items.every((item) => selectedSet.has(item.id))
                  ? 'Deselect all'
                  : 'Select all'}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Delete ${selectedIds.length} selected finds`}
              accessibilityState={{ disabled: !selectedIds.length }}
              disabled={!selectedIds.length}
              onPress={() => setDeleteIds(selectedIds)}
              style={({ pressed }) => ({
                width: 44,
                height: 44,
                borderRadius: 22,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: selectedIds.length ? colors.danger : colors.soft,
                opacity: pressed ? 0.75 : 1,
              })}
            >
              <Trash2
                size={20}
                color={selectedIds.length ? colors.paper : colors.muted}
                strokeWidth={1.8}
              />
            </Pressable>
          </View>
        </Animated.View>

        {deleteIds && (
          <DeleteSheet
            open
            title={`Delete ${deleteIds.length} ${deleteIds.length === 1 ? 'find' : 'finds'}?`}
            description="These selected finds will be removed from your collection and synced devices."
            confirmLabel={`Delete ${deleteIds.length} ${deleteIds.length === 1 ? 'find' : 'finds'}`}
            onDismiss={() => setDeleteIds(null)}
            onConfirm={async () => {
              await state.remove(deleteIds, prepareTransition);
              setSelecting(false);
              state.setNotice(
                `Deleted ${deleteIds.length} ${deleteIds.length === 1 ? 'find' : 'finds'}`,
              );
            }}
          />
        )}

        {contextItem && context && (
          <CardContextMenu
            key={contextItem.id}
            item={contextItem}
            anchor={context}
            ready={contextReady}
            liftedId={liftedId}
            onReady={previewReady}
            blurTarget={targetRef}
            beforeDelete={prepareTransition}
            onSelect={(id) => startSelection([id])}
            onClose={() => {
              setContext(null);
              setContextReady(false);
            }}
          />
        )}
      </BlurTargetView>
      {homeHeader}
    </View>
  );
}
