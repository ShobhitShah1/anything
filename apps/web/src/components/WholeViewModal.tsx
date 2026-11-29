import { getItemTitle } from '../utils/itemTitle';
import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowLeft,
  Pin,
  Trash2,
  Copy,
  Check,
  ExternalLink,
  Edit3,
  Eye,
  EyeOff,
} from 'lucide-react';
import { SavedItem, Folder, MarkdownItem, NoteItem, CodeItem } from '../types';
import { sound } from '../utils/sound';
import { FolderAppIcon } from './FolderAppIcon';
import { MarkdownRenderer } from './MarkdownRenderer';
import { SecretReveal } from './SecretReveal';
import { ImageCarousel } from './ImageCarousel';
import { XIcon } from './Icons';
import { imageSet, typeLabel } from '../utils/itemHelpers';
import { languageFromPath } from '../utils/codeFormat';
import { readLocalCredential, type LocalCredential } from '../utils/localCredentials';

interface WholeViewModalProps {
  item: SavedItem | null;
  isOpen: boolean;
  onClose: () => void;
  onTogglePin: (id: string) => void;
  onDelete: (id: string) => void;
  onUpdateItem: (updated: SavedItem) => void;
  folders: Folder[];
  isDark?: boolean;
}

export const WholeViewModal: React.FC<WholeViewModalProps> = ({
  item,
  isOpen,
  onClose,
  onTogglePin,
  onDelete,
  onUpdateItem,
  folders,
  isDark = true,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [activeCodePath, setActiveCodePath] = useState('');
  const [credentialDetails, setCredentialDetails] = useState<LocalCredential | null>(null);
  const [revealCredential, setRevealCredential] = useState(false);

  useEffect(() => {
    if (item) {
      setEditTitle(item.title || '');
      if (item.type === 'code') {
        const first = item.files?.find((f) => f.code.trim()) || item.files?.[0];
        setActiveCodePath(first?.path || '');
        setEditContent(first?.code || item.code || '');
      } else if ('content' in item && item.content) {
        setEditContent(item.content);
      } else {
        setEditContent('');
      }
      if (item.type === 'credential') {
        setCredentialDetails(readLocalCredential(item.id));
      } else {
        setCredentialDetails(null);
      }
      setRevealCredential(false);
      setIsEditing(false);
    }
  }, [item]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (isOpen && dialog && !dialog.open) {
      dialog.showModal();
    }
    return () => {
      dialog?.close();
    };
  }, [isOpen]);

  if (!isOpen || !item) return null;

  const currentFolder = folders.find((f) => f.id === item.folderId);
  const gallery = imageSet(item);
  const codeFiles =
    item.type === 'code'
      ? item.files?.length
        ? item.files.map((file) => ({ ...file, language: languageFromPath(file.path) }))
        : [{ path: 'snippet', code: item.code, language: item.language }]
      : [];
  const activeCodeFile = codeFiles.find((file) => file.path === activeCodePath) || codeFiles[0];

  const handleCopy = () => {
    let textToCopy = '';
    if (item.type === 'credential') {
      if (!credentialDetails?.password) return;
      textToCopy = credentialDetails.password;
    } else if (item.type === 'code') textToCopy = activeCodeFile?.code || item.code;
    else if ('content' in item && item.content) textToCopy = item.content;
    else if ('postUrl' in item && item.postUrl) textToCopy = item.postUrl;
    else if ('url' in item && item.url) textToCopy = item.url;
    else if ('secretValue' in item && item.secretValue) textToCopy = item.secretValue;
    else textToCopy = item.title;

    navigator.clipboard.writeText(textToCopy);
    sound.click();
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveEdits = () => {
    if ('content' in item) {
      onUpdateItem({
        ...item,
        title: editTitle,
        content: editContent,
      } as SavedItem);
    } else if (item.type === 'code') {
      if (item.files?.length && activeCodeFile) {
        const nextFiles = item.files.map((f) =>
          f.path === activeCodeFile.path ? { ...f, code: editContent } : f,
        );
        onUpdateItem({
          ...item,
          title: editTitle,
          code: nextFiles[0]?.code || editContent,
          files: nextFiles,
        });
      } else {
        onUpdateItem({
          ...item,
          title: editTitle,
          code: editContent,
        } as SavedItem);
      }
    }
    sound.save();
    setIsEditing(false);
  };

  const formattedDate = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(item.createdAt));

  return (
    <dialog
      ref={(node) => {
        dialogRef.current = node;
        if (node && !node.open) node.showModal();
      }}
      aria-label={item.title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className={`memory-reader fixed inset-0 z-50 overflow-y-auto flex flex-col ${
        isDark ? 'bg-[#121214] text-[#F4F4F5]' : 'bg-white text-[#111111]'
      }`}
    >
      {/* Whole View Top Bar */}
      <header
        className={`sticky top-0 z-30 px-6 py-4 flex items-center justify-between border-b ${
          isDark ? 'bg-[#121214]/95 border-zinc-800/80' : 'bg-white/95 border-zinc-200/80'
        }`}
      >
        {/* Back Button & Item Info */}
        <div className="flex items-center gap-3 flex-wrap">
          <button
            type="button"
            onClick={() => {
              sound.click();
              onClose();
            }}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
              isDark
                ? 'bg-zinc-800/80 text-zinc-300 hover:text-white hover:bg-zinc-700'
                : 'bg-zinc-100 text-zinc-700 hover:text-zinc-950 hover:bg-zinc-200'
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>

          {currentFolder && (
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium ${
                isDark ? 'bg-zinc-800 text-zinc-300' : 'bg-zinc-100 text-zinc-700'
              }`}
            >
              <FolderAppIcon folder={currentFolder} className="w-3 h-3 text-indigo-400 shrink-0" />
              <span>{currentFolder.name}</span>
            </span>
          )}

          <span
            className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${
              isDark ? 'bg-zinc-800 text-zinc-400' : 'bg-zinc-100 text-zinc-500'
            }`}
          >
            {typeLabel(item)}
          </span>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2">
          {(item.type === 'markdown' || item.type === 'note' || item.type === 'code') && (
            <button
              type="button"
              onClick={() => {
                sound.click();
                if (isEditing) {
                  handleSaveEdits();
                } else {
                  setIsEditing(true);
                }
              }}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                isEditing
                  ? isDark
                    ? 'bg-white text-zinc-950 font-semibold'
                    : 'bg-zinc-900 text-white font-medium'
                  : isDark
                    ? 'bg-zinc-800/80 text-zinc-300 hover:text-white'
                    : 'bg-zinc-100 text-zinc-700 hover:text-zinc-950'
              }`}
            >
              {isEditing ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Done</span>
                </>
              ) : (
                <>
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={handleCopy}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
              isDark
                ? 'bg-zinc-800/80 text-zinc-300 hover:text-white'
                : 'bg-zinc-100 text-zinc-700 hover:text-zinc-950'
            }`}
            title="Copy content"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-500" />
                <span className="text-emerald-500">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              sound.pin();
              onTogglePin(item.id);
            }}
            className={`p-2 rounded-xl transition-colors cursor-pointer ${
              item.isPinned
                ? isDark
                  ? 'bg-white text-zinc-950'
                  : 'bg-zinc-900 text-white'
                : isDark
                  ? 'text-zinc-400 hover:text-white hover:bg-zinc-800'
                  : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
            title={item.isPinned ? 'Unpin' : 'Pin to top'}
          >
            <Pin className={`w-3.5 h-3.5 ${item.isPinned ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              sound.delete();
              onDelete(item.id);
              onClose();
            }}
            className="p-2 rounded-xl text-zinc-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
            title="Delete item"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Main Canvas Viewport */}
      <main
        className={`flex-1 w-full max-w-4xl mx-auto px-6 sm:px-12 py-10 space-y-6 ${item.type === 'link' ? 'reader-link-main' : ''}`}
      >
        <div className="space-y-3 pb-4 border-b border-zinc-200/60 dark:border-zinc-800/60">
          {isEditing ? (
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              placeholder="Title..."
              className={`w-full text-2xl sm:text-4xl font-bold tracking-tight bg-transparent focus:outline-none ${
                isDark ? 'text-white' : 'text-zinc-900'
              }`}
            />
          ) : (
            <h1
              className={`text-2xl sm:text-4xl font-bold tracking-tight ${
                isDark ? 'text-white' : 'text-zinc-900'
              }`}
            >
              {getItemTitle(item)}
            </h1>
          )}

          {item.type === 'link' && (
            <a
              className="reader-link-url"
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              title={item.url}
            >
              {item.favicon && <img src={item.favicon} alt="" />}
              <span>{item.url}</span>
              <ExternalLink />
            </a>
          )}

          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
            <span>Saved on {formattedDate}</span>
            {item.tags && item.tags.length > 0 && (
              <>
                <span>•</span>
                <div className="flex items-center gap-1.5">
                  {item.tags.map((t) => (
                    <span key={t} className="text-zinc-500 dark:text-zinc-400">
                      #{t}
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {item.type === 'markdown' ? (
          <div>
            {isEditing ? (
              <textarea
                rows={20}
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                placeholder="Paste or write markdown here..."
                className={`w-full p-6 rounded-2xl font-mono text-sm leading-relaxed focus:outline-none border resize-none ${
                  isDark
                    ? 'bg-zinc-900/90 border-zinc-800 text-white focus:border-zinc-600'
                    : 'bg-zinc-50 border-zinc-200 text-zinc-900 focus:border-zinc-400'
                }`}
              />
            ) : (
              <div className="py-2">
                <MarkdownRenderer content={(item as MarkdownItem).content} isDark={isDark} />
              </div>
            )}
          </div>
        ) : item.type === 'note' ? (
          <div>
            {isEditing ? (
              <textarea
                rows={15}
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                className={`w-full p-6 rounded-2xl text-base leading-relaxed focus:outline-none border resize-none ${
                  isDark
                    ? 'bg-zinc-900/90 border-zinc-800 text-white focus:border-zinc-600'
                    : 'bg-zinc-50 border-zinc-200 text-zinc-900 focus:border-zinc-400'
                }`}
              />
            ) : (
              <div className="text-base sm:text-lg leading-relaxed whitespace-pre-wrap py-2">
                {(item as NoteItem).content}
              </div>
            )}
          </div>
        ) : item.type === 'x_post' ? (
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              {item.authorAvatar && (
                <img
                  src={item.authorAvatar}
                  alt=""
                  className="w-12 h-12 rounded-full object-cover"
                />
              )}
              <div>
                <h4 className="font-semibold text-base">{item.authorName}</h4>
                <p className="text-xs text-zinc-400">@{item.authorHandle.replace(/^@/, '')}</p>
              </div>
            </div>

            <p className="text-lg leading-relaxed whitespace-pre-wrap">{item.content}</p>

            {item.imageUrl && (
              <div className="rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800">
                <img src={item.imageUrl} alt="" className="w-full h-auto object-contain" />
              </div>
            )}

            <a
              href={item.postUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
            >
              <XIcon className="w-3.5 h-3.5" />
              <span>View on X</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        ) : item.type === 'reddit_post' ? (
          <div className="space-y-4">
            <p className="text-xs font-mono text-[var(--muted)]">
              {item.subreddit}
              {item.author ? ` · ${item.author}` : ''}
            </p>
            {item.content && <p className="text-lg leading-relaxed whitespace-pre-wrap">{item.content}</p>}
            {item.imageUrl && (
              <div className="rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800">
                <img src={item.imageUrl} alt="" className="w-full h-auto object-contain" />
              </div>
            )}
            <a
              href={item.postUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium border border-zinc-200 dark:border-zinc-800"
            >
              <span>Open in Reddit</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        ) : item.type === 'instagram_post' ? (
          <div className="space-y-4">
            <p className="text-sm font-mono font-semibold">@{item.handle.replace(/^@/, '')}</p>
            {item.imageUrl && (
              <div className="rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800">
                <img src={item.imageUrl} alt="" className="w-full h-auto object-contain" />
              </div>
            )}
            {item.caption && <p className="text-base leading-relaxed">{item.caption}</p>}
            {item.postUrl && (
              <a
                href={item.postUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-medium border border-zinc-200 dark:border-zinc-800"
              >
                <span>Open in Instagram</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        ) : item.type === 'link' ? (
          <div className={`reader-link-layout ${item.previewImage ? '' : 'reader-link-text-only'}`}>
            {item.previewImage && (
              <div className="reader-link-image">
                <img src={item.previewImage} alt={getItemTitle(item)} />
              </div>
            )}
            <div className="reader-link-summary">
              <span className="mind-eyebrow">Saved for later</span>
              {item.description && <p>{item.description}</p>}
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="mind-save-button"
              >
                <span>Open website</span>
                <ExternalLink />
              </a>
            </div>
          </div>
        ) : item.type === 'code' ? (
          <div className="space-y-4">
            {codeFiles.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[var(--line)]">
                {codeFiles.map((file) => (
                  <button
                    key={file.path}
                    type="button"
                    onClick={() => {
                      setActiveCodePath(file.path);
                      setEditContent(file.code);
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono whitespace-nowrap cursor-pointer ${
                      file.path === activeCodeFile?.path
                        ? isDark
                          ? 'bg-zinc-800 text-white font-semibold'
                          : 'bg-zinc-200 text-zinc-950 font-semibold'
                        : 'text-[var(--muted)]'
                    }`}
                  >
                    {file.path}
                  </button>
                ))}
              </div>
            )}
            {isEditing ? (
              <textarea
                rows={16}
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                className="w-full p-6 rounded-2xl font-mono text-sm leading-relaxed bg-zinc-950 text-zinc-100 border border-zinc-800 focus:outline-none"
              />
            ) : (
              <div className="rounded-2xl bg-zinc-950 p-6 border border-zinc-800 overflow-x-auto shadow-2xl">
                <pre className="text-zinc-100 font-mono text-sm leading-relaxed">
                  <code>{activeCodeFile?.code || (item as CodeItem).code}</code>
                </pre>
              </div>
            )}
          </div>
        ) : item.type === 'image' ? (
          <div className="space-y-4">
            {gallery.length > 1 ? (
              <ImageCarousel photos={gallery} maxHeightClass="max-h-[600px]" />
            ) : (
              <div className="rounded-2xl overflow-hidden border border-zinc-200 dark:border-zinc-800 max-h-[600px] flex items-center justify-center bg-zinc-100 dark:bg-zinc-900">
                <img src={item.imageUrl} alt="" className="w-full h-full object-contain" />
              </div>
            )}
            {item.caption && (
              <p className="text-base text-zinc-500 dark:text-zinc-400 italic text-center">
                {item.caption}
              </p>
            )}
          </div>
        ) : item.type === 'secret' ? (
          <div className="space-y-4 max-w-md">
            <SecretReveal item={item} />
          </div>
        ) : item.type === 'credential' ? (
          <div className="space-y-4 max-w-md">
            <p className="text-xs font-mono uppercase text-[var(--muted)]">
              Stored only in this browser · never synced
            </p>
            {credentialDetails && (
              <div className="space-y-3 p-5 rounded-2xl border border-[var(--line)]">
                <div>
                  <span className="text-xs text-[var(--muted)] block">Website</span>
                  <a
                    href={credentialDetails.website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline text-sm"
                  >
                    {credentialDetails.website}
                  </a>
                </div>
                {credentialDetails.username && (
                  <div>
                    <span className="text-xs text-[var(--muted)] block">Username</span>
                    <span className="font-mono text-sm">{credentialDetails.username}</span>
                  </div>
                )}
                <div>
                  <span className="text-xs text-[var(--muted)] block">Password</span>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-sm">
                      {revealCredential ? credentialDetails.password : '••••••••••••'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setRevealCredential((v) => !v)}
                      className="p-1 text-[var(--muted)] cursor-pointer"
                    >
                      {revealCredential ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        ) : null}
      </main>
    </dialog>
  );
};
