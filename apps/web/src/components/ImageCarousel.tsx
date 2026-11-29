import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';

export interface CarouselPhoto {
  url: string;
  aspectRatio?: number;
}

interface ImageCarouselProps {
  photos: CarouselPhoto[];
  onRemove?: (index: number) => void;
  onOpenImage?: (index: number) => void;
  maxHeightClass?: string;
  compact?: boolean;
}

export const ImageCarousel: React.FC<ImageCarouselProps> = ({
  photos,
  onRemove,
  onOpenImage,
  maxHeightClass = 'max-h-[420px]',
  compact = false,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);

  if (!photos.length) return null;

  const safeIndex = Math.min(activeIndex, photos.length - 1);
  const current = photos[safeIndex];
  const multiple = photos.length > 1;

  const goPrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveIndex((prev) => (prev - 1 + photos.length) % photos.length);
  };

  const goNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    setActiveIndex((prev) => (prev + 1) % photos.length);
  };

  return (
    <div className="space-y-2.5">
      <div
        className={`relative rounded-2xl overflow-hidden border border-zinc-200/80 dark:border-zinc-800 bg-zinc-100/80 dark:bg-zinc-900/70 flex items-center justify-center ${compact ? 'h-48' : ''}`}
      >
        <img
          src={current.url}
          alt={`Photo ${safeIndex + 1} of ${photos.length}`}
          onClick={() => onOpenImage?.(safeIndex)}
          className={`w-full ${compact ? 'h-48 object-contain' : `${maxHeightClass} object-contain`} select-none ${
            onOpenImage ? 'cursor-zoom-in' : ''
          }`}
        />

        {onRemove && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onRemove(safeIndex);
              setActiveIndex((prev) => Math.max(0, Math.min(prev, photos.length - 2)));
            }}
            aria-label={`Remove photo ${safeIndex + 1}`}
            title="Remove photo"
            className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-black/65 text-white flex items-center justify-center hover:bg-black/85 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {multiple && (
          <>
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous photo"
              className="absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/80 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={goNext}
              aria-label="Next photo"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/80 transition-colors cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <span className="absolute bottom-2.5 right-2.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-black/65 text-white">
              {safeIndex + 1} / {photos.length}
            </span>
          </>
        )}
      </div>

      {multiple && (
        <div className="flex items-center justify-center gap-1.5" role="tablist" aria-label="Photos">
          {photos.map((photo, index) => (
            <button
              key={`${photo.url.slice(-24)}-${index}`}
              type="button"
              role="tab"
              aria-selected={index === safeIndex}
              aria-label={`Show photo ${index + 1}`}
              onClick={() => setActiveIndex(index)}
              className={`h-1.5 rounded-full transition-all duration-150 cursor-pointer ${
                index === safeIndex
                  ? 'w-6 bg-[var(--accent)]'
                  : 'w-2 bg-zinc-300 dark:bg-zinc-700 hover:bg-zinc-400 dark:hover:bg-zinc-500'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
};
