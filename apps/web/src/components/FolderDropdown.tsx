import React, { useState, useRef, useEffect, useLayoutEffect, useId } from 'react';
import { ChevronDown, Check, Plus } from 'lucide-react';
import { Folder } from '../types';
import { sound } from '../utils/sound';
import { FolderAppIcon } from './FolderAppIcon';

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
  const [isOpen, setIsOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const dropdownRef = useRef<HTMLDivElement>(null);

  const selectedFolder = folders.find((f) => f.id === selectedFolderId);

  useEffect(() => {
    const handleClickOutside = (e: Event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setIsCreating(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('focusin', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('focusin', handleClickOutside);
    };
  }, [isOpen]);

  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    const menu = menuRef.current;
    if (!isOpen || !trigger || !menu) return;

    if (!menu.matches(':popover-open')) menu.showPopover();

    const positionMenu = () => {
      const rect = trigger.getBoundingClientRect();
      const viewport = window.visualViewport;
      const left = (viewport?.offsetLeft ?? 0) + 12;
      const right = (viewport?.offsetLeft ?? 0) + (viewport?.width ?? window.innerWidth) - 12;
      const top = (viewport?.offsetTop ?? 0) + 12;
      const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight) - 12;
      if (rect.bottom <= top || rect.top >= bottom) {
        setIsOpen(false);
        setIsCreating(false);
        return;
      }
      const width = Math.min(304, right - left);
      menu.style.width = `${width}px`;
      menu.style.left = `${Math.max(left, Math.min(rect.left, right - width))}px`;

      const list = menu.querySelector<HTMLElement>('.folder-menu-list');
      const desiredHeight = menu.scrollHeight + (list ? list.scrollHeight - list.clientHeight : 0) + 2;
      const above = rect.top - top - 6;
      const below = bottom - rect.bottom - 6;
      const opensUp = desiredHeight > below && above > below;
      menu.style.maxHeight = `${Math.max(0, opensUp ? above : below)}px`;
      menu.style.top = opensUp ? 'auto' : `${rect.bottom + 6}px`;
      menu.style.bottom = opensUp ? `${window.innerHeight - rect.top + 6}px` : 'auto';
    };

    const followScroll = (event: Event) => {
      if (!(event.target instanceof Node) || !menu.contains(event.target)) positionMenu();
    };
    positionMenu();
    window.addEventListener('resize', positionMenu);
    window.addEventListener('scroll', followScroll, true);
    window.visualViewport?.addEventListener('resize', positionMenu);
    window.visualViewport?.addEventListener('scroll', positionMenu);
    return () => {
      window.removeEventListener('resize', positionMenu);
      window.removeEventListener('scroll', followScroll, true);
      window.visualViewport?.removeEventListener('resize', positionMenu);
      window.visualViewport?.removeEventListener('scroll', positionMenu);
    };
  }, [isOpen, isCreating, folders.length]);

  useEffect(() => {
    if (!isOpen) return;
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }, [isOpen]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFolderName.trim() || !onCreateFolder) return;
    const created = onCreateFolder(newFolderName.trim());
    triggerRef.current?.focus();
    onSelectFolder(created.id);
    setNewFolderName('');
    setIsCreating(false);
    setIsOpen(false);
    sound.pop();
  };

  return (
    <div
      className={`relative ${className}`}
      ref={dropdownRef}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          setIsOpen(false);
          setIsCreating(false);
          triggerRef.current?.focus();
        }
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          if ((event.target as HTMLElement).tagName === 'INPUT') return;
          event.preventDefault();
          if (!isOpen) {
            setIsOpen(true);
            return;
          }
          const buttons = Array.from(
            dropdownRef.current?.querySelectorAll<HTMLButtonElement>(
              '[data-folder-menu] button:not(:disabled)',
            ) || [],
          );
          const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
          buttons[
            (index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
          ]?.focus();
        }
      }}
    >
      {/* Trigger Button */}
      <button
        ref={triggerRef}
        aria-expanded={isOpen}
        aria-controls={menuId}
        type="button"
        onClick={() => {
          sound.click();
          setIsOpen(!isOpen);
        }}
        className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors cursor-pointer ${
          isDark
            ? 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-200'
            : 'bg-zinc-50 hover:bg-zinc-100 border-zinc-200 text-zinc-800'
        }`}
      >
        <FolderAppIcon folder={selectedFolder} className="w-3.5 h-3.5 shrink-0" />
        <span className="truncate max-w-[140px]">
          {selectedFolder ? selectedFolder.name : emptyLabel}
        </span>
        <ChevronDown className="w-3 h-3 text-zinc-400 shrink-0" />
      </button>

      {isOpen && (
        <div
          ref={menuRef}
          id={menuId}
          popover="manual"
          data-folder-menu
          className="folder-menu"
          role="group"
          aria-label="Choose folder"
        >
          {/* Empty/All Option */}
          <button
            type="button"
            onClick={() => {
              sound.click();
              triggerRef.current?.focus();
              onSelectFolder(null);
              setIsOpen(false);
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
              <FolderAppIcon className="w-3.5 h-3.5 shrink-0" />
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
                        triggerRef.current?.focus();
                        onSelectFolder(f.id);
                        setIsOpen(false);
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
      )}
    </div>
  );
};
