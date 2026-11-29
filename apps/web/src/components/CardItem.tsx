import { getItemTitle, noteBodyAfterTitle } from '../utils/itemTitle';
import React, { useState } from 'react';
import {
  Pin,
  Trash2,
  Copy,
  Check,
  Heart,
  Repeat2,
  MessageSquare,
  ArrowUpRight,
  CheckSquare,
  Square,
  Code2,
  Maximize2,
  BookOpen,
  KeyRound,
  LockKeyhole,
  FileText,
  Link2,
  Image as ImageIcon,
} from 'lucide-react';
import { SavedItem } from '../types';
import { sound } from '../utils/sound';
import { imageSet } from '../utils/itemHelpers';
import { SecretReveal } from './SecretReveal';
import { MarkdownRenderer } from './MarkdownRenderer';
import { FolderAppIcon } from './FolderAppIcon';
import confetti from 'canvas-confetti';

interface CardItemProps {
  item: SavedItem;
  folderName?: string;
  onTogglePin: (id: string) => void;
  onDelete: (id: string) => void;
  onUpdateItem: (updated: SavedItem) => void;
  onOpenImage?: (imageUrl: string, title: string, sourceId?: string) => void;
  onOpenDetail?: (item: SavedItem) => void;
  isDark?: boolean;
  selecting?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
}

const dateFormatter = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });

export const CardItem = React.memo(function CardItem({
  item,
  folderName,
  onTogglePin,
  onDelete,
  onUpdateItem,
  onOpenImage,
  onOpenDetail,
  isDark = false,
  selecting = false,
  selected = false,
  onToggleSelect,
}: CardItemProps) {
  const [copied, setCopied] = useState(false);
  const [decodedMedia, setDecodedMedia] = useState<{ source: string; ratio: number } | null>(null);

  const handleCopyLinkOrContent = (e: React.MouseEvent) => {
    e.stopPropagation();
    let textToCopy = '';
    if ('postUrl' in item && item.postUrl) textToCopy = item.postUrl;
    else if ('url' in item && item.url) textToCopy = item.url;
    else if ('content' in item && item.content) textToCopy = item.content;
    else if ('code' in item && item.code) textToCopy = item.code;
    else if ('secretValue' in item && item.secretValue) textToCopy = item.secretValue;
    else textToCopy = item.title;

    navigator.clipboard.writeText(textToCopy);
    sound.click();
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleToggleChecklist = (e: React.MouseEvent, checkId: string) => {
    e.stopPropagation();
    if (item.type !== 'note' || !item.checklist) return;
    const updatedChecklist = item.checklist.map((c) => {
      if (c.id === checkId) {
        const nextState = !c.completed;
        if (nextState) {
          sound.pop();
          const allOthersDone = item
            .checklist!.filter((x) => x.id !== checkId)
            .every((x) => x.completed);
          if (allOthersDone) {
            confetti({ particleCount: 30, spread: 45, origin: { y: 0.7 } });
          }
        } else {
          sound.click();
        }
        return { ...c, completed: nextState };
      }
      return c;
    });

    onUpdateItem({
      ...item,
      checklist: updatedChecklist,
    });
  };

  const displayTitle = getItemTitle(item);
  const formattedDate = dateFormatter.format(new Date(item.createdAt));
  const gallery = imageSet(item);
  const media = gallery[0]?.url;
  const firstAttachmentRatio = item.attachments?.[0]?.aspectRatio;
  const mediaAspectRatio =
    decodedMedia && decodedMedia.source === media
      ? decodedMedia.ratio
      : typeof firstAttachmentRatio === 'number' &&
          Number.isFinite(firstAttachmentRatio) &&
          firstAttachmentRatio > 0
        ? firstAttachmentRatio
        : typeof item.mediaAspectRatio === 'number' &&
            Number.isFinite(item.mediaAspectRatio) &&
            item.mediaAspectRatio > 0
          ? item.mediaAspectRatio
          : item.type === 'link'
            ? 16 / 10
            : 4 / 3;
  const labels = {
    note: 'Note',
    markdown: 'Markdown',
    link: 'Bookmark',
    image: 'Image',
    x_post: 'From X',
    reddit_post: 'From Reddit',
    instagram_post: 'From Instagram',
    code: 'Code',
    secret: 'Secret',
    credential: 'Credential',
  };
  const Icon =
    item.type === 'note'
      ? FileText
      : item.type === 'markdown'
        ? BookOpen
        : item.type === 'code'
          ? Code2
          : item.type === 'secret'
            ? KeyRound
            : item.type === 'credential'
              ? LockKeyhole
              : media
                ? ImageIcon
                : Link2;

  const primaryCodeFile =
    item.type === 'code'
      ? item.files?.find((f) => f.code.trim()) || item.files?.[0]
      : undefined;

  const handleCardClick = () => {
    if (selecting) {
      onToggleSelect?.(item.id);
      return;
    }
    onOpenDetail?.(item);
  };

  return (
    <article
      data-card-id={item.id}
      className={`memory-card memory-${item.type}${media ? ' has-media' : ''}${item.isPinned ? ' is-pinned' : ''}${selected ? ' ring-2 ring-[var(--accent)]' : ''}`}
      tabIndex={0}
      role={selecting ? 'checkbox' : undefined}
      aria-checked={selecting ? selected : undefined}
      aria-label={
        selecting
          ? `Select ${displayTitle || labels[item.type]}`
          : `Open ${displayTitle || labels[item.type]}${item.isPinned ? ', pinned' : ''}`
      }
      onClick={handleCardClick}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          handleCardClick();
        }
      }}
    >
      {selecting ? (
        <div
          aria-hidden="true"
          className={`absolute top-3 right-3 z-10 w-6 h-6 rounded-full flex items-center justify-center border transition-colors ${
            selected
              ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
              : isDark
                ? 'bg-zinc-900/90 border-zinc-600'
                : 'bg-white/95 border-zinc-300'
          }`}
        >
          {selected && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
        </div>
      ) : (
        <div className="memory-actions" onClick={(event) => event.stopPropagation()}>
          <button
            type="button"
            onClick={() => onOpenDetail?.(item)}
            title="Open save"
            aria-label="Open save"
          >
            <Maximize2 />
          </button>
          <button
            type="button"
            onClick={() => {
              sound.pin();
              onTogglePin(item.id);
            }}
            title={item.isPinned ? 'Unpin' : 'Pin to top'}
            aria-label={item.isPinned ? 'Unpin' : 'Pin to top'}
            aria-pressed={item.isPinned}
          >
            <Pin className={item.isPinned ? 'fill-current' : ''} />
          </button>
          {item.type !== 'credential' && (
            <button
              type="button"
              onClick={handleCopyLinkOrContent}
              title="Copy content or link"
              aria-label="Copy content or link"
            >
              {copied ? <Check /> : <Copy />}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              sound.delete();
              onDelete(item.id);
            }}
            title="Delete item"
            aria-label="Delete item"
          >
            <Trash2 />
          </button>
        </div>
      )}

      {item.isPinned && (
        <div className="memory-pin-label">
          <Pin aria-hidden="true" />
          Pinned
        </div>
      )}
      {item.type === 'x_post' && (
        <div className="memory-post-header">
          <div className="memory-author">
            {item.authorAvatar ? (
              <img src={item.authorAvatar} alt="" />
            ) : (
              <span className="memory-avatar">{(item.authorName || 'X').slice(0, 1)}</span>
            )}
            <div>
              <strong>{item.authorName || 'Creator'}</strong>
              <span>@{(item.authorHandle || 'creator').replace(/^@/, '')}</span>
            </div>
          </div>
          <a
            className="memory-platform"
            href={item.postUrl}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open original post on X"
            title="Open original post on X"
            onClick={(event) => event.stopPropagation()}
          >
            𝕏
            <ArrowUpRight className="memory-platform-arrow" />
          </a>
        </div>
      )}

      {gallery.length > 1 ? (
        <div
          className="memory-media grid grid-cols-2 gap-1 p-0.5 bg-transparent"
          style={{ aspectRatio: 1.35 }}
        >
          <img
            src={gallery[0].url}
            alt={item.title}
            className="w-full h-full object-cover rounded-lg"
            onClick={(event) => {
              if (selecting) return;
              event.stopPropagation();
              onOpenImage?.(gallery[0].url, item.title, item.id);
            }}
          />
          <div className="grid grid-rows-2 gap-1 h-full">
            {gallery.slice(1, 3).map((photo, index) => (
              <div key={`${photo.url.slice(-20)}-${index}`} className="relative overflow-hidden rounded-lg">
                <img
                  src={photo.url}
                  alt={`${item.title} ${index + 2}`}
                  className="w-full h-full object-cover"
                  onClick={(event) => {
                    if (selecting) return;
                    event.stopPropagation();
                    onOpenImage?.(photo.url, item.title, item.id);
                  }}
                />
                {index === 1 && gallery.length > 3 && (
                  <div className="absolute inset-0 bg-black/55 text-white text-xs font-semibold flex items-center justify-center pointer-events-none">
                    +{gallery.length - 3}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        media && (
          <button
            type="button"
            data-image-id={item.id}
            className="memory-media"
            style={{ aspectRatio: mediaAspectRatio }}
            aria-label={`View image: ${item.title}`}
            onClick={(event) => {
              if (selecting) return;
              event.stopPropagation();
              onOpenImage?.(media, item.title, item.id);
            }}
          >
            <img
              src={media}
              alt={item.title}
              loading="eager"
              decoding="async"
              onLoad={(event) => {
                const image = event.currentTarget;
                const ratio = image.naturalWidth / image.naturalHeight;
                if (Number.isFinite(ratio) && ratio > 0) setDecodedMedia({ source: media, ratio });
              }}
              onError={(event) => {
                event.currentTarget.parentElement!.style.display = 'none';
              }}
            />
          </button>
        )
      )}

      <div className="memory-body">
        {item.type !== 'x_post' && (
          <div className="memory-kicker">
            <Icon />
            <span>
              {item.type === 'code'
                ? item.files && item.files.length > 1
                  ? `${primaryCodeFile?.language || item.language} · ${item.files.length} files`
                  : primaryCodeFile?.language || item.language
                : labels[item.type]}
            </span>
          </div>
        )}
        {displayTitle &&
          item.type !== 'x_post' &&
          !(item.type === 'note' && displayTitle === 'Note') && <h2>{displayTitle}</h2>}
        {item.type === 'note' && (
          <>
            {noteBodyAfterTitle(item.content, displayTitle) && (
              <p className={`memory-note-text ${item.typography === 'mono' ? 'font-mono' : ''}`}>
                {noteBodyAfterTitle(item.content, displayTitle)}
              </p>
            )}
            {item.checklist && item.checklist.length > 0 && (
              <div className="memory-checklist">
                {item.checklist.map((check) => (
                  <button
                    type="button"
                    key={check.id}
                    aria-pressed={check.completed}
                    onClick={(event) => handleToggleChecklist(event, check.id)}
                  >
                    {check.completed ? <CheckSquare /> : <Square />}
                    <span className={check.completed ? 'is-completed' : ''}>{check.text}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
        {item.type === 'link' && (
          <>{item.description && <p className="memory-description">{item.description}</p>}</>
        )}
        {item.type === 'x_post' && (
          <>{item.content && <p className="memory-note-text">{item.content}</p>}</>
        )}
        {item.type === 'reddit_post' && (
          <>
            <div className="memory-author">
              <strong>{item.subreddit}</strong>
              {item.author && <span>{item.author}</span>}
            </div>
            {item.content && <p className="memory-description">{item.content}</p>}
            {(item.upvotes !== undefined || item.commentsCount !== undefined) && (
              <div className="memory-social">
                {item.upvotes !== undefined && <span>↑ {item.upvotes.toLocaleString()}</span>}
                {item.commentsCount !== undefined && (
                  <span>
                    <MessageSquare />
                    {item.commentsCount}
                  </span>
                )}
              </div>
            )}
          </>
        )}
        {item.type === 'instagram_post' && (
          <>
            <div className="memory-author">
              <strong>@{item.handle.replace(/^@/, '')}</strong>
              {item.likes !== undefined && (
                <span>
                  <Heart size={12} />
                  {item.likes.toLocaleString()}
                </span>
              )}
            </div>
            {item.caption && <p className="memory-description">{item.caption}</p>}
          </>
        )}
        {item.type === 'image' && item.caption && (
          <p className="memory-description">{item.caption}</p>
        )}
        {item.type === 'markdown' && (
          <div className="memory-markdown">
            <MarkdownRenderer content={(item.content || '').slice(0, 600)} isDark={isDark} />
          </div>
        )}
        {item.type === 'code' && (
          <>
            {primaryCodeFile?.path && primaryCodeFile.path !== displayTitle && (
              <p className="text-[10px] font-mono text-[var(--muted)] mb-1 truncate">
                {primaryCodeFile.path}
              </p>
            )}
            <pre className="memory-code">
              <code>{primaryCodeFile?.code || item.code}</code>
            </pre>
            {item.description && <p className="memory-description">{item.description}</p>}
          </>
        )}
        {item.type === 'secret' && (
          <div onClick={(event) => event.stopPropagation()}>
            <SecretReveal item={item} />
          </div>
        )}
        {item.type === 'credential' && (
          <div className="flex items-center gap-2.5 py-2 text-[var(--muted)]">
            <LockKeyhole className="w-4 h-4 shrink-0" />
            <span className="font-mono tracking-[0.2em] text-sm">••••••••</span>
            <span className="text-[10px] ml-auto">Browser only</span>
          </div>
        )}
        {item.type === 'x_post' ? (
          <footer className="memory-footer memory-post-footer">
            <div className="memory-social">
              {item.likes !== undefined && (
                <span aria-label={`${item.likes.toLocaleString()} likes`}>
                  <Heart />
                  {item.likes.toLocaleString()}
                </span>
              )}
              {item.reposts !== undefined && (
                <span aria-label={`${item.reposts.toLocaleString()} reposts`}>
                  <Repeat2 />
                  {item.reposts.toLocaleString()}
                </span>
              )}
            </div>
            <time dateTime={new Date(item.createdAt).toISOString()}>{formattedDate}</time>
          </footer>
        ) : (
          <footer className="memory-footer">
            {item.type === 'link' ? (
              <a
                className="memory-source"
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(event) => event.stopPropagation()}
              >
                {item.favicon ? <img src={item.favicon} alt="" /> : <Link2 />}
                <span>{item.domain || item.url}</span>
                <ArrowUpRight />
              </a>
            ) : (
              <span>
                {folderName ? (
                  <>
                    <FolderAppIcon folder={folderName} className="w-3 h-3 inline-block shrink-0" />
                    {folderName}
                  </>
                ) : item.tags?.[0] ? (
                  `#${item.tags[0]}`
                ) : (
                  formattedDate
                )}
              </span>
            )}
            {item.type === 'link' && folderName ? (
              <span className="memory-folder" title={folderName}>
                <FolderAppIcon folder={folderName} className="w-3 h-3 inline-block shrink-0" />
                {folderName}
              </span>
            ) : (
              <time dateTime={new Date(item.createdAt).toISOString()}>
                {item.type === 'link' || folderName || item.tags?.[0] ? formattedDate : ''}
              </time>
            )}
          </footer>
        )}
      </div>
    </article>
  );
});
