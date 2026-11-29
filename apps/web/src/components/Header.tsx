import React, { useId } from 'react';
import {
  Download,
  Upload,
  LayoutGrid,
  List,
  Clipboard,
  Search,
  X,
  Settings2,
  Sun,
  Moon,
  Trash2,
  Smartphone,
} from 'lucide-react';
import { ViewMode, SavedItem, ThemeMode } from '../types';
import type { FilterCategory } from './FilterBar';
import { sound } from '../utils/sound';
import { exportItemsToJson } from '../utils/storage';
import { BrandMark } from './BrandMark';
import { FolderAppIcon } from './FolderAppIcon';
import { AccountMenu } from './AccountMenu';
import type { CloudAccount } from '../hooks/useCloudAccount';

interface HeaderProps {
  account: CloudAccount;
  items: SavedItem[];
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  onImportItems: (items: SavedItem[]) => void;
  onDeleteAll: () => boolean;
  isDark?: boolean;
  themeMode: ThemeMode;
  onThemeModeChange: (mode: ThemeMode) => void;
  onToggleTheme?: () => void;
  onReadClipboard: () => void;
  autoClipboard: boolean;
  onToggleAutoClipboard: () => Promise<void>;
  searchQuery: string;
  searchPlaceholder: string;
  onSearchChange: (query: string) => void;
  selectedFilter: FilterCategory;
  onNavigate: (filter: FilterCategory) => void;
  onOpenApps: () => void;
  onNotify?: (message: string) => void;
}

export const Header: React.FC<HeaderProps> = ({
  account,
  items,
  viewMode,
  onViewModeChange,
  onImportItems,
  onDeleteAll,
  onReadClipboard,
  autoClipboard,
  onToggleAutoClipboard,
  searchQuery,
  searchPlaceholder,
  onSearchChange,
  selectedFilter,
  onNavigate,
  isDark,
  themeMode,
  onThemeModeChange,
  onToggleTheme,
  onOpenApps,
  onNotify,
}) => {
  const [soundOn, setSoundOn] = React.useState(sound.enabled);
  const [connecting, setConnecting] = React.useState(false);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const menuId = useId();

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        if (Array.isArray(parsed)) {
          onImportItems(parsed);
          sound.save();
          onNotify?.(`Imported ${parsed.length} ${parsed.length === 1 ? 'save' : 'saves'}.`);
        } else {
          onNotify?.('Choose a valid Anything JSON backup file.');
        }
      } catch {
        onNotify?.('Could not read that JSON backup file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <header className={`mind-header ${items.length === 0 ? 'welcome-header' : ''}`}>
      <div className="mind-header-shell">
        <div className="mind-topbar">
          <a
            href="#top"
            onClick={(event) => {
              event.preventDefault();
              sound.click();
              onNavigate('all');
              onViewModeChange('masonry');
            }}
            aria-label="Anything home"
            className="mind-brand"
          >
            <BrandMark />
            <span className="mind-wordmark">
              Anything<span>.</span>
            </span>
          </a>

          {items.length > 0 && (
            <nav className="mind-center-nav" aria-label="Collection sections">
              <button
                type="button"
                aria-pressed={
                  selectedFilter === 'all' && viewMode !== 'focus' && viewMode !== 'folders'
                }
                onClick={() => {
                  sound.click();
                  onNavigate('all');
                  onViewModeChange('masonry');
                }}
              >
                Everything
              </button>
              <button
                type="button"
                aria-pressed={selectedFilter === 'pinned' && viewMode !== 'focus' && viewMode !== 'folders'}
                onClick={() => {
                  sound.click();
                  onNavigate('pinned');
                  onViewModeChange('masonry');
                }}
              >
                Pinned
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'folders'}
                onClick={() => {
                  sound.click();
                  onViewModeChange('folders');
                }}
              >
                Folders
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'focus'}
                onClick={() => {
                  sound.click();
                  onViewModeChange('focus');
                }}
              >
                Focus
              </button>
            </nav>
          )}

          <div className="mind-topbar-actions">
            <button
              type="button"
              data-apps-trigger="header"
              onClick={() => {
                sound.click();
                onOpenApps();
              }}
              aria-haspopup="dialog"
              className="mind-download-button"
            >
              <Download aria-hidden="true" />
              <span>Download app</span>
            </button>

            <button
              type="button"
              onClick={onReadClipboard}
              aria-label="Inspect clipboard"
              title="Inspect clipboard"
              className="mind-icon-btn"
            >
              <Clipboard aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="mind-icon-btn"
            >
              {isDark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
            </button>

            <button
              type="button"
              popoverTarget={menuId}
              aria-label="Settings and backup"
              title="Settings"
              className="mind-icon-btn"
            >
              <Settings2 aria-hidden="true" />
            </button>

            <AccountMenu account={account} />
          </div>
        </div>

        {items.length > 0 && (
          <div className="mind-search-bar">
            <div className="mind-search">
              <Search aria-hidden="true" />
              <input
                id="collection-search"
                aria-label={searchPlaceholder.replace(/…$/, '')}
                type="search"
                value={searchQuery}
                onChange={(event) => onSearchChange(event.target.value)}
                placeholder={searchPlaceholder}
              />
              {searchQuery && (
                <button type="button" aria-label="Clear search" onClick={() => onSearchChange('')}>
                  <X />
                </button>
              )}
              {!searchQuery && <kbd aria-hidden="true">/</kbd>}
            </div>

            {viewMode !== 'folders' && (
              <div className="mind-header-actions">
                <div className="mind-view-toggle" role="group" aria-label="View layout">
                  {(
                    [
                      ['masonry', 'Grid', LayoutGrid],
                      ['list', 'List', List],
                      ['folders', 'Folders', FolderAppIcon],
                    ] as const
                  ).map(([mode, label, Icon]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-label={label}
                      aria-pressed={viewMode === mode}
                      title={label}
                      onClick={() => onViewModeChange(mode)}
                    >
                      <Icon />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div
        id={menuId}
        popover="auto"
        className="mind-options"
        onToggle={(event) => {
          if (event.newState === 'closed') setConfirmDelete(false);
        }}
      >
        <div className="settings-heading">
          <h2>Settings</h2>
          <button
            type="button"
            popoverTarget={menuId}
            popoverTargetAction="hide"
            aria-label="Close settings"
          >
            <X />
          </button>
        </div>

        <section className="settings-preferences" aria-label="Preferences">
          <label className="settings-row">
            <span>Appearance</span>
            <select
              value={themeMode}
              onChange={(event) => {
                sound.click();
                onThemeModeChange(event.target.value as ThemeMode);
              }}
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>

          <label className="settings-row settings-clipboard">
            <span>Interface sounds</span>
            <input
              type="checkbox"
              role="switch"
              checked={soundOn}
              onChange={() => setSoundOn(sound.toggle())}
            />
          </label>

          <label className="settings-row settings-clipboard">
            <span className="settings-copy">
              <span>Auto-save clipboard</span>
              <small id={`${menuId}-clipboard-hint`}>
                {connecting ? 'Allow clipboard access…' : 'While Anything is focused'}
              </small>
            </span>
            <input
              aria-label="Auto-save clipboard"
              aria-describedby={`${menuId}-clipboard-hint`}
              type="checkbox"
              role="switch"
              checked={autoClipboard}
              disabled={connecting}
              onChange={async () => {
                setConnecting(true);
                try {
                  await onToggleAutoClipboard();
                } finally {
                  setConnecting(false);
                }
              }}
            />
          </label>
        </section>

        <section className="settings-backups" aria-label="Backups">
          <h3>JSON backup</h3>
          <div className="settings-backup-actions">
            <label className="settings-row">
              <Upload aria-hidden="true" />
              Import
              <input
                aria-label="Import saves"
                type="file"
                accept=".json"
                onChange={handleFileUpload}
              />
            </label>
            <button
              type="button"
              className="settings-row"
              aria-label="Export saves"
              disabled={!items.length}
              onClick={() => exportItemsToJson(items)}
            >
              <Download aria-hidden="true" />
              Export
            </button>
          </div>
        </section>

        {items.length > 0 && (
          <div className="settings-delete">
            {confirmDelete ? (
              <>
                <p>
                  Delete all {items.length} saves, including pinned saves and saves in every
                  folder? This cannot be undone.{' '}
                  {account.enabled &&
                    'Cloud sync is on, so these deletions will also sync to your account. '}
                  Export a backup first if you want to keep them.
                </p>
                <div className="settings-delete-actions">
                  <button type="button" onClick={() => setConfirmDelete(false)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="danger-action"
                    onClick={() => {
                      if (onDeleteAll()) setConfirmDelete(false);
                    }}
                  >
                    Delete all {items.length} saves
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                className="danger-action"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 aria-hidden="true" />
                Delete all saves…
              </button>
            )}
          </div>
        )}
      </div>
    </header>
  );
};
