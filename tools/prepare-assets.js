// Turns the original scans into small files for the web.
//   node tools/prepare-assets.js ../scans            everything
//   node tools/prepare-assets.js ../scans stones     one group, to try things out
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { quantize, reorder } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const [, , IN, only] = process.argv;
const OUT = 'public/scans';
await Promise.all([MeshoptEncoder.ready, MeshoptSimplifier.ready]);

// Each group becomes one model file. `levels` are triangle counts, near to far.
// `leaves` marks materials made of many small cards, which are thinned rather than smoothed.
const GROUPS = {
  stones: [
    { from: 'rock_moss_set_01', levels: [3600, 900], origin: 'middle' },
    { from: 'rock_moss_set_02', levels: [3600, 900], origin: 'middle' },
    { from: 'boulder_01', levels: [6000, 1200], origin: 'middle' },
    { from: 'coast_rocks_05', levels: [16000, 3000], origin: 'middle' },
    { from: 'coast_land_rocks_02', levels: [18000, 3500], origin: 'middle' },
  ],
  cliffs: [
    { from: 'coastal_cliff_02', levels: [42000, 9000], origin: 'middle' },
    { from: 'coastal_cliff_04', levels: [60000, 13000], origin: 'middle' },
  ],
  timber: [
    { from: 'dead_tree_trunk', levels: [5000, 900], origin: 'middle' },
    { from: 'dead_tree_trunk_02', levels: [6000, 1200], origin: 'middle' },
    { from: 'dry_branches_medium_01', levels: [900, 260], origin: 'middle' },
    { from: 'bark_debris_01', levels: [700, 160], origin: 'middle' },
  ],
  trees: [
    { from: 'fir_sapling_medium', levels: [60000, 13000], leaves: /twigs/ },
    { from: 'island_tree_01', levels: [56000, 12000], leaves: /leaves/ },
    { from: 'island_tree_02', levels: [48000, 11000], leaves: /leaves/ },
    { from: 'island_tree_03', levels: [48000, 11000], leaves: /leaves/ },
  ],
  plants: [
    { from: 'grass_medium_01', only: /(mid_a|mid_c|tall_a|tall_b|tall_c|small_a)/, levels: [420, 130], leaves: /./ },
    { from: 'grass_medium_02', only: /_(b|c|d|e)$/, levels: [520, 150], leaves: /./ },
    { from: 'fern_02', levels: [1600, 420], leaves: /./ },
    { from: 'shrub_02', levels: [3600, 800], leaves: /./ },
  ],
};

// Pictures: colour (with leaf shape or height in alpha), and a second one holding
// the tilt of the surface in red and green, roughness in blue and shade in alpha.
const T = (from, file) => ({ from, file });
const PICTURES = {
  'moss-stone-1': { size: 2048, detail: 1024, colour: T('rock_moss_set_01', 'textures/rock_moss_set_01_diff_2k.jpg'), tilt: 'textures/rock_moss_set_01_nor_gl_2k.jpg', rough: 'textures/rock_moss_set_01_rough_2k.jpg' },
  'moss-stone-2': { size: 2048, detail: 1024, colour: T('rock_moss_set_02', 'textures/rock_moss_set_02_diff_2k.jpg'), tilt: 'textures/rock_moss_set_02_nor_gl_2k.jpg', rough: 'textures/rock_moss_set_02_rough_2k.jpg' },
  boulder: { size: 1024, colour: T('boulder_01', 'textures/boulder_01_diff_2k.jpg'), tilt: 'textures/boulder_01_nor_gl_2k.jpg', arm: 'textures/boulder_01_arm_2k.jpg' },
  'shore-rock': { size: 1024, colour: T('coast_rocks_05', 'textures/coast_rocks_05_diff_2k.jpg'), tilt: 'textures/coast_rocks_05_nor_gl_2k.jpg', arm: 'textures/coast_rocks_05_arm_2k.jpg' },
  'land-rock': { size: 1024, colour: T('coast_land_rocks_02', 'textures/coast_land_rocks_02_diff_2k.jpg'), tilt: 'textures/coast_land_rocks_02_nor_gl_2k.jpg', arm: 'textures/coast_land_rocks_02_arm_2k.jpg' },
  'cliff-1': { size: 2048, colour: T('coastal_cliff_02', 'textures/coastal_cliff_02_diff_2k.jpg'), tilt: 'textures/coastal_cliff_02_nor_gl_2k.jpg', arm: 'textures/coastal_cliff_02_arm_2k.jpg' },
  'cliff-2': { size: 2048, colour: T('coastal_cliff_04', 'textures/coastal_cliff_04_diff_2k.jpg'), tilt: 'textures/coastal_cliff_04_nor_gl_2k.jpg', arm: 'textures/coastal_cliff_04_arm_2k.jpg' },
  'trunk-1': { size: 1024, colour: T('dead_tree_trunk', 'textures/dead_tree_trunk_diff_2k.jpg'), tilt: 'textures/dead_tree_trunk_nor_gl_2k.jpg', arm: 'textures/dead_tree_trunk_arm_2k.jpg' },
  'trunk-2': { size: 1024, colour: T('dead_tree_trunk_02', 'textures/dead_tree_trunk_02_diff_2k.jpg'), tilt: 'textures/dead_tree_trunk_02_nor_gl_2k.jpg', arm: 'textures/dead_tree_trunk_02_arm_2k.jpg' },
  branches: { size: 512, colour: T('dry_branches_medium_01', 'textures/dry_branches_medium_01_diff_1k.jpg'), tilt: 'textures/dry_branches_medium_01_nor_gl_1k.jpg', arm: 'textures/dry_branches_medium_01_arm_1k.jpg' },
  debris: { size: 512, colour: T('bark_debris_01', 'textures/bark_debris_01_diff_1k.jpg'), tilt: 'textures/bark_debris_01_nor_gl_1k.jpg', arm: 'textures/bark_debris_01_arm_1k.jpg' },
  'fir-wood': { size: 512, colour: T('fir_sapling_medium', 'textures/fir_sapling_medium_branches_diff_1k.jpg'), tilt: 'textures/fir_sapling_medium_branches_nor_gl_1k.jpg', arm: 'textures/fir_sapling_medium_branches_arm_1k.jpg' },
  'fir-twigs': { size: 1024, leaf: 'twigs_alpha.png', colour: T('fir_sapling_medium', 'textures/fir_sapling_medium_twigs_diff_1k.jpg'), tilt: 'textures/fir_sapling_medium_twigs_nor_gl_1k.jpg', arm: 'textures/fir_sapling_medium_twigs_arm_1k.jpg' },
  ...Object.fromEntries([1, 2, 3].map((n) => [`shore-tree-${n}`, { size: 1024, colour: T(`island_tree_0${n}`, `textures/island_tree_0${n}_diff_1k.jpg`), tilt: `textures/island_tree_0${n}_nor_gl_1k.jpg`, arm: `textures/island_tree_0${n}_arm_1k.jpg` }])),
  'shore-tree-leaves': { size: 1024, leaf: 'leaves_alpha.png', colour: T('island_tree_01', 'textures/island_tree_01_leaves_diff_1k.jpg'), tilt: 'textures/island_tree_01_leaves_nor_gl_1k.jpg', arm: 'textures/island_tree_01_leaves_arm_1k.jpg' },
  'shore-tree-twigs': { size: 512, colour: T('island_tree_01', 'textures/island_tree_01_branches_diff_1k.jpg'), tilt: 'textures/island_tree_01_branches_nor_gl_1k.jpg', arm: 'textures/island_tree_01_branches_arm_1k.jpg' },
  ...Object.fromEntries([['grass-green', 'grass_medium_01'], ['grass-dry', 'grass_medium_02'], ['fern', 'fern_02'], ['shrub', 'shrub_02']].map(([to, from]) => [to, { size: to === 'grass-green' ? 1024 : 512, leaf: 'alpha.png', colour: T(from, `textures/${from}_diff_1k.jpg`), tilt: `textures/${from}_nor_gl_1k.jpg`, arm: `textures/${from}_arm_1k.jpg` }])),
  ...Object.fromEntries([['sand', 'coast_sand_01'], ['forest', 'forrest_ground_01'], ['leaves', 'forest_leaves_02'], ['rock', 'rock_face_03'], ['bark', 'bark_brown_02']].map(([to, from]) => [`ground-${to}`, { size: to === 'bark' ? 1024 : 2048, height: true, colour: T(from, 'Diffuse.jpg'), tilt: 'nor_gl.jpg', arm: 'arm.jpg' }])),
};

// ------------------------------------------------------------------ geometry

const io = new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTMeshoptCompression]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });

/** Reads one part of a scan into plain arrays, upright and at its real size. */
function read(node, primitive) {
  const m = node.getWorldMatrix();
  m[12] = m[13] = m[14] = 0;
  const [p, n, t] = ['POSITION', 'NORMAL', 'TEXCOORD_0'].map((a) => primitive.getAttribute(a));
  const count = p.getCount();
  const out = { position: new Float32Array(count * 3), normal: new Float32Array(count * 3), uv: new Float32Array(count * 2), index: new Uint32Array(primitive.getIndices().getArray()) };
  // Bark is often one small picture repeated many times along the wood.
  const repeat = primitive.getMaterial().getBaseColorTextureInfo()?.getExtension('KHR_texture_transform');
  const [sx, sy] = repeat?.getScale() ?? [1, 1];
  const [ox, oy] = repeat?.getOffset() ?? [0, 0];
  if (repeat?.getRotation()) throw new Error('Turned pictures are not handled');
  const v = [0, 0, 0];
  for (let i = 0; i < count; i++) {
    p.getElement(i, v);
    for (let k = 0; k < 3; k++) out.position[i * 3 + k] = m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2];
    n.getElement(i, v);
    const w = [0, 1, 2].map((k) => m[k] * v[0] + m[4 + k] * v[1] + m[8 + k] * v[2]);
    const l = Math.hypot(...w) || 1;
    for (let k = 0; k < 3; k++) out.normal[i * 3 + k] = w[k] / l;
    t.getElement(i, v);
    out.uv.set([v[0] * sx + ox, v[1] * sy + oy], i * 2);
  }
  return out;
}

const compact = (part, index) => {
  const [remap, unique] = MeshoptSimplifier.compactMesh(index);
  const out = { position: new Float32Array(unique * 3), normal: new Float32Array(unique * 3), uv: new Float32Array(unique * 2), index };
  for (let i = 0; i < remap.length; i++) {
    const to = remap[i];
    if (to === 0xffffffff) continue;
    out.position.set(part.position.subarray(i * 3, i * 3 + 3), to * 3);
    out.normal.set(part.normal.subarray(i * 3, i * 3 + 3), to * 3);
    out.uv.set(part.uv.subarray(i * 2, i * 2 + 2), to * 2);
  }
  return out;
};

/** Fewer triangles, same shape. */
function simplify(part, triangles) {
  if (part.index.length / 3 <= triangles) return part;
  const count = part.position.length / 3;
  const extra = new Float32Array(count * 5);
  for (let i = 0; i < count; i++) {
    extra.set(part.normal.subarray(i * 3, i * 3 + 3), i * 5);
    extra.set(part.uv.subarray(i * 2, i * 2 + 2), i * 5 + 3);
  }
  const goal = Math.floor(triangles) * 3;
  let best = part.index;
  for (const [error, weight, flags] of [[0.02, 0.5, []], [0.08, 0.25, ['Permissive']], [0.3, 0.05, ['Permissive']]]) {
    const [next] = MeshoptSimplifier.simplifyWithAttributes(best, part.position, 3, extra, 5, [weight, weight, weight, weight, weight], null, goal, error, flags);
    if (next.length >= 12) best = next; // never simplify something away altogether
    if (best.length <= goal * 1.12) break;
  }
  if (best.length > goal * 1.3) {
    const [next] = MeshoptSimplifier.simplifySloppy(best, part.position, 3, null, goal, 1);
    if (next.length >= 12) best = next;
  }
  return compact(part, new Uint32Array(best));
}

/** Leaves are many small cards. Keep some of them and grow those, so the tree stays as full. */
function thin(part, triangles) {
  const count = part.position.length / 3;
  const parent = new Int32Array(count).map((_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  // Join vertices at the same place, then along every triangle.
  const places = new Map();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(part.position[i * 3] * 4000)},${Math.round(part.position[i * 3 + 1] * 4000)},${Math.round(part.position[i * 3 + 2] * 4000)}`;
    if (places.has(key)) parent[find(i)] = find(places.get(key));
    else places.set(key, i);
  }
  for (let i = 0; i < part.index.length; i += 3) {
    parent[find(part.index[i])] = find(part.index[i + 1]);
    parent[find(part.index[i + 1])] = find(part.index[i + 2]);
  }
  const cards = new Map();
  for (let i = 0; i < part.index.length; i += 3) {
    const root = find(part.index[i]);
    if (!cards.has(root)) cards.set(root, []);
    cards.get(root).push(part.index[i], part.index[i + 1], part.index[i + 2]);
  }
  const all = part.index.length / 3;
  const list = [...cards.values()];
  if (all <= triangles || list.length < 12) return simplify(part, triangles);

  // First flatten each card a little, then drop whole cards until it fits.
  const each = simplify(part, Math.max(triangles, Math.min(all, list.length * 4)));
  if (each !== part && each.index.length / 3 < all * 0.9) return thin(each, triangles);
  const keep = triangles / all;
  const grow = Math.min(2.6, 1 / Math.sqrt(keep)) ** 0.9;
  const position = part.position.slice();
  const index = [];
  list.forEach((card, n) => {
    if ((n * 0.6180339887) % 1 >= keep) return;
    const own = [...new Set(card)];
    // Grow outwards from where the card joins its branch: its innermost point.
    const inner = own.reduce((a, b) => (Math.hypot(position[a * 3], position[a * 3 + 2]) < Math.hypot(position[b * 3], position[b * 3 + 2]) ? a : b));
    const from = position.slice(inner * 3, inner * 3 + 3);
    for (const v of own) for (let k = 0; k < 3; k++) position[v * 3 + k] = from[k] + (part.position[v * 3 + k] - from[k]) * grow;
    index.push(...card);
  });
  return compact({ ...part, position }, new Uint32Array(index));
}

/**
 * Trees carry tens of thousands of photographed sprigs. Each becomes one flat card in the
 * same place with the same picture. The largest are kept, and grown to cover for the rest.
 */
function cards(part, triangles, bark = 0) {
  const count = part.position.length / 3;
  const parent = new Int32Array(count).map((_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let i = 0; i < part.index.length; i += 3) {
    parent[find(part.index[i])] = find(part.index[i + 1]);
    parent[find(part.index[i + 1])] = find(part.index[i + 2]);
  }
  const groups = new Map();
  for (const v of new Set(part.index)) {
    const root = find(v);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root).push(v);
  }
  const made = [];
  const stems = new Set();
  for (const [root, own] of groups) {
    // Thin round stems share the picture's strip of bark. Flattened, they would look like planks.
    const u = own.reduce((s, v) => s + part.uv[v * 2], 0) / own.length;
    if (bark && u < bark) {
      stems.add(root);
      continue;
    }
    // The best flat fit: where each point of the picture lands in space.
    const mean = [0, 0, 0, 0, 0];
    const at = (v) => [part.uv[v * 2], part.uv[v * 2 + 1], part.position[v * 3], part.position[v * 3 + 1], part.position[v * 3 + 2]];
    for (const v of own) at(v).forEach((x, k) => (mean[k] += x / own.length));
    let [uu, uv, vv] = [0, 0, 0];
    const [ux, vx] = [[0, 0, 0], [0, 0, 0]];
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    const normal = [0, 0, 0];
    for (const v of own) {
      const d = at(v).map((x, k) => x - mean[k]);
      uu += d[0] * d[0];
      uv += d[0] * d[1];
      vv += d[1] * d[1];
      for (let k = 0; k < 3; k++) {
        ux[k] += d[0] * d[2 + k];
        vx[k] += d[1] * d[2 + k];
        normal[k] += part.normal[v * 3 + k];
      }
      box[0] = Math.min(box[0], d[0]);
      box[1] = Math.min(box[1], d[1]);
      box[2] = Math.max(box[2], d[0]);
      box[3] = Math.max(box[3], d[1]);
    }
    const det = uu * vv - uv * uv;
    if (det < 1e-14) continue;
    const along = [0, 1, 2].map((k) => (ux[k] * vv - vx[k] * uv) / det);
    const across = [0, 1, 2].map((k) => (vx[k] * uu - ux[k] * uv) / det);
    const area = Math.hypot(...along) * (box[2] - box[0]) * Math.hypot(...across) * (box[3] - box[1]);
    if (area > 0 && area < 4) made.push({ mean, along, across, box, normal, area });
  }
  const total = made.reduce((s, c) => s + c.area, 0);
  let wood = null;
  if (stems.size) {
    const index = [];
    for (let i = 0; i < part.index.length; i += 3) if (stems.has(find(part.index[i]))) index.push(part.index[i], part.index[i + 1], part.index[i + 2]);
    wood = simplify(compact(part, new Uint32Array(index)), triangles * 0.14);
    triangles -= wood.index.length / 3;
  }
  const keep = Math.min(made.length, Math.floor(triangles / 2));
  // Mostly the large ones, with some chance for the small, spread evenly through the tree.
  made.forEach((c, i) => (c.rank = c.area * (0.35 + ((i * 0.6180339887) % 1))));
  made.sort((a, b) => b.rank - a.rank);
  const kept = made.slice(0, keep);
  const grow = Math.min(1.9, Math.sqrt(total / kept.reduce((s, c) => s + c.area, 0)));
  const out = { position: new Float32Array(keep * 12), normal: new Float32Array(keep * 12), uv: new Float32Array(keep * 8), index: new Uint32Array(keep * 6) };
  kept.forEach(({ mean, along, across, box, normal }, n) => {
    const l = Math.hypot(...normal) || 1;
    [[0, 1], [2, 1], [0, 3], [2, 3]].forEach(([a, b], c) => {
      const [du, dv] = [box[a], box[b]];
      for (let k = 0; k < 3; k++) {
        out.position[(n * 4 + c) * 3 + k] = mean[2 + k] + (along[k] * du + across[k] * dv) * grow;
        out.normal[(n * 4 + c) * 3 + k] = normal[k] / l;
      }
      out.uv.set([mean[0] + du, mean[1] + dv], (n * 4 + c) * 2);
    });
    out.index.set([0, 1, 2, 2, 1, 3].map((i) => n * 4 + i), n * 6);
  });
  console.log(`    ${made.length} sprigs, ${keep} kept at ${grow.toFixed(2)} times the size${wood ? `, and ${stems.size} stems` : ''}`);
  if (!wood) return out;
  const join = (Type, key) => Type.from([...out[key], ...wood[key]]);
  const from = out.position.length / 3;
  return { position: join(Float32Array, 'position'), normal: join(Float32Array, 'normal'), uv: join(Float32Array, 'uv'), index: Uint32Array.from([...out.index, ...Array.from(wood.index, (i) => i + from)]) };
}

const shapes = {};
async function makeGroup(name, sources) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene();
  const attribute = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  for (const source of sources) {
    const scan = await io.read(join(IN, source.from, `${source.from}.gltf`));
    for (const node of scan.getRoot().listNodes()) {
      if (!node.getMesh() || (source.only && !source.only.test(node.getName()))) continue;
      // Plain names: rock_moss_set_02_rock08 becomes stone_08, fir_sapling_medium_a_LOD0 becomes fir_a.
      const shape = node.getName().replace(/_LOD0$/, '').replace(/^rock_moss_set_\d+_rock/, 'stone_').replace(/^fir_sapling_medium/, 'fir').replace(/^coastal_/, '').replace(/^island_tree_0/, 'shore_tree_').replace(/^dead_tree_/, '').replace(/^dry_branches_medium_01/, 'branch').replace(/_medium/, '');
      const parts = node.getMesh().listPrimitives().map((p) => ({ material: p.getMaterial().getName().replace(/_dead$/, ''), ...read(node, p) }));
      const low = [Infinity, Infinity, Infinity];
      const high = [-Infinity, -Infinity, -Infinity];
      for (const { position } of parts)
        for (let i = 0; i < position.length; i++) {
          low[i % 3] = Math.min(low[i % 3], position[i]);
          high[i % 3] = Math.max(high[i % 3], position[i]);
        }
      if (source.origin === 'middle')
        for (const { position } of parts)
          for (let i = 0; i < position.length; i += 3) {
            position[i] -= (low[0] + high[0]) / 2;
            position[i + 1] -= low[1];
            position[i + 2] -= (low[2] + high[2]) / 2;
          }
      const all = parts.reduce((sum, p) => sum + p.index.length / 3, 0);
      const triangles = [];
      source.levels.forEach((goal, level) => {
        const mesh = doc.createMesh(`${shape}:${level}`);
        let made = 0;
        // Wood needs fewer triangles than leaves to look right.
        const leafy = parts.filter((p) => source.leaves?.test(p.material));
        const woody = parts.filter((p) => !source.leaves?.test(p.material));
        const split = leafy.length && woody.length ? 0.2 : 1;
        const woodTotal = woody.reduce((s, p) => s + p.index.length / 3, 0);
        const leafTotal = leafy.reduce((s, p) => s + p.index.length / 3, 0);
        for (const part of parts) {
          const leaf = leafy.includes(part);
          const size = part.index.length / 3;
          const share = leaf ? goal * (woody.length ? 1 - split : 1) * (size / leafTotal) : goal * split * (size / woodTotal);
          const small = !leaf ? simplify(part, share) : name === 'trees' ? cards(part, share, /^fir/.test(source.from) ? 0.085 : 0) : thin(part, share);
          if (!small.index.length) continue;
          made += small.index.length / 3;
          mesh.addPrimitive(doc.createPrimitive().setIndices(attribute('SCALAR', small.index)).setAttribute('POSITION', attribute('VEC3', small.position)).setAttribute('NORMAL', attribute('VEC3', small.normal)).setAttribute('TEXCOORD_0', attribute('VEC2', small.uv)).setMaterial(doc.getRoot().listMaterials().find((m) => m.getName() === part.material) ?? doc.createMaterial(part.material)));
        }
        triangles.push(Math.round(made));
        scene.addChild(doc.createNode(`${shape}:${level}`).setMesh(mesh));
      });
      let trunk = 0;
      if (name === 'trees') {
        // Thickness of the wood just above the ground.
        const wood = parts.find((p) => !source.leaves.test(p.material));
        for (let i = 0; i < wood.position.length; i += 3) if (wood.position[i + 1] > 0.15 && wood.position[i + 1] < 0.5) trunk = Math.max(trunk, Math.hypot(wood.position[i], wood.position[i + 2]));
      }
      shapes[shape] = { group: name, triangles, size: high.map((h, k) => +(h - low[k]).toFixed(2)), ...(trunk && { trunk: +trunk.toFixed(2) }) };
      console.log(`  ${shape.padEnd(26)} ${String(Math.round(all)).padStart(8)} -> ${triangles.join(' / ')}  ${shapes[shape].size.join(' x ')} m${trunk ? `, trunk ${trunk.toFixed(2)}` : ''}`);
    }
  }
  await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize({ quantizePosition: 14, quantizeNormal: 9, quantizeTexcoord: 13 }));
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
  await writeFile(join(OUT, `${name}.glb`), await io.writeBinary(doc));
  return { file: `${name}.glb`, from: sources.map((s) => s.from) };
}

// ------------------------------------------------------------------ pictures

async function channel(file, size, which = 0) {
  return sharp(file).resize(size, size, { kernel: 'lanczos3' }).removeAlpha().toColourspace('srgb').extractChannel(which).raw().toBuffer();
}

async function makePicture(name, p) {
  const at = (file) => join(IN, p.colour.from, file);
  const { size, detail = p.leaf || p.size <= 1024 ? p.size : 1024 } = p;
  // Colour. Where leaves are cut out, spread their colour outwards so edges stay clean.
  let colour = sharp(at(p.colour.file)).resize(size, size, { kernel: 'lanczos3' }).removeAlpha();
  if (p.leaf || p.height) {
    const mask = p.leaf ? await channel(at(p.leaf), size) : await channel(at(existsSync(at('height.jpg')) ? 'height.jpg' : 'height.png'), size);
    let rgb = await colour.raw().toBuffer();
    if (p.leaf) rgb = bleed(rgb, mask, size);
    if (p.height) for (let i = 0; i < mask.length; i++) mask[i] = 70 + (mask[i] * 185) / 255; // never see-through
    const rgba = Buffer.alloc(size * size * 4);
    for (let i = 0; i < size * size; i++) rgba.set([rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2], mask[i]], i * 4);
    colour = sharp(rgba, { raw: { width: size, height: size, channels: 4 } });
  }
  await colour.webp({ quality: 82, alphaQuality: 90, effort: 5, exact: true, smartSubsample: true }).toFile(join(OUT, `${name}.webp`));

  const [x, y] = await Promise.all([0, 1].map((c) => channel(at(p.tilt), detail, c)));
  const rough = await channel(at(p.arm ?? p.rough), detail, p.arm ? 1 : 0);
  const rgb = Buffer.alloc(detail * detail * 3);
  for (let i = 0; i < detail * detail; i++) rgb.set([x[i], y[i], rough[i]], i * 3);
  await sharp(rgb, { raw: { width: detail, height: detail, channels: 3 } }).webp({ quality: 88, effort: 5, smartSubsample: true }).toFile(join(OUT, `${name}-detail.webp`));
  return [`${name}.webp`, `${name}-detail.webp`].map((file) => ({ file, from: [p.colour.from] }));
}

/** Fills everything outside the leaves with the nearest leaf colour, a little at a time. */
function bleed(rgb, mask, size) {
  const out = Buffer.from(rgb);
  const known = Uint8Array.from(mask, (m) => (m > 100 ? 1 : 0));
  let edge = [];
  for (let i = 0; i < known.length; i++) if (known[i]) edge.push(i);
  while (edge.length) {
    const next = [];
    for (const i of edge) {
      const [px, py] = [i % size, (i / size) | 0];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const [qx, qy] = [px + dx, py + dy];
        if (qx < 0 || qy < 0 || qx >= size || qy >= size) continue;
        const j = qy * size + qx;
        if (known[j]) continue;
        known[j] = 1;
        out.copyWithin(j * 3, i * 3, i * 3 + 3);
        next.push(j);
      }
    }
    edge = next;
  }
  return out;
}

// -------------------------------------------------------------------- all of it

const PART = join(IN, '.prepared');
if (only) {
  // One group, or the pictures. Its notes are kept beside the originals until all are done.
  await Promise.all([OUT, PART].map((d) => mkdir(d, { recursive: true })));
  const files = [];
  if (only === 'pictures') {
    const jobs = Object.entries(PICTURES);
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let job; (job = jobs.pop()); ) files.push(...(await makePicture(...job)));
    }));
  } else files.push(await makeGroup(only, GROUPS[only]));
  await writeFile(join(PART, `${only}.json`), JSON.stringify({ files, shapes }));
} else {
  await rm(OUT, { recursive: true, force: true });
  const names = [...Object.keys(GROUPS), 'pictures'];
  await Promise.all(names.map((name) => new Promise((done, fail) => {
    spawn(process.execPath, [process.argv[1], IN, name], { stdio: 'inherit' }).on('exit', (code) => (code ? fail(new Error(`${name} failed`)) : done()));
  })));
  const parts = await Promise.all(names.map(async (name) => JSON.parse(await readFile(join(PART, `${name}.json`), 'utf8'))));
  const all = Object.assign({}, ...parts.map((p) => p.shapes));
  const files = parts.flatMap((p) => p.files);
  let total = 0;
  for (const f of files) total += (await stat(join(OUT, f.file))).size;
  console.log(`${files.length} files, ${(total / 1e6).toFixed(1)} MB`);

  const list = files.sort((a, b) => a.file.localeCompare(b.file)).map((f) => ({ file: f.file, licence: 'CC0', from: f.from.map((n) => `https://polyhaven.com/a/${n}`) }));
  await writeFile('src/nature/shapes.js', `// Written by tools/prepare-assets.js: how big each scanned shape is, in metres.\nexport const SHAPES = ${JSON.stringify(all, null, 1)};\n`);
  await writeFile(join(OUT, 'list.json'), `${JSON.stringify({ files: list, shapes: all }, null, 1)}\n`);
  const sources = [...new Set(list.flatMap((f) => f.from))].sort();
  const rows = sources.map((s) => `| [${s.split('/').pop()}](${s}) | CC0 | ${list.filter((f) => f.from.includes(s)).map((f) => `\`${f.file}\``).join(', ')} |`);
  await writeFile('ASSETS.md', `# Assets\n\nEverything downloaded for the game comes from [Poly Haven](https://polyhaven.com), whose assets are all [CC0](https://polyhaven.com/license): free for anyone to use, change and share. Thank you to the people who scan the world and give it away.\n\nThe originals are fetched with \`tools/fetch-assets.js\` and made smaller with \`tools/prepare-assets.js\`, which also writes this list. Sky, sea, clouds and fire are drawn by code.\n\n| Scan | Licence | Used in |\n|---|---|---|\n${rows.join('\n')}\n`);
}
