import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

interface CollectionAdProps {
  isDark?: boolean;
  compact?: boolean;
  list?: boolean;
  slotKey?: string;
  onOpenApps?: () => void;
}

const ADSENSE_CLIENT = (import.meta.env.VITE_ADSENSE_CLIENT as string | undefined)?.trim() || '';
const ADSENSE_FEED_SLOT =
  (import.meta.env.VITE_ADSENSE_FEED_SLOT as string | undefined)?.trim() || '';
const ADSENSE_DETAIL_SLOT =
  (import.meta.env.VITE_ADSENSE_DETAIL_SLOT as string | undefined)?.trim() || '';

const HOUSE_ADS = [
  {
    eyebrow: 'Anything · Mobile',
    headline: 'Keep your collection in your pocket',
    body: 'Save links from any share sheet on Android, browse offline, and sync with your desktop.',
    cta: 'Get mobile app',
    action: 'apps' as const,
  },
  {
    eyebrow: 'Anything · Browser Extension',
    headline: 'One-click capture across the web',
    body: 'Save pages, selected text, and images directly from Chrome or Edge without leaving your tab.',
    cta: 'Download extension',
    action: 'extension' as const,
  },
  {
    eyebrow: 'Anything · Web App',
    headline: 'Install Anything for instant launch',
    body: 'Add Anything to your dock or home screen for a fast, distraction-free workspace.',
    cta: 'Install options',
    action: 'apps' as const,
  },
];

let adSenseScriptLoaded = false;

function ensureAdSenseScript(client: string) {
  if (adSenseScriptLoaded || typeof document === 'undefined' || !client) return;
  adSenseScriptLoaded = true;
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
  script.crossOrigin = 'anonymous';
  document.head.appendChild(script);
}

export const CollectionAd: React.FC<CollectionAdProps> = ({
  isDark = false,
  compact = false,
  list = false,
  slotKey = '0',
  onOpenApps,
}) => {
  const insRef = useRef<HTMLModElement | null>(null);
  const [adFilled, setAdFilled] = useState(false);

  const slot = compact ? ADSENSE_DETAIL_SLOT || ADSENSE_FEED_SLOT : ADSENSE_FEED_SLOT;
  const useAdSense = Boolean(ADSENSE_CLIENT && slot);

  useEffect(() => {
    if (!useAdSense) return;
    ensureAdSenseScript(ADSENSE_CLIENT);
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {
      /* AdSense may be blocked by browser privacy extensions; fallback stays visible. */
    }
    const timer = window.setTimeout(() => {
      const node = insRef.current;
      if (node && node.getAttribute('data-ad-status') === 'filled') {
        setAdFilled(true);
      }
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [useAdSense, slotKey]);

  const variantIndex =
    Math.abs(
      [...slotKey].reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7),
    ) % HOUSE_ADS.length;
  const ad = HOUSE_ADS[variantIndex];

  const handleAction = () => {
    if (ad.action === 'extension') {
      const link = document.createElement('a');
      link.href = `${import.meta.env.BASE_URL}anything-extension.zip`;
      link.download = 'anything-extension.zip';
      document.body.appendChild(link);
      link.click();
      link.remove();
      return;
    }
    if (onOpenApps) {
      onOpenApps();
    } else {
      window.open(`${import.meta.env.BASE_URL}about/#anywhere`, '_blank', 'noopener,noreferrer');
    }
  };

  if (useAdSense && adFilled) {
    return (
      <aside
        aria-label="Sponsored advertisement"
        className={`memory-card p-3 ${list ? 'my-2' : ''}`}
        style={{ cursor: 'default' }}
      >
        <div className="flex items-center justify-between mb-2">
          <span className="text-[10px] font-medium tracking-wide uppercase text-[var(--muted)]">
            Sponsored
          </span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--accent-soft)] text-[var(--accent)]">
            Ad
          </span>
        </div>
        <ins
          ref={insRef}
          className="adsbygoogle block"
          style={{ display: 'block' }}
          data-ad-client={ADSENSE_CLIENT}
          data-ad-slot={slot}
          data-ad-format={compact ? 'horizontal' : 'auto'}
          data-full-width-responsive="true"
        />
      </aside>
    );
  }

  return (
    <aside
      aria-label="Sponsored"
      className={`rounded-[18px] border overflow-hidden transition-colors ${
        isDark
          ? 'bg-[#16171c] border-zinc-800/90 text-zinc-100'
          : 'bg-white border-[#dfe3e9] text-[#26282e]'
      } ${list ? 'my-2 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3' : compact ? 'p-4' : 'p-5'}`}
    >
      {useAdSense && (
        <ins
          ref={insRef}
          className="adsbygoogle hidden"
          data-ad-client={ADSENSE_CLIENT}
          data-ad-slot={slot}
          data-ad-format={compact ? 'horizontal' : 'auto'}
        />
      )}

      <div className={list ? 'min-w-0 flex-1 space-y-1' : 'space-y-2.5'}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-medium tracking-wider uppercase text-[var(--muted)] truncate">
            {ad.eyebrow}
          </span>
          <span
            className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
              isDark
                ? 'bg-[#485c8a]/25 text-[#9eb4e8]'
                : 'bg-[var(--accent-soft)] text-[var(--accent)]'
            }`}
          >
            Ad
          </span>
        </div>

        <h3
          className={`font-serif tracking-tight leading-snug ${
            compact || list ? 'text-base' : 'text-lg'
          }`}
        >
          {ad.headline}
        </h3>

        <p className="text-xs leading-relaxed text-[var(--muted)] line-clamp-2">{ad.body}</p>
      </div>

      <div className={list ? 'shrink-0' : 'pt-3.5'}>
        <button
          type="button"
          onClick={handleAction}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
            isDark
              ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100'
              : 'bg-[var(--accent-soft)] hover:bg-[#dce3f2] text-[#495873]'
          }`}
        >
          <span>{ad.cta}</span>
          <ArrowUpRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </aside>
  );
};
