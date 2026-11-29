import React, { useMemo, useState } from 'react';
import {
  Pin,
  Trash2,
  ArrowUpRight,
  Copy,
  Check,
  Key,
  LockKeyhole,
  FileText,
  Image as ImageIcon,
  Link2,
  Code2,
  BookOpen,
} from 'lucide-react';
import { SavedItem, Folder } from '../types';
import { getItemTitle } from '../utils/itemTitle';
import { sound } from '../utils/sound';
import { InstagramIcon, XIcon } from './Icons';
import { FolderAppIcon } from './FolderAppIcon';
import { CollectionAd } from './CollectionAd';
import { useCollectionVirtualizer } from '../hooks/useCollectionVirtualizer';
import { injectFeedAd } from '../utils/adEligibility';

interface ListViewProps {
  items: SavedItem[];
  folders?: Folder[];
  onTogglePin: (id: string) => void;
  onDelete: (id: string) => void;
  onOpenItem?: (item: SavedItem) => void;
  isDark?: boolean;
  activeId?: string | null;
  showAds?: boolean;
  onOpenApps?: () => void;
  selecting?: boolean;
  selectedIds?: Set<string>;
  onToggleSelect?: (id: string) => void;
}

const dateFormatter = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const icons = {
  note: FileText,
  markdown: BookOpen,
  image: ImageIcon,
  link: Link2,
  code: Code2,
  secret: Key,
  credential: LockKeyhole,
};

const ListRow = React.memo(function ListRow({
  item,
  folderName,
  onTogglePin,
  onDelete,
  onOpenItem,
  isDark,
  selecting = false,
  selected = false,
  onToggleSelect,
}: {
  item: SavedItem;
  folderName?: string;
} & Pick<
  ListViewProps,
  'onTogglePin' | 'onDelete' | 'onOpenItem' | 'isDark' | 'selecting' | 'onToggleSelect'
> & { selected?: boolean }) {
  const [copied, setCopied] = useState(false);
  const Icon = icons[item.type as keyof typeof icons];
  const title =
    getItemTitle(item) || ('content' in item ? item.content.slice(0, 40) : '') || 'Untitled';
  const handleCopy = (event: React.MouseEvent) => {
    event.stopPropagation();
    const content =
      'postUrl' in item && item.postUrl
        ? item.postUrl
        : 'url' in item && item.url
          ? item.url
          : 'secretValue' in item
            ? item.secretValue
            : 'content' in item
              ? item.content
              : 'code' in item
                ? item.code
                : item.title;
    navigator.clipboard.writeText(content);
    sound.click();
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleRowClick = () => {
    if (selecting) {
      onToggleSelect?.(item.id);
      return;
    }
    onOpenItem?.(item);
  };

  return (
    <div
      data-card-id={item.id}
      tabIndex={0}
      role={selecting ? 'checkbox' : undefined}
      aria-checked={selecting ? selected : undefined}
      aria-label={selecting ? `Select ${title}` : `Open ${title}`}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          handleRowClick();
        }
      }}
      onClick={handleRowClick}
      className={`memory-list-row ${item.isPinned ? 'is-pinned' : ''} group flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer transition-colors ${
        selected
          ? 'bg-[var(--accent-soft)]/50'
          : isDark
            ? 'hover:bg-zinc-800/50'
            : 'hover:bg-zinc-50/80'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        {selecting && (
          <span
            aria-hidden="true"
            className={`w-4 h-4 rounded-full flex items-center justify-center border shrink-0 ${
              selected
                ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                : 'border-[var(--muted)]'
            }`}
          >
            {selected && <Check className="w-2.5 h-2.5 stroke-[2.5]" />}
          </span>
        )}
        <div className="flex items-center justify-center shrink-0 text-zinc-400" aria-hidden="true">
          {Icon ? (
            <Icon className="w-3.5 h-3.5" />
          ) : item.type === 'x_post' ? (
            <XIcon className="w-3.5 h-3.5" />
          ) : item.type === 'instagram_post' ? (
            <InstagramIcon className="w-3.5 h-3.5 text-pink-500" />
          ) : (
            <span className="font-mono text-xs font-semibold">r/</span>
          )}
        </div>
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`font-medium text-xs sm:text-sm truncate ${isDark ? 'text-zinc-100' : 'text-zinc-900'}`}
          >
            {title || 'Untitled'}
          </span>
          {item.isPinned && (
            <span className="memory-list-pin text-[9px] px-1.5 rounded shrink-0">
              <Pin aria-hidden="true" />
              Pinned
            </span>
          )}
          {folderName && (
            <span
              className={`memory-list-folder inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0 ${isDark ? 'bg-indigo-950/40 text-indigo-300 border border-indigo-900/60' : 'bg-indigo-50 text-indigo-700 border border-indigo-200'}`}
            >
              <FolderAppIcon folder={folderName} className="w-2.5 h-2.5 text-indigo-400 shrink-0" />
              <span>{folderName}</span>
            </span>
          )}
        </div>
      </div>
      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
        <span className="text-xs font-mono text-zinc-400 dark:text-zinc-500">
          {dateFormatter.format(new Date(item.createdAt))}
        </span>
        {!selecting && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              aria-label={item.isPinned ? 'Unpin' : 'Pin'}
              aria-pressed={item.isPinned}
              title={item.isPinned ? 'Unpin' : 'Pin'}
              onClick={(event) => {
                event.stopPropagation();
                sound.pin();
                onTogglePin(item.id);
              }}
              className={`p-1.5 rounded-lg cursor-pointer transition-colors ${item.isPinned ? (isDark ? 'text-white' : 'text-zinc-900') : 'text-zinc-300 dark:text-zinc-600 hover:text-zinc-800 dark:hover:text-zinc-200'}`}
            >
              <Pin className={`w-3.5 h-3.5 ${item.isPinned ? 'fill-current' : ''}`} />
            </button>
            {item.type !== 'credential' && (
              <button
                type="button"
                aria-label="Copy"
                title="Copy"
                onClick={handleCopy}
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            )}
            <button
              type="button"
              aria-label="Delete"
              title="Delete"
              onClick={(event) => {
                event.stopPropagation();
                sound.delete();
                onDelete(item.id);
              }}
              className="p-1.5 rounded-lg text-zinc-300 dark:text-zinc-600 hover:text-red-500 transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <span
              className="text-zinc-400 group-hover:text-zinc-900 dark:group-hover:text-white"
              aria-hidden="true"
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </div>
        )}
      </div>
    </div>
  );
});

export const ListView: React.FC<ListViewProps> = ({
  items,
  folders = [],
  onTogglePin,
  onDelete,
  onOpenItem,
  isDark = false,
  activeId = null,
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
  const { ref, virtualizer, top, focusProps } = useCollectionVirtualizer(feed.entries, activeId);
  const folderNames = useMemo(
    () => new Map(folders.map((folder) => [folder.id, folder.name])),
    [folders],
  );
  return (
    <div className="memory-list w-full mx-auto py-2">
      <div
        ref={ref}
        {...focusProps}
        style={{ position: 'relative', height: virtualizer.getTotalSize(), overflowAnchor: 'none' }}
        className={`memory-list-surface rounded-2xl border overflow-hidden transition-colors ${isDark ? 'bg-[#18181B] border-zinc-800 shadow-md' : 'bg-white border-zinc-200/90 shadow-xs'}`}
      >
        {virtualizer.getVirtualItems().map((cell) => {
          const entry = feed.entries[cell.index];
          return (
            <div
              key={entry.id}
              ref={virtualizer.measureElement}
              data-index={cell.index}
              data-item-id={entry.id}
              style={{ position: 'absolute', top: cell.start - top, left: 0, width: '100%' }}
            >
              {entry.kind === 'ad' ? (
                <div className="px-3">
                  <CollectionAd
                    isDark={isDark}
                    list
                    slotKey={entry.id}
                    onOpenApps={onOpenApps}
                  />
                </div>
              ) : (
                <ListRow
                  item={entry.item}
                  folderName={folderNames.get(entry.item.folderId ?? '')}
                  onTogglePin={onTogglePin}
                  onDelete={onDelete}
                  onOpenItem={onOpenItem}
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
    </div>
  );
};
