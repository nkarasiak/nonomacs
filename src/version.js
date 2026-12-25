// The deploy (.github/workflows/pages.yml) stamps v0.<commit count>-<short hash> here and in sw.js (D32).
export const VERSION = 'dev';
export const pretty = (v) => v.replace(/-(\w+)$/, ' · $1');
