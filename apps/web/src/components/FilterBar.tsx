import React, { useId } from 'react';
import { LayoutGrid, List, SlidersHorizontal } from 'lucide-react';
import { ItemType, Folder, ViewMode } from '../types';
import { sound } from '../utils/sound';

export type FilterCategory = 'all' | 'pinned' | ItemType;
export type SortOption = 'newest' | 'oldest' | 'title';

interface FilterBarProps {
  folders: Folder[];
  folderCounts?: Record<string, number>;
  totalCount?: number;
  selectedFolderId: string | null;
  onSelectFolder: (folderId: string | null) => void;
  sortOption: SortOption;
  onSortChange: (sort: SortOption) => void;
  onReset?: () => void;

  selectedFilter: FilterCategory;
  onFilterChange: (cat: FilterCategory) => void;
  itemCounts: Record<string, number>;
  selecting: boolean;
  onToggleSelecting: () => void;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
}

export const FilterBar: React.FC<FilterBarProps> = ({
  folders,
  folderCounts = {},
  totalCount,
  selectedFolderId,
  onSelectFolder,
  sortOption,
  onSortChange,
  onReset,
  selectedFilter,
  onFilterChange,
  itemCounts,
  selecting,
  onToggleSelecting,
  viewMode,
  onViewModeChange,
}) => {
  const optionsId = useId();
  const categories: { id: FilterCategory; label: string }[] = [
    { id: 'all', label: 'All types' },
    { id: 'pinned', label: 'Pinned' },
    { id: 'markdown', label: 'Markdown' },
    { id: 'note', label: 'Notes' },
    { id: 'link', label: 'Links' },
    { id: 'x_post', label: 'Posts' },
    { id: 'reddit_post', label: 'Reddit' },
    { id: 'instagram_post', label: 'Instagram' },
    { id: 'code', label: 'Code' },
    { id: 'secret', label: 'Secrets' },
    { id: 'credential', label: 'Credentials' },
    { id: 'image', label: 'Images' },
  ];

  return (
    <div className={`collection-controls${folders.length ? ' has-folders' : ''}`}>
      <div className="collection-folders" role="group" aria-label="Filter by folder">
        {[{ id: null, name: 'All' }, ...folders].map(({ id, name }) => {
          const count = id === null ? totalCount : (folderCounts[id] ?? 0);
          return (
            <button
              key={id ?? 'all'}
              type="button"
              aria-pressed={selectedFolderId === id}
              title={name}
              onClick={() => {
                sound.click();
                onSelectFolder(id);
              }}
            >
              <span className="collection-folder-label">{name}</span>
              {typeof count === 'number' && (
                <span className="collection-folder-count">{count}</span>
              )}
            </button>
          );
        })}
      </div>
      <button
        type="button"
        popoverTarget={optionsId}
        aria-haspopup="dialog"
        aria-label="Collection options"
        title="Collection options"
        className="collection-options-trigger"
        data-active={selectedFilter !== 'all' || sortOption !== 'newest' || selecting}
      >
        <SlidersHorizontal aria-hidden="true" />
      </button>
      <div
        id={optionsId}
        popover="auto"
        role="dialog"
        aria-label="Collection options"
        className="collection-options anchored-dropdown"
      >
        <label className="collection-option-row">
          Type
          <select
            className="web-select"
            aria-label="Filter by type"
            value={selectedFilter}
            onChange={(event) => {
              sound.click();
              onFilterChange(event.target.value as FilterCategory);
            }}
          >
            {categories.map(({ id, label }) => {
              const count = itemCounts[id] ?? 0;
              if (id !== 'all' && count === 0 && id !== selectedFilter) return null;
              return <option key={id} value={id}>{label}</option>;
            })}
          </select>
        </label>
        <label className="collection-option-row">
          Sort
          <select
            className="web-select"
            aria-label="Sort saves"
            value={sortOption}
            onChange={(event) => onSortChange(event.target.value as SortOption)}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="title">Title A–Z</option>
          </select>
        </label>
        <div className="collection-option-row">
          <span>Layout</span>
          <div className="mind-view-toggle" role="group" aria-label="View layout">
            {([
              ['masonry', 'Grid', LayoutGrid],
              ['list', 'List', List],
            ] as const).map(([mode, label, Icon]) => (
              <button
                key={mode}
                type="button"
                aria-label={label}
                aria-pressed={viewMode === mode}
                title={label}
                onClick={() => onViewModeChange(mode)}
              >
                <Icon aria-hidden="true" />
              </button>
            ))}
          </div>
        </div>
        <div className="collection-option-actions">
          <button
            type="button"
            popoverTarget={optionsId}
            popoverTargetAction="hide"
            aria-pressed={selecting}
            onClick={() => {
              sound.click();
              onToggleSelecting();
            }}
          >
            {selecting ? 'Finish selection' : 'Select saves'}
          </button>
          {onReset && (
            <button
              type="button"
              onClick={(event) => {
                event.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover();
                sound.click();
                onReset();
              }}
            >
              Reset
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
