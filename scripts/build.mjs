/**
 * The page, as the app carries it and the computer opens it: one file, dist/index.html, made from src/index.html with
 * src/guard.js (first: the start watched, so a part a phone can't run never leaves a blank screen), src/ring.js (the
 * ring, drawn, for the notice guard.js shows should the start fail), src/style.css,
 * src/palettes.js (in the head: the colours chosen, before anything is drawn), src/launch.js (0.0.32, in the head: when
 * the launch picture, drawn by the stylesheet from the first frame, gives way), src/swatches.js (each palette's world, as
 * the scene draws it, for Settings), src/scene.js (the scene's shaders and its renderer), src/shell.js (0.0.25: the shell
 * built into PocketGod, on the phone's files), src/app.js, src/app-bridge.js (0.0.30: what each app PocketGod houses gets,
 * kept as text) and src/apps.js (0.0.30: the apps PocketGod houses) put inside it
 * and the version put in (the phone's app opens one file, with nothing else to fetch).
 *
 * First, the page's own files are held to the phones it is built for (devices.json; scripts/floor.mjs): a feature
 * newer than a phone's browser, or a uniform array in the shader, stops the build, named with where it is.
 *
 *   npm run build
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { devices, said } from './devices.mjs';
import { beyond, uniformArrays } from './floor.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
// Line ends made LF, so the page is the same file on any computer, whatever git does with line ends there (the .ipa
// carries this very page, and a build without LLVM keeps the .ipa only if it does).
const read = (name) => readFileSync(join(root, 'src', name), 'utf8').replace(/\r\n/g, '\n');

let phones;
try {
  phones = devices(root);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
const own = [['guard.js', 'js'], ['ring.js', 'js'], ['palettes.js', 'js'], ['launch.js', 'js'], ['swatches.js', 'js'], ['scene.js', 'js'], ['shell.js', 'js'], ['app.js', 'js'],
  ['apps.js', 'js'], ['app-bridge.js', 'js'], ['style.css', 'css'], ['index.html', 'html']]
  .map(([name, kind]) => ({ name: `src/${name}`, text: read(name), kind }));
const late = beyond(own, phones.iphone.safari, phones.android.chrome);
const arrays = uniformArrays(own);
if (late.length || arrays.length) {
  console.error(`The page uses what the phones it is built for lack (devices.json: ${said(phones)}):`);
  for (const f of late) console.error(`  ${f.what}: ${f.file}, line ${f.line} (needs ${f.needs})`);
  for (const f of arrays) console.error(`  a uniform array in the shader: ${f.file}, line ${f.line} (each colour its own uniform)`);
  console.error('Use what those browsers have, or check for it first (scripts/floor.mjs).');
  process.exit(1);
}

let page = read('index.html');
const parts = [
  ['<script src="guard.js"></script>', () => `<script>\n${read('guard.js').replaceAll('</script', '<\\/script')}</script>`],
  ['<script src="ring.js"></script>', () => `<script>\n${read('ring.js')}</script>`],
  ['<link rel="stylesheet" href="style.css">', () => `<style>\n${read('style.css')}</style>`],
  ['<script src="palettes.js"></script>', () => `<script>\n${read('palettes.js').replaceAll('</script', '<\\/script')}</script>`],
  ['<script src="launch.js"></script>', () => `<script>\n${read('launch.js')}</script>`],
  ['<script src="swatches.js"></script>', () => `<script>\n${read('swatches.js')}</script>`],
  ['<script src="scene.js"></script>', () => `<script>\n${read('scene.js').replaceAll('</script', '<\\/script')}</script>`],
  ['<script src="shell.js"></script>', () => `<script>\n${read('shell.js').replaceAll('</script', '<\\/script')}</script>`],
  ['<script src="app.js"></script>', () => `<script>\n${read('app.js').replaceAll('</script', '<\\/script')}</script>`],
  // (0.0.30) what each app PocketGod houses gets, as text the page hands the phone's app (never run in the page itself)
  ['<script type="text/x-pocketgod-app" id="app-bridge" src="app-bridge.js"></script>',
    () => `<script type="text/x-pocketgod-app" id="app-bridge">\n${read('app-bridge.js').replaceAll('</script', '<\\/script')}</script>`],
  ['<script src="apps.js"></script>', () => `<script>\n${read('apps.js').replaceAll('</script', '<\\/script')}</script>`],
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
console.log(`dist/index.html: PocketGod ${version}, ${(page.length / 1024).toFixed(0)} kB, for ${said(phones)}`);
