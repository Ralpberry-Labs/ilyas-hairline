import { createRequire } from 'node:module';
import { readFile, writeFile, mkdir, cp } from 'node:fs/promises';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const root = new URL('./', import.meta.url);
const bundled = await build({
  entryPoints: ['src/app.js'],
  absWorkingDir: root.pathname,
  bundle: true,
  minify: true,
  legalComments: 'inline',
  write: false,
});
const entries = {PHOTO: 'sheet.png', MODEL: 'head.bin', SCULPT: 'sculpt.bin', REGISTRATION: 'calibrated.bin'};
let html = await readFile(new URL('src/index.html', root), 'utf8');
for (const [placeholder, filename] of Object.entries(entries)) {
  const buffer = await readFile(new URL('src/assets/' + filename, root));
  html = html.replace(placeholder, buffer.toString('base64'));
}
html = html.replace('CODE', () => bundled.outputFiles[0].text.replaceAll('</script', '<\\/script'));
await mkdir(new URL('dist/', root), {recursive: true});
await cp(new URL('public/', root), new URL('dist/', root), {recursive: true});
await writeFile(new URL('dist/index.html', root), html);
console.log('Built dist/index.html');
