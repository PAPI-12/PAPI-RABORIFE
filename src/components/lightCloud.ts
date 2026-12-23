/** Shared by the two figures made of light: LightFigure and the talking LightFace. */

/** One particle: place, colour, brightness, and what kind it is. */
type Add = (x: number, y: number, z: number, r: number, g: number, b: number, a: number, kind: number) => void;

/** Floats per particle: place 3, tint 4, four random numbers, kind. */
export const STRIDE = 12;

/** Turns the drawing into particles. Shuffled by nature, so any prefix is a thinner figure. */
export const gather = (
  image: HTMLImageElement, count: number, depth: (x: number, y: number) => number, extra = 0,
  before?: (add: Add, random: () => number) => void,
): Float32Array | null => {
  const sheet = document.createElement('canvas');
  const w = (sheet.width = image.naturalWidth), h = (sheet.height = image.naturalHeight);
  const pen = sheet.getContext('2d', { willReadFrequently: true });
  if (!pen || !w) return null;
  pen.drawImage(image, 0, 0);
  const px = pen.getImageData(0, 0, w, h).data;
  const odds = new Float64Array(w * h);
  let total = 0;
  for (let i = 0; i < odds.length; i++) {
    const l = Math.max(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) / 255;
    odds[i] = total += l < 0.07 ? 0 : l ** 1.25;
  }
  if (!total) return null;

  let seed = 2015;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const all = new Float32Array((count + extra) * STRIDE);
  let o = 0;
  const add: Add = (x, y, z, r, g, b, a, kind) => {
    all.set([x, y, z, r, g, b, a, random(), random(), random(), random(), kind], o);
    o += STRIDE;
  };
  before?.(add, random);
  for (let i = 0; i < count; i++) {
    const target = random() * total;
    let lo = 0, hi = odds.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (odds[m] < target) lo = m + 1; else hi = m; }
    const r = px[lo * 4] / 255, g = px[lo * 4 + 1] / 255, b = px[lo * 4 + 2] / 255;
    const top = Math.max(r, g, b);
    // White where the light is strongest, ember everywhere else.
    const heat = Math.min(1, Math.max(0, (Math.min(g, b) / top - 0.62) / 0.36)) * top;
    const x = ((lo % w) + random()) / w - 0.5, y = (Math.floor(lo / w) + random()) / h - 0.5;
    const glow = i % 14 === 0 && top > 0.45;
    add(x, y, depth(x, y), 1, 0.42 + 0.5 * heat, 0.24 + 0.63 * heat, glow ? 0.9 : 0.29 + 0.43 * top, glow ? 3 : 0);
  }
  return all;
};

export const program = (gl: WebGLRenderingContext, vertex: string, fragment: string) => {
  const made = gl.createProgram();
  if (!made) return null;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(made, shader);
  }
  gl.linkProgram(made);
  return gl.getProgramParameter(made, gl.LINK_STATUS) ? made : null;
};
