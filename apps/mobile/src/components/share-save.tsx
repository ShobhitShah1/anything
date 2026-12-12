import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  ToastAndroid,
  View,
  useWindowDimensions,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { FolderWheel, MAX_WHEEL_SLOTS, noFolder } from './share-folder-wheel';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { ArrowLeft, ChevronLeft, ChevronRight, ClipboardPaste, X } from 'lucide-react-native';
import AndroidLaunch from '../../modules/anything-launch';
import type { Folder } from '../shared/types';
import { extractLinks } from '../shared/utils/quickCapture';
import { CollectionProvider, useCollection } from '../state/collection';
import { saveAndroidShare, type AndroidSharePayload } from '../services/android-share-save';
import { radius, type } from '../theme';
import { Action } from './ui';
import { SaveProgress } from './save-progress';

function hasPayload(payload: AndroidSharePayload) {
  return !!(payload.text?.trim() || payload.files?.length || payload.inputError);
}

function folderTrail(folder: Folder | undefined, byId: Map<string, Folder>) {
  const trail: Folder[] = [];
  const visited = new Set<string>();

  while (folder && !visited.has(folder.id)) {
    trail.push(folder);
    visited.add(folder.id);
    folder = folder.parentId ? byId.get(folder.parentId) : undefined;
  }

  return { trail: trail.reverse(), hasCycle: !!folder };
}

function ShareSheet({ initial }: { initial: AndroidSharePayload }) {
  const collection = useCollection();
  const { colors, data, ready, busy, error, commit, enrich } = collection;
  const { height, width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [nativePayload, setNativePayload] = useState<AndroidSharePayload>();
  const [recovering, setRecovering] = useState(
    !hasPayload(initial) && !!AndroidLaunch?.getSharePayload,
  );
  const [pastedText, setPastedText] = useState('');
  const [folderId, setFolderId] = useState<string | null>(null);
  const [parentId, setParentId] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [sheetContentHeight, setSheetContentHeight] = useState(0);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const savingRef = useRef(false);
  const { title, files = [], inputError } = nativePayload ?? initial;
  const text = pastedText || (nativePayload ?? initial).text;
  const { byId, childrenByParent } = useMemo(() => {
    const byId = new Map(data.folders.map((folder) => [folder.id, folder]));
    const childrenByParent = new Map<string | null, Folder[]>();

    for (const folder of [...data.folders].sort((a, b) => a.name.localeCompare(b.name))) {
      const parent = byId.get(folder.parentId ?? '');
      const key = parent && !folderTrail(folder, byId).hasCycle ? parent.id : null;
      const siblings = childrenByParent.get(key) ?? [];
      siblings.push(folder);
      childrenByParent.set(key, siblings);
    }

    return { byId, childrenByParent };
  }, [data.folders]);
  const parent = parentId ? byId.get(parentId) : undefined;
  const { trail, hasCycle } = folderTrail(parent, byId);
  const parentPath = hasCycle ? parent?.name : trail.map((entry) => entry.name).join(' / ');
  const options = useMemo(
    () => [parent ?? noFolder, ...(childrenByParent.get(parent?.id ?? null) ?? [])],
    [childrenByParent, parent],
  );
  const totalPages = Math.max(1, Math.ceil(options.length / MAX_WHEEL_SLOTS));
  const safePage = Math.min(page, totalPages - 1);
  const horizontalInset = Math.max(insets.left, insets.right, 20);
  const sheetHeight = height - insets.top;
  const wheelSize = Math.max(
    148,
    Math.floor(
      Math.min(300, width - 2 * horizontalInset, height - insets.top - insets.bottom - 220),
    ),
  );
  const selected = options.find((option) => option.id === folderId);
  const available = !!(text?.trim() || files.length) && (!inputError || !!pastedText);
  const saveDisabled = !ready || busy || !available || !selected || saving;
  const failure = saveError || (!ready ? error : '');
  const close = () => {
    if (!savingRef.current) BackHandler.exitApp();
  };
  const goBack = () => {
    if (savingRef.current) return;
    if (!parent) {
      close();

      return;
    }
    setParentId(hasCycle ? null : (trail.at(-2)?.id ?? null));
    setFolderId(parent.id);
    setPage(0);
  };
  const onHardwareBack = useEffectEvent(goBack);
  const chooseFolder = (id: string | null) => {
    setFolderId(id);
    setSaveError('');
  };
  const openFolder = (id: string | null) => {
    chooseFolder(id);
    setParentId(id);
    setPage(0);
  };
  const changePage = (nextPage: number) => {
    const clamped = Math.max(0, Math.min(totalPages - 1, nextPage));
    const firstOption = options[clamped * MAX_WHEEL_SLOTS];
    setPage(clamped);
    if (firstOption) chooseFolder(firstOption.id);
  };
  const canOpenSelected =
    !!selected?.id && selected.id !== parentId && !!childrenByParent.get(selected.id)?.length;

  useEffect(() => {
    if (hasPayload(initial) || !AndroidLaunch?.getSharePayload) return;

    const read = () => {
      const payload = AndroidLaunch?.getSharePayload?.();

      if (payload && hasPayload(payload)) {
        setNativePayload(payload);
        setRecovering(false);
      }
    };
    const resume = AppState.addEventListener('focus', read);
    const timer = setTimeout(() => {
      read();
      setRecovering(false);
    }, 650);

    read();

    return () => {
      clearTimeout(timer);
      resume.remove();
    };
  }, [initial]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onHardwareBack();

      return true;
    });

    return () => subscription.remove();
  }, []);

  const save = async () => {
    if (saveDisabled || !selected || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const saved = await saveAndroidShare({
        text,
        title: pastedText ? undefined : title,
        files,
        folderId: selected.id ?? undefined,
        existing: data.items,
        commit,
        enrich,
      });

      ToastAndroid.show(saved ? 'Saved to Anything' : 'Already in Anything', ToastAndroid.SHORT);
      BackHandler.exitApp();
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Couldn’t save to Anything.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const paste = async () => {
    try {
      const links = extractLinks((await Clipboard.getStringAsync()).trim());

      if (!links.length) throw new Error('Copy a link first, then tap Paste a link.');
      setPastedText(links.join('\n'));
      setSaveError('');
    } catch (cause) {
      setSaveError(cause instanceof Error ? cause.message : 'Couldn’t read the clipboard.');
    }
  };

  return (
    <View style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center' }}>
      <Pressable
        accessible={false}
        onPress={close}
        style={[StyleSheet.absoluteFill, { backgroundColor: '#00000090' }]}
      />
      <ScrollView
        accessibilityViewIsModal
        bounces={false}
        scrollEnabled={sheetContentHeight > sheetHeight}
        onContentSizeChange={(_, contentHeight) => setSheetContentHeight(contentHeight)}
        style={{
          width: '100%',
          maxWidth: 420,
          maxHeight: sheetHeight,
          flexGrow: 0,
          flexShrink: 1,
          overflow: 'hidden',
          borderTopLeftRadius: 28,
          borderTopRightRadius: 28,
          backgroundColor: colors.paper,
        }}
        contentContainerStyle={{
          paddingHorizontal: horizontalInset,
          paddingTop: 16,
          paddingBottom: Math.max(insets.bottom, 14) + 6,
        }}
      >
        <View
          style={{
            minHeight: 32,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <Text
            allowFontScaling={false}
            accessibilityRole="header"
            style={{
              flex: 1,
              color: colors.ink,
              fontSize: 17,
              lineHeight: 22,
              fontWeight: '600',
              includeFontPadding: false,
            }}
          >
            Save to Anything
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            accessibilityState={{ disabled: saving }}
            disabled={saving}
            onPress={close}
            hitSlop={12}
            style={({ pressed }) => ({
              width: 32,
              height: 32,
              marginRight: -6,
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: radius.pill,
              opacity: saving ? 0.4 : pressed ? 0.65 : 1,
            })}
          >
            <X size={20} color={colors.muted} strokeWidth={1.8} />
          </Pressable>
        </View>
        {ready && available && (
          <>
            <View
              style={{
                minHeight: 30,
                marginTop: 2,
                marginBottom: 2,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
              }}
            >
              {parent && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Go up one folder"
                  accessibilityState={{ disabled: saving }}
                  disabled={saving}
                  onPress={goBack}
                  hitSlop={{ top: 10, bottom: 10, left: 14, right: 10 }}
                  style={({ pressed }) => ({
                    width: 22,
                    height: 32,
                    alignItems: 'flex-start',
                    justifyContent: 'center',
                    opacity: saving ? 0.4 : pressed ? 0.65 : 1,
                  })}
                >
                  <ArrowLeft size={18} color={colors.ink} strokeWidth={1.8} />
                </Pressable>
              )}
              <Text
                allowFontScaling={false}
                numberOfLines={1}
                ellipsizeMode="head"
                style={{
                  ...type.small,
                  flex: 1,
                  color: parent ? colors.ink : colors.muted,
                  fontWeight: parent ? '500' : '400',
                  includeFontPadding: false,
                }}
              >
                {parentPath || 'Save in'}
              </Text>
            </View>
            <FolderWheel
              key={JSON.stringify([parentId, ...options.map((option) => option.id)])}
              options={options}
              selectedId={folderId}
              page={safePage}
              size={wheelSize}
              saving={saving}
              childrenByParent={childrenByParent}
              parentId={parent?.id}
              onSelect={chooseFolder}
              onOpen={openFolder}
            />
            <View
              style={{
                minHeight: 34,
                marginTop: 2,
                marginBottom: 12,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
              }}
            >
              {totalPages > 1 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Previous folders"
                  disabled={saving || safePage === 0}
                  hitSlop={10}
                  onPress={() => changePage(safePage - 1)}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: radius.pill,
                    backgroundColor: colors.soft,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: safePage === 0 ? 0.35 : 1,
                  }}
                >
                  <ChevronLeft size={15} color={colors.ink} />
                </Pressable>
              )}
              {canOpenSelected && selected ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Open subfolders in ${selected.name}`}
                  disabled={saving}
                  hitSlop={{ top: 8, bottom: 8, left: 12, right: 12 }}
                  onPress={() => openFolder(selected.id)}
                  style={({ pressed }) => ({
                    height: 32,
                    paddingHorizontal: 14,
                    borderRadius: radius.pill,
                    backgroundColor: colors.soft,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    opacity: pressed ? 0.72 : 1,
                  })}
                >
                  <Text
                    allowFontScaling={false}
                    style={{
                      ...type.small,
                      color: colors.ink,
                      fontWeight: '600',
                      includeFontPadding: false,
                    }}
                  >
                    Open subfolders
                  </Text>
                  <ChevronRight size={14} color={colors.muted} />
                </Pressable>
              ) : (
                <Text
                  allowFontScaling={false}
                  style={{ ...type.caption, color: colors.muted, textAlign: 'center' }}
                >
                  {totalPages > 1
                    ? `Page ${safePage + 1} of ${totalPages} · Slide or tap`
                    : 'Slide or tap to choose'}
                </Text>
              )}
              {totalPages > 1 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Next folders"
                  disabled={saving || safePage >= totalPages - 1}
                  hitSlop={10}
                  onPress={() => changePage(safePage + 1)}
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: radius.pill,
                    backgroundColor: colors.soft,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: safePage >= totalPages - 1 ? 0.35 : 1,
                  }}
                >
                  <ChevronRight size={15} color={colors.ink} />
                </Pressable>
              )}
            </View>
            <Action
              title={saving ? 'Saving…' : 'Save here'}
              disabled={saveDisabled}
              onPress={() => void save()}
              leading={saving && <SaveProgress color={colors.canvas} size={18} />}
            />
          </>
        )}
        {!available && !recovering && (
          <Text allowFontScaling={false} style={{ ...type.small, color: colors.muted }}>
            {inputError ||
              'The source app didn’t send any content. Paste a copied link to save it.'}
          </Text>
        )}
        {!!failure && (
          <Text
            accessibilityRole="alert"
            allowFontScaling={false}
            style={{ ...type.small, color: colors.danger, marginTop: 8 }}
          >
            {failure}
          </Text>
        )}
        {(!ready || !available) && (
          <View style={{ marginTop: 12 }}>
            {recovering && !available ? (
              <ActivityIndicator accessibilityLabel="Reading share" color={colors.accent} />
            ) : !available ? (
              <Action title="Paste a link" icon={ClipboardPaste} onPress={() => void paste()} />
            ) : !ready && error ? (
              <Action title="Retry" onPress={() => void collection.reload()} />
            ) : (
              <ActivityIndicator accessibilityLabel="Loading folders" color={colors.accent} />
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

export function ShareSave(props: AndroidSharePayload) {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <CollectionProvider shareOnly>
          <ShareSheet initial={props} />
        </CollectionProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
