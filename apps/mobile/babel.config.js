const fs = require('node:fs');
const path = require('node:path');

let lucideMap;

function getLucideIconMap() {
  if (lucideMap) return lucideMap;

  lucideMap = new Map();

  const indexFile = path.resolve(
    path.dirname(require.resolve('lucide-react-native')),
    '../esm/lucide-react-native.mjs',
  );
  const source = fs.readFileSync(indexFile, 'utf8');
  const exportRe = /export\s*\{([^}]+)\}\s*from\s*'\.\/icons\/([^']+)\.mjs';/g;

  for (const match of source.matchAll(exportRe)) {
    const [, exportsList, file] = match;

    for (const aliasMatch of exportsList.matchAll(/default\s+as\s+([A-Za-z0-9_]+)/g)) {
      lucideMap.set(aliasMatch[1], file);
    }
  }

  return lucideMap;
}

function lucideDirectImportsPlugin({ types: t }) {
  return {
    visitor: {
      ImportDeclaration(importPath) {
        if (importPath.node.source.value !== 'lucide-react-native') return;
        if (importPath.node.importKind === 'type') return;

        const iconMap = getLucideIconMap();
        const replacements = [];
        const remaining = [];

        for (const specifier of importPath.node.specifiers) {
          if (
            t.isImportSpecifier(specifier) &&
            specifier.importKind !== 'type' &&
            t.isIdentifier(specifier.imported)
          ) {
            const file = iconMap.get(specifier.imported.name);

            if (file) {
              replacements.push(
                t.importDeclaration(
                  [t.importDefaultSpecifier(specifier.local)],
                  t.stringLiteral(`lucide-react-native/icons/${file}`),
                ),
              );
              continue;
            }
          }

          remaining.push(specifier);
        }

        if (!replacements.length) return;

        if (remaining.length) {
          importPath.node.specifiers = remaining;
          importPath.insertBefore(replacements);
        } else {
          importPath.replaceWithMultiple(replacements);
        }
      },
    },
  };
}

module.exports = function (api) {
  api.cache(true);

  return {
    presets: ['babel-preset-expo'],
    plugins: [lucideDirectImportsPlugin],
  };
};
