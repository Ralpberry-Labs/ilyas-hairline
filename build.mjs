// `node build.mjs` writes the website: a small page plus compressed files browsers keep.
// `--offline <path>` also writes the whole game as one self-contained HTML file.
import { readFile, writeFile, mkdir, cp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { build } from 'esbuild';
import { delta, undelta } from './src/pack.js';

const root = path.dirname(new URL(import.meta.url).pathname);
const at = (...parts) => path.join(root, ...parts);
const digest = data => createHash('sha256').update(data).digest('hex').slice(0, 10);
const GRID = {'head.bin': [9, 257], 'sculpt.bin': [6, 448], 'calibrated.bin': [6, 448], 'shape.bin': [6, 448], 'projection.bin': [6, 448]};

async function pack(file) {
  const raw = await readFile(file), grid = GRID[path.basename(file)];
  if (!grid) return gzipSync(raw, {level: 9});
  const values = new Int16Array(new Uint8Array(raw).buffer), coded = delta(values, ...grid), back = undelta(coded, ...grid);
  if (values.some((value, i) => value !== back[i])) throw new Error('Packing changed ' + file);
  return gzipSync(coded, {level: 9});
}

const guests = {};
for (const key of ['jeff', 'marc', 'satya', 'marques']) {
  guests[key] = {};
  for (const name of ['shape.bin', 'projection.bin', 'beard.bin']) guests[key][name] = await pack(at('public/characters', key, name));
  for (const name of ['sheet.jpg', 'shaved.webp']) guests[key][name] = await readFile(at('public/characters', key, name));
}
const guestVersion = digest(Buffer.concat(Object.values(guests).flatMap(files => Object.values(files))));

async function bundle(offline) {
  const files = new Map();
  const add = (name, data) => {
    const extension = path.extname(name), served = 'assets/' + path.basename(name, extension) + '.' + digest(data) + extension;
    files.set(served, data);
    return served;
  };
  const result = await build({
    entryPoints: ['src/app.js'], absWorkingDir: root, bundle: true, minify: true, format: 'esm', target: 'es2022',
    legalComments: 'inline', write: false, define: {GUEST_VERSION: JSON.stringify(guestVersion)},
    plugins: [{name: 'assets', setup(b) {
      b.onLoad({filter: /\.(bin|mp3|jpg|webp)$/}, async ({path: file}) => {
        const packed = file.endsWith('.bin'), data = packed ? await pack(file) : await readFile(file);
        if (offline) return {contents: data, loader: packed || file.endsWith('.mp3') ? 'binary' : 'dataurl'};
        return {contents: JSON.stringify(add(path.basename(file).replace('.bin', '.pack'), data)), loader: 'json'};
      });
    }}],
  });
  return {code: result.outputFiles[0].text, files, add};
}

let page = await readFile(at('src/index.html'), 'utf8');
try {
  if ((await readFile(at('public/launch.mp4'))).length) page = page.replace('id="launch" hidden', 'id="launch"');
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const site = await bundle(false);
const app = site.add('app.js', Buffer.from(site.code));
const find = name => [...site.files.keys()].find(file => file.startsWith('assets/' + name + '.'));
const posters = {};
for (const name of ['poster', 'poster-phone']) posters[name] = site.add(name + '.webp', await readFile(at('src/assets', name + '.webp')));
const head = [
  `<link rel="preload" as="image" href="${posters.poster}" media="(min-width:700px)" fetchpriority="high">`,
  `<link rel="preload" as="image" href="${posters['poster-phone']}" media="(max-width:699.9px)" fetchpriority="high">`,
  `<link rel="modulepreload" href="${app}">`,
  ...['head', 'sculpt', 'calibrated', 'beard', 'hand'].map(name => `<link rel="preload" as="fetch" crossorigin href="${find(name)}">`),
  ...['sheet', 'shaved'].map(name => `<link rel="preload" as="image" href="${find(name)}">`),
].join('');
const web = page.replace('<!--HEAD-->', head).replace('POSTER_PHONE', posters['poster-phone']).replace('POSTER', posters.poster)
  .replace('<!--APP-->', `<script type="module" src="${app}"></script>`);
await rm(at('dist'), {recursive: true, force: true});
await mkdir(at('dist/assets'), {recursive: true});
await cp(at('public'), at('dist'), {recursive: true, filter: source => !source.includes('characters')});
for (const [name, data] of site.files) await writeFile(at('dist', name), data);
for (const [key, files] of Object.entries(guests)) {
  await mkdir(at('dist/characters', key), {recursive: true});
  for (const [name, data] of Object.entries(files)) await writeFile(at('dist/characters', key, name.replace('.bin', '.pack')), data);
}
await writeFile(at('dist/index.html'), web);
console.log('Built dist/index.html');

const offlineIndex = process.argv.indexOf('--offline');
if (offlineIndex !== -1) {
  const destination = process.argv[offlineIndex + 1];
  if (!destination) throw new Error('Provide an output path after --offline');
  const single = await bundle(true);
  const blocks = Object.entries(guests).map(([key, files]) => '<script type="application/json" id="guest-' + key + '">'
    + JSON.stringify(Object.fromEntries(Object.entries(files).map(([name, data]) => [name.replace('.bin', '.pack'), data.toString('base64')]))) + '</script>');
  const html = page.replace('<!--HEAD-->', '').replace(/<picture[\s\S]*?<\/picture>/, '')
    .replace('<!--APP-->', () => blocks.join('') + '<script type="module">' + single.code.replaceAll('</script', '<\\/script') + '</script>')
    .replace('href="launch.mp4"', 'href="https://ilyas-hairline.pages.dev/launch.mp4"');
  await writeFile(destination, html);
}
