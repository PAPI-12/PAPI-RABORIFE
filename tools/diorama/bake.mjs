// Bake an approved reference frame into a relief point cloud.
// One point per surviving pixel of a 720-wide sampling grid; depth comes from
// blurred luminance (bright = near), brightness is kept as shade.
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '/home/user/PAPI-RABORIFE/node_modules/@napi-rs/canvas/index.js';

const W = 720;
const H = 405;
const TARGET = 62000;

const hash = (i, salt) => {
  let x = (i * 374761393 + salt * 668265263) | 0;
  x = (x ^ (x >>> 13)) * 1274126177;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

const blur = (src, w, h, r) => {
  let a = Float32Array.from(src);
  let b = new Float32Array(w * h);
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
  const cv = createCanvas(W, H);
  const c = cv.getContext('2d');
  c.imageSmoothingQuality = 'high';
  c.drawImage(img, 0, 0, W, H);
  const px = c.getImageData(0, 0, W, H).data;
  const lum = new Float32Array(W * H);
  for (let i = 0; i < W * H; i += 1) {
    lum[i] = Math.max(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) / 255;
  }
  const soft = blur(lum, W, H, 7);

  // how many pixels clear the ink threshold, and how hard to thin them
  let lit = 0;
  for (let i = 0; i < W * H; i += 1) if (lum[i] > 0.1) lit += 1;
  const keep = Math.min(1, TARGET / Math.max(lit, 1));

  const xs = [], ys = [], zs = [], sh = [];
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const i = y * W + x;
      const L = lum[i];
      if (L <= 0.1) continue;
      if (hash(i, 7) > keep * 1.05) continue;
      xs.push(x);
      ys.push(y);
      const d = (soft[i] - 0.16) * 2.4 + (L - soft[i]) * 0.55;
      zs.push(Math.max(-127, Math.min(127, Math.round(d * 120))));
      sh.push(Math.min(255, Math.round(60 + L * 220)));
    }
  }
  const n = xs.length;
  const buf = Buffer.alloc(12 + n * 6);
  buf.write('DIO1', 0, 'ascii');
  buf.writeUInt16LE(W, 4);
  buf.writeUInt16LE(H, 6);
  buf.writeUInt32LE(n, 8);
  for (let i = 0; i < n; i += 1) {
    const o = 12 + i * 6;
    buf.writeInt16LE(xs[i] - (W >> 1), o);
    buf.writeInt16LE(ys[i] - (H >> 1), o + 2);
    buf.writeInt8(zs[i], o + 4);
    buf.writeUInt8(sh[i], o + 5);
  }
  fs.writeFileSync(out, buf);
  return { n, lit, keep: keep.toFixed(3) };
};

if (process.argv[1] && process.argv[1].endsWith('bake.mjs')) {
  const shots = [
    ['r2-pair-1.png', 'shot-0'], ['r2-pair-2.png', 'shot-1'],
    ['c2-pair-1b.png', 'shot-2'], ['c2-pair-a.png', 'shot-3'],
    ['c3-pair-1.png', 'shot-4'], ['c3-pair-2.png', 'shot-5'],
    ['c4-pair-1.png', 'shot-6'], ['c4-pair-2.png', 'shot-7'],
  ];
  const dirs = {
    'r2-pair-1.png': 'journey-soweto', 'r2-pair-2.png': 'journey-soweto',
    'c2-pair-1b.png': 'journey-ch02', 'c2-pair-a.png': 'journey-ch02',
    'c3-pair-1.png': 'journey-ch03', 'c3-pair-2.png': 'journey-ch03',
    'c4-pair-1.png': 'journey-ch04', 'c4-pair-2.png': 'journey-ch04',
  };
  for (const [file, name] of shots) {
    const src = path.join('water-options', dirs[file], file);
    const out = path.join('public', 'dioramas', `${name}.bin`);
    const r = await bake(src, out);
    console.log(name, file, JSON.stringify(r), (fs.statSync(out).size / 1024).toFixed(0) + 'kB');
  }
}
