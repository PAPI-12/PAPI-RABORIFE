// Analyse an approved frame, then rebuild it as a scene of solids.
//
// The picture is not kept as a picture. It is cut into objects — the bright
// masses the eye actually reads: a taxi, a house, a person, a desk, a crane —
// and every object is given a depth from its own luminance and a thickness of
// its own. What ships is a point cloud of standing objects in the journey's
// grain, not a rectangle with a scene printed on it.
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '/home/user/PAPI-RABORIFE/node_modules/@napi-rs/canvas/index.js';

const GW = 360;
const GH = 203;
const STAND_OFF = 36;      // must match dioramas.ts
const MIN_AREA = 55;
const MAX_OBJECTS = 90;
const THICK = 0.055;       // of the stand-off, per object

const hash = (i, salt) => {
  let x = (i * 374761393 + salt * 668265263) | 0;
  x = (x ^ (x >>> 13)) * 1274126177;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

const blur = (src, w, h, r) => {
  let a = Float32Array.from(src);
  const b = new Float32Array(w * h);
  for (let pass = 0; pass < 2; pass += 1) {
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        let s = 0, c = 0;
        for (let k = -r; k <= r; k += 1) {
          const xx = x + k;
          if (xx < 0 || xx >= w) continue;
          s += a[y * w + xx]; c += 1;
        }
        b[y * w + x] = s / c;
      }
    }
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        let s = 0, c = 0;
        for (let k = -r; k <= r; k += 1) {
          const yy = y + k;
          if (yy < 0 || yy >= h) continue;
          s += b[yy * w + x]; c += 1;
        }
        a[y * w + x] = s / c;
      }
    }
  }
  return a;
};

export const bake = async (src, out) => {
  const img = await loadImage(src);
  const cv = createCanvas(GW, GH);
  const c = cv.getContext('2d');
  c.imageSmoothingQuality = 'high';
  c.drawImage(img, 0, 0, GW, GH);
  const px = c.getImageData(0, 0, GW, GH).data;
  const lum = new Float32Array(GW * GH);
  for (let i = 0; i < GW * GH; i += 1) {
    lum[i] = Math.max(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) / 255;
  }
  const soft = blur(lum, GW, GH, 6);

  // ── cut the frame into the masses a person would name ────────────────────
  const mask = new Uint8Array(GW * GH);
  for (let i = 0; i < GW * GH; i += 1) mask[i] = lum[i] > 0.13 ? 1 : 0;

  const seen = new Uint8Array(GW * GH);
  const objects = [];
  const stack = [];
  for (let start = 0; start < GW * GH; start += 1) {
    if (!mask[start] || seen[start]) continue;
    stack.length = 0;
    stack.push(start);
    seen[start] = 1;
    const cells = [];
    while (stack.length) {
      const i = stack.pop();
      cells.push(i);
      const x = i % GW;
      const y = (i / GW) | 0;
      if (x > 0 && mask[i - 1] && !seen[i - 1]) { seen[i - 1] = 1; stack.push(i - 1); }
      if (x < GW - 1 && mask[i + 1] && !seen[i + 1]) { seen[i + 1] = 1; stack.push(i + 1); }
      if (y > 0 && mask[i - GW] && !seen[i - GW]) { seen[i - GW] = 1; stack.push(i - GW); }
      if (y < GH - 1 && mask[i + GW] && !seen[i + GW]) { seen[i + GW] = 1; stack.push(i + GW); }
    }
    if (cells.length < MIN_AREA) continue;
    let sx = 0, sy = 0, sl = 0;
    for (const i of cells) {
      sx += i % GW; sy += (i / GW) | 0; sl += soft[i];
    }
    const n = cells.length;
    objects.push({ cells, cx: sx / n, cy: sy / n, light: sl / n, area: n });
  }
  objects.sort((a, b) => b.area - a.area);
  const kept = objects.slice(0, MAX_OBJECTS);

  // ── rebuild them as solids ──────────────────────────────────────────────
  const xs = [], ys = [], zs = [], sh = [];
  const put = (x, y, z, s) => { xs.push(x); ys.push(y); zs.push(z); sh.push(s); };

  for (const o of kept) {
    // bright and big reads near; thin and dark reads far
    const near = Math.min(1, Math.max(0, o.light * 1.5 - 0.12 + Math.min(0.25, o.area / 6000)));
    const away = (1 - near) * 14 + 2;                 // world units behind the plane
    const shrink = 1 - away / STAND_OFF;
    const thick = THICK * (0.6 + near);

    for (const i of o.cells) {
      const gx = i % GW;
      const gy = (i / GW) | 0;
      const nx = (gx / GW - 0.5) * shrink;
      const ny = -(gy / GH - 0.5) * shrink;
      const shade = Math.min(1, 0.3 + lum[i] * 1.1);
      const z = away / STAND_OFF;
      put(nx, ny, z, shade);
      // the back of the object, and its sides, so it has body rather than a face
      if (hash(i, 3) < 0.45) put(nx, ny, z + thick, shade * 0.8);
      const edge =
        gx === 0 || gy === 0 || gx === GW - 1 || gy === GH - 1 ||
        !mask[i - 1] || !mask[i + 1] || !mask[i - GW] || !mask[i + GW];
      if (edge) {
        for (let t = 0; t < 2; t += 1) {
          put(nx, ny, z + thick * (0.35 + t * 0.4), shade * 0.7);
        }
      }
    }
  }

  const n = xs.length;
  const buf = Buffer.alloc(12 + n * 6);
  buf.write('DIO1', 0, 'ascii');
  buf.writeUInt16LE(GW, 4);
  buf.writeUInt16LE(GH, 6);
  buf.writeUInt32LE(n, 8);
  for (let i = 0; i < n; i += 1) {
    const o = 12 + i * 6;
    buf.writeInt16LE(Math.round(xs[i] * GW), o);
    buf.writeInt16LE(Math.round(-ys[i] * GH), o + 2);
    buf.writeInt8(Math.max(-127, Math.min(127, Math.round(zs[i] * 127))), o + 4);
    buf.writeUInt8(Math.min(255, Math.round(sh[i] * 255)), o + 5);
  }
  fs.writeFileSync(out, buf);
  return { objects: kept.length, points: n };
};

if (process.argv[1] && process.argv[1].endsWith('bake.mjs')) {
  const shots = [
    ['r2-pair-1.png', 'journey-soweto', 'shot-0'], ['r2-pair-2.png', 'journey-soweto', 'shot-1'],
    ['c2-pair-1b.png', 'journey-ch02', 'shot-2'], ['c2-pair-a.png', 'journey-ch02', 'shot-3'],
    ['c3-pair-1.png', 'journey-ch03', 'shot-4'], ['c3-pair-2.png', 'journey-ch03', 'shot-5'],
    ['c4-pair-1.png', 'journey-ch04', 'shot-6'], ['c4-pair-2.png', 'journey-ch04', 'shot-7'],
  ];
  for (const [file, dir, name] of shots) {
    const r = await bake(path.join('water-options', dir, file), path.join('public', 'dioramas', `${name}.bin`));
    console.log(name, file, JSON.stringify(r));
  }
}
