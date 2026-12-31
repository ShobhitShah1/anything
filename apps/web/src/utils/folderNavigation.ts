import type { Folder } from '../types';

export interface FolderNavigationEntry {
  folder: Folder;
  parentPath: string;
}

// Preserve collection order within each parent and keep every folder reachable,
// even when imported data contains a missing parent or circular relationship.
export function folderNavigationEntries(folders: Folder[]): FolderNavigationEntry[] {
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const children = new Map<string | undefined, Folder[]>();
  for (const folder of folders) {
    const parent = folder.parentId && byId.has(folder.parentId) ? folder.parentId : undefined;
    const siblings = children.get(parent) ?? [];
    siblings.push(folder);
    children.set(parent, siblings);
  }

  const entries: FolderNavigationEntry[] = [];
  const visited = new Set<string>();
  const walk = (root: Folder, parentPath: string) => {
    const stack = [{ folder: root, parentPath }];
    while (stack.length) {
      const entry = stack.pop()!;
      if (visited.has(entry.folder.id)) continue;
      visited.add(entry.folder.id);
      entries.push(entry);
      const path = [entry.parentPath, entry.folder.name].filter(Boolean).join(' / ');
      const nested = children.get(entry.folder.id) ?? [];
      for (let index = nested.length - 1; index >= 0; index--) {
        stack.push({ folder: nested[index], parentPath: path });
      }
    }
  };

  for (const root of children.get(undefined) ?? []) walk(root, '');
  for (const folder of folders) walk(folder, '');
  return entries;
}
