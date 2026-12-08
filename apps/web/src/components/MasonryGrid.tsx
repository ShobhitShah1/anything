import React, { useMemo } from 'react';
import { SavedItem, Folder } from '../types';
import { CardItem } from './CardItem';
import { useCollectionVirtualizer } from '../hooks/useCollectionVirtualizer';

interface MasonryGridProps {
  items: SavedItem[];
  folders: Folder[];
  onTogglePin: (id: string) => void;
  onDelete: (id: string) => void;
  onUpdateItem: (updated: SavedItem) => void;
  onOpenImage?: (imageUrl: string, title: string, sourceId?: string) => void;
  onOpenDetail?: (item: SavedItem) => void;
  activeId?: string | null;
  isDark?: boolean;
  selecting?: boolean;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
}

export const MasonryGrid: React.FC<MasonryGridProps> = ({
  items,
  folders,
  onTogglePin,
  onDelete,
  onUpdateItem,
  onOpenImage,
  onOpenDetail,
  activeId = null,
  isDark = true,
  selecting = false,
  selectedIds,
  onToggleSelect,
}) => {
  const { ref, virtualizer, cardWidth, top, focusProps } = useCollectionVirtualizer(
    items,
    activeId,
    true,
  );
  const folderNames = useMemo(
    () => new Map(folders.map((folder) => [folder.id, folder.name])),
    [folders],
  );

  return (
    <div
      ref={ref}
      {...focusProps}
      className="relative w-full"
      style={{ height: virtualizer.getTotalSize(), overflowAnchor: 'none' }}
    >
      {virtualizer.getVirtualItems().map((cell) => {
        const item = items[cell.index];
        return (
          <div
            key={item.id}
            ref={virtualizer.measureElement}
            data-index={cell.index}
            data-item-id={item.id}
            className="absolute top-0 left-0"
            style={{
              width: cardWidth || '100%',
              top: cell.start - top,
              left: cell.lane * (cardWidth + 16),
            }}
          >
            <CardItem
              item={item}
              folderName={folderNames.get(item.folderId ?? '')}
              onTogglePin={onTogglePin}
              onDelete={onDelete}
              onUpdateItem={onUpdateItem}
              onOpenImage={onOpenImage}
              onOpenDetail={onOpenDetail}
              isDark={isDark}
              selecting={selecting}
              selected={selectedIds?.has(item.id) ?? false}
              onToggleSelect={onToggleSelect}
            />
          </div>
        );
      })}
    </div>
  );
};
