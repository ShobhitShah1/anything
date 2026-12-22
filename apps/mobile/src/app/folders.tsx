import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  FlatList,
  Keyboard,
  Pressable,
  Text,
  View,
  useWindowDimensions,
  type TextInputInstance,
  type ViewProps,
} from 'react-native';
import { BlurTargetView } from 'expo-blur';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeOut,
  FadeOutDown,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { Stack, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { useScrollHeader } from '../components/use-scroll-header';
import { Feedback } from '../components/feedback';
import { DeleteSheet } from '../components/delete-sheet';
import { FolderCreateButton, FolderTile } from '../components/folder-tile';
import { CollectionAd } from '../components/collection-ad';
import type { Folder as FolderRecord, SavedItem } from '../shared/types';
import { useCollection } from '../state/collection';
import { Action, CollectionSearch, Field, HeaderBackTitle, IconButton } from '../components/ui';
import { injectFeedAd } from '../utils/ad-eligibility';
import { captureScroll } from '../utils/capture-scroll';
import {
  buildFolderPathMap,
  evaluateItemSearch,
  normalizeSearchText,
  parseSearchQuery,
} from '../utils/search';
import { fonts, space, type } from '../theme';

export default function Folders() {
  const { targetRef, topInset, onScroll, options: headerOptions } = useScrollHeader('Folders');
  const { data, colors, showAds, addFolder, commit } = useCollection();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [headerHeight, setHeaderHeight] = useState(0);
  const tileWidth = (Math.min(width, 720) - space.lg * 2 - 16) / 2;
  const inFlight = useRef(false);
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<FolderRecord>();
  const [deleting, setDeleting] = useState<FolderRecord>();
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [adSeed] = useState(() => Math.random());
  const reduced = useReducedMotion();
  const scrollState = useRef({ offset: 0, travel: 0, hidden: false });
  const actionsHidden = useSharedValue(false);
  const actionsPinned = useSharedValue(false);
  const fieldRef = useRef<TextInputInstance>(null);
  const dismissForm = useCallback(() => {
    if (inFlight.current) return;
    Keyboard.dismiss();
    setFormOpen(false);
  }, []);

  useEffect(() => {
    if (!formOpen) return;

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      dismissForm();

      return true;
    });

    return () => subscription.remove();
  }, [formOpen, dismissForm]);
  useEffect(() => {
    actionsPinned.set(formOpen);
  }, [actionsPinned, formOpen]);
  useEffect(() => {
    if (!formOpen) return;
    const focusTimer = setTimeout(() => fieldRef.current?.focus(), 300);

    return () => clearTimeout(focusTimer);
  }, [formOpen]);

  const handleScroll = useCallback(
    (event: Parameters<typeof onScroll>[0]) => {
      onScroll(event);

      const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
      const next = captureScroll(
        scrollState.current,
        contentOffset.y,
        contentSize.height - layoutMeasurement.height,
      );

      if (next.hidden !== scrollState.current.hidden) actionsHidden.set(next.hidden);
      scrollState.current = next;
    },
    [actionsHidden, onScroll],
  );
  const actionBarStyle = useAnimatedStyle(() => {
    const hidden = actionsHidden.get() && !actionsPinned.get() && !reduced;

    return {
      opacity: withTiming(hidden ? 0 : 1, { duration: reduced ? 0 : 150 }),
      transform: [
        {
          translateY: withTiming(hidden ? 100 + insets.bottom : 0, {
            duration: reduced ? 0 : 180,
            easing: Easing.bezier(0.23, 1, 0.32, 1),
          }),
        },
      ],
    };
  }, [actionsHidden, actionsPinned, insets.bottom, reduced]);
  const actionBarProps = useAnimatedProps<ViewProps>(() => {
    const hidden = actionsHidden.get() && !actionsPinned.get() && !reduced;

    return {
      pointerEvents: hidden ? 'none' : 'auto',
      accessibilityElementsHidden: hidden,
      importantForAccessibility: hidden ? 'no-hide-descendants' : 'auto',
    };
  });
  const grouped = useMemo(() => {
    const groups = new Map<string, SavedItem[]>();

    for (const item of data.items)
      if (item.folderId) {
        const group = groups.get(item.folderId) || [];

        group.push(item);
        groups.set(item.folderId, group);
      }

    return groups;
  }, [data.items]);
  const childCounts = useMemo(() => {
    const counts = new Map<string, number>();

    for (const folder of data.folders)
      if (folder.parentId) counts.set(folder.parentId, (counts.get(folder.parentId) || 0) + 1);

    return counts;
  }, [data.folders]);
  const folderPathMap = useMemo(() => buildFolderPathMap(data.folders), [data.folders]);
  const parsedQuery = useMemo(() => parseSearchQuery(query), [query]);
  const hasSearch =
    parsedQuery.tokens.length > 0 ||
    parsedQuery.tagTokens.length > 0 ||
    parsedQuery.typeTokens.length > 0;
  const folders = useMemo(() => {
    const roots = data.folders.filter((folder) => !folder.parentId);
    if (!hasSearch) return roots;

    return roots.filter((folder) => {
      const folderText = normalizeSearchText(folder.name);
      const nameMatches =
        parsedQuery.tokens.length > 0 &&
        parsedQuery.tagTokens.length === 0 &&
        parsedQuery.typeTokens.length === 0 &&
        parsedQuery.tokens.every((token) => folderText.includes(token));
      if (nameMatches) return true;

      const childMatches = data.folders.some(
        (child) =>
          child.parentId === folder.id &&
          parsedQuery.tokens.length > 0 &&
          parsedQuery.tokens.every((token) =>
            normalizeSearchText(child.name).includes(token),
          ),
      );
      if (childMatches) return true;

      const saves = grouped.get(folder.id) || [];

      return saves.some((item) => evaluateItemSearch(item, parsedQuery, folderPathMap).matched);
    });
  }, [data.folders, folderPathMap, grouped, hasSearch, parsedQuery]);
  const feed = useMemo(
    () => injectFeedAd(folders, showAds && !query && folders.length > 0, adSeed),
    [folders, showAds, query, adSeed],
  );
  const openForm = (folder?: FolderRecord) => {
    setEditing(folder);
    setName(folder?.name || '');
    setError('');
    setFormOpen(true);
  };
  const save = async () => {
    if (!name.trim() || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      if (editing)
        await commit((value) => ({
          ...value,
          folders: value.folders.map((folder) =>
            folder.id === editing.id ? { ...folder, name: name.trim() } : folder,
          ),
        }));
      else await addFolder(name);
      Keyboard.dismiss();
      setFormOpen(false);
      setName('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save this folder.');
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  return (
    <BlurTargetView ref={targetRef} style={{ flex: 1, backgroundColor: colors.canvas }}>
      <Stack.Screen
        options={{
          ...headerOptions,
          title: 'Folders',
          headerLeft: () => <HeaderBackTitle title="Folders" />,
        }}
      />
      <FlatList
        accessibilityElementsHidden={formOpen}
        importantForAccessibility={formOpen ? 'no-hide-descendants' : 'auto'}
        data={feed.entries}
        numColumns={2}
        keyExtractor={(entry) => entry.id}
        contentInsetAdjustmentBehavior="never"
        onScroll={handleScroll}
        scrollEventThrottle={16}
        scrollIndicatorInsets={{ top: topInset }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        columnWrapperStyle={{ gap: 16, alignItems: 'flex-start' }}
        contentContainerStyle={{
          paddingHorizontal: space.lg,
          paddingTop: topInset + 6,
          paddingBottom: insets.bottom + 84,
          maxWidth: 720,
          width: '100%',
          alignSelf: 'center',
        }}
        ListHeaderComponent={
          <View
            onLayout={({ nativeEvent }) => setHeaderHeight(nativeEvent.layout.height + 20)}
            style={{ marginBottom: 20 }}
          >
            <CollectionSearch
              label="Search folders"
              placeholder={'Find a folder\u2026'}
              value={query}
              onChangeText={setQuery}
            />
          </View>
        }
        renderItem={({ item: entry }) => {
          if (entry.kind === 'ad') {
            return (
              <View style={{ width: tileWidth, marginBottom: 18 }}>
                <CollectionAd colors={colors} width={tileWidth + 12} flush slotKey={entry.id} />
              </View>
            );
          }

          const folder = entry.item;
          const saves = grouped.get(folder.id) || [];
          const childCount = childCounts.get(folder.id) || 0;

          return (
            <FolderTile
              folder={folder}
              saves={saves}
              childCount={childCount}
              width={tileWidth}
              onPress={() =>
                router.push({
                  pathname: '/folder/[id]',
                  params: hasSearch ? { id: folder.id, q: query.trim() } : { id: folder.id },
                })
              }
              onRename={() => openForm(folder)}
              onDelete={() => setDeleting(folder)}
            />
          );
        }}
        ListFooterComponent={undefined}
        ListEmptyComponent={
          <View
            style={{
              minHeight: Math.max(0, height - topInset - 6 - headerHeight - 116 - insets.bottom),
              justifyContent: 'center',
              alignItems: 'center',
              paddingVertical: 24,
              gap: 16,
            }}
          >
            <Text
              allowFontScaling={false}
              style={{ ...type.caption, color: colors.muted, letterSpacing: 2 }}
            >
              A PLACE FOR RELATED FINDS
            </Text>
            <Text
              allowFontScaling={false}
              style={{
                color: colors.ink,
                fontFamily: fonts.editorial,
                fontSize: 26,
                textAlign: 'center',
                letterSpacing: -0.5,
              }}
            >
              {query ? 'No folders named that.' : 'Good finds belong together.'}
            </Text>
            <Text
              allowFontScaling={false}
              style={{ ...type.small, color: colors.muted, textAlign: 'center', maxWidth: 260 }}
            >
              {query
                ? 'Try another word, or start something new.'
                : 'Create a folder for a project, a place, or something you love.'}
            </Text>
            {!!query && (
              <Pressable
                accessibilityRole="button"
                onPress={() => setQuery('')}
                style={{ padding: 14 }}
              >
                <Text allowFontScaling={false} style={{ color: colors.accent }}>
                  Clear search
                </Text>
              </Pressable>
            )}
          </View>
        }
      />
      {formOpen ? (
        <KeyboardStickyView
          pointerEvents="box-none"
          offset={{ closed: 0, opened: insets.bottom }}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
          }}
        >
          <Animated.View
            entering={reduced ? undefined : FadeIn.duration(180)}
            exiting={reduced ? undefined : FadeOut.duration(160)}
            style={{ position: 'absolute', inset: 0, backgroundColor: '#00000055' }}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss folder form"
              onPress={dismissForm}
              style={{ flex: 1 }}
            />
          </Animated.View>
          <Animated.View
            collapsable={false}
            accessibilityViewIsModal
            entering={
              reduced ? undefined : FadeInDown.duration(220).easing(Easing.out(Easing.cubic))
            }
            exiting={
              reduced ? undefined : FadeOutDown.duration(160).easing(Easing.in(Easing.cubic))
            }
            style={{
              position: 'absolute',
              bottom: 0,
              width: '100%',
              maxWidth: 720,
              alignSelf: 'center',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              backgroundColor: colors.paper,
              borderTopWidth: 0.5,
              borderTopColor: colors.line,
              overflow: 'hidden',
              padding: 20,
              paddingBottom: 20 + insets.bottom,
              gap: 16,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Text
                allowFontScaling={false}
                accessibilityRole="header"
                style={{
                  ...type.title,
                  color: colors.ink,
                  fontWeight: '600',
                }}
              >
                {editing ? 'Rename folder' : 'New folder'}
              </Text>
              <IconButton label="Close folder form" icon={X} onPress={dismissForm} />
            </View>
            <Field
              ref={fieldRef}
              autoFocus
              accessibilityLabel="Folder name"
              editable={!saving}
              value={name}
              onChangeText={setName}
              placeholder="Give it a name"
              maxLength={80}
              returnKeyType="done"
              onSubmitEditing={() => void save()}
              style={{ backgroundColor: colors.canvas, borderRadius: 16 }}
            />
            {!!error && <Feedback message={error} error onDismiss={() => setError('')} />}
            <Action
              title={saving ? 'Saving...' : editing ? 'Save name' : 'Create folder'}
              disabled={!name.trim() || saving}
              onPress={() => void save()}
            />
          </Animated.View>
        </KeyboardStickyView>
      ) : (
        <Animated.View
          collapsable={false}
          animatedProps={actionBarProps}
          style={[{ position: 'absolute', left: 0, right: 0, bottom: 0 }, actionBarStyle]}
        >
          <FolderCreateButton title="New folder" onPress={() => openForm()} />
        </Animated.View>
      )}
      <DeleteSheet
        open={!!deleting}
        title="Remove this folder?"
        description="Its finds and subfolders will move up one level."
        confirmLabel="Remove folder"
        onDismiss={() => setDeleting(undefined)}
        onConfirm={async () => {
          if (!deleting) return;
          await commit((value) => ({
            ...value,
            folders: value.folders
              .filter((folder) => folder.id !== deleting.id)
              .map((folder) =>
                folder.parentId === deleting.id
                  ? { ...folder, parentId: deleting.parentId }
                  : folder,
              ),
            items: value.items.map((item) =>
              item.folderId === deleting.id ? { ...item, folderId: deleting.parentId } : item,
            ),
          }));
        }}
      />
    </BlurTargetView>
  );
}
