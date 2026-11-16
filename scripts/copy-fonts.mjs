// Self-host the brand fonts (no Google Fonts request from visitors' browsers).
import fs from 'node:fs';
const files = {
  'italiana-latin-400-normal.woff2': '@fontsource/italiana',
  'cormorant-garamond-latin-500-normal.woff2': '@fontsource/cormorant-garamond',
  'cormorant-garamond-latin-500-italic.woff2': '@fontsource/cormorant-garamond',
  'cormorant-garamond-latin-600-normal.woff2': '@fontsource/cormorant-garamond',
  'dm-sans-latin-400-normal.woff2': '@fontsource/dm-sans',
  'dm-sans-latin-500-normal.woff2': '@fontsource/dm-sans',
  'dm-sans-latin-600-normal.woff2': '@fontsource/dm-sans',
};
fs.mkdirSync('public/fonts', { recursive: true });
for (const [f, pkg] of Object.entries(files)) fs.copyFileSync(`node_modules/${pkg}/files/${f}`, `public/fonts/${f}`);
console.log(`copied ${Object.keys(files).length} fonts`);
