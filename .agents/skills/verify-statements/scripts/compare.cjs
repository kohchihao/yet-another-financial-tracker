/**
 * Prove a change left the app alone: compare two evidence folders written by
 * the same drive.sh mode before and after it.
 *
 *   node compare.cjs <beforeDir> <afterDir> [ignoreRegex]
 *
 * PNG: pixel by pixel. HTML (written next to each full-page shot), CSV, JSON:
 * text, with generated ids, hashes and timestamps blanked. A file missing on
 * either side is a difference. Exits 1 on any difference.
 */
const fs = require("fs");
const path = require("path");
const { PNG } = require("pngjs");

const [before, after, ignore] = process.argv.slice(2);
if (!before || !after) {
  console.error("usage: compare.cjs <beforeDir> <afterDir> [ignoreRegex]");
  process.exit(2);
}
// Colour steps this small are anti-aliasing noise, not a visible change.
const TOLERANCE = 8;
// Chrome now and then smooths one letter's edge a little differently on the
// same page. This few pixels, this close in colour, is printed as a NOTE only.
const NOISE = { pixels: 10, step: 16 };

const list = (dir) => fs.readdirSync(dir).filter((f) => /\.(png|html|csv|json)$/.test(f) && !(ignore && new RegExp(ignore).test(f)));

function normalise(text, dirs) {
  for (const dir of dirs) text = text.replaceAll(dir, "DIR");
  return text
    .replace(/\b[a-z0-9]{31,64}\b/g, "ID")
    .replace(/yaft_[\w-]+/g, "KEY")
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME")
    .replace(/"(createdAt|importedAt|replacedAt)":\s*[\d.]+/g, '"$1":0')
    .replace(/\\"(createdAt|importedAt|replacedAt)\\":\s*[\d.]+/g, '\\"$1\\":0');
}

function comparePng(a, b) {
  const [x, y] = [a, b].map((file) => PNG.sync.read(fs.readFileSync(file)));
  if (x.width !== y.width || x.height !== y.height) return `size ${x.width}x${x.height} -> ${y.width}x${y.height}`;
  let changed = 0;
  let largest = 0;
  let box = null;
  for (let i = 0; i < x.data.length; i += 4) {
    const step = Math.max(...[0, 1, 2].map((c) => Math.abs(x.data[i + c] - y.data[i + c])));
    if (step <= TOLERANCE) continue;
    changed++;
    largest = Math.max(largest, step);
    const [px, py] = [(i / 4) % x.width, Math.floor(i / 4 / x.width)];
    box = box ? [Math.min(box[0], px), Math.min(box[1], py), Math.max(box[2], px), Math.max(box[3], py)] : [px, py, px, py];
  }
  if (!changed) return null;
  const summary = `${changed} pixels differ in x ${box[0]}-${box[2]}, y ${box[1]}-${box[3]}, by up to ${largest} of 255`;
  if (changed > NOISE.pixels || largest > NOISE.step) return summary;
  console.log(`NOTE ${path.basename(a)}: ${summary} (text smoothing)`);
  return null;
}

function compareText(a, b) {
  const [x, y] = [a, b].map((file) => normalise(fs.readFileSync(file, "utf8"), [before, after]));
  if (x === y) return null;
  let i = 0;
  while (x[i] === y[i]) i++;
  const near = (text) => JSON.stringify(text.slice(Math.max(0, i - 60), i + 100));
  return `text differs at ${i}\n    before ${near(x)}\n    after  ${near(y)}`;
}

const names = [...new Set([...list(before), ...list(after)])].sort();
let failed = 0;
for (const name of names) {
  const [a, b] = [path.join(before, name), path.join(after, name)];
  const missing = !fs.existsSync(a) ? "only in after" : !fs.existsSync(b) ? "only in before" : null;
  const difference = missing ?? (name.endsWith(".png") ? comparePng(a, b) : compareText(a, b));
  if (difference) {
    failed++;
    console.log(`DIFF ${name}: ${difference}`);
  }
}
console.log(`${failed ? "FAIL" : "PASS"} compare: ${names.length - failed} of ${names.length} files match`);
process.exit(failed || !names.length ? 1 : 0);
