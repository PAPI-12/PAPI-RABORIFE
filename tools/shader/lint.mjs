// A small GLSL lint for the one bug class that actually bit us: an identifier
// used inside a shader that is never declared in that shader. GLSL will not
// compile it, three logs it, and the canvas goes blank — so check it here.
import fs from 'node:fs';

const file = process.argv[2] ?? 'src/components/journey/Journey.tsx';
const src = fs.readFileSync(file, 'utf8');

const BUILTIN = new Set([
  'void', 'bool', 'int', 'float', 'vec2', 'vec3', 'vec4', 'bvec2', 'bvec3', 'bvec4',
  'ivec2', 'ivec3', 'ivec4', 'mat2', 'mat3', 'mat4', 'sampler2D', 'samplerCube',
  'attribute', 'uniform', 'varying', 'const', 'struct', 'precision', 'highp', 'mediump', 'lowp',
  'if', 'else', 'for', 'while', 'do', 'return', 'discard', 'break', 'continue',
  'true', 'false', 'main', 'in', 'out', 'inout',
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'pow', 'exp', 'log', 'exp2', 'log2',
  'sqrt', 'inversesqrt', 'abs', 'sign', 'floor', 'ceil', 'fract', 'mod', 'min', 'max',
  'clamp', 'mix', 'step', 'smoothstep', 'length', 'distance', 'dot', 'cross', 'normalize',
  'reflect', 'refract', 'faceforward', 'any', 'all', 'not', 'texture2D', 'textureCube',
  'matrixCompMult', 'lessThan', 'greaterThan', 'equal', 'notEqual', 'radians', 'degrees',
  'gl_Position', 'gl_PointSize', 'gl_PointCoord', 'gl_FragColor', 'gl_FragCoord',
  'position', 'normal', 'uv', 'color',
  'modelViewMatrix', 'projectionMatrix', 'modelMatrix', 'viewMatrix', 'normalMatrix',
  'cameraPosition',
  'gl_FrontFacing', 'gl_MaxVertexAttribs', 'gl_MaxVaryingVectors',
]);

const blocks = [...src.matchAll(/\/\* glsl \*\/ `([\s\S]*?)`/g)].map((m) => m[1]);
if (!blocks.length) {
  console.error('no glsl blocks found');
  process.exit(1);
}

let bad = 0;
blocks.forEach((raw, i) => {
  const code = raw
    .replace(/\/\/.*$/gm, '')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const declared = new Set();
  // uniform/attribute/varying/const declarations
  for (const m of code.matchAll(/\b(?:uniform|attribute|varying|const)\s+\w+\s+([^;]+);/g)) {
    for (const name of m[1].split(',')) {
      const id = name.trim().match(/^([A-Za-z_]\w*)/);
      if (id) declared.add(id[1]);
    }
  }
  // function declarations, and the parameters they are called with
  for (const m of code.matchAll(/\b\w+\s+([A-Za-z_]\w*)\s*\(([^;{]*)\)\s*\{/g)) {
    declared.add(m[1]);
    for (const param of m[2].split(',')) {
      // "out float gain" declares gain, just as "float x" declares x
      const ids = [...param.matchAll(/([A-Za-z_]\w*)/g)].map((q) => q[1]);
      const last = ids[ids.length - 1];
      if (last) declared.add(last);
    }
  }
  // loop counters and any other inline declaration
  for (const m of code.matchAll(/\b(?:float|int|bool|vec2|vec3|vec4)\s+([A-Za-z_]\w*)\s*=/g)) declared.add(m[1]);
  // local declarations: type name = ... or type name;
  for (const m of code.matchAll(/\b(?:float|int|bool|vec2|vec3|vec4|mat2|mat3|mat4|ivec2|ivec3|ivec4)\s+([^;]+);/g)) {
    for (const name of m[1].split(',')) {
      const id = name.trim().match(/^([A-Za-z_]\w*)/);
      if (id) declared.add(id[1]);
    }
  }
  // struct fields are out of scope here; keep the check to free identifiers
  // member access (swizzles, struct fields) is not a free identifier
  const flat = code.replace(/\.\s*[A-Za-z_]\w*/g, '');
  const used = new Set([...flat.matchAll(/\b([A-Za-z_]\w*)\b/g)].map((m) => m[1]));
  const unknown = [...used].filter((n) => !declared.has(n) && !BUILTIN.has(n));
  if (unknown.length) {
    bad += 1;
    console.error(`block ${i}: undeclared identifier(s): ${unknown.join(', ')}`);
  } else {
    console.log(`block ${i}: ok`);
  }
});
process.exit(bad ? 1 : 0);
