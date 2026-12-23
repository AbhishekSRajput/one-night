// Downloads the original scans into a folder outside the repository, checking each file.
//   node tools/fetch-assets.js ../scans          everything
//   node tools/fetch-assets.js ../scans alpha    only files with "alpha" in their name
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import { MODELS, SURFACES } from './asset-list.js';

const [, , out, only] = process.argv;
if (!out) throw new Error('Say where to put the originals, for example: node tools/fetch-assets.js ../scans');
const get = (url) => fetch(url, { headers: { 'User-Agent': 'game-asset-fetch/1.0' } });
const md5 = (data) => createHash('md5').update(data).digest('hex');

const jobs = [];
const add = (name, path, file) => {
  const safe = normalize(path);
  if (safe.startsWith('..') || safe.startsWith('/')) throw new Error(`Refusing odd path ${path}`);
  if (new URL(file.url).hostname !== 'dl.polyhaven.org') throw new Error(`Refusing odd address ${file.url}`);
  jobs.push({ to: join(out, name, safe), ...file });
};
await Promise.all([
  ...Object.entries(MODELS).map(async ([name, size]) => {
    const files = await (await get(`https://api.polyhaven.com/files/${name}`)).json();
    const main = files.gltf[size].gltf;
    add(name, `${name}.gltf`, main);
    for (const [path, file] of Object.entries(main.include)) add(name, path, file);
    // Which parts of a leaf picture are leaf comes separately.
    for (const map of Object.keys(files)) if (/alpha$/i.test(map)) add(name, `${map.toLowerCase()}.png`, files[map][size].png);
  }),
  ...Object.entries(SURFACES).map(async ([name, size]) => {
    const maps = await (await get(`https://api.polyhaven.com/files/${name}`)).json();
    for (const map of ['Diffuse', 'nor_gl', 'arm']) if (maps[map]?.[size]?.jpg) add(name, `${map}.jpg`, maps[map][size].jpg);
    const height = maps.Displacement?.[size];
    if (height?.jpg ?? height?.png) add(name, height.jpg ? 'height.jpg' : 'height.png', height.jpg ?? height.png);
  }),
]);
if (only) jobs.splice(0, jobs.length, ...jobs.filter((j) => j.to.includes(only)));
jobs.sort((a, b) => b.size - a.size); // taken from the end, so small files come first
const total = jobs.reduce((sum, j) => sum + j.size, 0);
console.log(`${jobs.length} files, ${(total / 1e6).toFixed(0)} MB`);

let done = 0;
let said = 0;
const work = async () => {
  for (let job; (job = jobs.pop()); ) {
    const have = await readFile(job.to).catch(() => null);
    if (!have || md5(have) !== job.md5) {
      let data;
      for (let tries = 0; !data || md5(data) !== job.md5; tries++) {
        if (tries > 3) throw new Error(`${job.url} keeps arriving damaged`);
        data = await get(job.url).then((r) => r.arrayBuffer()).then(Buffer.from).catch(() => null);
        data ??= Buffer.alloc(0);
      }
      await mkdir(dirname(job.to), { recursive: true });
      await writeFile(job.to, data);
    }
    done += job.size;
    if (done - said > total / 10 || done === total) console.log(`${((done / total) * 100).toFixed(0)}%`), (said = done);
  }
};
await Promise.all(Array.from({ length: 8 }, work));
console.log('All files present and undamaged.');
