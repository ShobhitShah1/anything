import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { Folder } from '../types';
import { sound } from '../utils/sound';
import { folderNavigationEntries } from '../utils/folderNavigation';
import { FolderAppIcon } from './FolderAppIcon';

interface FolderBarProps {
  folders: Folder[];
  selectedFolderId: string | null;
  onSelectFolder: (folderId: string | null) => void;
  onCreateFolder?: (name: string) => Folder;
  folderCounts: Record<string, number>;
  totalCount: number;
}

export const FolderBar: React.FC<FolderBarProps> = ({
  folders,
  selectedFolderId,
  onSelectFolder,
  onCreateFolder,
  folderCounts,
  totalCount,
}) => {
  const [isAdding, setIsAdding] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const entries = useMemo(() => folderNavigationEntries(folders), [folders]);
  const listRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const focusCreated = useRef<string | null>(null);

  useLayoutEffect(() => {
    const list = listRef.current;
    const active = activeRef.current;
    if (!list || !active) return;
    const viewport = list.getBoundingClientRect();
    const button = active.getBoundingClientRect();
    if (button.left < viewport.left + 4) list.scrollLeft += button.left - viewport.left - 4;
    else if (button.right > viewport.right - 4)
      list.scrollLeft += button.right - viewport.right + 4;
    if (focusCreated.current !== null && focusCreated.current === selectedFolderId) {
      focusCreated.current = null;
      active.focus({ preventScroll: true });
    }
  }, [selectedFolderId, entries]);

  const select = (id: string | null) => {
    sound.click();
    onSelectFolder(id);
  };

  const cancel = () => {
    setIsAdding(false);
    setNewFolderName('');
    addRef.current?.focus();
  };

  const handleCreate = (event: React.FormEvent) => {
    event.preventDefault();
    const name = newFolderName.trim();
    if (!name || !onCreateFolder) return;
    const folder = onCreateFolder(name);
    focusCreated.current = folder.id;
    onSelectFolder(folder.id);
    setNewFolderName('');
    setIsAdding(false);
    sound.pop();
  };

  return (
    <div className="collection-folder">
      <div className="collection-folder-row">
        <div ref={listRef} className="collection-folder-list" role="group" aria-label="Filter by folder">
          <button
            ref={selectedFolderId === null ? activeRef : undefined}
            type="button"
            className="collection-folder-button"
            aria-pressed={selectedFolderId === null}
            onClick={() => select(null)}
          >
            <FolderAppIcon className="collection-folder-icon" />
            <span>All folders</span>
            <span className="collection-folder-count">{totalCount}</span>
          </button>
          {entries.map(({ folder, parentPath }) => {
            const selected = selectedFolderId === folder.id;
            const path = parentPath ? `${parentPath} / ${folder.name}` : folder.name;
            const count = folderCounts[folder.id] ?? 0;
            return (
              <button
                key={folder.id}
                ref={selected ? activeRef : undefined}
                type="button"
                className="collection-folder-button"
                aria-pressed={selected}
                aria-label={`${path}, ${count} ${count === 1 ? 'save' : 'saves'}`}
                title={path}
                onClick={() => select(folder.id)}
              >
                <FolderAppIcon folder={folder} className="collection-folder-icon" />
                {parentPath && <span className="collection-folder-parent">{parentPath} /</span>}
                <span className="collection-folder-name">{folder.name}</span>
                <span className="collection-folder-count">{count}</span>
              </button>
            );
          })}
        </div>
        {onCreateFolder && (
          <button
            ref={addRef}
            type="button"
            aria-label={isAdding ? 'Cancel new folder' : 'Create new folder'}
            aria-expanded={isAdding}
            title={isAdding ? 'Cancel new folder' : 'Create new folder'}
            className="collection-folder-add"
            onClick={() => {
              sound.click();
              if (isAdding) cancel();
              else setIsAdding(true);
            }}
          >
            {isAdding ? <X aria-hidden="true" /> : <Plus aria-hidden="true" />}
            <span>{isAdding ? 'Cancel' : 'New folder'}</span>
          </button>
        )}
      </div>
      {isAdding && (
        <form
          className="collection-folder-form"
          onSubmit={handleCreate}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              cancel();
            }
          }}
        >
          <input
            type="text"
            value={newFolderName}
            onChange={(event) => setNewFolderName(event.target.value)}
            aria-label="Folder name"
            placeholder="Folder name"
            autoFocus
          />
          <button type="submit" disabled={!newFolderName.trim()}>
            Create
          </button>
        </form>
      )}
    </div>
  );
};
