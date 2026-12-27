import * as THREE from 'three';

/**
 * The dioramas: each approved frame, baked into a point cloud.
 *
 * The journey used to be one procedural world, and the world could only ever
 * be an approximation of the frames that were signed off — buildings made of
 * lines, a taxi made of boxes. What is in this file is the opposite trade: the
 * frame that was picked is scanned into grain, one point per surviving pixel,
 * and lifted into relief by its own luminance, so what arrives on screen at
 * each moment *is* the picture that was approved, and it still behaves like
 * dust when the camera drifts past it.
 */

export const SHOT_COUNT = 8;

/** Frame aspect the dioramas were baked at. */
const RATIO = 16 / 9;

export type Shot = {
  points: THREE.Points;
  fade: { value: number };
  /**
   * Hang the frame square in front of the lens. It is not pinned in the world:
   * it rides the camera, so a frame is always full-bleed while it is on, and
   * the push-in is a real change of scale rather than a change of distance.
   */
  cover: (
    camera: THREE.PerspectiveCamera,
    zoom: number,
    driftX: number,
    driftY: number,
  ) => void;
};

const VERT = /* glsl */ `
  attribute float aShade;
  uniform float uPixel;
  uniform float uSize;
  varying float vShade;
  void main() {
    vShade = aShade;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * uPixel;
  }
`;

const FRAG = /* glsl */ `
  uniform float uFade;
  uniform float uGain;
  varying float vShade;
  void main() {
    vec2 q = gl_PointCoord - 0.5;
    float d = length(q);
    if (d > 0.5) discard;
    float soft = smoothstep(0.5, 0.05, d);
    float a = uFade * uGain * vShade * soft;
    if (a < 0.002) discard;
    gl_FragColor = vec4(vec3(0.95, 0.97, 1.0), a);
  }
`;

const hash = (i: number): number => {
  let x = (i * 374761393 + 668265263) | 0;
  x = (x ^ (x >>> 13)) * 1274126177;
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

type Baked = { position: Float32Array; shade: Float32Array; count: number };

const parse = (buf: ArrayBuffer, step: number): Baked => {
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
  const shade = new Float32Array(keep.length);
  keep.forEach((i, k) => {
    const o = 12 + i * 6;
    position[k * 3] = head.getInt16(o, true) / w;
    position[k * 3 + 1] = -head.getInt16(o + 2, true) / h;
    position[k * 3 + 2] = head.getInt8(o + 4) / 127;
    shade[k] = Math.min(1, head.getUint8(o + 5) / 255);
  });
  return { position, shade, count: keep.length };
};

/**
 * Fetch one baked frame and hand back a point object whose `cover` keeps it
 * filling the lens. Resolves to null if the asset is missing, so a deploy
 * without the binaries still runs.
 */
export const loadShot = async (
  index: number,
  pixel: { value: number },
  step: number,
): Promise<Shot | null> => {
  const base = ((import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/');
  try {
    const res = await fetch(`${base}dioramas/shot-${index}.bin`, { cache: 'force-cache' });
    if (!res.ok) return null;
    const baked = parse(await res.arrayBuffer(), step);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(baked.position, 3));
    g.setAttribute('aShade', new THREE.BufferAttribute(baked.shade, 1));

    const fade = { value: 0 };
    const material = new THREE.ShaderMaterial({
      uniforms: { uFade: fade, uGain: { value: 0.62 }, uPixel: pixel, uSize: { value: 2.1 } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(g, material);
    points.frustumCulled = false;
    points.visible = false;

    const ahead = new THREE.Vector3();
    const right = new THREE.Vector3();
    const lift = new THREE.Vector3();
    const cover: Shot['cover'] = (camera, zoom, driftX, driftY) => {
      const D = 26;
      ahead.set(0, 0, -1).applyQuaternion(camera.quaternion);
      right.set(1, 0, 0).applyQuaternion(camera.quaternion);
      lift.set(0, 1, 0).applyQuaternion(camera.quaternion);
      const halfH = D * Math.tan((camera.fov * Math.PI) / 360);
      const halfW = halfH * camera.aspect;
      // cover, never letterbox: 16:9 always fills the lens
      const h = Math.max(halfH * 2, (halfW * 2) / RATIO);
      const w = h * RATIO;
      points.position
        .copy(camera.position)
        .addScaledVector(ahead, D)
        .addScaledVector(right, driftX * w)
        .addScaledVector(lift, driftY * h);
      points.quaternion.copy(camera.quaternion);
      points.scale.set(w * zoom, h * zoom, h * zoom * 0.06);
      points.updateMatrixWorld();
    };

    return { points, fade, cover };
  } catch {
    return null;
  }
};
