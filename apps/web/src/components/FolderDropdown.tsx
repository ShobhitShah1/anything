import React, { useState, useRef, useEffect, useId, useCallback } from 'react';
import { ChevronDown, Check, Folder as FolderIcon, Plus } from 'lucide-react';
import { Folder } from '../types';
import { sound } from '../utils/sound';
import { FolderAppIcon } from './FolderAppIcon';
import { getFolderAppKey } from '../utils/storage';

interface FolderDropdownProps {
  folders: Folder[];
  selectedFolderId?: string | null;
  onSelectFolder: (folderId: string | null) => void;
  onCreateFolder?: (name: string) => Folder;
  isDark: boolean;
  className?: string;
  emptyLabel?: string;
  unassignedLabel?: string;
  folderCounts?: Record<string, number>;
  totalCount?: number;
}

export const FolderDropdown: React.FC<FolderDropdownProps> = ({
  folders,
  selectedFolderId,
  onSelectFolder,
  onCreateFolder,
  isDark,
  className = '',
  emptyLabel = 'No Folder',
  unassignedLabel = emptyLabel,
  folderCounts,
  totalCount,
}) => {
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const selectedFolder = folders.find((f) => f.id === selectedFolderId);

  const closeMenu = () => menuRef.current?.hidePopover();

  const positionMenu = useCallback(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!trigger || !menu) return;

    const rect = trigger.getBoundingClientRect();
    const viewport = window.visualViewport;
    const left = (viewport?.offsetLeft ?? 0) + 12;
    const right = (viewport?.offsetLeft ?? 0) + (viewport?.width ?? window.innerWidth) - 12;
    const top = (viewport?.offsetTop ?? 0) + 12;
    const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight) - 12;
    if (rect.bottom <= top || rect.top >= bottom) {
      if (menu.matches(':popover-open')) menu.hidePopover();
      return;
    }
    const width = Math.max(0, Math.min(304, right - left));
    const desiredHeight = 360;
    const above = rect.top - top - 6;
    const below = bottom - rect.bottom - 6;
    const opensUp = below < desiredHeight && above > below;

    menu.style.width = `${width}px`;
    menu.style.left = `${Math.max(left, Math.min(rect.left, right - width))}px`;
    menu.style.maxHeight = `${Math.max(0, Math.min(desiredHeight, opensUp ? above : below))}px`;
    menu.style.top = opensUp ? 'auto' : `${rect.bottom + 6}px`;
    menu.style.bottom = opensUp ? `${window.innerHeight - rect.top + 6}px` : 'auto';
  }, []);

  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;

    const updateIfOpen = () => {
      if (menu.matches(':popover-open')) positionMenu();
    };
    const followScroll = (event: Event) => {
      if (!(event.target instanceof Node) || !menu.contains(event.target)) updateIfOpen();
    };
    menu.addEventListener('toggle', updateIfOpen);
    window.addEventListener('resize', updateIfOpen);
    window.addEventListener('scroll', followScroll, true);
    window.visualViewport?.addEventListener('resize', updateIfOpen);
    window.visualViewport?.addEventListener('scroll', updateIfOpen);
    return () => {
      menu.removeEventListener('toggle', updateIfOpen);
      window.removeEventListener('resize', updateIfOpen);
      window.removeEventListener('scroll', followScroll, true);
      window.visualViewport?.removeEventListener('resize', updateIfOpen);
      window.visualViewport?.removeEventListener('scroll', updateIfOpen);
    };
  }, [positionMenu]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim() || !onCreateFolder) return;
    const created = onCreateFolder(newFolderName.trim());
    closeMenu();
    onSelectFolder(created.id);
    setNewFolderName('');
    setIsCreating(false);
    sound.pop();
  };

  return (
    <div
      className={`relative ${className}`}
      onKeyDown={(event) => {
        const menu = menuRef.current;
        if (!menu) return;
        if (event.key === 'Escape' && menu.matches(':popover-open')) {
          event.preventDefault();
          event.stopPropagation();
          closeMenu();
          return;
        }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        if (event.target instanceof HTMLInputElement) return;
        event.preventDefault();
        if (!menu.matches(':popover-open')) triggerRef.current?.click();
        const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        if (!buttons.length) return;
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === 'ArrowDown'
          ? (index + 1) % buttons.length
          : (index <= 0 ? buttons.length - 1 : index - 1);
        buttons[next]?.focus();
      }}
    >
      {/* Trigger Button */}
      <button
        ref={triggerRef}
        popoverTarget={menuId}
        aria-controls={menuId}
        type="button"
        onClick={() => {
          positionMenu();
          sound.click();
        }}
        className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
          isDark
            ? 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-200'
            : 'bg-zinc-50 hover:bg-zinc-100 border-zinc-200 text-zinc-800'
        }`}
      >
        {getFolderAppKey(selectedFolder) === 'folder' ? (
          <FolderIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <FolderAppIcon folder={selectedFolder} className="w-3.5 h-3.5 shrink-0" />
        )}
        <span className="folder-trigger-label truncate max-w-[140px]">
          {selectedFolder ? selectedFolder.name : emptyLabel}
        </span>
        <ChevronDown className="w-3 h-3 text-zinc-400 shrink-0" />
      </button>

      <div
        ref={menuRef}
        id={menuId}
        popover="auto"
        className="folder-menu"
        onToggle={(event) => {
          if (event.newState === 'closed') setIsCreating(false);
        }}
        role="group"
        aria-label="Choose folder"
      >
        {/* Empty/All Option */}
        <button
          type="button"
          onClick={() => {
            sound.click();
            closeMenu();
            onSelectFolder(null);
          }}
          className={`folder-menu-option w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
            !selectedFolderId
              ? isDark
                ? 'bg-zinc-800 text-white'
                : 'bg-zinc-100 text-zinc-950'
              : isDark
                ? 'hover:bg-zinc-800/60'
                : 'hover:bg-zinc-50'
          }`}
        >
          <div className="flex items-center gap-2">
            <FolderIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{unassignedLabel}</span>
            {totalCount !== undefined && (
              <span className="text-zinc-500 tabular-nums">{totalCount}</span>
            )}
          </div>
          {!selectedFolderId && <Check className="w-3.5 h-3.5 text-zinc-900 dark:text-white" />}
        </button>

        {/* Folder List (hierarchical) */}
        {folders.length > 0 && (
          <div className="folder-menu-list">
            {(() => {
              const byParent = new Map<string | undefined, Folder[]>();
              const ids = new Set(folders.map((folder) => folder.id));
              for (const folder of folders) {
                const parent = folder.parentId && ids.has(folder.parentId) ? folder.parentId : undefined;
                const list = byParent.get(parent) || [];
                list.push(folder);
                byParent.set(parent, list);
              }
              const ordered: { folder: Folder; depth: number }[] = [];
              const walk = (parentId: string | undefined, depth: number) => {
                for (const child of byParent.get(parentId) || []) {
                  ordered.push({ folder: child, depth });
                  if (depth < 4) walk(child.id, depth + 1);
                }
              };
              walk(undefined, 0);
              return ordered.map(({ folder: f, depth }) => {
                const isSelected = selectedFolderId === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      sound.click();
                      closeMenu();
                      onSelectFolder(f.id);
                    }}
                    style={{ paddingLeft: `${12 + depth * 14}px` }}
                    className={`folder-menu-option w-full flex items-center justify-between pr-3 py-2 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                      isSelected
                        ? isDark
                          ? 'bg-zinc-800 text-white'
                          : 'bg-zinc-100 text-zinc-950'
                        : isDark
                          ? 'hover:bg-zinc-800/60'
                          : 'hover:bg-zinc-50'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <FolderAppIcon folder={f} className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{f.name}</span>
                      {folderCounts && (
                        <span className="text-zinc-500 tabular-nums shrink-0">
                          {folderCounts[f.id] || 0}
                        </span>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 text-zinc-900 dark:text-white shrink-0" />
                    )}
                  </button>
                );
              });
            })()}
          </div>
        )}

        {/* Inline Add Folder */}
        {onCreateFolder && (
          <div className="folder-menu-footer">
            {!isCreating ? (
              <button
                type="button"
                onClick={() => setIsCreating(true)}
                className={`w-full flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer font-medium`}
              >
                <Plus className="w-3.5 h-3.5 text-zinc-400" />
                <span>Create New Folder</span>
              </button>
            ) : (
              <form onSubmit={handleCreate} className="p-1 space-y-1.5">
                <input
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  aria-label="Folder name"
                  placeholder="Folder name..."
                  autoFocus
                  className={`w-full px-2.5 py-1.5 rounded-lg text-xs border focus:outline-none ${
                    isDark
                      ? 'bg-zinc-900 border-zinc-700 text-white'
                      : 'bg-white border-zinc-300 text-zinc-900'
                  }`}
                />
                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => setIsCreating(false)}
                    className="px-2 py-1 text-[11px] text-zinc-400 hover:text-zinc-600 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!newFolderName.trim()}
                    className="px-2.5 py-1 text-[11px] font-semibold bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 rounded-lg cursor-pointer disabled:opacity-40"
                  >
                    Add
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
