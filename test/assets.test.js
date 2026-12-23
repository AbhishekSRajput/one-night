// Every downloaded thing in the game must be free to share, listed, and small enough.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'public/scans';
const list = JSON.parse(readFileSync(join(ROOT, 'list.json'), 'utf8'));
const files = readdirSync(ROOT, { recursive: true }).filter((f) => statSync(join(ROOT, f)).isFile() && f !== 'list.json');

test('every file is listed, and everything listed is there', () => {
  assert.deepEqual(files.sort(), list.files.map((f) => f.file).sort());
});

test('every file says where it came from and is in the public domain', () => {
  const written = readFileSync('ASSETS.md', 'utf8');
  for (const f of list.files) {
    assert.equal(f.licence, 'CC0');
    for (const source of f.from) {
      assert.match(source, /^https:\/\/polyhaven\.com\/a\/[a-z0-9_]+$/);
      assert.ok(written.includes(source), `${source} is missing from ASSETS.md`);
    }
  }
});

test('the whole download stays modest, and no file is too large to publish', () => {
  const size = (f) => statSync(join(ROOT, f)).size;
  const total = files.reduce((sum, f) => sum + size(f), 0);
  assert.ok(total < 60e6, `${(total / 1e6).toFixed(1)} MB in all`);
  for (const f of files) assert.ok(size(f) < 24e6, `${f} is ${(size(f) / 1e6).toFixed(1)} MB`);
});

test('models are light enough to draw many of', () => {
  for (const [name, shape] of Object.entries(list.shapes)) {
    assert.ok(shape.triangles.length >= 1, name);
    for (let i = 1; i < shape.triangles.length; i++) assert.ok(shape.triangles[i] < shape.triangles[i - 1] * 0.6, `${name} gets simpler with distance`);
    assert.ok(shape.triangles[0] <= 90_000, `${name}: ${shape.triangles[0]}`);
    assert.ok(shape.triangles.at(-1) <= 14_000, `${name}: ${shape.triangles.at(-1)} far away`);
  }
});
