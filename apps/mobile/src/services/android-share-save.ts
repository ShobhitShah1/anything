import { randomUUID } from 'expo-crypto';
import {
  cacheDirectory,
  copyAsync,
  deleteAsync,
  getInfoAsync,
  readAsStringAsync,
} from 'expo-file-system/legacy';
import type { ShareIntentFile } from 'expo-share-intent';
import type { SavedItem } from '../shared/types';
import { findDuplicateItem } from '../shared/utils/clipboard';
import type { useCollection } from '../state/collection';
import { itemUrl } from '../utils/item';
import { prependSaves } from '../utils/collection-data';
import { processShareIntent } from './share-intent';

export type AndroidShareFile = Pick<ShareIntentFile, 'path'> &
  Partial<Pick<ShareIntentFile, 'fileName' | 'mimeType' | 'size'>>;

export type AndroidSharePayload = {
  text?: string | null;
  title?: string | null;
  files?: AndroidShareFile[];
  inputError?: string | null;
};

type ShareSaveOptions = Pick<ReturnType<typeof useCollection>, 'commit' | 'enrich'> & {
  text?: string | null;
  title?: string | null;
  files: AndroidShareFile[];
  folderId?: string;
  existing: SavedItem[];
};

const maxFileBytes = 20 * 1024 * 1024;
const tooLarge = 'Share up to 20 MB at a time.';

export async function saveAndroidShare({
  text,
  title,
  files,
  folderId,
  existing,
  commit,
  enrich,
}: ShareSaveOptions) {
  if (files.reduce((total, file) => total + Math.max(0, file.size ?? 0), 0) > maxFileBytes) {
    throw new Error(tooLarge);
  }

  let bytes = 0;
  const fileReader: typeof readAsStringAsync = async (path, options) => {
    if (!cacheDirectory || !path.startsWith('content://')) {
      throw new Error('This shared file could not be opened.');
    }

    const temporary = `${cacheDirectory}anything-share-${randomUUID()}`;

    try {
      await copyAsync({ from: path, to: temporary });
      const info = await getInfoAsync(temporary);

      if (!info.exists) throw new Error('This shared file could not be opened.');
      bytes += info.size;
      if (bytes > maxFileBytes) throw new Error(tooLarge);

      return await readAsStringAsync(temporary, options);
    } finally {
      await deleteAsync(temporary, { idempotent: true }).catch(() => {});
    }
  };

  const items: SavedItem[] = [];

  await processShareIntent(
    {
      text,
      meta: title ? { title } : null,
      type: files.length ? 'file' : 'text',
      webUrl: null,
      files: files.map((file) => ({
        path: file.path,
        fileName: file.fileName || 'Shared file',
        mimeType: file.mimeType || '',
        size: file.size ?? null,
        width: null,
        height: null,
        duration: null,
      })),
    },
    {
      items: existing,
      save: async (item) => {
        items.push({ ...item, folderId });
      },
      setNotice: () => {},
    },
    { fileReader, triggerHaptics: false },
  );

  let saved: SavedItem[] = [];

  await commit((value) => {
    if (folderId && !value.folders.some((folder) => folder.id === folderId)) {
      throw new Error('This folder is no longer available. Choose another destination.');
    }

    saved = items.filter((item) => {
      const url = itemUrl(item);

      return !url || !findDuplicateItem(url, value.items);
    });

    return prependSaves(value, saved);
  });
  enrich(saved);

  return saved.length > 0;
}
