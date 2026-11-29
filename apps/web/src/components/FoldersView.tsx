import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Folder as FolderIcon,
  FolderPlus,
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
import { CollectionAd } from './CollectionAd';
import { imageSet, itemImage, itemText, matchesSaveSearch } from '../utils/itemHelpers';
import { getItemTitle } from '../utils/itemTitle';
import { injectFeedAd } from '../utils/adEligibility';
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

export const FoldersView: React.FC<FoldersViewProps> = ({
  items,
  folders,
  activeFolderId,
  searchQuery,
  onClearSearch,
  onSelectFolder,
  onCreateFolder,
  onRenameFolder,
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
  const [formState, setFormState] = useState<{
    mode: 'create' | 'rename';
    folder?: Folder;
    parentId?: string;
  } | null>(null);
  const [folderNameInput, setFolderNameInput] = useState('');
  const [deletingFolder, setDeletingFolder] = useState<Folder | null>(null);
  const [menuFolderId, setMenuFolderId] = useState<string | null>(null);
  const [addingExisting, setAddingExisting] = useState(false);
  const [existingQuery, setExistingQuery] = useState('');
  const [pickedItemIds, setPickedItemIds] = useState<string[]>([]);
  const [adSeed] = useState(() => 0.42);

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

  const visibleFolders = useMemo(
    () => folders
      .filter((folder) =>
        (activeFolder ? folder.parentId === activeFolder.id : !folder.parentId) &&
        (!query || folder.name.toLowerCase().includes(query)),
      )
      .sort((a, b) => a.name.localeCompare(b.name)),
    [folders, activeFolder, query],
  );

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

  const folderGridEntries = useMemo(
    () => injectFeedAd(visibleFolders, !activeFolder && !query && visibleFolders.length > 0, adSeed),
    [visibleFolders, activeFolder, query, adSeed],
  );

  const folderItemsFeed = useMemo(
    () => injectFeedAd(folderItems, Boolean(activeFolder) && !query && folderItems.length > 0, adSeed + 0.17),
    [folderItems, activeFolder, query, adSeed],
  );

  const openCreate = (parentId?: string) => {
    setFormState({ mode: 'create', parentId });
    setFolderNameInput('');
    setMenuFolderId(null);
  };

  const openRename = (folder: Folder) => {
    setFormState({ mode: 'rename', folder });
    setFolderNameInput(folder.name);
    setMenuFolderId(null);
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

  const renderFolderTile = (folder: Folder) => {
    const saves = itemsByFolder.get(folder.id) || [];
    const childCount = childCounts.get(folder.id) || 0;
    const previewImages = saves
      .flatMap((item) =>
        item.type === 'image' ? imageSet(item).map((img) => img.url) : [itemImage(item)],
      )
      .filter((uri): uri is string => Boolean(uri))
      .slice(0, 3);
    const thought = saves.find((item) => item.type !== 'secret' && item.type !== 'credential');

    return (
      <div key={folder.id} className="group relative flex flex-col">
        <button
          type="button"
          onClick={() => {
            sound.click();
            setMenuFolderId(null);
            onSelectFolder(folder.id);
          }}
          className="text-left w-full cursor-pointer"
        >
          <div className="relative h-40">
            {/* Folder tab */}
            <div
              className="absolute top-0 left-3 w-14 h-5 rounded-t-xl"
              style={{ background: isDark ? '#1d2028' : '#e6e8ef' }}
            />
            <div
              className="absolute top-2 left-1.5 right-1.5 bottom-1 rounded-2xl"
              style={{ background: isDark ? '#191c23' : '#eceef4' }}
            />
            <div
              className={`absolute top-4 inset-x-0 bottom-0 rounded-[18px] p-2.5 border flex gap-1.5 overflow-hidden transition-colors ${
                isDark
                  ? 'bg-[#16171b] border-zinc-800 group-hover:border-zinc-700'
                  : 'bg-white border-[#dfe3e9] group-hover:border-[#bec6d5]'
              }`}
            >
              {previewImages.length > 0 ? (
                <>
                  <img
                    src={previewImages[0]}
                    alt=""
                    className="flex-1 min-w-0 h-full object-cover rounded-xl bg-zinc-100 dark:bg-zinc-900"
                  />
                  {previewImages.length > 1 && (
                    <div className="w-[38%] flex flex-col gap-1.5">
                      {previewImages.slice(1).map((uri, idx) => (
                        <img
                          key={idx}
                          src={uri}
                          alt=""
                          className="flex-1 min-h-0 w-full object-cover rounded-lg bg-zinc-100 dark:bg-zinc-900"
                        />
                      ))}
                    </div>
                  )}
                </>
              ) : thought ? (
                <div className="flex-1 flex flex-col justify-center gap-2 p-2 overflow-hidden">
                  <p className="font-serif text-[15px] leading-snug line-clamp-3 text-[var(--ink)]">
                    {itemText(thought) || getItemTitle(thought)}
                  </p>
                  <div className="h-0.5 w-6 bg-[var(--line)]" />
                </div>
              ) : (
                <div className="flex-1 flex flex-col items-center justify-center gap-2">
                  <FolderAppIcon folder={folder} className="w-7 h-7" />
                  <span className="text-[11px] text-[var(--muted)]">
                    {childCount
                      ? `${childCount} ${childCount === 1 ? 'subfolder' : 'subfolders'}`
                      : saves.length
                        ? 'Kept just for you'
                        : 'Room for a good find'}
                  </span>
                </div>
              )}
            </div>
          </div>
        </button>

        <div className="flex items-start justify-between gap-2 mt-2.5 px-1">
          <button
            type="button"
            onClick={() => {
              sound.click();
              onSelectFolder(folder.id);
            }}
            className="min-w-0 flex-1 text-left cursor-pointer"
          >
            <h3 className="text-sm font-medium text-[var(--ink)] truncate">{folder.name}</h3>
            <p className="text-[11px] text-[var(--muted)] mt-0.5">
              {childCount ? `${childCount} ${childCount === 1 ? 'subfolder' : 'subfolders'} · ` : ''}
              {saves.length} {saves.length === 1 ? 'find' : 'finds'}
            </p>
          </button>

          <div className="relative">
            <button
              type="button"
              aria-label={`Options for ${folder.name}`}
              onClick={(e) => {
                e.stopPropagation();
                setMenuFolderId((prev) => (prev === folder.id ? null : folder.id));
              }}
              className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {menuFolderId === folder.id && (
              <div
                className={`absolute right-0 bottom-full mb-1 w-40 rounded-xl border p-1 shadow-xl z-30 ${
                  isDark
                    ? 'bg-[#18181B] border-zinc-800 text-zinc-200'
                    : 'bg-white border-zinc-200 text-zinc-800'
                }`}
              >
                <button
                  type="button"
                  onClick={() => openRename(folder)}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Rename folder</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuFolderId(null);
                    setDeletingFolder(folder);
                  }}
                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove folder</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="w-full space-y-6 pb-24">
      {/* Top Bar */}
      {!activeFolder ? (
        <div className="flex items-center justify-end">
          <button
            type="button"
            onClick={() => openCreate(undefined)}
            className="mind-save-button"
          >
            <FolderPlus />
            <span>New folder</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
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

              <nav aria-label="Folder breadcrumbs" className="flex items-center gap-1.5 text-xs">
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
                      className={`inline-flex items-center gap-1.5 cursor-pointer ${
                        idx === breadcrumbs.length - 1
                          ? 'font-semibold text-[var(--ink)]'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <FolderAppIcon folder={crumb} className="w-3.5 h-3.5" />
                      <span>{crumb.name}</span>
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

          {/* Subfolders Section */}
          {visibleFolders.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold tracking-wider uppercase text-[var(--muted)]">
                  Subfolders · {visibleFolders.length}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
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

          {folderItems.length === 0 && query ? (
            <p className="py-10 text-center text-sm text-[var(--muted)]">No matching saves in this folder.</p>
          ) : folderItems.length === 0 ? (
            <div className="text-center py-14 space-y-3 border border-dashed border-[var(--line)] rounded-2xl">
              <p className="font-serif text-2xl text-[var(--ink)]">A place for your next find.</p>
              <p className="text-xs text-[var(--muted)] max-w-sm mx-auto">
                Save a find here, add existing items, or create a subfolder to keep related things together.
              </p>
              <div className="pt-2">
                <CollectionAd isDark={isDark} compact />
              </div>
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
              {folderItemsFeed.entries.map((entry) =>
                entry.kind === 'ad' ? (
                  <CollectionAd key={entry.id} isDark={isDark} />
                ) : (
                  <CardItem
                    key={entry.id}
                    item={entry.item}
                    folderName={activeFolder.name}
                    onTogglePin={onTogglePin}
                    onDelete={onDelete}
                    onUpdateItem={onUpdateItem}
                    onOpenImage={onOpenImage}
                    onOpenDetail={onOpenDetail}
                    isDark={isDark}
                  />
                ),
              )}
            </div>
          )}
        </div>
      )}

      {/* Top-Level Folders Grid */}
      {!activeFolder && (
        <>
          {visibleFolders.length === 0 ? (
            <div className="collection-no-results">
              <h2>{query ? 'No folders named that.' : 'Good finds belong together.'}</h2>
              <p>
                {query
                  ? 'Try another word, or create a new folder.'
                  : 'Create a folder for a project, a place, or something you love.'}
              </p>
              <button type="button" onClick={() => (query ? onClearSearch() : openCreate(undefined))}>
                {query ? 'Clear search' : 'Create a folder'}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5 items-start">
              {folderGridEntries.entries.map((entry) =>
                entry.kind === 'ad' ? (
                  <CollectionAd key={entry.id} isDark={isDark} />
                ) : (
                  renderFolderTile(entry.item)
                ),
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
