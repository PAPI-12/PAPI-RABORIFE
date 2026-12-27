// Rebuild the baked clouds orthographically, to prove the panels carry the
// approved frames and not a resemblance of them.
import fs from 'node:fs';
import { createCanvas } from '/home/user/PAPI-RABORIFE/node_modules/@napi-rs/canvas/index.js';
const W = 640, H = 360, GAP = 8;
const names = ['shot-0', 'shot-1', 'shot-2', 'shot-3', 'shot-4', 'shot-5', 'shot-6', 'shot-7'];
const sheet = createCanvas(W * 2 + GAP * 3, (H + GAP) * 4 + GAP);
const sc = sheet.getContext('2d');
sc.fillStyle = '#040404'; sc.fillRect(0, 0, sheet.width, sheet.height);
names.forEach((nm, k) => {
  const buf = fs.readFileSync(`public/dioramas/${nm}.bin`);
  const w = buf.readUInt16LE(4), h = buf.readUInt16LE(6), n = buf.readUInt32LE(8);
  const cv = createCanvas(W, H), c = cv.getContext('2d');
  c.fillStyle = '#050505'; c.fillRect(0, 0, W, H);
  const sx = W / w, sy = H / h;
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < n; i += 1) {
    const o = 12 + i * 6;
    const x = (buf.readInt16LE(o) + (w >> 1)) * sx;
    const y = (buf.readInt16LE(o + 2) + (h >> 1)) * sy;
    const z = buf.readInt8(o + 4) / 127;
    const s = buf.readUInt8(o + 5) / 255;
    const scale = 1 + z * 0.35;             // relief shows as size
    c.fillStyle = `rgba(255,255,255,${(0.3 * s).toFixed(3)})`;
    c.fillRect(x, y, 1.3 * scale, 1.3 * scale);
    c.fillStyle = `rgba(205,220,240,${(0.09 * s).toFixed(3)})`;
    c.fillRect(x - 1, y - 1, 2.6 * scale, 2.6 * scale);
  }
  sc.drawImage(cv, GAP + (k % 2) * (W + GAP), GAP + Math.floor(k / 2) * (H + GAP));
  sc.fillStyle = '#C6F10E';
  sc.font = '11px monospace';
  sc.fillText(`${nm} · ${n} pts`, GAP + (k % 2) * (W + GAP) + 8, GAP + Math.floor(k / 2) * (H + GAP) + 16);
});
fs.writeFileSync('/tmp/vis/dio-proof.png', sheet.toBuffer('image/png'));
console.log('ok');
