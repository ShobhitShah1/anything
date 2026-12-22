export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  if (
    path &&
    (path.includes('dataUrl=') ||
      path.includes('expo-sharing') ||
      path.startsWith('file://') ||
      path.startsWith('/share') ||
      path.includes('anythingShareKey'))
  ) {
    return '/';
  }

  return path;
}
