import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import qrcode from 'qrcode-generator';
import { useCardExpansion } from '../hooks/useCardExpansion';
import { sound } from '../utils/sound';

interface GetAppsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isDark: boolean;
}

const websiteBase = import.meta.env.DEV
  ? __SHOWCASE_PUBLIC_PATH__
  : `${import.meta.env.BASE_URL}about/`;
function androidDownloadUrl(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  try {
    const url = new URL(value.trim());
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {
    return;
  }
}

function playButtonUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    if (url.hostname === 'play.google.com' && !url.searchParams.has('referrer')) {
      url.searchParams.set('referrer', 'utm_source=web_app&utm_medium=download_modal');
    }
    return url.href;
  } catch {
    return rawUrl;
  }
}

export const GetAppsModal: React.FC<GetAppsModalProps> = ({ isOpen, onClose, isDark }) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useCardExpansion(panelRef, undefined, 'data-apps-trigger', false);

  const [androidUrl, setAndroidUrl] = useState(
    () =>
      androidDownloadUrl(import.meta.env.VITE_GOOGLE_PLAY_URL) ||
      androidDownloadUrl(import.meta.env.VITE_ANDROID_APK_URL),
  );
  const [copyStatus, setCopyStatus] = useState('');
  const androidQr = useMemo(() => {
    if (!androidUrl) return;
    try {
      const code = qrcode(0, 'M');
      code.addData(androidUrl);
      code.make();
      return code.createDataURL(6, 24);
    } catch {
      return;
    }
  }, [androidUrl]);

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
    if (!isOpen) return;
    let active = true;
    fetch(`${websiteBase}site-config.json`)
      .then((res) => (res.ok ? res.json() : null))
      .then((config) => {
        if (!active || !config?.links) return;
        const link =
          androidDownloadUrl(config.links.googlePlay) ||
          androidDownloadUrl(config.links.androidApk);
        if (link) setAndroidUrl((current) => current ?? link);
      })
      .catch(() => {
        /* Fallback links remain usable offline. */
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const address = `${location.origin}${import.meta.env.BASE_URL}`;
  const handleCopyAddress = async () => {
    try {
      await navigator.clipboard.writeText(address);
      sound.click();
      setCopyStatus('Copied');
    } catch {
      setCopyStatus('Could not copy. Select the address to copy it manually.');
    }
  };

  return (
    <dialog
      ref={(node) => {
        dialogRef.current = node;
        if (node && !node.open) node.showModal();
      }}
      aria-labelledby="get-apps-heading"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="memory-dialog apps-dialog"
    >
      <div
        data-modal-backdrop
        onClick={() => {
          sound.click();
          onClose();
        }}
        className={`fixed inset-0 ${isDark ? 'bg-black/78' : 'bg-[#0f121a]/58'} backdrop-blur-[3px]`}
      />

      <div ref={panelRef} className="apps-panel">
        <button
          type="button"
          className="apps-close"
          aria-label="Close download options"
          onClick={() => {
            sound.click();
            onClose();
          }}
        >
          <X aria-hidden="true" />
        </button>

        <div className="apps-hero">
          <img
            className="apps-art-image"
            src={`${import.meta.env.BASE_URL}welcome-moon.webp`}
            alt=""
          />
          <div className="apps-intro">
            <h2 id="get-apps-heading">Anything for Android</h2>
            {androidUrl ? (
              <div className="apps-install-options">
                <a
                  className="apps-android-button"
                  href={playButtonUrl(androidUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {new URL(androidUrl).hostname === 'play.google.com'
                    ? 'Get it on Google Play'
                    : 'Download for Android'}
                </a>
                {androidQr && (
                  <a
                    className="apps-qr"
                    href={androidUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Scan with your phone to download Anything for Android"
                  >
                    <img src={androidQr} alt="" width="120" height="120" />
                    <span>Scan with your phone</span>
                  </a>
                )}
              </div>
            ) : (
              <p className="apps-android-status">Android download unavailable.</p>
            )}
          </div>
          <div className="apps-product-preview" aria-hidden="true">
            <img src={`${websiteBase}assets/mobile-home.png`} alt="" width="1080" height="2400" />
          </div>
        </div>

        <section className="apps-extension" aria-label="Browser extension">
          <div className="apps-extension-row">
            <h3>Browser extension</h3>
            <a
              href={`${import.meta.env.BASE_URL}anything-extension.zip`}
              download="anything-extension.zip"
              className="apps-extension-download"
            >
              Download ZIP
            </a>
          </div>
          <details className="apps-setup">
            <summary>Chrome &amp; Edge setup</summary>
            <ol>
              <li>Extract the ZIP.</li>
              <li>In Extensions, turn on Developer mode and choose Load unpacked.</li>
              <li>Select the extracted folder and connect it to this address.</li>
            </ol>
            <div className="apps-copy">
              <input readOnly aria-label="Anything web address" value={address} />
              <button type="button" onClick={() => void handleCopyAddress()}>
                {copyStatus === 'Copied' ? (
                  <Check aria-hidden="true" />
                ) : (
                  <Copy aria-hidden="true" />
                )}
                {copyStatus === 'Copied' ? 'Copied' : 'Copy'}
              </button>
            </div>
            {copyStatus && (
              <p role="status" className="apps-status">
                {copyStatus}
              </p>
            )}
          </details>
        </section>
      </div>
    </dialog>
  );
};
