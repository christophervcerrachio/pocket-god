/**
 * The page, as the app carries it and the computer opens it: one file, dist/index.html, made from src/index.html with
 * src/style.css, src/palettes.js (in the head: the colours chosen, before anything is drawn) and src/app.js put inside
 * it and the version put in (the phone's app opens one file, with nothing else to fetch).
 *
 *   npm run build
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
// Line ends made LF, so the page is the same file on any computer, whatever git does with line ends there (the .ipa
// carries this very page, and a build without LLVM keeps the .ipa only if it does).
const read = (name) => readFileSync(join(root, 'src', name), 'utf8').replace(/\r\n/g, '\n');
let page = read('index.html');
const parts = [
  ['<link rel="stylesheet" href="style.css">', () => `<style>\n${read('style.css')}</style>`],
  ['<script src="palettes.js"></script>', () => `<script>\n${read('palettes.js').replaceAll('</script', '<\\/script')}</script>`],
  ['<script src="app.js"></script>', () => `<script>\n${read('app.js').replaceAll('</script', '<\\/script')}</script>`],
];
for (const [tag, inside] of parts) {
  if (!page.includes(tag)) {
    console.error(`src/index.html has no ${tag} to put its file in.`);
    process.exit(1);
  }
  page = page.replace(tag, inside);
}
if (!page.includes('%VERSION%')) {
  console.error('src/index.html has no %VERSION% to put the version in.');
  process.exit(1);
}
page = page.replaceAll('%VERSION%', version);
mkdirSync(join(root, 'dist'), { recursive: true });
writeFileSync(join(root, 'dist', 'index.html'), page);
console.log(`dist/index.html: PocketGod ${version}, ${(page.length / 1024).toFixed(0)} kB`);
