import { readFile, writeFile, mkdir, cp } from 'node:fs/promises';
import { build } from 'esbuild';

const root = new URL('./', import.meta.url);
const bundled = await build({
  entryPoints: ['src/app.js'],
  absWorkingDir: root.pathname,
  bundle: true,
  loader: {'.bin': 'binary', '.mp3': 'binary', '.jpg': 'dataurl', '.webp': 'dataurl'},
  minify: true,
  legalComments: 'inline',
  write: false,
});
const entries = {PHOTO: 'sheet.webp', MODEL: 'head.bin', SCULPT: 'sculpt.bin', REGISTRATION: 'calibrated.bin'};
let html = await readFile(new URL('src/index.html', root), 'utf8');
try {
  const video = await readFile(new URL('public/launch.mp4', root));
  if (video.length) html = html.replace('id="launch" hidden', 'id="launch"');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
for (const [placeholder, filename] of Object.entries(entries)) {
  const buffer = await readFile(new URL('src/assets/' + filename, root));
  html = html.replace(placeholder, buffer.toString('base64'));
}
html = html.replace('CODE', () => bundled.outputFiles[0].text.replaceAll('</script', '<\\/script'));
await mkdir(new URL('dist/', root), {recursive: true});
await cp(new URL('public/', root), new URL('dist/', root), {recursive: true});
await writeFile(new URL('dist/index.html', root), html);
console.log('Built dist/index.html');
const offlineIndex = process.argv.indexOf('--offline');
if (offlineIndex !== -1) {
  const destination = process.argv[offlineIndex + 1];
  if (!destination) throw new Error('Provide an output path after --offline');
  const blocks = [];
  for (const key of ['jeff','marc','satya']) {
    const data = {};
    for (const filename of ['shape.bin','projection.bin','sheet.jpg','beard.bin','shaved.webp']) {
      data[filename] = (await readFile(new URL('public/characters/' + key + '/' + filename, root))).toString('base64');
    }
    blocks.push('<script type="application/json" id="guest-' + key + '">' + JSON.stringify(data) + '</script>');
  }
  // Guest data must be available before the application script starts.
  html = html.replace('<script type="application/octet-stream" id="model">', blocks.join('') + '<script type="application/octet-stream" id="model">');
  html = html.replace('href="launch.mp4"', 'href="https://ilyas-hairline.pages.dev/launch.mp4"');
  await writeFile(destination, html);
}
