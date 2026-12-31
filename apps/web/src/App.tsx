import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { SavedItem, ViewMode, ItemType, Folder, ThemeMode } from './types';
import {
  loadSavedItems,
  saveItemsToStorage,
  loadFolders,
  saveFolders,
  getFolderMeta,
} from './utils/storage';
import { fetchLinkPreview, applyLinkPreview } from './utils/fetchPreview';
import { deleteLocalCredential } from './utils/localCredentials';
import { sound } from './utils/sound';
import { matchesSaveSearch } from './utils/itemHelpers';
import { Header } from './components/Header';
import { FloatingCaptureBar } from './components/FloatingCaptureBar';
import { FilterBar, FilterCategory, SortOption } from './components/FilterBar';
import { MasonryGrid } from './components/MasonryGrid';
import { ListView } from './components/ListView';
import { FocusCanvasView } from './components/FocusCanvasView';
import { FoldersView } from './components/FoldersView';
import { CaptureSheet } from './components/CaptureSheet';
import { CardDetailModal } from './components/CardDetailModal';
import { WholeViewModal } from './components/WholeViewModal';
import { ImageViewerModal, type LightboxImage } from './components/ImageViewerModal';
import { GetAppsModal } from './components/GetAppsModal';
import { CreativeEmptyView } from './components/CreativeEmptyView';
import { FolderDropdown } from './components/FolderDropdown';
import { useCloudAccount } from './hooks/useCloudAccount';
import { readClipboardSafely, autoDetectClipboardContent } from './utils/clipboard';
import { createQuickCaptures } from './utils/quickCapture';
import { ClipboardCheck, AlertCircle, Pin, Trash2, X, CheckSquare, Search } from 'lucide-react';

function readInitialThemeMode(): ThemeMode {
  try {
    const saved = localStorage.getItem('anything_theme');
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    /* Ignore storage access errors. */
  }
  return 'system';
}

function getSystemDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function App() {
  const [items, setItemsState] = useState<SavedItem[]>(() => loadSavedItems());
  const itemsRef = useRef(items);
  const setItems = useCallback((update: React.SetStateAction<SavedItem[]>) => {
    const next = typeof update === 'function' ? update(itemsRef.current) : update;
    itemsRef.current = next;
    setItemsState(next);
  }, []);
  const [folders, setFolders] = useState<Folder[]>(() => loadFolders());
  const account = useCloudAccount(items, folders, setItems, setFolders);
  const [folderFilterId, setSelectedFolderId] = useState<string | null>(null);
  const homeFolderCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of items) {
      if (!item.folderId) continue;
      counts[item.folderId] = (counts[item.folderId] || 0) + 1;
    }
    return counts;
  }, [items]);

  const homeFolders = useMemo(
    () => folders.filter((folder) => folder.showOnHome === true)
      .sort((a, b) => a.name.localeCompare(b.name)),
    [folders],
  );
  const selectedFolderId = homeFolders.some((folder) => folder.id === folderFilterId)
    ? folderFilterId
    : null;
  const [activeFolderViewId, setActiveFolderViewId] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>('masonry');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<FilterCategory>('all');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [sortOption, setSortOption] = useState<SortOption>('newest');

  const [themeMode, setThemeMode] = useState<ThemeMode>(readInitialThemeMode);
  const [systemDark, setSystemDark] = useState<boolean>(getSystemDark);
  const isDark = themeMode === 'dark' || (themeMode === 'system' && systemDark);

  const [autoClipboard, setAutoClipboard] = useState(() => {
    try {
      return localStorage.getItem('anything_auto_clipboard') === 'true';
    } catch {
      return false;
    }
  });
  const [captureStatus, setCaptureStatus] = useState('');
  const [toast, setToast] = useState<{
    message: string;
    undoItem?: SavedItem;
  } | null>(null);
  const lastClipboard = useRef('');
  const clipboardBusy = useRef(false);
  const previewQueue = useRef<{ id: string; url: string }[]>([]);
  const previewWorkers = useRef(0);

  const [isAppsOpen, setIsAppsOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isSearchOpen) return;
    const frame = requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [isSearchOpen]);

  // Multi-select state
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());

  // Capture / Edit sheet state
  const [isCaptureOpen, setIsCaptureOpen] = useState(false);
  const [captureInitialType, setCaptureInitialType] = useState<ItemType>('note');
  const [captureInitialContent, setCaptureInitialContent] = useState<string>('');
  const [captureInitialTitle, setCaptureInitialTitle] = useState<string>('');
  const [captureFolderOverride, setCaptureFolderOverride] = useState<string | undefined>(undefined);
  const [editingItem, setEditingItem] = useState<SavedItem | null>(null);

  // Card Detail Modal
  const [detailItem, setDetailItem] = useState<SavedItem | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  // Whole View
  const [wholeViewItem, setWholeViewItem] = useState<SavedItem | null>(null);
  const [isWholeViewOpen, setIsWholeViewOpen] = useState(false);

  // Lightbox
  const [lightbox, setLightbox] = useState<{
    isOpen: boolean;
    imageUrl: string | null;
    images?: LightboxImage[];
    initialIndex?: number;
    title: string | null;
    sourceId?: string;
  }>({
    isOpen: false,
    imageUrl: null,
    title: null,
  });

  // Clipboard toast
  const [clipboardNotice, setClipboardNotice] = useState<{
    text: string;
    isDuplicate: boolean;
    duplicateTitle?: string;
  } | null>(null);

  useEffect(() => {
    if (!captureStatus) return;
    const timer = window.setTimeout(() => setCaptureStatus(''), 5000);
    return () => clearTimeout(timer);
  }, [captureStatus]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const onAppInstalled = () => {
      setToast({ message: 'Anything installed on your device.' });
    };
    window.addEventListener('appinstalled', onAppInstalled);
    return () => window.removeEventListener('appinstalled', onAppInstalled);
  }, []);

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.classList.toggle('light', !isDark);
    try {
      localStorage.setItem('anything_theme', themeMode);
    } catch {
      /* Theme still works without storage. */
    }
  }, [isDark, themeMode]);

  useEffect(() => {
    saveItemsToStorage(itemsRef.current);
  }, [items]);

  useEffect(() => {
    const receive = (event: StorageEvent) => {
      if (event.key !== 'anything_items_v2' || !event.newValue) return;
      try {
        const next = JSON.parse(event.newValue);
        if (Array.isArray(next)) setItems(next);
      } catch {
        /* Keep the current collection if another tab writes invalid data. */
      }
    };
    window.addEventListener('storage', receive);
    return () => window.removeEventListener('storage', receive);
  }, [setItems]);

  useEffect(() => {
    saveFolders(folders);
  }, [folders]);

  const handleOpenCapture = useCallback((type: ItemType = 'note', folderOverride?: string) => {
    setEditingItem(null);
    setCaptureInitialType(type);
    setCaptureInitialContent('');
    setCaptureInitialTitle('');
    setCaptureFolderOverride(folderOverride);
    setIsCaptureOpen(true);
  }, []);

  const handleOpenStudioWithContent = useCallback(
    (type: ItemType, content: string, title?: string) => {
      setEditingItem(null);
      setCaptureInitialType(type);
      setCaptureInitialContent(content);
      setCaptureInitialTitle(title || '');
      setCaptureFolderOverride(undefined);
      setIsCaptureOpen(true);
    },
    [],
  );

  const handleEditItem = useCallback((item: SavedItem) => {
    setEditingItem(item);
    setCaptureInitialType(item.type);
    setCaptureInitialContent('');
    setCaptureInitialTitle('');
    setCaptureFolderOverride(undefined);
    setIsCaptureOpen(true);
  }, []);

  const handleDirectPaste = async () => {
    sound.click();
    const res = await readClipboardSafely();
    if (res.text && res.text.trim()) {
      const detected = autoDetectClipboardContent(res.text.trim());
      handleOpenStudioWithContent(detected.type, res.text.trim(), detected.title);
    } else {
      handleOpenCapture('note');
    }
  };

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const isInput =
        target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        sound.pop();
        handleOpenCapture('note');
        return;
      }

      if (e.key === 'Escape') {
        if (document.querySelector(':popover-open')) return;
        if (lightbox.isOpen) setLightbox((previous) => ({ ...previous, isOpen: false }));
        else if (isSearchOpen) setIsSearchOpen(false);
        else if (isAppsOpen) setIsAppsOpen(false);
        else if (isWholeViewOpen) setIsWholeViewOpen(false);
        else if (isDetailOpen) setIsDetailOpen(false);
        else if (isCaptureOpen) setIsCaptureOpen(false);
        else if (selecting) {
          setSelecting(false);
          setSelectedIds(new Set());
        }
        return;
      }

      if (
        !isInput &&
        !isCaptureOpen &&
        !isDetailOpen &&
        !isWholeViewOpen &&
        !lightbox.isOpen &&
        !isAppsOpen
      ) {
        if (e.key.toLowerCase() === 'c' || e.key.toLowerCase() === 'n') {
          e.preventDefault();
          sound.pop();
          handleOpenCapture('note');
          return;
        }

        if (e.key === '/') {
          e.preventDefault();
          e.stopPropagation();
          sound.click();
          setIsSearchOpen(true);
          return;
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isCaptureOpen,
    isDetailOpen,
    isWholeViewOpen,
    lightbox.isOpen,
    isSearchOpen,
    isAppsOpen,
    selecting,
    handleOpenCapture,
  ]);

  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
        return;
      }
      const text = e.clipboardData?.getData('text');
      if (text && text.trim().length > 0) {
        e.preventDefault();
        sound.pop();
        const detected = autoDetectClipboardContent(text.trim());
        handleOpenStudioWithContent(detected.type, text.trim(), detected.title);
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [handleOpenStudioWithContent]);

  const handleTogglePin = useCallback(
    (id: string) => {
      setItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, isPinned: !item.isPinned } : item)),
      );
      setDetailItem((current) =>
        current?.id === id ? { ...current, isPinned: !current.isPinned } : current,
      );
      setWholeViewItem((current) =>
        current?.id === id ? { ...current, isPinned: !current.isPinned } : current,
      );
    },
    [setItems],
  );

  const handleDeleteItem = useCallback(
    (id: string) => {
      const target = itemsRef.current.find((item) => item.id === id);
      setItems((prev) => prev.filter((item) => item.id !== id));
      if (target) {
        setToast({
          message: 'Save removed',
          undoItem: target.type === 'credential' ? undefined : target,
        });
        if (target.type === 'credential') deleteLocalCredential(target.id);
      }
    },
    [setItems],
  );

  const handleDeleteAll = () => {
    const credentials = itemsRef.current.filter((item) => item.type === 'credential');
    if (!saveItemsToStorage([])) {
      setCaptureStatus('Could not delete saves. Your collection is unchanged.');
      return false;
    }
    credentials.forEach((c) => deleteLocalCredential(c.id));
    setItems([]);
    previewQueue.current = [];
    setAutoClipboard(false);
    setSelecting(false);
    setSelectedIds(new Set());
    setDetailItem(null);
    setIsDetailOpen(false);
    setWholeViewItem(null);
    setIsWholeViewOpen(false);
    setLightbox({ isOpen: false, imageUrl: null, title: null });
    setCaptureStatus('All saves deleted. Clipboard auto-save paused.');
    return true;
  };

  const handleUpdateItem = useCallback(
    (updated: SavedItem) => {
      setItems((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setDetailItem((current) => (current?.id === updated.id ? updated : current));
      setWholeViewItem((current) => (current?.id === updated.id ? updated : current));
    },
    [setItems],
  );

  const handleSaveCaptureItem = (savedItem: SavedItem, enrichPreview = false, isEdit = false) => {
    if (isEdit) {
      handleUpdateItem(savedItem);
      setToast({ message: 'Changes saved' });
      return;
    }

    setItems((prev) => [savedItem, ...prev]);
    setToast({ message: 'Saved to your collection' });
    const url =
      'url' in savedItem ? savedItem.url : 'postUrl' in savedItem ? savedItem.postUrl : undefined;
    if (url && enrichPreview) {
      void fetchLinkPreview(url)
        .then((preview) => {
          if (preview.error) return;
          setItems((previous) =>
            previous.map((item) =>
              item.id === savedItem.id ? applyLinkPreview(item, preview) : item,
            ),
          );
        })
        .catch(() => {
          /* The item is saved even if metadata fails. */
        });
    }
  };

  const captureTexts = useCallback(
    (texts: string[], linksOnly = false, requestedFolderId?: string | null) => {
      try {
        const result = { items: [] as SavedItem[], duplicates: 0 };
        for (const text of texts) {
          const batch = createQuickCaptures(
            text,
            [...result.items, ...itemsRef.current],
            linksOnly,
            requestedFolderId === undefined
              ? selectedFolderId || undefined
              : requestedFolderId && folders.some((folder) => folder.id === requestedFolderId)
                ? requestedFolderId
                : undefined,
          );
          result.items.push(...batch.items);
          result.duplicates += batch.duplicates;
        }
        if (result.items.length) {
          const next = [...result.items, ...itemsRef.current];
          if (!saveItemsToStorage(next))
            throw new Error(
              'Browser storage is full. Export a backup and free some space before saving.',
            );
          setItems(next);
          for (const item of result.items) {
            const url = 'url' in item ? item.url : 'postUrl' in item ? item.postUrl : undefined;
            if (url) previewQueue.current.push({ id: item.id, url });
          }
          const runWorker = async () => {
            previewWorkers.current++;
            try {
              while (previewQueue.current.length) {
                const entry = previewQueue.current.shift()!;
                try {
                  const preview = await fetchLinkPreview(entry.url);
                  if (preview.error) continue;
                  const nextItems = itemsRef.current.map((item) =>
                    item.id === entry.id ? applyLinkPreview(item, preview) : item,
                  );
                  setItems(nextItems);
                } catch {
                  /* The original capture is already saved. */
                }
              }
            } finally {
              previewWorkers.current--;
            }
          };
          while (previewWorkers.current < 3 && previewQueue.current.length) void runWorker();
        }
        setCaptureStatus(
          result.items.length
            ? `Saved ${result.items.length}${result.duplicates ? ` · ${result.duplicates} already saved` : ''}`
            : 'Already in your collection',
        );
        return true;
      } catch (error) {
        setCaptureStatus(error instanceof Error ? error.message : 'Could not save this capture.');
        return false;
      }
    },
    [folders, selectedFolderId, setItems],
  );

  const captureText = useCallback(
    (text: string, linksOnly = false) => captureTexts([text], linksOnly),
    [captureTexts],
  );

  const handleQuickSave = (text: string) => {
    const saved = captureText(text, true);
    if (saved) {
      setSelectedFilter('all');
      setSearchQuery('');
    }
    return saved;
  };

  const handlePasteLinks = async () => {
    const result = await readClipboardSafely();
    if (result.status === 'ok' && result.text) handleQuickSave(result.text);
    else
      setCaptureStatus(
        result.status === 'permission_denied'
          ? 'Clipboard access was blocked. Paste into the link field instead.'
          : 'Copy a link first, then try again.',
      );
  };

  const handleToggleAutoClipboard = async () => {
    if (autoClipboard) {
      setAutoClipboard(false);
      return;
    }
    const result = await readClipboardSafely();
    if (result.status === 'permission_denied' || result.status === 'unsupported') {
      setCaptureStatus('Allow clipboard access in your browser to enable auto-save.');
      return;
    }
    setAutoClipboard(true);
    setCaptureStatus('Auto-save on · checks while this page is focused');
    if (result.text) {
      if (captureText(result.text)) lastClipboard.current = result.text;
      else setAutoClipboard(false);
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem('anything_auto_clipboard', String(autoClipboard));
    } catch {
      /* Preference storage is optional. */
    }
    if (!autoClipboard) return;
    let active = true;
    const check = async () => {
      if (
        clipboardBusy.current ||
        document.visibilityState !== 'visible' ||
        !document.hasFocus() ||
        isCaptureOpen ||
        isDetailOpen ||
        isWholeViewOpen ||
        lightbox.isOpen
      )
        return;
      clipboardBusy.current = true;
      try {
        const result = await readClipboardSafely();
        if (!active) return;
        if (result.status === 'permission_denied' || result.status === 'unsupported') {
          setAutoClipboard(false);
          setCaptureStatus('Clipboard auto-save paused. Allow access to turn it back on.');
        } else if (result.text && result.text !== lastClipboard.current) {
          if (captureText(result.text)) lastClipboard.current = result.text;
          else setAutoClipboard(false);
        }
      } finally {
        clipboardBusy.current = false;
      }
    };
    void check();
    const timer = window.setInterval(check, 1200);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [autoClipboard, captureText, isCaptureOpen, isDetailOpen, isWholeViewOpen, lightbox.isOpen]);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (
        event.source !== window ||
        event.origin !== location.origin ||
        event.data?.source !== 'anything-extension' ||
        !Array.isArray(event.data.entries) ||
        event.data.entries.length > 100
      )
        return;
      const entries = event.data.entries.filter(
        (entry: { id?: unknown; text?: unknown; folderId?: unknown }) =>
          typeof entry?.id === 'string' &&
          entry.id.length <= 100 &&
          typeof entry.text === 'string' &&
          entry.text.trim() &&
          entry.text.length <= 50_000 &&
          (entry.folderId === undefined ||
            entry.folderId === null ||
            typeof entry.folderId === 'string'),
      );
      const ids = entries
        .filter((entry: { text: string; folderId?: string | null }) =>
          captureTexts([entry.text], false, entry.folderId),
        )
        .map((entry: { id: string }) => entry.id);
      window.postMessage({ source: 'anything-app', savedIds: ids }, location.origin);
    };
    window.addEventListener('message', receive);
    window.postMessage({ source: 'anything-app', ready: true }, location.origin);
    return () => window.removeEventListener('message', receive);
  }, [captureTexts]);

  const handleImportItems = (newItems: SavedItem[]) => {
    setItems((prev) => {
      const merged = new Map<string, SavedItem>();
      for (const item of [...newItems, ...prev]) {
        if (item && typeof item.id === 'string') merged.set(item.id, item);
      }
      return [...merged.values()];
    });
  };

  const handleOpenDetail = useCallback((item: SavedItem) => {
    sound.click();
    setDetailItem(item);
    setIsDetailOpen(true);
  }, []);

  const handleOpenWholeView = (item: SavedItem) => {
    sound.click();
    setIsDetailOpen(false);
    setWholeViewItem(item);
    setIsWholeViewOpen(true);
  };

  const handleOpenImage = useCallback(
    (
      imageUrl: string,
      title: string,
      sourceId?: string,
      images?: LightboxImage[],
      initialIndex?: number,
    ) => {
      sound.click();
      setLightbox({ isOpen: true, imageUrl, images, initialIndex, title, sourceId });
    },
    [],
  );

  const closeDetail = useCallback(() => setIsDetailOpen(false), []);
  const closeWholeView = useCallback(() => setIsWholeViewOpen(false), []);
  const closeLightbox = useCallback(
    () => setLightbox((previous) => ({ ...previous, isOpen: false })),
    [],
  );

  // Folder Operations (with parentId support)
  const handleCreateFolder = (name: string, parentId?: string): Folder => {
    const trimmed = name.trim();
    const meta = getFolderMeta(trimmed);
    const newFolder: Folder = {
      id: `folder-${Date.now()}`,
      name: trimmed,
      parentId,
      icon: meta.icon,
      color: meta.color,
      createdAt: Date.now(),
    };
    setFolders((prev) => [...prev, newFolder]);
    return newFolder;
  };

  const handleRenameFolder = (folderId: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setFolders((prev) =>
      prev.map((folder) => (folder.id === folderId ? { ...folder, name: trimmed } : folder)),
    );
  };

  const handleFolderHomeVisibility = (folderId: string, showOnHome: boolean) => {
    setFolders((prev) =>
      prev.map((folder) => (folder.id === folderId ? { ...folder, showOnHome } : folder)),
    );
    if (!showOnHome && folderFilterId === folderId) setSelectedFolderId(null);
  };

  const handleDeleteFolder = (folderId: string) => {
    const target = folders.find((f) => f.id === folderId);
    const nextParentId = target?.parentId;
    setFolders((prev) =>
      prev
        .filter((f) => f.id !== folderId)
        .map((f) => (f.parentId === folderId ? { ...f, parentId: nextParentId } : f)),
    );
    setItems((prev) =>
      prev.map((item) => (item.folderId === folderId ? { ...item, folderId: nextParentId } : item)),
    );
  };

  const handleAssignItemsToFolder = (itemIds: string[], folderId: string) => {
    const idSet = new Set(itemIds);
    setItems((prev) => prev.map((item) => (idSet.has(item.id) ? { ...item, folderId } : item)));
    setToast({
      message: `Moved ${itemIds.length} ${itemIds.length === 1 ? 'find' : 'finds'} to folder`,
    });
  };

  const itemCounts = useMemo(() => {
    const scopedItems = items.filter(
      (i) => selectedFolderId === null || i.folderId === selectedFolderId,
    );
    const counts: Record<string, number> = {
      all: scopedItems.length,
      pinned: scopedItems.filter((i) => i.isPinned).length,
    };
    scopedItems.forEach((i) => {
      counts[i.type] = (counts[i.type] || 0) + 1;
    });
    return counts;
  }, [items, selectedFolderId]);

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return items
      .filter((item) => {
        if (selectedFolderId !== null && item.folderId !== selectedFolderId) return false;

        if (selectedFilter === 'pinned') {
          if (!item.isPinned) return false;
        } else if (selectedFilter !== 'all') {
          if (item.type !== selectedFilter) return false;
        }

        if (selectedTag && !item.tags?.includes(selectedTag)) {
          return false;
        }

        return matchesSaveSearch(item, query);
      })
      .sort((a, b) => {
        if (sortOption === 'newest') return b.createdAt - a.createdAt;
        if (sortOption === 'oldest') return a.createdAt - b.createdAt;
        if (sortOption === 'title') return a.title.localeCompare(b.title);
        return 0;
      });
  }, [items, selectedFolderId, selectedFilter, selectedTag, searchQuery, sortOption]);

  const isDefaultOverview =
    selectedFilter === 'all' && !searchQuery.trim() && !selectedTag && selectedFolderId === null;
  const canResetCollection = !isDefaultOverview || searchQuery !== '' || sortOption !== 'newest';

  const resetCollection = () => {
    setSearchQuery('');
    setSelectedFilter('all');
    setSelectedFolderId(null);
    setSelectedTag(null);
    setSortOption('newest');
  };

  const pinnedItems = useMemo(() => filteredItems.filter((i) => i.isPinned), [filteredItems]);
  const unpinnedItems = useMemo(() => filteredItems.filter((i) => !i.isPinned), [filteredItems]);

  const gridItems = useMemo(() => {
    if (selectedFilter === 'pinned') return pinnedItems;
    if (isDefaultOverview) {
      return [...pinnedItems, ...unpinnedItems];
    }
    return filteredItems;
  }, [selectedFilter, isDefaultOverview, pinnedItems, unpinnedItems, filteredItems]);

  const toggleSelectId = useCallback((id: string) => {
    sound.click();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleToggleSelecting = useCallback(() => {
    setSelecting((prev) => {
      if (prev) setSelectedIds(new Set());
      return !prev;
    });
  }, []);

  const handleBatchPin = () => {
    if (!selectedIds.size) return;
    const selectedItems = items.filter((item) => selectedIds.has(item.id));
    const shouldPin = selectedItems.some((item) => !item.isPinned);
    setItems((prev) =>
      prev.map((item) => (selectedIds.has(item.id) ? { ...item, isPinned: shouldPin } : item)),
    );
    sound.pin();
    setSelecting(false);
    setSelectedIds(new Set());
    setToast({
      message: `${shouldPin ? 'Pinned' : 'Unpinned'} ${selectedItems.length} ${selectedItems.length === 1 ? 'save' : 'saves'}`,
    });
  };

  const handleBatchDelete = () => {
    if (!selectedIds.size) return;
    const count = selectedIds.size;
    items
      .filter((item) => selectedIds.has(item.id) && item.type === 'credential')
      .forEach((c) => deleteLocalCredential(c.id));
    setItems((prev) => prev.filter((item) => !selectedIds.has(item.id)));
    sound.delete();
    setSelecting(false);
    setSelectedIds(new Set());
    setToast({ message: `Removed ${count} ${count === 1 ? 'save' : 'saves'}` });
  };

  const handleBatchMoveToFolder = (folderId: string | null) => {
    if (!selectedIds.size) return;
    const count = selectedIds.size;
    setItems((prev) =>
      prev.map((item) =>
        selectedIds.has(item.id) ? { ...item, folderId: folderId || undefined } : item,
      ),
    );
    sound.save();
    setSelecting(false);
    setSelectedIds(new Set());
    setToast({
      message: folderId
        ? `Moved ${count} ${count === 1 ? 'save' : 'saves'} to folder`
        : `Removed ${count} ${count === 1 ? 'save' : 'saves'} from folder`,
    });
  };

  const hasNoMatches = items.length > 0 && filteredItems.length === 0;
  const fillCollection = viewMode === 'folders' || hasNoMatches;
  const centerNoMatches = viewMode !== 'folders' && hasNoMatches;

  const anyModalOpen =
    isCaptureOpen || isDetailOpen || isWholeViewOpen || lightbox.isOpen || isAppsOpen || isSearchOpen;

  return (
    <div id="top" className="anything-app min-h-screen flex flex-col">
      <div
        inert={anyModalOpen}
        aria-hidden={anyModalOpen}
        className={`collection-surface ${isCaptureOpen ? 'capture-active' : ''}${fillCollection ? ' collection-surface-fill' : ''}${centerNoMatches ? ' collection-surface-center' : ''}`}
      >
        <Header
          account={account}
          items={items}
          viewMode={viewMode}
          onViewModeChange={(mode) => {
            if (mode !== viewMode && (mode === 'folders' || viewMode === 'folders')) {
              setSearchQuery('');
            }
            setViewMode(mode);
            if (mode !== 'folders') setActiveFolderViewId(null);
          }}
          onImportItems={handleImportItems}
          onDeleteAll={handleDeleteAll}
          themeMode={themeMode}
          onThemeModeChange={setThemeMode}
          onReadClipboard={() => void handleDirectPaste()}
          autoClipboard={autoClipboard}
          onToggleAutoClipboard={handleToggleAutoClipboard}
          searchQuery={searchQuery}
          searchPlaceholder={
            viewMode === 'folders'
              ? activeFolderViewId
                ? 'Search this folder…'
                : 'Search folders…'
              : 'Search your saves…'
          }
          onSearchChange={setSearchQuery}
          onOpenSearch={() => setIsSearchOpen(true)}
          collectionControls={items.length > 0 && viewMode !== 'folders' ? (
            <FilterBar
              folders={homeFolders}
              folderCounts={homeFolderCounts}
              totalCount={items.length}
              selectedFolderId={selectedFolderId}
              onSelectFolder={setSelectedFolderId}
              selectedFilter={selectedFilter}
              onFilterChange={setSelectedFilter}
              itemCounts={itemCounts}
              sortOption={sortOption}
              onSortChange={setSortOption}
              onReset={canResetCollection ? resetCollection : undefined}
              selecting={selecting}
              onToggleSelecting={handleToggleSelecting}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
            />
          ) : undefined}
          selectedFilter={selectedFilter}
          onNavigate={(filter) => {
            setSelectedFilter(filter);
            setSelectedFolderId(null);
            setSearchQuery('');
            setSelectedTag(null);
          }}
          onOpenApps={() => setIsAppsOpen(true)}
          onNotify={(message) => setToast({ message })}
        />

        {/* Non-blocking Toast Banner */}
        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.16 }}
              className="fixed bottom-24 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] sm:w-auto sm:translate-x-0 sm:left-auto sm:bottom-auto sm:top-20 sm:right-7 z-50 max-w-sm pointer-events-none"
            >
              <div
                role="status"
                className={`pointer-events-auto px-4 py-2.5 rounded-2xl border shadow-lg flex items-center justify-between gap-3 text-xs ${
                  isDark
                    ? 'bg-[#18181B] border-zinc-800 text-zinc-100'
                    : 'bg-white border-zinc-200 text-zinc-900'
                }`}
              >
                <span className="truncate">{toast.message}</span>
                <div className="flex items-center gap-2 shrink-0">
                  {toast.undoItem && (
                    <button
                      type="button"
                      onClick={() => {
                        const restored = toast.undoItem!;
                        setItems((prev) => [restored, ...prev]);
                        setToast(null);
                        sound.pop();
                      }}
                      className="font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                    >
                      Undo
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Dismiss notification"
                    onClick={() => setToast(null)}
                    className="text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Clipboard Toast Banner */}
        <AnimatePresence>
          {clipboardNotice && (
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              className="fixed bottom-24 sm:bottom-auto sm:top-20 left-1/2 -translate-x-1/2 z-50 max-w-lg w-full px-4"
            >
              <div
                className={`p-4 rounded-2xl border shadow-xl flex items-center justify-between gap-3 text-sm ${
                  isDark
                    ? 'bg-zinc-900 border-zinc-800 text-white'
                    : 'bg-white border-zinc-200 text-zinc-900'
                }`}
              >
                <div className="flex items-center gap-3 truncate min-w-0">
                  {clipboardNotice.isDuplicate ? (
                    <AlertCircle className="w-5 h-5 text-amber-500 shrink-0" />
                  ) : (
                    <ClipboardCheck className="w-5 h-5 text-emerald-500 shrink-0" />
                  )}
                  <div className="truncate">
                    {clipboardNotice.isDuplicate ? (
                      <span>
                        Already saved: <strong>{clipboardNotice.duplicateTitle}</strong>
                      </span>
                    ) : (
                      <span>
                        Clipboard: <em>{clipboardNotice.text.slice(0, 36)}...</em>
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!clipboardNotice.isDuplicate && (
                    <button
                      onClick={() => {
                        setClipboardNotice(null);
                        handleOpenCapture('link');
                      }}
                      className={`px-3 py-1.5 rounded-xl font-medium text-xs cursor-pointer transition-colors ${
                        isDark
                          ? 'bg-white text-zinc-950 hover:bg-zinc-200'
                          : 'bg-zinc-900 text-white hover:bg-black'
                      }`}
                    >
                      Save this
                    </button>
                  )}
                  <button
                    onClick={() => setClipboardNotice(null)}
                    className="px-2.5 py-1 text-xs text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Content Area */}
        <main
          className={`flex-1 w-full collection-main ${items.length === 0 && viewMode !== 'folders' ? 'welcome-main' : ''}${fillCollection ? ' collection-main-fill' : ''}`}
        >
          {items.length === 0 && viewMode !== 'folders' ? (
            <CreativeEmptyView account={account} />
          ) : viewMode === 'folders' ? (
            <FoldersView
              items={items}
              folders={folders}
              activeFolderId={activeFolderViewId}
              searchQuery={searchQuery}
              onClearSearch={() => setSearchQuery('')}
              onSelectFolder={(folderId) => {
                if (folderId !== activeFolderViewId) setSearchQuery('');
                setActiveFolderViewId(folderId);
              }}
              onCreateFolder={handleCreateFolder}
              onRenameFolder={handleRenameFolder}
              onHomeVisibilityChange={handleFolderHomeVisibility}
              onDeleteFolder={handleDeleteFolder}
              onAssignItemsToFolder={handleAssignItemsToFolder}
              onOpenNewInFolder={(folderId) => handleOpenCapture('note', folderId)}
              onTogglePin={handleTogglePin}
              onDelete={handleDeleteItem}
              onUpdateItem={handleUpdateItem}
              onOpenImage={(url, title, sourceId) => handleOpenImage(url, title, sourceId)}
              onOpenDetail={handleOpenDetail}
              isDark={isDark}
            />
          ) : hasNoMatches ? (
            <div className="collection-no-results">
              <h2>No matching saves</h2>
              <button type="button" onClick={resetCollection}>
                Reset filters
              </button>
            </div>
          ) : (
            <>
              {viewMode === 'masonry' && (
                <MasonryGrid
                  activeId={detailItem?.id ?? wholeViewItem?.id ?? lightbox.sourceId ?? null}
                  items={gridItems}
                  folders={folders}
                  onTogglePin={handleTogglePin}
                  onDelete={handleDeleteItem}
                  onUpdateItem={handleUpdateItem}
                  onOpenImage={(url, title, sourceId) => handleOpenImage(url, title, sourceId)}
                  onOpenDetail={handleOpenDetail}
                  isDark={isDark}
                  selecting={selecting}
                  selectedIds={selectedIds}
                  onToggleSelect={toggleSelectId}
                />
              )}

              {viewMode === 'list' && (
                <ListView
                  activeId={detailItem?.id ?? wholeViewItem?.id ?? lightbox.sourceId ?? null}
                  items={filteredItems}
                  folders={folders}
                  onTogglePin={handleTogglePin}
                  onDelete={handleDeleteItem}
                  onOpenItem={handleOpenDetail}
                  isDark={isDark}
                  selecting={selecting}
                  selectedIds={selectedIds}
                  onToggleSelect={toggleSelectId}
                />
              )}

              {viewMode === 'focus' && (
                <FocusCanvasView
                  items={filteredItems}
                  onTogglePin={handleTogglePin}
                  onDelete={handleDeleteItem}
                  onUpdateItem={handleUpdateItem}
                  onOpenImage={(url, title) => handleOpenImage(url, title)}
                  onOpenDetail={handleOpenDetail}
                  isDark={isDark}
                />
              )}
            </>
          )}
        </main>

        {/* Multi-Select Batch Action Bar */}
        {selecting ? (
          <section
            aria-label="Selection actions"
            className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 px-4 max-w-xl w-full"
          >
            <div
              className={`px-4 py-3 rounded-2xl border shadow-2xl flex flex-wrap items-center justify-between gap-3 ${
                isDark
                  ? 'bg-[#18181B] border-zinc-800 text-zinc-100'
                  : 'bg-white border-zinc-200 text-zinc-900'
              }`}
            >
              <div className="flex items-center gap-2.5 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    const visible = viewMode === 'masonry' ? gridItems : filteredItems;
                    if (selectedIds.size === visible.length) {
                      setSelectedIds(new Set());
                    } else {
                      setSelectedIds(new Set(visible.map((i) => i.id)));
                    }
                  }}
                  className="inline-flex items-center gap-1.5 font-medium text-[var(--accent)] cursor-pointer"
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  <span>{selectedIds.size} selected</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <FolderDropdown
                  folders={folders}
                  selectedFolderId={null}
                  onSelectFolder={handleBatchMoveToFolder}
                  onCreateFolder={handleCreateFolder}
                  isDark={isDark}
                  emptyLabel="Move to…"
                  unassignedLabel="No folder"
                />
                <button
                  type="button"
                  disabled={!selectedIds.size}
                  onClick={handleBatchPin}
                  className="p-2 rounded-xl border border-[var(--line)] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer disabled:opacity-40"
                  title="Pin / Unpin selected"
                  aria-label="Pin or unpin selected"
                >
                  <Pin className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={!selectedIds.size}
                  onClick={handleBatchDelete}
                  className="p-2 rounded-xl border border-[var(--line)] text-rose-500 hover:bg-rose-500/10 cursor-pointer disabled:opacity-40"
                  title="Delete selected"
                  aria-label="Delete selected"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleToggleSelecting}
                  className="px-2.5 py-1.5 rounded-xl text-xs text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </section>
        ) : (
          <FloatingCaptureBar
            hidden={isDetailOpen || isWholeViewOpen || lightbox.isOpen || isAppsOpen || isSearchOpen}
            onOpenCapture={() =>
              handleOpenCapture(
                'note',
                viewMode === 'folders' ? activeFolderViewId || undefined : undefined,
              )
            }
            onQuickSave={handleQuickSave}
            onPasteLinks={() => void handlePasteLinks()}
            status={captureStatus}
          />
        )}
      </div>

      {/* Shortcut Search Palette */}
      <AnimatePresence>
        {isSearchOpen && (
          <motion.div
            className="search-palette-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={() => setIsSearchOpen(false)}
          >
            <motion.form
              className="search-palette"
              role="dialog"
              aria-modal="true"
              aria-label={
                viewMode === 'folders'
                  ? activeFolderViewId
                    ? 'Search this folder'
                    : 'Search folders'
                  : 'Search your saves'
              }
              initial={{ opacity: 0, y: -10, scale: 0.985 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.985 }}
              transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
              onClick={(event) => event.stopPropagation()}
              onSubmit={(event) => {
                event.preventDefault();
                setIsSearchOpen(false);
              }}
            >
              <div className="search-palette-row">
                <Search className="search-palette-icon" aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  id="collection-search"
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                      event.preventDefault();
                      setIsSearchOpen(false);
                    }
                  }}
                  placeholder={
                    viewMode === 'folders'
                      ? activeFolderViewId
                        ? 'Search this folder…'
                        : 'Search folders…'
                      : 'Search your saves…'
                  }
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearchQuery('')}
                    className="search-palette-clear"
                  >
                    <X aria-hidden="true" />
                  </button>
                )}
                <kbd aria-hidden="true">Esc</kbd>
              </div>
              <div className="search-palette-hint">
                <span>Type to filter live</span>
                <span>Enter to keep · Esc to close</span>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Direct capture / edit screen */}
      <AnimatePresence>
        {isCaptureOpen && (
          <CaptureSheet
            key={editingItem ? `edit-${editingItem.id}` : 'capture'}
            isOpen={isCaptureOpen}
            onClose={() => {
              setIsCaptureOpen(false);
              setEditingItem(null);
              setCaptureInitialContent('');
              setCaptureInitialTitle('');
              setCaptureFolderOverride(undefined);
            }}
            onSave={handleSaveCaptureItem}
            existingItems={items}
            folders={folders}
            onCreateFolder={handleCreateFolder}
            isDark={isDark}
            initialType={captureInitialType}
            initialFolderId={captureFolderOverride ?? (selectedFolderId || undefined)}
            initialContent={captureInitialContent}
            initialTitle={captureInitialTitle}
            editingItem={editingItem}
          />
        )}
      </AnimatePresence>

      {/* Card Detail Modal */}
      <AnimatePresence
        onExitComplete={() => {
          if (!isDetailOpen) setDetailItem(null);
        }}
      >
        {isDetailOpen && detailItem && (
          <CardDetailModal
            key={detailItem.id}
            item={detailItem}
            isOpen={isDetailOpen}
            onClose={closeDetail}
            onTogglePin={handleTogglePin}
            onDelete={handleDeleteItem}
            onUpdateItem={handleUpdateItem}
            onEdit={handleEditItem}
            onOpenImage={handleOpenImage}
            onOpenWholeView={handleOpenWholeView}
            folders={folders}
            onCreateFolder={handleCreateFolder}
            isDark={isDark}
          />
        )}
      </AnimatePresence>

      {/* Whole View */}
      <AnimatePresence
        onExitComplete={() => {
          if (!isWholeViewOpen) setWholeViewItem(null);
        }}
      >
        {isWholeViewOpen && wholeViewItem && (
          <WholeViewModal
            key={wholeViewItem.id}
            item={wholeViewItem}
            isOpen={isWholeViewOpen}
            onClose={closeWholeView}
            onTogglePin={handleTogglePin}
            onDelete={handleDeleteItem}
            onUpdateItem={handleUpdateItem}
            folders={folders}
            isDark={isDark}
          />
        )}
      </AnimatePresence>

      {/* Lightbox Modal */}
      <AnimatePresence
        onExitComplete={() => {
          if (!lightbox.isOpen) setLightbox({ isOpen: false, imageUrl: null, title: null });
        }}
      >
        {lightbox.isOpen && (
          <ImageViewerModal
            key={lightbox.sourceId ?? lightbox.imageUrl}
            sourceId={lightbox.sourceId}
            isOpen={lightbox.isOpen}
            imageUrl={lightbox.imageUrl}
            images={lightbox.images}
            initialIndex={lightbox.initialIndex}
            title={lightbox.title}
            onClose={closeLightbox}
            isDark={isDark}
          />
        )}
      </AnimatePresence>

      {/* Download / Install Apps Modal */}
      <AnimatePresence>
        {isAppsOpen && (
          <GetAppsModal
            key="get-apps"
            isOpen={isAppsOpen}
            onClose={() => setIsAppsOpen(false)}
            isDark={isDark}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export default App;
