import * as THREE from 'three';

/**
 * The dioramas: each approved frame, baked into a point cloud.
 *
 * The journey used to be one procedural world, and the world could only ever
 * be an approximation of the frames that were signed off. This is the other
 * trade: the frame that was picked is scanned into grain, one point per
 * surviving pixel, lifted into relief by its own luminance. It is then hung in
 * the world like any other structure — same shader, same twinkle, same drift,
 * same response to the pointer — so it is not a picture laid over the journey,
 * it is a place in it that you travel toward and through.
 */

export const SHOT_COUNT = 8;

/** Frame aspect the dioramas were baked at. */
const RATIO = 16 / 9;

export type ShotGeom = {
  geometry: THREE.BufferGeometry;
  /** Spread the frame across the lens, hung at a stop and facing its camera. */
  scaleFor: (camera: THREE.PerspectiveCamera, distance: number) => THREE.Vector3;
};

const hash = (i: number): number => {
  let x = (i * 374761393 + 668265263) | 0;
  x = (x ^ (x >>> 13)) * 1274126177;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

const parse = (buf: ArrayBuffer, step: number) => {
  const head = new DataView(buf);
  const magic = String.fromCharCode(head.getUint8(0), head.getUint8(1), head.getUint8(2), head.getUint8(3));
  if (magic !== 'DIO1') throw new Error('diorama: bad header');
  const w = head.getUint16(4, true);
  const h = head.getUint16(6, true);
  const n = head.getUint32(8, true);
  const keep: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (step > 1 && hash(i) > 1 / step) continue;
    keep.push(i);
  }
  const position = new Float32Array(keep.length * 3);
  const seed = new Float32Array(keep.length);
  const shade = new Float32Array(keep.length);
  keep.forEach((i, k) => {
    const o = 12 + i * 6;
    position[k * 3] = head.getInt16(o, true) / w;
    position[k * 3 + 1] = -head.getInt16(o + 2, true) / h;
    let z = head.getInt8(o + 4) / 127;
    // A tenth of the grains are pulled well forward of the plane, so the
    // camera has something to pass on its way in: the scene is not a wall.
    if (hash(i + 91) < 0.12) z = 0.9 + hash(i + 137) * 0.1;
    position[k * 3 + 2] = z;
    seed[k] = hash(i + 17);
    // the frame's own light, kept: bright pixels burn, dark ones sit back
    shade[k] = Math.min(1, 0.28 + (head.getUint8(o + 5) / 255) * 0.92);
  });
  return { position, seed, shade, count: keep.length };
};

/**
 * Fetch one baked frame. Resolves to null when the asset is missing, so a
 * deploy without the binaries still runs on the procedural world alone.
 */
export const loadShot = async (index: number, step: number): Promise<ShotGeom | null> => {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  try {
    const res = await fetch(`${base}dioramas/shot-${index}.bin`, { cache: 'force-cache' });
    if (!res.ok) return null;
    const baked = parse(await res.arrayBuffer(), step);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(baked.position, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(baked.seed, 1));
    geometry.setAttribute('aShade', new THREE.BufferAttribute(baked.shade, 1));

    const scaleFor: ShotGeom['scaleFor'] = (camera, distance) => {
      const halfH = distance * Math.tan((camera.fov * Math.PI) / 360);
      const halfW = halfH * camera.aspect;
      // cover, never letterbox: the frame always fills the lens
      const height = Math.max(halfH * 2, (halfW * 2) / RATIO);
      const width = height * RATIO;
      return new THREE.Vector3(width, height, width * 0.1);
    };

    return { geometry, scaleFor };
  } catch {
    return null;
  }
};
