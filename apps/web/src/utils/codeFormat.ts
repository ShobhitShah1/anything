const extensionLanguages: Record<string, string> = {
  ts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  jsx: 'jsx',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  rb: 'ruby',
  rs: 'rust',
  go: 'go',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  swift: 'swift',
  c: 'c',
  h: 'c',
  cc: 'cpp',
  cpp: 'cpp',
  hpp: 'cpp',
  html: 'html',
  htm: 'html',
  css: 'css',
  scss: 'scss',
  sql: 'sql',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  json: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  md: 'markdown',
  markdown: 'markdown',
  txt: 'text',
};

export const CODE_EXTENSION_BY_LANGUAGE: Record<string, string> = {
  typescript: 'ts',
  tsx: 'tsx',
  javascript: 'js',
  jsx: 'jsx',
  python: 'py',
  ruby: 'rb',
  rust: 'rs',
  go: 'go',
  java: 'java',
  kotlin: 'kt',
  swift: 'swift',
  c: 'c',
  cpp: 'cpp',
  html: 'html',
  css: 'css',
  scss: 'scss',
  sql: 'sql',
  bash: 'sh',
  json: 'json',
  yaml: 'yaml',
  toml: 'toml',
  markdown: 'md',
  text: 'txt',
};

export function languageFromPath(path: string): string {
  const filename = path.trim().split(/[\\/]/).pop()?.toLowerCase() || '';
  return extensionLanguages[filename.split('.').pop() || filename] || 'text';
}

export function hasSupportedCodeExtension(path: string): boolean {
  const filename = path.trim().split(/[\\/]/).pop()?.toLowerCase() || '';
  const extension = filename.includes('.') ? filename.split('.').pop() || '' : '';
  return Boolean(extension && extensionLanguages[extension]);
}
