import React, { useEffect, useRef, useState } from 'react';
import { useCardExpansion } from '../hooks/useCardExpansion';
import { X, Copy, Check, Download, ChevronLeft, ChevronRight } from 'lucide-react';
import { sound } from '../utils/sound';
import { downloadImageFile } from '../utils/itemHelpers';

export interface LightboxImage {
  url: string;
  title?: string;
}

interface ImageViewerModalProps {
  isOpen: boolean;
  imageUrl: string | null;
  images?: LightboxImage[];
  initialIndex?: number;
  title: string | null;
  onClose: () => void;
  isDark?: boolean;
  sourceId?: string;
}

export const ImageViewerModal: React.FC<ImageViewerModalProps> = ({
  isOpen,
  imageUrl,
  images,
  initialIndex = 0,
  title,
  onClose,
  isDark = true,
  sourceId,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const imageFrameRef = useRef<HTMLDivElement>(null);
  useCardExpansion(imageFrameRef, sourceId, 'data-image-id');
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(initialIndex);

  const gallery = images && images.length > 0 ? images : imageUrl ? [{ url: imageUrl, title: title || undefined }] : [];
  const safeIndex = Math.max(0, Math.min(activeIndex, Math.max(0, gallery.length - 1)));
  const activePhoto = gallery[safeIndex];
  const multiple = gallery.length > 1;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (isOpen && dialog && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog?.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => () => dialogRef.current?.close(), []);

  useEffect(() => {
    if (!isOpen || !multiple) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setActiveIndex((prev) => (prev - 1 + gallery.length) % gallery.length);
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % gallery.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, multiple, gallery.length]);

  if (!isOpen || !activePhoto) return null;

  const handleCopyLink = () => {
    navigator.clipboard.writeText(activePhoto.url);
    sound.click();
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    sound.click();
    try {
      await downloadImageFile(activePhoto.url, activePhoto.title || title || 'anything-image');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <dialog
      ref={(node) => {
        dialogRef.current = node;
        if (node && !node.open) node.showModal();
      }}
      aria-label={activePhoto.title || title || 'Image preview'}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="memory-dialog fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8"
    >
      {/* Backdrop */}
      <div
        data-modal-backdrop
        onClick={() => {
          sound.click();
          onClose();
        }}
        className={`fixed inset-0 ${isDark ? 'bg-black/80' : 'bg-[#0f121a]/50'}`}
      />

      {/* Modal Content */}
      <div className="relative max-w-5xl max-h-[90vh] w-full flex flex-col items-center z-10">
        {/* Top Bar */}
        <div className="w-full flex items-center justify-between pb-3 px-2 text-xs font-mono text-zinc-500">
          <span
            className={`truncate max-w-md font-medium ${isDark ? 'text-zinc-200' : 'text-white'}`}
          >
            {activePhoto.title || title || 'Image Preview'}
            {multiple ? ` (${safeIndex + 1}/${gallery.length})` : ''}
          </span>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleCopyLink}
              className={`p-2 rounded-xl border cursor-pointer ${
                isDark
                  ? 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                  : 'bg-white border-zinc-200 text-zinc-700 hover:text-black'
              }`}
              title="Copy Image URL"
              aria-label="Copy Image URL"
            >
              {copied ? (
                <Check className="w-4 h-4 text-emerald-500" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload()}
              className={`p-2 rounded-xl border cursor-pointer disabled:opacity-50 ${
                isDark
                  ? 'bg-zinc-900 border-zinc-800 text-zinc-300 hover:text-white'
                  : 'bg-white border-zinc-200 text-zinc-700 hover:text-black'
              }`}
              title="Download image"
              aria-label="Download image"
            >
              <Download className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                sound.click();
                onClose();
              }}
              className={`p-2 rounded-xl ml-1 cursor-pointer ${
                isDark
                  ? 'bg-white text-zinc-950 hover:bg-zinc-200'
                  : 'bg-zinc-900 text-white hover:bg-black'
              }`}
              title="Close (Esc)"
              aria-label="Close image preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Image Frame */}
        <div
          ref={imageFrameRef}
          style={{ transformOrigin: '0 0' }}
          className={`memory-image-frame relative rounded-2xl overflow-hidden border shadow-2xl max-h-[80vh] flex items-center justify-center p-2 ${
            isDark ? 'bg-[#18181B] border-zinc-800' : 'bg-white border-zinc-200/90'
          }`}
        >
          <img
            src={activePhoto.url}
            alt={activePhoto.title || title || 'Preview'}
            className="max-h-[76vh] max-w-full w-auto object-contain rounded-xl select-none"
          />
          {multiple && (
            <>
              <button
                type="button"
                aria-label="Previous image"
                onClick={() => setActiveIndex((prev) => (prev - 1 + gallery.length) % gallery.length)}
                className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <button
                type="button"
                aria-label="Next image"
                onClick={() => setActiveIndex((prev) => (prev + 1) % gallery.length)}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/80 cursor-pointer"
              >
                <ChevronRight className="w-5 h-5" />
              </button>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
};
