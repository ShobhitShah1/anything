import React, { useMemo, useState } from 'react';
import { SavedItem, Folder } from '../types';
import { CardItem } from './CardItem';
import { CollectionAd } from './CollectionAd';
import { useCollectionVirtualizer } from '../hooks/useCollectionVirtualizer';
import { injectFeedAd } from '../utils/adEligibility';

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
  showAds?: boolean;
  onOpenApps?: () => void;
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
  showAds = false,
  onOpenApps,
  selecting = false,
  selectedIds,
  onToggleSelect,
}) => {
  const [adSeed] = useState(() => Math.random());
  const feed = useMemo(
    () => injectFeedAd(items, showAds && !selecting && items.length > 0, adSeed),
    [items, showAds, selecting, adSeed],
  );

  const { ref, virtualizer, cardWidth, top, focusProps } = useCollectionVirtualizer(
    feed.entries,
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
        const entry = feed.entries[cell.index];
        return (
          <div
            key={entry.id}
            ref={virtualizer.measureElement}
            data-index={cell.index}
            data-item-id={entry.id}
            className="absolute top-0 left-0"
            style={{
              width: cardWidth || '100%',
              top: cell.start - top,
              left: cell.lane * (cardWidth + 16),
            }}
          >
            {entry.kind === 'ad' ? (
              <CollectionAd
                isDark={isDark}
                slotKey={entry.id}
                onOpenApps={onOpenApps}
              />
            ) : (
              <CardItem
                item={entry.item}
                folderName={folderNames.get(entry.item.folderId ?? '')}
                onTogglePin={onTogglePin}
                onDelete={onDelete}
                onUpdateItem={onUpdateItem}
                onOpenImage={onOpenImage}
                onOpenDetail={onOpenDetail}
                isDark={isDark}
                selecting={selecting}
                selected={selectedIds?.has(entry.item.id) ?? false}
                onToggleSelect={onToggleSelect}
              />
            )}
          </div>
        );
      })}
    </div>
  );
};
