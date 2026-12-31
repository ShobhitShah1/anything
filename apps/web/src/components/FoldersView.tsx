import React, { useId, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Folder as FolderIcon,
  FolderPlus,
  Home,
  LayoutGrid,
  List,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type { Folder, SavedItem } from '../types';
import { FolderAppIcon } from './FolderAppIcon';
import { CardItem } from './CardItem';
import { ListView } from './ListView';
import { imageSet, itemImage, itemText, matchesSaveSearch } from '../utils/itemHelpers';
import { getItemTitle } from '../utils/itemTitle';
import { sound } from '../utils/sound';

interface FoldersViewProps {
  items: SavedItem[];
  folders: Folder[];
  activeFolderId: string | null;
  searchQuery: string;
  onClearSearch: () => void;
  onSelectFolder: (folderId: string | null) => void;
  onCreateFolder: (name: string, parentId?: string) => Folder;
  onRenameFolder: (folderId: string, name: string) => void;
  onHomeVisibilityChange: (folderId: string, visible: boolean) => void;
  onDeleteFolder: (folderId: string) => void;
  onAssignItemsToFolder: (itemIds: string[], folderId: string) => void;
  onOpenNewInFolder: (folderId: string) => void;
  onTogglePin: (id: string) => void;
  onDelete: (id: string) => void;
  onUpdateItem: (updated: SavedItem) => void;
  onOpenImage: (imageUrl: string, title: string, sourceId?: string) => void;
  onOpenDetail: (item: SavedItem) => void;
  isDark: boolean;
}

type FolderSort = 'name' | 'saves' | 'recent';

function getFolderTone(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = (hash * 31 + id.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 4;
}

function getItemDomainLabel(item: SavedItem): string {
  if (item.type === 'link') {
    if (item.domain) return item.domain.replace(/^www\./i, '');
    try {
      return new URL(item.url).hostname.replace(/^www\./i, '');
    } catch {
      return 'Link';
    }
  }
  if (item.type === 'code') return item.language || 'Code';
  if (item.type === 'markdown') return 'Markdown';
  if (item.type === 'x_post') return item.authorHandle ? `@${item.authorHandle.replace(/^@/, '')}` : 'X Post';
  if (item.type === 'reddit_post') return item.subreddit || 'Reddit';
  if (item.type === 'instagram_post') return item.handle ? `@${item.handle.replace(/^@/, '')}` : 'Instagram';
  return 'Note';
}

function getFolderMetaSummary(saveCount: number, childCount: number, showOnHome?: boolean): string {
  const parts: string[] = [];
  if (saveCount === 0 && childCount === 0) {
    parts.push('Empty');
  } else {
    parts.push(`${saveCount} ${saveCount === 1 ? 'save' : 'saves'}`);
    if (childCount > 0) {
      parts.push(`${childCount} ${childCount === 1 ? 'subfolder' : 'subfolders'}`);
    }
  }
  if (showOnHome) parts.push('On Home');
  return parts.join(' · ');
}

function getPreviewImages(saves: SavedItem[]): string[] {
  const sources = saves
    .flatMap((item) =>
      item.type === 'image' ? imageSet(item).map((img) => img.url) : [itemImage(item)],
    )
    .filter((uri): uri is string => Boolean(uri));
  return [...new Set(sources)].slice(0, 3);
}

export const FoldersView: React.FC<FoldersViewProps> = ({
  items,
  folders,
  activeFolderId,
  searchQuery,
  onClearSearch,
  onSelectFolder,
  onCreateFolder,
  onRenameFolder,
  onHomeVisibilityChange,
  onDeleteFolder,
  onAssignItemsToFolder,
  onOpenNewInFolder,
  onTogglePin,
  onDelete,
  onUpdateItem,
  onOpenImage,
  onOpenDetail,
  isDark,
}) => {
  const query = searchQuery.trim().toLowerCase();
  const [folderLayout, setFolderLayout] = useState<'grid' | 'list'>('grid');
  const [browserLayout, setBrowserLayout] = useState<'grid' | 'list'>('grid');
  const [sortBy, setSortBy] = useState<FolderSort>('name');
  const [formState, setFormState] = useState<{
    mode: 'create' | 'rename';
    folder?: Folder;
    parentId?: string;
  } | null>(null);
  const [folderNameInput, setFolderNameInput] = useState('');
  const [deletingFolder, setDeletingFolder] = useState<Folder | null>(null);
  const folderOptionsPrefix = useId();
  const [addingExisting, setAddingExisting] = useState(false);
  const [existingQuery, setExistingQuery] = useState('');
  const [pickedItemIds, setPickedItemIds] = useState<string[]>([]);

  const activeFolder = useMemo(
    () => folders.find((f) => f.id === activeFolderId) || null,
    [folders, activeFolderId],
  );

  const breadcrumbs = useMemo(() => {
    const chain: Folder[] = [];
    const seen = new Set<string>();
    let cursor = activeFolder;
    while (cursor && !seen.has(cursor.id)) {
      chain.unshift(cursor);
      seen.add(cursor.id);
      cursor = cursor.parentId ? folders.find((f) => f.id === cursor!.parentId) || null : null;
    }
    return chain;
  }, [activeFolder, folders]);

  const itemsByFolder = useMemo(() => {
    const map = new Map<string, SavedItem[]>();
    for (const item of items) {
      if (!item.folderId) continue;
      const list = map.get(item.folderId) || [];
      list.push(item);
      map.set(item.folderId, list);
    }
    return map;
  }, [items]);

  const childCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const folder of folders) {
      if (folder.parentId) {
        map.set(folder.parentId, (map.get(folder.parentId) || 0) + 1);
      }
    }
    return map;
  }, [folders]);

  const lastActivityByFolder = useMemo(() => {
    const map = new Map<string, number>();
    for (const folder of folders) {
      map.set(folder.id, folder.createdAt || 0);
    }
    for (const item of items) {
      if (!item.folderId) continue;
      const prev = map.get(item.folderId) || 0;
      if (item.createdAt > prev) map.set(item.folderId, item.createdAt);
    }
    return map;
  }, [folders, items]);

  const visibleFolders = useMemo(() => {
    const filtered = folders.filter(
      (folder) =>
        (activeFolder ? folder.parentId === activeFolder.id : !folder.parentId) &&
        (!query || folder.name.toLowerCase().includes(query)),
    );
    return filtered.sort((a, b) => {
      if (sortBy === 'saves') {
        const diff = (itemsByFolder.get(b.id)?.length || 0) - (itemsByFolder.get(a.id)?.length || 0);
        if (diff !== 0) return diff;
      } else if (sortBy === 'recent') {
        const diff = (lastActivityByFolder.get(b.id) || 0) - (lastActivityByFolder.get(a.id) || 0);
        if (diff !== 0) return diff;
      }
      return a.name.localeCompare(b.name);
    });
  }, [folders, activeFolder, query, sortBy, itemsByFolder, lastActivityByFolder]);

  const collectionStats = useMemo(() => {
    const topLevelCount = folders.filter((f) => !f.parentId).length;
    const nestedCount = folders.length - topLevelCount;
    const filedSavesCount = items.reduce((count, item) => (item.folderId ? count + 1 : count), 0);
    return { topLevelCount, nestedCount, filedSavesCount };
  }, [folders, items]);

  const folderItems = useMemo(() => {
    if (!activeFolder) return [];
    return (itemsByFolder.get(activeFolder.id) || [])
      .filter((item) => matchesSaveSearch(item, query))
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.createdAt - a.createdAt);
  }, [itemsByFolder, activeFolder, query]);

  const availableExisting = useMemo(() => {
    if (!activeFolder) return [];
    const q = existingQuery.trim().toLowerCase();
    return items
      .filter((item) => item.folderId !== activeFolder.id)
      .filter((item) =>
        q
          ? `${item.title} ${item.tags.join(' ')} ${item.type}`.toLowerCase().includes(q)
          : true,
      )
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.createdAt - a.createdAt);
  }, [items, activeFolder, existingQuery]);

  const openCreate = (parentId?: string) => {
    setFormState({ mode: 'create', parentId });
    setFolderNameInput('');
  };

  const openRename = (folder: Folder) => {
    setFormState({ mode: 'rename', folder });
    setFolderNameInput(folder.name);
  };

  const submitForm = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = folderNameInput.trim();
    if (!trimmed || !formState) return;
    sound.save();
    if (formState.mode === 'rename' && formState.folder) {
      onRenameFolder(formState.folder.id, trimmed);
    } else {
      onCreateFolder(trimmed, formState.parentId);
    }
    setFormState(null);
    setFolderNameInput('');
  };

  const renderFolderActions = (folder: Folder) => (
    <div className="folder-tile-actions">
      <button
        type="button"
        aria-label={`Options for ${folder.name}`}
        popoverTarget={`${folderOptionsPrefix}-${folder.id}`}
        className="folder-tile-menu-trigger"
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>

      <div
        id={`${folderOptionsPrefix}-${folder.id}`}
        popover="auto"
        aria-label={`Options for ${folder.name}`}
        className="folder-actions-menu anchored-dropdown"
      >
        <button
          type="button"
          popoverTarget={`${folderOptionsPrefix}-${folder.id}`}
          popoverTargetAction="hide"
          onClick={() => {
            sound.click();
            onHomeVisibilityChange(folder.id, folder.showOnHome !== true);
          }}
          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer whitespace-nowrap"
        >
          <Home className="w-3.5 h-3.5 shrink-0" />
          <span>{folder.showOnHome === true ? 'Remove from Home' : 'Add to Home'}</span>
        </button>
        <button
          type="button"
          popoverTarget={`${folderOptionsPrefix}-${folder.id}`}
          popoverTargetAction="hide"
          onClick={() => openRename(folder)}
          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer whitespace-nowrap"
        >
          <Pencil className="w-3.5 h-3.5 shrink-0" />
          <span>Rename folder</span>
        </button>
        <button
          type="button"
          popoverTarget={`${folderOptionsPrefix}-${folder.id}`}
          popoverTargetAction="hide"
          onClick={() => setDeletingFolder(folder)}
          className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-rose-500 hover:bg-rose-500/10 cursor-pointer whitespace-nowrap"
        >
          <Trash2 className="w-3.5 h-3.5 shrink-0" />
          <span>Remove folder</span>
        </button>
      </div>
    </div>
  );

  const renderFolderTile = (folder: Folder, index: number) => {
    const saves = itemsByFolder.get(folder.id) || [];
    const childCount = childCounts.get(folder.id) || 0;
    const previewImages = getPreviewImages(saves);
    const thought = saves.find((item) => item.type !== 'secret' && item.type !== 'credential');
    const tone = getFolderTone(folder.id);
    const indexLabel = String(index + 1).padStart(2, '0');
    const hasImages = previewImages.length > 0;
    const hasThought = !hasImages && Boolean(thought);
    const hasNested = childCount > 0;
    const stateClass = hasImages
      ? 'is-media'
      : hasThought
        ? 'is-editorial'
        : hasNested
          ? 'is-nested'
          : 'is-empty';

    const excerpt = thought
      ? (thought.type === 'code' ? thought.code : itemText(thought)) || getItemTitle(thought)
      : '';

    return (
      <div key={folder.id} className={`folder-tile ${stateClass}`} data-tone={tone}>
        <button
          type="button"
          className="folder-tile-open"
          aria-labelledby={`${folderOptionsPrefix}-name-${folder.id}`}
          aria-describedby={`${folderOptionsPrefix}-count-${folder.id}`}
          onClick={() => {
            sound.click();
            onSelectFolder(folder.id);
          }}
        >
          <span className="folder-folio" aria-hidden="true">
            {hasImages && (
              <span
                className="folder-aura"
                style={{ backgroundImage: `url("${previewImages[0]}")` }}
              />
            )}

            <span className="folder-back">
              <span className="folder-tab-row">
                <span className="folder-tab-ear">
                  <span className="folder-tab-index">{indexLabel}</span>
                  {folder.showOnHome && <span className="folder-tab-dot" />}
                </span>
                <svg
                  className="folder-tab-curve"
                  viewBox="0 0 18 15"
                  fill="none"
                  focusable="false"
                >
                  <path
                    d="M0 0C5.2 0 8.2 15 18 15H0V0Z"
                    fill="currentColor"
                  />
                  <path
                    d="M0 0.5C5.2 0.5 8.2 14.5 18 14.5"
                    stroke="var(--folio-rim)"
                    strokeWidth="1"
                  />
                </svg>
              </span>
              <span className="folder-back-body" />
            </span>

            {/* Peeking archival layers emerging from behind the front sleeve */}
            <span className="folder-peeks">
              {hasImages ? (
                <>
                  {previewImages.length >= 3 && (
                    <span className="folder-peek-print is-far">
                      <img src={previewImages[2]} alt="" loading="lazy" decoding="async" />
                    </span>
                  )}
                  {previewImages.length >= 2 ? (
                    <span className="folder-peek-print is-mid">
                      <img src={previewImages[1]} alt="" loading="lazy" decoding="async" />
                    </span>
                  ) : (
                    <span className="folder-peek-slip is-ruled" />
                  )}
                  {hasNested && <span className="folder-peek-subtab" />}
                </>
              ) : hasThought ? (
                <>
                  {saves.length > 1 && <span className="folder-peek-slip is-back-sheet" />}
                  {hasNested && <span className="folder-peek-subtab" />}
                  <span className={`folder-peek-slip is-active-note${thought?.type === 'code' ? ' is-code' : ''}`}>
                    <span className="folder-slip-kicker">
                      {thought ? getItemDomainLabel(thought) : 'Note'}
                    </span>
                    <span className="folder-slip-lines" />
                  </span>
                </>
              ) : hasNested ? (
                <>
                  <span className="folder-peek-subfolder">
                    <span className="folder-peek-subfolder-tab" />
                  </span>
                </>
              ) : (
                <span className="folder-peek-slip is-ruled" />
              )}
            </span>

            {/* Sculptural front matte pocket */}
            <span className="folder-pocket">
              {hasImages ? (
                <span className="folder-pocket-media">
                  <img src={previewImages[0]} alt="" loading="lazy" decoding="async" />
                  <span className="folder-pocket-sheen" />
                </span>
              ) : hasThought && thought ? (
                <span className={`folder-pocket-editorial${thought.type === 'code' ? ' is-code' : ''}`}>
                  <span className="folder-editorial-kicker">
                    {getItemDomainLabel(thought)}
                  </span>
                  <span className="folder-editorial-excerpt">
                    {excerpt}
                  </span>
                  <span className="folder-editorial-rule" />
                </span>
              ) : (
                <span className="folder-pocket-calm">
                  <span className="folder-pocket-brand">
                    <FolderAppIcon folder={folder} className="folder-pocket-brand-icon" />
                  </span>
                </span>
              )}
            </span>
          </span>

          <span className="folder-tile-caption">
            <span
              className="folder-tile-name"
              id={`${folderOptionsPrefix}-name-${folder.id}`}
              title={folder.name}
            >
              {folder.name}
            </span>
            <span className="folder-tile-count" id={`${folderOptionsPrefix}-count-${folder.id}`}>
              {getFolderMetaSummary(saves.length, childCount, folder.showOnHome)}
            </span>
          </span>
        </button>

        {renderFolderActions(folder)}
      </div>
    );
  };

  const renderFolderListRow = (folder: Folder, index: number) => {
    const saves = itemsByFolder.get(folder.id) || [];
    const childCount = childCounts.get(folder.id) || 0;
    const previewImages = getPreviewImages(saves);
    const indexLabel = String(index + 1).padStart(2, '0');

    return (
      <div key={folder.id} className="folder-list-row">
        <button
          type="button"
          className="folder-list-open"
          aria-labelledby={`${folderOptionsPrefix}-name-${folder.id}`}
          aria-describedby={`${folderOptionsPrefix}-count-${folder.id}`}
          onClick={() => {
            sound.click();
            onSelectFolder(folder.id);
          }}
        >
          <span className="folder-list-index">{indexLabel}</span>
          <span className="folder-list-thumb" aria-hidden="true">
            {previewImages[0] ? (
              <img src={previewImages[0]} alt="" loading="lazy" decoding="async" />
            ) : (
              <FolderAppIcon folder={folder} className="w-5 h-5" />
            )}
          </span>
          <span className="folder-list-title-wrap">
            <span
              className="folder-tile-name"
              id={`${folderOptionsPrefix}-name-${folder.id}`}
              title={folder.name}
            >
              {folder.name}
            </span>
            {folder.showOnHome && <span className="folder-list-badge">Home</span>}
          </span>
          <span className="folder-list-meta" id={`${folderOptionsPrefix}-count-${folder.id}`}>
            <span>
              {saves.length} {saves.length === 1 ? 'save' : 'saves'}
            </span>
            <span className="folder-list-sub">
              {childCount > 0
                ? `${childCount} ${childCount === 1 ? 'subfolder' : 'subfolders'}`
                : '—'}
            </span>
          </span>
          <ArrowUpRight className="folder-list-arrow w-4 h-4" aria-hidden="true" />
        </button>

        {renderFolderActions(folder)}
      </div>
    );
  };

  return (
    <div className="folder-browser">
      {/* Top Bar */}
      {!activeFolder ? (
        <div className="folder-browser-heading">
          <div className="folder-browser-title">
            <h1>Folders</h1>
            {folders.length > 0 && (
              <p className="folder-browser-summary">
                {collectionStats.topLevelCount}{' '}
                {collectionStats.topLevelCount === 1 ? 'folder' : 'folders'}
                {collectionStats.nestedCount > 0 && ` · ${collectionStats.nestedCount} nested`}
                {collectionStats.filedSavesCount > 0 &&
                  ` · ${collectionStats.filedSavesCount} ${collectionStats.filedSavesCount === 1 ? 'save' : 'saves'}`}
              </p>
            )}
          </div>

          <div className="folder-browser-controls">
            {folders.length > 1 && (
              <div className="folder-sort-group" role="group" aria-label="Sort folders">
                {([
                  ['name', 'A–Z'],
                  ['saves', 'Saves'],
                  ['recent', 'Recent'],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={sortBy === key}
                    onClick={() => {
                      sound.click();
                      setSortBy(key);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {folders.length > 0 && (
              <div className="mind-view-toggle folder-layout-toggle" role="group" aria-label="Folder layout">
                <button
                  type="button"
                  aria-label="Folder grid view"
                  aria-pressed={browserLayout === 'grid'}
                  onClick={() => {
                    sound.click();
                    setBrowserLayout('grid');
                  }}
                >
                  <LayoutGrid />
                </button>
                <button
                  type="button"
                  aria-label="Folder list view"
                  aria-pressed={browserLayout === 'list'}
                  onClick={() => {
                    sound.click();
                    setBrowserLayout('list');
                  }}
                >
                  <List />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => openCreate(undefined)}
              className="mind-save-button"
            >
              <FolderPlus />
              <span>New folder</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="folder-detail">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <button
                type="button"
                onClick={() => {
                  sound.click();
                  onSelectFolder(activeFolder.parentId || null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer transition-colors ${
                  isDark
                    ? 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                    : 'bg-white border-zinc-200 text-zinc-700 hover:text-black'
                }`}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{activeFolder.parentId ? 'Parent folder' : 'All folders'}</span>
              </button>

              <nav aria-label="Folder breadcrumbs" className="flex flex-wrap min-w-0 items-center gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => onSelectFolder(null)}
                  className="text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                >
                  Folders
                </button>
                {breadcrumbs.map((crumb, idx) => (
                  <React.Fragment key={crumb.id}>
                    <span className="text-[var(--muted)]">/</span>
                    <button
                      type="button"
                      onClick={() => onSelectFolder(crumb.id)}
                      className={`inline-flex min-w-0 items-center gap-1.5 text-left cursor-pointer ${
                        idx === breadcrumbs.length - 1
                          ? 'font-semibold text-[var(--ink)]'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <FolderAppIcon folder={crumb} className="w-3.5 h-3.5" />
                      <span className="wrap-anywhere">{crumb.name}</span>
                    </button>
                  </React.Fragment>
                ))}
              </nav>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setPickedItemIds([]);
                  setExistingQuery('');
                  setAddingExisting(true);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer transition-colors ${
                  isDark
                    ? 'bg-zinc-900 border-zinc-800 text-zinc-200 hover:bg-zinc-800'
                    : 'bg-white border-zinc-200 text-zinc-800 hover:bg-zinc-50'
                }`}
              >
                <FolderIcon className="w-3.5 h-3.5" />
                <span>Add existing</span>
              </button>

              <button
                type="button"
                onClick={() => openCreate(activeFolder.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border cursor-pointer transition-colors ${
                  isDark
                    ? 'bg-zinc-900 border-zinc-800 text-zinc-200 hover:bg-zinc-800'
                    : 'bg-white border-zinc-200 text-zinc-800 hover:bg-zinc-50'
                }`}
              >
                <FolderPlus className="w-3.5 h-3.5" />
                <span>New subfolder</span>
              </button>

              <button
                type="button"
                onClick={() => onOpenNewInFolder(activeFolder.id)}
                className="mind-save-button"
              >
                <Plus />
                <span>New find</span>
              </button>
            </div>
          </div>

          <label className="folder-home-setting">
            <input
              type="checkbox"
              role="switch"
              checked={activeFolder.showOnHome === true}
              onChange={(event) => onHomeVisibilityChange(activeFolder.id, event.target.checked)}
            />
            Show on Home
          </label>

          {/* Subfolders Section */}
          {visibleFolders.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wider uppercase text-[var(--muted)]">
                  Subfolders · {visibleFolders.length}
                </span>
              </div>
              <div className="folder-grid">
                {visibleFolders.map(renderFolderTile)}
              </div>
            </div>
          )}

          {/* Folder Saves Header */}
          <div className="flex items-center justify-between pt-2">
            <span className="text-[11px] font-semibold tracking-wider uppercase text-[var(--muted)]">
              Saves · {folderItems.length}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Folder grid view"
                aria-pressed={folderLayout === 'grid'}
                onClick={() => setFolderLayout('grid')}
                className={`p-1.5 rounded-lg cursor-pointer ${
                  folderLayout === 'grid'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--muted)]'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Folder list view"
                aria-pressed={folderLayout === 'list'}
                onClick={() => setFolderLayout('list')}
                className={`p-1.5 rounded-lg cursor-pointer ${
                  folderLayout === 'list'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--muted)]'
                }`}
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>

          {folderItems.length === 0 ? (
            <div className="collection-no-results">
              <h2>{query ? 'No matching saves' : 'No saves in this folder yet'}</h2>
              {query && <button type="button" onClick={onClearSearch}>Clear search</button>}
            </div>
          ) : folderLayout === 'list' ? (
            <ListView
              items={folderItems}
              folders={folders}
              onTogglePin={onTogglePin}
              onDelete={onDelete}
              onOpenItem={onOpenDetail}
              isDark={isDark}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 items-start">
              {folderItems.map((item) => (
                <CardItem
                  key={item.id}
                  item={item}
                  folderName={activeFolder.name}
                  onTogglePin={onTogglePin}
                  onDelete={onDelete}
                  onUpdateItem={onUpdateItem}
                  onOpenImage={onOpenImage}
                  onOpenDetail={onOpenDetail}
                  isDark={isDark}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Top-Level Folders Collection */}
      {!activeFolder && (
        <>
          {visibleFolders.length === 0 ? (
            <div className="collection-no-results">
              <h2>{query ? 'No matching folders' : 'No folders yet'}</h2>
              <button type="button" onClick={() => (query ? onClearSearch() : openCreate(undefined))}>
                {query ? 'Clear search' : 'Create a folder'}
              </button>
            </div>
          ) : browserLayout === 'list' ? (
            <div className="folder-list" role="list">
              {visibleFolders.map(renderFolderListRow)}
            </div>
          ) : (
            <div className="folder-grid">
              {visibleFolders.map(renderFolderTile)}
              {!query && (
                <button
                  type="button"
                  className="folder-tile folder-new-slot"
                  onClick={() => {
                    sound.click();
                    openCreate(undefined);
                  }}
                >
                  <span className="folder-new-folio" aria-hidden="true">
                    <span className="folder-new-tab" />
                    <span className="folder-new-body">
                      <span className="folder-new-plus">
                        <Plus className="w-4 h-4" strokeWidth={1.6} />
                      </span>
                      <span className="folder-new-label">New folder</span>
                    </span>
                  </span>
                </button>
              )}
            </div>
          )}
        </>
      )}

      {/* Create / Rename Folder Modal */}
      {formState && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          onClick={() => setFormState(null)}
        >
          <form
            onSubmit={submitForm}
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-2xl border p-5 space-y-4 shadow-2xl ${
              isDark ? 'bg-[#18181B] border-zinc-800 text-white' : 'bg-white border-zinc-200 text-zinc-900'
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">
                {formState.mode === 'rename'
                  ? 'Rename folder'
                  : formState.parentId
                    ? 'New subfolder'
                    : 'New folder'}
              </h3>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setFormState(null)}
                className="p-1 text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              autoFocus
              maxLength={80}
              value={folderNameInput}
              onChange={(e) => setFolderNameInput(e.target.value)}
              placeholder="Give it a name…"
              className={`w-full px-3.5 py-2.5 rounded-xl text-sm border focus:outline-none ${
                isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-zinc-50 border-zinc-300 text-zinc-900'
              }`}
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFormState(null)}
                className="px-3.5 py-2 rounded-xl text-xs text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!folderNameInput.trim()}
                className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-40 ${
                  isDark ? 'bg-white text-zinc-950' : 'bg-zinc-900 text-white'
                }`}
              >
                {formState.mode === 'rename' ? 'Save name' : 'Create folder'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Folder Confirmation */}
      {deletingFolder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          onClick={() => setDeletingFolder(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-sm rounded-2xl border p-5 space-y-4 shadow-2xl ${
              isDark ? 'bg-[#18181B] border-zinc-800 text-white' : 'bg-white border-zinc-200 text-zinc-900'
            }`}
          >
            <div className="space-y-1.5">
              <h3 className="text-base font-semibold">Remove “{deletingFolder.name}”?</h3>
              <p className="text-xs text-[var(--muted)] leading-relaxed">
                Its finds and subfolders will stay safe and move up one level.
              </p>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingFolder(null)}
                className="px-3.5 py-2 rounded-xl text-xs text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  sound.delete();
                  onDeleteFolder(deletingFolder.id);
                  if (activeFolderId === deletingFolder.id) {
                    onSelectFolder(deletingFolder.parentId || null);
                  }
                  setDeletingFolder(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
              >
                Remove folder
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Existing Finds Modal */}
      {addingExisting && activeFolder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
          onClick={() => setAddingExisting(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-lg max-h-[80vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden ${
              isDark ? 'bg-[#18181B] border-zinc-800 text-white' : 'bg-white border-zinc-200 text-zinc-900'
            }`}
          >
            <div className="p-4 border-b border-[var(--line)] flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold">Add existing finds</h3>
                <p className="text-xs text-[var(--muted)]">Move items into {activeFolder.name}</p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setAddingExisting(false)}
                className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-[var(--line)]">
              <input
                type="search"
                value={existingQuery}
                onChange={(e) => setExistingQuery(e.target.value)}
                placeholder="Search your finds…"
                className={`w-full px-3 py-2 rounded-xl text-xs border focus:outline-none ${
                  isDark ? 'bg-zinc-900 border-zinc-700 text-white' : 'bg-zinc-50 border-zinc-200 text-zinc-900'
                }`}
              />
            </div>

            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {availableExisting.length === 0 ? (
                <p className="text-center text-xs text-[var(--muted)] py-10">
                  {existingQuery ? 'No matching finds.' : 'All your finds are already in this folder.'}
                </p>
              ) : (
                availableExisting.map((item) => {
                  const checked = pickedItemIds.includes(item.id);
                  const thumb = itemImage(item);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() =>
                        setPickedItemIds((prev) =>
                          prev.includes(item.id)
                            ? prev.filter((id) => id !== item.id)
                            : [...prev, item.id],
                        )
                      }
                      className={`w-full flex items-center gap-3 p-2.5 rounded-xl text-left cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[var(--accent-soft)]/50'
                          : 'hover:bg-black/5 dark:hover:bg-white/5'
                      }`}
                    >
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 ${
                          checked
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                            : 'border-[var(--muted)]'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </span>
                      {thumb && (
                        <img
                          src={thumb}
                          alt=""
                          className="w-10 h-10 rounded-lg object-cover shrink-0 bg-zinc-200 dark:bg-zinc-800"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium truncate">{getItemTitle(item) || 'Untitled'}</p>
                        <p className="text-[11px] text-[var(--muted)] capitalize">
                          {item.type.replace('_', ' ')}
                          {item.isPinned ? ' · Pinned' : ''}
                        </p>
                      </div>
                      <ArrowUpRight className="w-3.5 h-3.5 text-[var(--muted)] shrink-0" />
                    </button>
                  );
                })
              )}
            </div>

            <div className="p-3 border-t border-[var(--line)] flex items-center justify-between">
              <span className="text-xs text-[var(--muted)]">
                {pickedItemIds.length} selected
              </span>
              <button
                type="button"
                disabled={!pickedItemIds.length}
                onClick={() => {
                  onAssignItemsToFolder(pickedItemIds, activeFolder.id);
                  sound.save();
                  setAddingExisting(false);
                }}
                className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-40 ${
                  isDark ? 'bg-white text-zinc-950' : 'bg-zinc-900 text-white'
                }`}
              >
                Add {pickedItemIds.length || ''} {pickedItemIds.length === 1 ? 'find' : 'finds'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
