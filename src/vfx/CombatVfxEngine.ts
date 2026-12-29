import * as THREE from 'three';
import { type SurfaceType } from '../config/palette';
import { ObjectPool, type PoolItem } from '../core/ObjectPool';

const POOL_CAPS = {
  explosions: 4,
  sparks: 96,
  vaporTrails: 6,
  visorShards: 64,
  visorRings: 8,
  smokePuffs: 48,
  muzzleCones: 8,
} as const;

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const MIN_VECTOR_LEN_SQ = 1e-6;
const GRAVITY = 14.5;
const SHOCKWAVE_MAX_RADIUS = 5.6;
const SCORCH_DIAMETER = 2.6;

type SparkKind = SurfaceType | 'ember' | 'shrapnel';

interface ExplosionItem extends PoolItem {
  fireball: THREE.Mesh;
  fireballMat: THREE.ShaderMaterial;
  shockwave: THREE.Mesh;
  shockwaveMat: THREE.ShaderMaterial;
  scorch: THREE.Mesh;
  scorchMat: THREE.ShaderMaterial;
  origin: THREE.Vector3;
  age: number;
  fireballDuration: number;
  shockwaveDuration: number;
  scorchDuration: number;
  lightDuration: number;
  seed: number;
  hasScorch: boolean;
}

interface SparkItem extends PoolItem {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  velocity: THREE.Vector3;
  kind: SparkKind;
  age: number;
  maxAge: number;
  gravityScale: number;
  drag: number;
  restitution: number;
  baseWidth: number;
  lengthFactor: number;
  maxLength: number;
  swirlPhase: number;
  baseOpacity: number;
}

interface VaporTrailItem extends PoolItem {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
  startRadius: number;
  endRadius: number;
  length: number;
  seed: number;
}

interface VisorShardItem extends PoolItem {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  spin: THREE.Vector3;
  baseScale: THREE.Vector3;
  age: number;
  maxAge: number;
}

interface VisorRingItem extends PoolItem {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
}

interface SmokePuffItem extends PoolItem {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  velocity: THREE.Vector3;
  age: number;
  maxAge: number;
  startScale: number;
  endScale: number;
  baseOpacity: number;
  spinSpeed: number;
  swirlPhase: number;
  swirlAmp: number;
  buoyancy: number;
  drag: number;
}

interface MuzzleConeItem extends PoolItem {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  age: number;
  maxAge: number;
  startLength: number;
  endLength: number;
  startRadiusScale: number;
  endRadiusScale: number;
  isSniper: boolean;
}

// Shared GLSL 3D hash and value noise helpers (WebGL1/ES 1.00 compatible)
const GLSL_NOISE_3D = /* glsl */ `
float vfxHash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float vfxNoise3D(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = vfxHash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = vfxHash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = vfxHash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = vfxHash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = vfxHash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = vfxHash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = vfxHash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = vfxHash31(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);

  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}

float vfxFbm3D(vec3 p) {
  float val = 0.0;
  float amp = 0.52;
  val += vfxNoise3D(p) * amp;
  p = p * 2.04 + vec3(13.7, 7.3, 19.1);
  amp *= 0.5;
  val += vfxNoise3D(p) * amp;
  p = p * 2.07 + vec3(5.2, 11.4, 3.8);
  amp *= 0.5;
  val += vfxNoise3D(p) * amp;
  return val;
}
`;

const GLSL_NOISE_2D = /* glsl */ `
float vfxHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vfxNoise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = vfxHash21(i);
  float b = vfxHash21(i + vec2(1.0, 0.0));
  float c = vfxHash21(i + vec2(0.0, 1.0));
  float d = vfxHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`;

const FIREBALL_VERT = /* glsl */ `
uniform float uTime;
uniform float uProgress;
uniform float uSeed;

varying vec3 vObjPos;
varying vec3 vViewNormal;
varying vec3 vViewDir;
varying float vDisp;

${GLSL_NOISE_3D}

void main() {
  vec3 dir = normalize(position);
  vec3 sampleP = dir * 2.15 + vec3(uSeed, uTime * 1.15, -uSeed * 0.7);
  float n = vfxFbm3D(sampleP);
  float billow = sin(dir.y * 5.0 - uTime * 4.5 + uSeed) * 0.06;
  float dispAmp = mix(0.14, 0.42, clamp(uProgress * 1.15, 0.0, 1.0));
  float disp = (n - 0.35) * dispAmp + billow * (1.0 - uProgress * 0.4);

  vec3 displaced = position + normal * disp;
  vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);

  vObjPos = dir;
  vDisp = clamp(n, 0.0, 1.0);
  vViewNormal = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);

  gl_Position = projectionMatrix * mvPos;
}
`;

const FIREBALL_FRAG = /* glsl */ `
uniform float uTime;
uniform float uProgress;
uniform float uSeed;
uniform float uReduceFlash;

varying vec3 vObjPos;
varying vec3 vViewNormal;
varying vec3 vViewDir;
varying float vDisp;

${GLSL_NOISE_3D}

void main() {
  vec3 nrm = normalize(vViewNormal);
  vec3 viewDir = normalize(vViewDir);
  float ndotv = abs(dot(nrm, viewDir));
  float edgeSoft = smoothstep(0.06, 0.48, ndotv);

  // Scrolling turbulent 3D noise for billowing internal convection
  vec3 q = vObjPos * 2.8 + vec3(uSeed * 1.7, -uTime * 1.85, uTime * 0.45);
  float turb = vfxFbm3D(q);
  float detail = vfxNoise3D(q * 2.2 - vec3(0.0, uTime * 2.6, uSeed));
  float density = turb * 0.72 + detail * 0.28 + vDisp * 0.16;

  // Animated molten pulse amplifies detonation energy
  float pulse = 0.88 + 0.18 * sin(uTime * 22.0 + vDisp * 6.2831 + uSeed);
  float heat = (1.0 - uProgress * 1.02) * 1.32 + (density - 0.42) * 0.84 + ndotv * 0.34;
  heat = clamp(heat * pulse, 0.0, 1.15);

  // Temperature ramp: soot-charcoal -> deep molten crimson -> blazing orange -> HDR gold-white
  vec3 soot = vec3(0.08, 0.07, 0.07);
  vec3 crimson = vec3(0.85, 0.12, 0.04);
  vec3 orange = vec3(1.38, 0.56, 0.09);
  vec3 whiteHot = mix(vec3(1.95, 1.68, 1.05), vec3(0.95, 0.72, 0.42), uReduceFlash);

  vec3 col = mix(soot, crimson, smoothstep(0.12, 0.34, heat));
  col = mix(col, orange, smoothstep(0.34, 0.62, heat));
  col = mix(col, whiteHot, smoothstep(0.64, 0.94, heat));

  // Extra incandescent lift at detonation peak
  float peakBoost = (1.0 - smoothstep(0.0, 0.28, uProgress)) * mix(0.85, 0.2, uReduceFlash);
  col += whiteHot * peakBoost * ndotv;

  // Alpha erosion eats away thinner lobes as the fireball transitions to rising smoke
  float erosionThresh = smoothstep(0.22, 0.98, uProgress) * 0.76;
  float alpha = smoothstep(erosionThresh, erosionThresh + 0.22, density);
  alpha *= edgeSoft;
  alpha *= 1.0 - smoothstep(0.78, 1.0, uProgress);

  if (alpha < 0.015) discard;
  gl_FragColor = vec4(col, alpha * 0.98);
}
`;

const SHOCKWAVE_VERT = /* glsl */ `
varying vec3 vViewNormal;
varying vec3 vViewDir;
varying float vAbsY;

void main() {
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vViewNormal = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);
  vAbsY = abs(position.y);
  gl_Position = projectionMatrix * mvPos;
}
`;

const SHOCKWAVE_FRAG = /* glsl */ `
uniform float uProgress;
uniform float uReduceFlash;

varying vec3 vViewNormal;
varying vec3 vViewDir;
varying float vAbsY;

void main() {
  vec3 nrm = normalize(vViewNormal);
  vec3 viewDir = normalize(vViewDir);
  float ndotv = clamp(abs(dot(nrm, viewDir)), 0.0, 1.0);

  // Crisp Fresnel pressure rim around full 3D spherical shock shell
  float fresnel = pow(max(0.0, 1.0 - ndotv), 2.35);
  float innerVeil = 0.09 * (1.0 - uProgress);
  float equatorBand = exp(-vAbsY * 7.5) * 0.42 * (1.0 - uProgress * 0.5);

  float lifeFade = (1.0 - uProgress) * (1.0 - uProgress * 0.55);
  vec3 warmCore = vec3(1.45, 0.88, 0.36);
  vec3 shockWhite = vec3(1.05, 1.18, 1.32);
  vec3 col = mix(warmCore, shockWhite, smoothstep(0.1, 0.65, uProgress + vAbsY * 0.25));

  float flashScale = mix(1.0, 0.42, uReduceFlash);
  float alpha = (fresnel * 0.94 + equatorBand + innerVeil) * lifeFade * flashScale;

  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
}
`;

const VISOR_RING_VERT = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const VISOR_RING_FRAG = /* glsl */ `
uniform float uProgress;
uniform float uReduceFlash;

varying vec2 vUv;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  if (r > 1.0) discard;

  // Expanding razor-sharp energy shock ring with molten-gold inner lip & crimson halo
  float radius = mix(0.22, 0.88, pow(max(0.0001, uProgress), 0.65));
  float thickness = mix(0.2, 0.07, uProgress);
  float d = (r - radius) / max(0.02, thickness);
  float ring = exp(-(d * d));

  float flashCore = (1.0 - smoothstep(0.0, 0.42, uProgress)) * exp(-r * r * 6.5) * 0.9;
  vec3 crimson = vec3(1.45, 0.22, 0.30);
  vec3 gold = vec3(1.65, 1.25, 0.34);
  vec3 whiteHot = vec3(1.9, 1.72, 1.25);

  vec3 col = mix(crimson, gold, smoothstep(radius - 0.1, radius + 0.04, r) * 0.5 + 0.5);
  col = mix(col, whiteHot, clamp(flashCore, 0.0, 0.85));

  float life = (1.0 - uProgress) * (1.0 - uProgress * 0.35);
  float flashScale = mix(1.0, 0.45, uReduceFlash);
  float alpha = clamp((ring * 0.96 + flashCore) * life * flashScale, 0.0, 0.98);

  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

const SCORCH_VERT = /* glsl */ `
varying vec2 vUv;

void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SCORCH_FRAG = /* glsl */ `
uniform float uProgress;
uniform float uEmber;
uniform float uSeed;

varying vec2 vUv;

${GLSL_NOISE_2D}

void main() {
  vec2 centered = vUv * 2.0 - 1.0;
  float dist = length(centered);
  if (dist > 1.0) discard;

  float angle = dist > 0.001 ? atan(centered.y, centered.x) : 0.0;
  // Radial star streaks from detonation blast wave
  float rays = vfxNoise2D(vec2(angle * 3.8 + uSeed, dist * 4.2));
  float grit = vfxNoise2D(centered * 6.5 + vec2(uSeed * 2.1, -uSeed));

  float radiusMask = 1.0 - smoothstep(0.36, 0.98, dist + (rays - 0.5) * 0.26);
  float coreCrater = 1.0 - smoothstep(0.0, 0.48, dist);

  // Bold charred blast-scorch floor crater with cooling molten fissures
  vec3 pitchBlack = vec3(0.025, 0.022, 0.022);
  vec3 sootChar = mix(vec3(0.08, 0.07, 0.065), vec3(0.18, 0.16, 0.14), grit);
  vec3 charCol = mix(sootChar, pitchBlack, coreCrater * 0.88);
  float emberRing = exp(-abs(dist - 0.32) * 10.0) * (0.5 + grit * 0.5) * uEmber;
  vec3 emberCol = vec3(1.35, 0.48, 0.08);
  vec3 col = mix(charCol, emberCol, clamp(emberRing, 0.0, 1.0));

  float fadeOut = 1.0 - smoothstep(0.68, 1.0, uProgress);
  float alpha = (radiusMask * 0.78 + coreCrater * 0.38) * fadeOut;

  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
}
`;

const SPARK_VERT = /* glsl */ `
attribute float aAxial;
varying float vAxial;

void main() {
  vAxial = aAxial;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SPARK_FRAG = /* glsl */ `
uniform vec3 uColorHead;
uniform vec3 uColorTail;
uniform float uOpacity;

varying float vAxial;

void main() {
  vec3 col = mix(uColorTail, uColorHead, smoothstep(0.15, 0.92, vAxial));
  float tailFade = smoothstep(0.0, 0.28, vAxial);
  float alpha = uOpacity * tailFade;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, alpha);
}
`;

const VAPOR_VERT = /* glsl */ `
uniform float uProgress;
uniform float uLength;
uniform float uTime;

varying vec2 vUv;
varying vec3 vViewNormal;
varying vec3 vViewDir;

void main() {
  vUv = uv;
  // Subtle undulating expansion along the wake
  float wave = sin(uv.y * max(6.0, uLength * 0.9) - uTime * 9.0) * 0.08 * (0.35 + uProgress);
  float radial = 1.0 + wave;
  vec3 pos = vec3(position.x * radial, position.y, position.z * radial);

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  vViewNormal = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);

  gl_Position = projectionMatrix * mvPos;
}
`;

const VAPOR_FRAG = /* glsl */ `
uniform float uTime;
uniform float uProgress;
uniform float uLength;
uniform float uSeed;
uniform float uReduceFlash;

varying vec2 vUv;
varying vec3 vViewNormal;
varying vec3 vViewDir;

${GLSL_NOISE_2D}

void main() {
  vec3 nrm = normalize(vViewNormal);
  vec3 viewDir = normalize(vViewDir);
  float ndotv = clamp(abs(dot(nrm, viewDir)), 0.0, 1.0);

  // Smooth Fresnel edge softness so cylinder silhouettes never look hard
  float edgeSoft = pow(ndotv, 1.35);

  // World-scaled axial coordinate so corkscrew pitch stays uniform across distances
  float z = vUv.y * max(1.0, uLength);
  float theta = vUv.x * 6.2831853;

  // Dual helical corkscrew ribbons swirling around the supersonic wake
  float helixA = sin(theta * 2.0 + z * 2.35 - uTime * 7.5 + uSeed);
  float helixB = sin(theta * 2.0 - z * 1.45 - uTime * 4.2 + uSeed * 1.7);
  float strand = smoothstep(-0.22, 0.78, helixA * 0.62 + helixB * 0.38);

  // Scrolling turbulent condensation breakup
  float noise = vfxNoise2D(vec2(vUv.x * 6.0 + uSeed, z * 0.85 - uTime * 3.1));
  float fine = vfxNoise2D(vec2(vUv.x * 12.0 - uSeed, z * 1.9 - uTime * 5.0));
  float wisp = strand * 0.65 + (noise * 0.6 + fine * 0.4) * 0.55;

  // Core beam + swirling ionized outer vapor
  float coreFade = 1.0 - smoothstep(0.0, 0.42, uProgress);
  float endFade = smoothstep(0.0, 0.06, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));

  vec3 iceCyan = vec3(0.46, 0.88, 1.0);
  vec3 ionWhite = vec3(0.94, 0.99, 1.0);
  vec3 col = mix(iceCyan, ionWhite, clamp(strand * 0.5 + coreFade * 0.65, 0.0, 1.0));

  float erosion = smoothstep(0.16, 0.95, uProgress) * 0.72;
  float alpha = smoothstep(erosion, erosion + 0.36, wisp);
  alpha = max(alpha, coreFade * 0.72);
  alpha *= edgeSoft * endFade;
  alpha *= 1.0 - smoothstep(0.72, 1.0, uProgress);
  alpha *= mix(0.84, 0.42, uReduceFlash);

  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.9));
}
`;

const MUZZLE_CONE_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vViewNormal;
varying vec3 vViewDir;

void main() {
  vUv = uv;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vViewNormal = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}
`;

const MUZZLE_CONE_FRAG = /* glsl */ `
uniform float uProgress;
uniform float uTime;
uniform float uIsSniper;
uniform float uReduceFlash;

varying vec2 vUv;
varying vec3 vViewNormal;
varying vec3 vViewDir;

${GLSL_NOISE_2D}

void main() {
  vec3 nrm = normalize(vViewNormal);
  vec3 viewDir = normalize(vViewDir);
  float ndotv = clamp(abs(dot(nrm, viewDir)), 0.0, 1.0);

  // Soft Fresnel edge fade for hollow pressure shell
  float sideFade = pow(ndotv, 0.95);

  // Fluted muzzle-brake gas streaks around circumference (uv.x)
  float theta = vUv.x * 6.2831853;
  float flutes = mix(4.0, 6.0, uIsSniper);
  float streak = 0.55 + 0.45 * pow(abs(cos(theta * flutes * 0.5 + uTime * 2.0)), 1.6);
  float grain = vfxNoise2D(vec2(vUv.x * 10.0, vUv.y * 4.5 - uTime * 14.0));

  // Advancing pressure wave crest moving forward along uv.y (0 = muzzle, 1 = mouth)
  float axialFade = smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.45, 1.0, vUv.y));
  float wavePos = uProgress * 0.85 + 0.12;
  float waveRing = exp(-abs(vUv.y - wavePos) * 8.5) * 0.9;

  // Color palette: sniper gets cyan-white shock + hot amber apex; rifle gets gold-orange blast
  vec3 hotApex = vec3(1.0, 0.96, 0.8);
  vec3 rifleAmber = vec3(1.0, 0.58, 0.16);
  vec3 sniperShock = vec3(0.66, 0.92, 1.0);
  vec3 tailCol = mix(rifleAmber, sniperShock, uIsSniper * smoothstep(0.18, 0.72, vUv.y));
  vec3 col = mix(hotApex, tailCol, smoothstep(0.08, 0.65, vUv.y + uProgress * 0.45));

  float lifeFade = (1.0 - uProgress) * (1.0 - uProgress * 0.45);
  float flashScale = mix(1.0, 0.42, uReduceFlash);
  float alpha = (axialFade * (0.68 + grain * 0.35) + waveRing * 0.55) * streak * sideFade * lifeFade * flashScale;

  if (alpha < 0.01) discard;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
}
`;

/**
 * Builds a sleek 8-triangle diamond-needle geometry oriented along +Y
 * (tail at y = -0.5, shoulder at y = +0.2, razor nose at y = +0.5)
 * with a per-vertex `aAxial` attribute (0 tail -> 1 nose) for hot-core gradients.
 */
function createSparkNeedleGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const r = 0.022;
  const shoulderY = 0.18;
  const noseY = 0.5;
  const tailY = -0.5;

  const nose = [0, noseY, 0];
  const tail = [0, tailY, 0];
  const ring = [
    [r, shoulderY, 0],
    [0, shoulderY, r],
    [-r, shoulderY, 0],
    [0, shoulderY, -r],
  ];

  const positions: number[] = [];
  const axials: number[] = [];

  const pushVert = (v: number[], a: number): void => {
    positions.push(v[0], v[1], v[2]);
    axials.push(a);
  };

  for (let i = 0; i < 4; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % 4];
    // Nose cone face
    pushVert(nose, 1.0);
    pushVert(b, 0.72);
    pushVert(a, 0.72);
    // Tail taper face
    pushVert(tail, 0.0);
    pushVert(a, 0.72);
    pushVert(b, 0.72);
  }

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aAxial', new THREE.Float32BufferAttribute(axials, 1));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a soft multi-lobe billowing 128x128 smoke puff texture (SRGBColorSpace,
 * transparent outer alpha). Safe under headless Node where `document` is undefined.
 */
function createSmokeCloudTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;

  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);
  let seed = 4271;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < 8; i++) {
    const ox = 64 + (rand() - 0.5) * 30;
    const oy = 64 + (rand() - 0.5) * 30;
    const r = 30 + rand() * 24;
    const g = ctx.createRadialGradient(ox, oy, 2, ox, oy, r);
    g.addColorStop(0.0, 'rgba(255, 255, 255, 0.52)');
    g.addColorStop(0.48, 'rgba(235, 235, 235, 0.28)');
    g.addColorStop(1.0, 'rgba(210, 210, 210, 0.0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(ox, oy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Standalone, strictly object-pooled 3D GLSL Combat VFX Engine for DEMIR SAHIL.
 * Provides blazing multi-layered explosions (HDR fireball, 3D Fresnel shockwave shell,
 * rising dark charcoal smoke cloud, 28 shrapnel/ember streaks, charred blast crater),
 * velocity-stretched spark streaks, corkscrew sniper vapor trails, stylized
 * crystalline-crimson & molten-gold visor energy shatters (zero gore), and muzzle blast cones.
 */
export class CombatVfxEngine {
  private readonly group = new THREE.Group();
  private readonly explosions: ObjectPool<ExplosionItem>;
  private readonly sparks: ObjectPool<SparkItem>;
  private readonly vaporTrails: ObjectPool<VaporTrailItem>;
  private readonly visorShards: ObjectPool<VisorShardItem>;
  private readonly visorRings: ObjectPool<VisorRingItem>;
  private readonly smokePuffs: ObjectPool<SmokePuffItem>;
  private readonly muzzleCones: ObjectPool<MuzzleConeItem>;

  // Shared geometries
  private readonly fireballGeo = new THREE.IcosahedronGeometry(1, 3);
  private readonly shockwaveGeo = new THREE.SphereGeometry(1, 28, 18);
  private readonly scorchGeo = new THREE.PlaneGeometry(1, 1);
  private readonly sparkGeo = createSparkNeedleGeometry();
  private readonly vaporGeo = new THREE.CylinderGeometry(1, 1, 1, 14, 20, true);
  private readonly visorShardGeo = new THREE.OctahedronGeometry(0.052, 0);
  private readonly visorRingGeo = new THREE.PlaneGeometry(2, 2);
  private readonly muzzleConeGeo = new THREE.CylinderGeometry(0.38, 0.025, 1.0, 18, 6, true);

  // Shared procedural smoke cloud texture (disposed in dispose())
  private readonly smokeCloudTex = createSmokeCloudTexture();

  // Shared visor shard materials: stylized crystalline-crimson & molten-gold (zero gore)
  private readonly visorShardBaseEmissive = [0.95, 1.15, 1.35] as const;
  private readonly visorShardMats: THREE.MeshStandardMaterial[] = [
    new THREE.MeshStandardMaterial({
      color: 0xff3848,
      emissive: 0xff2238,
      emissiveIntensity: 0.95,
      metalness: 0.82,
      roughness: 0.12,
      flatShading: true,
      transparent: true,
      opacity: 0.94,
    }),
    new THREE.MeshStandardMaterial({
      color: 0xffd24d,
      emissive: 0xff9e1c,
      emissiveIntensity: 1.15,
      metalness: 0.92,
      roughness: 0.08,
      flatShading: true,
      transparent: true,
      opacity: 0.95,
    }),
    new THREE.MeshStandardMaterial({
      color: 0xfff2c2,
      emissive: 0xffbe38,
      emissiveIntensity: 1.35,
      metalness: 0.94,
      roughness: 0.06,
      flatShading: true,
      transparent: true,
      opacity: 0.96,
    }),
  ];

  // Track every allocated material so dispose() releases both active and inactive slots
  private readonly ownedMaterials: THREE.Material[] = [];

  // Single pooled transient PointLight kept permanently visible at intensity 0 when idle
  // to avoid Three.js NUM_POINT_LIGHTS shader recompilation hitches on first grenade.
  private readonly explosionLight = new THREE.PointLight(0xffa43c, 0, 18, 2);

  private reduceFlash = false;
  private elapsedTime = 0;

  // Scratch math objects (zero allocations in hot paths)
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpStart = new THREE.Vector3();
  private readonly tmpMid = new THREE.Vector3();
  private readonly tmpNormal = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();

  constructor(scene: THREE.Scene) {
    this.group.name = 'combat-vfx-engine';
    scene.add(this.group);

    this.scorchGeo.rotateX(-Math.PI * 0.5);
    this.muzzleConeGeo.translate(0, 0.5, 0);

    this.explosionLight.position.set(0, -100, 0);
    this.explosionLight.castShadow = false;
    this.group.add(this.explosionLight);

    this.ownedMaterials.push(...this.visorShardMats);

    // 1. Volumetric Explosions
    this.explosions = new ObjectPool<ExplosionItem>(
      POOL_CAPS.explosions,
      () => {
        const fireballMat = new THREE.ShaderMaterial({
          vertexShader: FIREBALL_VERT,
          fragmentShader: FIREBALL_FRAG,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
          blending: THREE.NormalBlending,
          uniforms: {
            uTime: { value: 0 },
            uProgress: { value: 0 },
            uSeed: { value: 0 },
            uReduceFlash: { value: 0 },
          },
        });
        const fireball = new THREE.Mesh(this.fireballGeo, fireballMat);
        fireball.visible = false;
        fireball.renderOrder = 4;
        this.group.add(fireball);

        const shockwaveMat = new THREE.ShaderMaterial({
          vertexShader: SHOCKWAVE_VERT,
          fragmentShader: SHOCKWAVE_FRAG,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          uniforms: {
            uProgress: { value: 0 },
            uReduceFlash: { value: 0 },
          },
        });
        const shockwave = new THREE.Mesh(this.shockwaveGeo, shockwaveMat);
        shockwave.visible = false;
        shockwave.renderOrder = 5;
        this.group.add(shockwave);

        const scorchMat = new THREE.ShaderMaterial({
          vertexShader: SCORCH_VERT,
          fragmentShader: SCORCH_FRAG,
          transparent: true,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
          uniforms: {
            uProgress: { value: 0 },
            uEmber: { value: 0 },
            uSeed: { value: 0 },
          },
        });
        const scorch = new THREE.Mesh(this.scorchGeo, scorchMat);
        scorch.visible = false;
        scorch.renderOrder = 1;
        this.group.add(scorch);

        this.ownedMaterials.push(fireballMat, shockwaveMat, scorchMat);

        return {
          active: false,
          fireball,
          fireballMat,
          shockwave,
          shockwaveMat,
          scorch,
          scorchMat,
          origin: new THREE.Vector3(),
          age: 0,
          fireballDuration: 1.15,
          shockwaveDuration: 0.48,
          scorchDuration: 16.0,
          lightDuration: 0.48,
          seed: 0,
          hasScorch: false,
        };
      },
      (item) => {
        item.fireball.visible = false;
        item.shockwave.visible = false;
        item.scorch.visible = false;
      },
    );

    // 2. Velocity-Stretched Spark, Shrapnel & Ember Streaks
    this.sparks = new ObjectPool<SparkItem>(
      POOL_CAPS.sparks,
      () => {
        const material = new THREE.ShaderMaterial({
          vertexShader: SPARK_VERT,
          fragmentShader: SPARK_FRAG,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uColorHead: { value: new THREE.Color(0xfff7d6) },
            uColorTail: { value: new THREE.Color(0xff6a14) },
            uOpacity: { value: 1 },
          },
        });
        const mesh = new THREE.Mesh(this.sparkGeo, material);
        mesh.visible = false;
        mesh.renderOrder = 6;
        this.group.add(mesh);
        this.ownedMaterials.push(material);

        return {
          active: false,
          mesh,
          material,
          velocity: new THREE.Vector3(),
          kind: 'metal',
          age: 0,
          maxAge: 0.35,
          gravityScale: 1.0,
          drag: 1.6,
          restitution: 0.4,
          baseWidth: 1.0,
          lengthFactor: 0.055,
          maxLength: 0.65,
          swirlPhase: 0,
          baseOpacity: 1.0,
        };
      },
      (item) => {
        item.mesh.visible = false;
      },
    );

    // 3. Ionized Corkscrew Sniper Vapor Trails
    this.vaporTrails = new ObjectPool<VaporTrailItem>(
      POOL_CAPS.vaporTrails,
      () => {
        const material = new THREE.ShaderMaterial({
          vertexShader: VAPOR_VERT,
          fragmentShader: VAPOR_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.NormalBlending,
          uniforms: {
            uTime: { value: 0 },
            uProgress: { value: 0 },
            uLength: { value: 10 },
            uSeed: { value: 0 },
            uReduceFlash: { value: 0 },
          },
        });
        const mesh = new THREE.Mesh(this.vaporGeo, material);
        mesh.visible = false;
        mesh.renderOrder = 4;
        this.group.add(mesh);
        this.ownedMaterials.push(material);

        return {
          active: false,
          mesh,
          material,
          age: 0,
          maxAge: 0.56,
          startRadius: 0.048,
          endRadius: 0.24,
          length: 10,
          seed: 0,
        };
      },
      (item) => {
        item.mesh.visible = false;
      },
    );

    // 4. Stylized Crystalline-Crimson & Molten-Gold Visor Shards (zero realistic gore)
    this.visorShards = new ObjectPool<VisorShardItem>(
      POOL_CAPS.visorShards,
      (index) => {
        const mat = this.visorShardMats[index % this.visorShardMats.length];
        const mesh = new THREE.Mesh(this.visorShardGeo, mat);
        mesh.visible = false;
        this.group.add(mesh);
        return {
          active: false,
          mesh,
          velocity: new THREE.Vector3(),
          spin: new THREE.Vector3(),
          baseScale: new THREE.Vector3(1, 1, 1),
          age: 0,
          maxAge: 0.9,
        };
      },
      (item) => {
        item.mesh.visible = false;
      },
    );

    // 4b. Expanding Crimson-Gold Headshot Impact Flash Shock-Rings (0.22 s)
    this.visorRings = new ObjectPool<VisorRingItem>(
      POOL_CAPS.visorRings,
      () => {
        const material = new THREE.ShaderMaterial({
          vertexShader: VISOR_RING_VERT,
          fragmentShader: VISOR_RING_FRAG,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uProgress: { value: 0 },
            uReduceFlash: { value: 0 },
          },
        });
        const mesh = new THREE.Mesh(this.visorRingGeo, material);
        mesh.visible = false;
        mesh.renderOrder = 7;
        this.group.add(mesh);
        this.ownedMaterials.push(material);
        return {
          active: false,
          mesh,
          material,
          age: 0,
          maxAge: 0.22,
          startScale: 0.18,
          endScale: 1.85,
        };
      },
      (item) => {
        item.mesh.visible = false;
      },
    );

    // 4c. Billowing Rising Smoke Cloud & Headshot Energy-Spark Mist Puffs
    this.smokePuffs = new ObjectPool<SmokePuffItem>(
      POOL_CAPS.smokePuffs,
      () => {
        const material = new THREE.SpriteMaterial({
          map: this.smokeCloudTex,
          color: 0x222326,
          transparent: true,
          opacity: 0.82,
          depthWrite: false,
        });
        const sprite = new THREE.Sprite(material);
        sprite.visible = false;
        sprite.renderOrder = 3;
        this.group.add(sprite);
        this.ownedMaterials.push(material);
        return {
          active: false,
          sprite,
          material,
          velocity: new THREE.Vector3(),
          age: 0,
          maxAge: 3.0,
          startScale: 0.9,
          endScale: 4.4,
          baseOpacity: 0.82,
          spinSpeed: 0.5,
          swirlPhase: 0,
          swirlAmp: 0.4,
          buoyancy: 0.8,
          drag: 1.4,
        };
      },
      (item) => {
        item.sprite.visible = false;
      },
    );

    // 5. Pooled Muzzle Blast Shock Cones
    this.muzzleCones = new ObjectPool<MuzzleConeItem>(
      POOL_CAPS.muzzleCones,
      () => {
        const material = new THREE.ShaderMaterial({
          vertexShader: MUZZLE_CONE_VERT,
          fragmentShader: MUZZLE_CONE_FRAG,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uProgress: { value: 0 },
            uTime: { value: 0 },
            uIsSniper: { value: 0 },
            uReduceFlash: { value: 0 },
          },
        });
        const mesh = new THREE.Mesh(this.muzzleConeGeo, material);
        mesh.visible = false;
        mesh.renderOrder = 6;
        this.group.add(mesh);
        this.ownedMaterials.push(material);

        return {
          active: false,
          mesh,
          material,
          age: 0,
          maxAge: 0.09,
          startLength: 0.4,
          endLength: 0.72,
          startRadiusScale: 0.45,
          endRadiusScale: 0.9,
          isSniper: false,
        };
      },
      (item) => {
        item.mesh.visible = false;
      },
    );
  }

  public setReduceFlash(reduce: boolean): void {
    this.reduceFlash = reduce;
    const emissiveScale = reduce ? 0.4 : 1.0;
    for (let i = 0; i < this.visorShardMats.length; i++) {
      this.visorShardMats[i].emissiveIntensity = this.visorShardBaseEmissive[i] * emissiveScale;
    }
  }

  /**
   * 1. Devastating multi-layered grenade explosion:
   * - Blazing HDR fireball core (0.55 -> 3.4 m) with animated molten pulse shader
   * - Translucent 3D spherical pressure shockwave shell (0.6 -> 5.6 m, AdditiveBlending Fresnel rim)
   * - Dense billowing dark charcoal rising smoke cloud (10 pooled puffs)
   * - 28 blazing velocity-stretched flying shrapnel/ember streaks arcing with gravity
   * - Bold charred blast-scorch floor crater decal (2.6 m diameter)
   */
  public spawnExplosion(pos: THREE.Vector3): void {
    const exp = this.explosions.acquire();
    exp.origin.copy(pos);
    exp.age = 0;
    exp.seed = Math.random() * 100.0;
    exp.fireballDuration = 1.15;
    exp.shockwaveDuration = 0.48;
    exp.scorchDuration = 16.0;
    exp.lightDuration = 0.48;

    const reduceFlag = this.reduceFlash ? 1.0 : 0.0;

    // Blazing HDR fireball core lifted slightly off the deck
    exp.fireball.position.set(pos.x, Math.max(0.55, pos.y + 0.55), pos.z);
    exp.fireball.scale.setScalar(0.55);
    exp.fireball.rotation.set(
      Math.random() * Math.PI,
      Math.random() * Math.PI * 2,
      Math.random() * Math.PI,
    );
    exp.fireballMat.uniforms.uTime.value = this.elapsedTime;
    exp.fireballMat.uniforms.uProgress.value = 0;
    exp.fireballMat.uniforms.uSeed.value = exp.seed;
    exp.fireballMat.uniforms.uReduceFlash.value = reduceFlag;
    exp.fireball.visible = true;

    // Expanding translucent 3D spherical pressure shockwave shell (0.6 -> 5.6 m)
    exp.shockwave.position.set(pos.x, Math.max(0.18, pos.y + 0.25), pos.z);
    exp.shockwave.scale.setScalar(0.6);
    exp.shockwaveMat.uniforms.uProgress.value = 0;
    exp.shockwaveMat.uniforms.uReduceFlash.value = reduceFlag;
    exp.shockwave.visible = true;

    // Bold charred blast-scorch floor crater decal (2.6 m diameter)
    exp.hasScorch = pos.y < 0.9;
    if (exp.hasScorch) {
      exp.scorch.position.set(pos.x, 0.03, pos.z);
      exp.scorch.rotation.y = Math.random() * Math.PI * 2;
      exp.scorch.scale.setScalar(SCORCH_DIAMETER);
      exp.scorchMat.uniforms.uProgress.value = 0;
      exp.scorchMat.uniforms.uEmber.value = 1.0;
      exp.scorchMat.uniforms.uSeed.value = exp.seed;
      exp.scorch.visible = true;
    } else {
      exp.scorch.visible = false;
    }

    // Immediate point-light flash
    this.explosionLight.position.set(pos.x, Math.max(0.9, pos.y + 0.9), pos.z);
    this.explosionLight.intensity = this.reduceFlash ? 5.2 : 24.0;

    // Dense billowing dark charcoal rising smoke cloud (10 pooled expanding puffs)
    const smokeCount = 10;
    for (let i = 0; i < smokeCount; i++) {
      const p = this.smokePuffs.acquire();
      const angle = (i / smokeCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      const radial = 0.2 + Math.random() * 0.85;
      p.sprite.position.set(
        pos.x + Math.cos(angle) * radial,
        Math.max(0.35, pos.y + 0.35 + Math.random() * 0.65),
        pos.z + Math.sin(angle) * radial,
      );
      const shade = i % 3 === 0 ? 0x1a1b1e : i % 3 === 1 ? 0x282625 : 0x353230;
      p.material.color.setHex(shade);
      p.material.blending = THREE.NormalBlending;
      p.material.rotation = Math.random() * Math.PI * 2;
      p.startScale = 0.85 + Math.random() * 0.4;
      p.endScale = 3.6 + Math.random() * 1.6;
      p.sprite.scale.set(p.startScale, p.startScale, 1);
      p.velocity.set(
        Math.cos(angle) * (0.9 + Math.random() * 1.8),
        2.2 + Math.random() * 2.4,
        Math.sin(angle) * (0.9 + Math.random() * 1.8),
      );
      p.baseOpacity = 0.78 + Math.random() * 0.14;
      p.material.opacity = p.baseOpacity;
      p.age = 0;
      p.maxAge = 2.4 + Math.random() * 1.4;
      p.spinSpeed = (Math.random() - 0.5) * 0.85;
      p.swirlPhase = Math.random() * Math.PI * 2;
      p.swirlAmp = 0.38;
      p.buoyancy = 0.85;
      p.drag = 1.45;
      p.sprite.visible = true;
    }

    // 28 blazing velocity-stretched flying shrapnel & ember streaks arcing with gravity
    const totalStreaks = 28;
    for (let i = 0; i < totalStreaks; i++) {
      const s = this.sparks.acquire();
      const isShrapnel = i < 14;
      const angle = (i / totalStreaks) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const radial = 0.2 + Math.random() * 0.9;
      const speedH = isShrapnel ? 7.5 + Math.random() * 8.5 : 3.2 + Math.random() * 6.8;
      const speedY = isShrapnel ? 4.8 + Math.random() * 7.5 : 5.2 + Math.random() * 8.8;

      s.mesh.position.set(
        pos.x + Math.cos(angle) * radial * 0.45,
        Math.max(0.22, pos.y + 0.22 + Math.random() * 0.5),
        pos.z + Math.sin(angle) * radial * 0.45,
      );
      s.velocity.set(Math.cos(angle) * speedH, speedY, Math.sin(angle) * speedH);
      s.kind = isShrapnel ? 'shrapnel' : 'ember';
      s.age = 0;
      s.maxAge = isShrapnel ? 0.58 + Math.random() * 0.48 : 0.82 + Math.random() * 0.72;
      s.gravityScale = isShrapnel ? 0.92 : 0.42;
      s.drag = isShrapnel ? 1.15 : 1.3;
      s.restitution = isShrapnel ? 0.46 : 0.32;
      s.baseWidth = isShrapnel ? 1.25 : 1.5;
      s.lengthFactor = isShrapnel ? 0.08 : 0.068;
      s.maxLength = isShrapnel ? 1.05 : 0.82;
      s.swirlPhase = Math.random() * Math.PI * 2;
      s.baseOpacity = this.reduceFlash ? 0.52 : 1.0;

      s.material.blending = THREE.AdditiveBlending;
      if (isShrapnel) {
        s.material.uniforms.uColorHead.value.setRGB(1.85, 1.52, 0.78);
        s.material.uniforms.uColorTail.value.setRGB(1.35, 0.36, 0.04);
      } else {
        s.material.uniforms.uColorHead.value.setRGB(1.65, 1.22, 0.42);
        s.material.uniforms.uColorTail.value.setRGB(1.15, 0.22, 0.03);
      }
      s.material.uniforms.uOpacity.value = s.baseOpacity;
      s.mesh.visible = true;
      this.alignSpark(s, 1.0);
    }
  }

  /**
   * 2. Velocity-stretched 3D impact spark streaks tuned per surface type.
   */
  public spawnImpactSparks(
    point: THREE.Vector3,
    normal: THREE.Vector3,
    surface: SurfaceType,
  ): void {
    this.tmpNormal.copy(normal);
    if (this.tmpNormal.lengthSq() < MIN_VECTOR_LEN_SQ) {
      this.tmpNormal.copy(UP_AXIS);
    } else {
      this.tmpNormal.normalize();
    }

    const count = surface === 'metal' ? 7 : surface === 'salt' ? 5 : 4;
    for (let i = 0; i < count; i++) {
      const s = this.sparks.acquire();
      s.mesh.position.copy(point).addScaledVector(this.tmpNormal, 0.035);

      const spread = surface === 'metal' ? 1.55 : 1.25;
      s.velocity.set(
        this.tmpNormal.x + (Math.random() - 0.5) * spread,
        this.tmpNormal.y + (Math.random() - 0.15) * spread * 0.9 + 0.15,
        this.tmpNormal.z + (Math.random() - 0.5) * spread,
      );
      if (s.velocity.lengthSq() < MIN_VECTOR_LEN_SQ) {
        s.velocity.copy(UP_AXIS);
      } else {
        s.velocity.normalize();
      }

      const speed =
        surface === 'metal'
          ? 6.0 + Math.random() * 6.5
          : surface === 'salt'
            ? 2.8 + Math.random() * 3.4
            : 3.4 + Math.random() * 4.2;
      s.velocity.multiplyScalar(speed);

      s.kind = surface;
      s.age = 0;
      s.swirlPhase = 0;

      if (surface === 'metal') {
        s.maxAge = 0.26 + Math.random() * 0.22;
        s.gravityScale = 0.95;
        s.drag = 1.95;
        s.restitution = 0.46;
        s.baseWidth = 1.1;
        s.lengthFactor = 0.068;
        s.maxLength = 0.82;
        s.baseOpacity = this.reduceFlash ? 0.5 : 1.0;
        s.material.blending = THREE.AdditiveBlending;
        s.material.uniforms.uColorHead.value.setRGB(1.75, 1.58, 0.98);
        s.material.uniforms.uColorTail.value.setRGB(1.3, 0.48, 0.08);
        s.material.uniforms.uOpacity.value = s.baseOpacity;
      } else if (surface === 'salt') {
        s.maxAge = 0.36 + Math.random() * 0.2;
        s.gravityScale = 0.55;
        s.drag = 2.8;
        s.restitution = 0.2;
        s.baseWidth = 1.75;
        s.lengthFactor = 0.032;
        s.maxLength = 0.3;
        s.baseOpacity = 0.94;
        s.material.blending = THREE.NormalBlending;
        s.material.uniforms.uColorHead.value.setHex(0xfbf8f0);
        s.material.uniforms.uColorTail.value.setHex(0xd4ccbb);
        s.material.uniforms.uOpacity.value = s.baseOpacity;
      } else if (surface === 'concrete') {
        s.maxAge = 0.28 + Math.random() * 0.16;
        s.gravityScale = 1.05;
        s.drag = 2.1;
        s.restitution = 0.32;
        s.baseWidth = 1.45;
        s.lengthFactor = 0.032;
        s.maxLength = 0.28;
        s.baseOpacity = 0.92;
        s.material.blending = THREE.NormalBlending;
        s.material.uniforms.uColorHead.value.setHex(0xd0cbc0);
        s.material.uniforms.uColorTail.value.setHex(0x4b4f52);
        s.material.uniforms.uOpacity.value = s.baseOpacity;
      } else {
        // wood
        s.maxAge = 0.32 + Math.random() * 0.18;
        s.gravityScale = 1.0;
        s.drag = 2.2;
        s.restitution = 0.28;
        s.baseWidth = 1.35;
        s.lengthFactor = 0.045;
        s.maxLength = 0.38;
        s.baseOpacity = 0.95;
        s.material.blending = THREE.NormalBlending;
        s.material.uniforms.uColorHead.value.setHex(0xd1a46e);
        s.material.uniforms.uColorTail.value.setHex(0x4e351c);
        s.material.uniforms.uOpacity.value = s.baseOpacity;
      }

      s.mesh.visible = true;
      this.alignSpark(s, 1.0);
    }
  }

  /**
   * 3. Ionized corkscrew vapor wake for LEYLƏK sniper shots.
   */
  public spawnSniperVaporTrail(start: THREE.Vector3, end: THREE.Vector3): void {
    this.tmpDir.subVectors(end, start);
    const rawLen = this.tmpDir.length();
    if (rawLen < 0.65) return;

    this.tmpDir.divideScalar(rawLen);
    // Offset slightly clear of the muzzle so the barrel wake does not flood the lens
    const startOffset = Math.min(0.45, rawLen * 0.15);
    this.tmpStart.copy(start).addScaledVector(this.tmpDir, startOffset);
    const trailLen = Math.max(0.3, rawLen - startOffset);

    this.tmpMid.addVectors(this.tmpStart, end).multiplyScalar(0.5);

    const trail = this.vaporTrails.acquire();
    trail.mesh.position.copy(this.tmpMid);
    this.tmpQuat.setFromUnitVectors(UP_AXIS, this.tmpDir);
    trail.mesh.quaternion.copy(this.tmpQuat);

    trail.age = 0;
    trail.maxAge = 0.56;
    trail.startRadius = 0.052;
    trail.endRadius = 0.24;
    trail.length = trailLen;
    trail.seed = Math.random() * 50.0;

    trail.mesh.scale.set(trail.startRadius, trailLen, trail.startRadius);
    trail.material.uniforms.uTime.value = this.elapsedTime;
    trail.material.uniforms.uProgress.value = 0;
    trail.material.uniforms.uLength.value = trailLen;
    trail.material.uniforms.uSeed.value = trail.seed;
    trail.material.uniforms.uReduceFlash.value = this.reduceFlash ? 1.0 : 0.0;
    trail.mesh.visible = true;
  }

  /**
   * 4. Explosive stylized headshot impact (ZERO realistic gore/blood):
   * - 28 crystalline-crimson (0xff3848) & molten-gold (0xffd24d) visor shatter shards
   * - Expanding crimson-gold impact flash shock-rings (0.22 s)
   * - Rising tactical energy-spark mist puffs at head height
   * - Molten-gold energy spark streaks
   */
  public spawnVisorCrystalShatter(headPos: THREE.Vector3): void {
    const reduceFlag = this.reduceFlash ? 1.0 : 0.0;

    // 28 crystalline-crimson & molten-gold visor shards erupting upward & outward
    const shardCount = 28;
    for (let i = 0; i < shardCount; i++) {
      const shard = this.visorShards.acquire();
      shard.mesh.position.set(
        headPos.x + (Math.random() - 0.5) * 0.16,
        headPos.y + (Math.random() - 0.5) * 0.14,
        headPos.z + (Math.random() - 0.5) * 0.16,
      );

      const angle = (i / shardCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.42;
      const radialSpeed = 2.4 + Math.random() * 4.8;
      shard.velocity.set(
        Math.cos(angle) * radialSpeed,
        2.1 + Math.random() * 4.2,
        Math.sin(angle) * radialSpeed,
      );

      shard.spin.set(
        (Math.random() - 0.5) * 22,
        (Math.random() - 0.5) * 22,
        (Math.random() - 0.5) * 22,
      );

      // Vary crystal silhouettes between elongated splinters and chunky facets
      const sx = 0.65 + Math.random() * 0.95;
      const sy = 1.15 + Math.random() * 1.35;
      const sz = 0.34 + Math.random() * 0.42;
      shard.baseScale.set(sx, sy, sz);
      shard.mesh.scale.copy(shard.baseScale);
      shard.mesh.rotation.set(
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        Math.random() * Math.PI,
      );

      shard.age = 0;
      shard.maxAge = 0.78 + Math.random() * 0.38;
      shard.mesh.visible = true;
    }

    // 2 crossed expanding crimson-gold impact flash shock-rings (0.22 s)
    for (let i = 0; i < 2; i++) {
      const ring = this.visorRings.acquire();
      ring.mesh.position.copy(headPos);
      ring.mesh.rotation.set(
        i === 0 ? Math.PI * 0.5 : (Math.random() - 0.5) * 0.5,
        Math.random() * Math.PI,
        i === 0 ? 0 : Math.PI * 0.25,
      );
      ring.startScale = i === 0 ? 0.22 : 0.16;
      ring.endScale = i === 0 ? 1.85 : 1.45;
      ring.mesh.scale.setScalar(ring.startScale);
      ring.material.uniforms.uProgress.value = 0;
      ring.material.uniforms.uReduceFlash.value = reduceFlag;
      ring.age = 0;
      ring.maxAge = 0.22;
      ring.mesh.visible = true;
    }

    // 4 rising tactical energy-spark mist puffs at head height
    for (let i = 0; i < 4; i++) {
      const p = this.smokePuffs.acquire();
      const angle = (i / 4) * Math.PI * 2 + Math.random() * 0.5;
      p.sprite.position.set(
        headPos.x + Math.cos(angle) * 0.14,
        headPos.y + 0.05 + (Math.random() - 0.5) * 0.1,
        headPos.z + Math.sin(angle) * 0.14,
      );
      p.material.color.setHex(i % 2 === 0 ? 0xff454f : 0xffcf54);
      p.material.blending = THREE.AdditiveBlending;
      p.material.rotation = Math.random() * Math.PI * 2;
      p.startScale = 0.36;
      p.endScale = 1.42;
      p.sprite.scale.set(p.startScale, p.startScale, 1);
      p.velocity.set(
        Math.cos(angle) * 0.9,
        1.4 + Math.random() * 1.1,
        Math.sin(angle) * 0.9,
      );
      p.baseOpacity = (i % 2 === 0 ? 0.55 : 0.48) * (this.reduceFlash ? 0.48 : 1.0);
      p.material.opacity = p.baseOpacity;
      p.age = 0;
      p.maxAge = 0.48 + Math.random() * 0.22;
      p.spinSpeed = (Math.random() - 0.5) * 2.2;
      p.swirlPhase = Math.random() * Math.PI * 2;
      p.swirlAmp = 0.25;
      p.buoyancy = 0.6;
      p.drag = 2.4;
      p.sprite.visible = true;
    }

    // 10 molten-gold & crimson-gold energy spark streaks
    for (let i = 0; i < 10; i++) {
      const s = this.sparks.acquire();
      const angle = (i / 10) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const speedH = 3.8 + Math.random() * 4.5;
      s.mesh.position.copy(headPos);
      s.velocity.set(
        Math.cos(angle) * speedH,
        1.8 + Math.random() * 4.6,
        Math.sin(angle) * speedH,
      );
      s.kind = 'shrapnel';
      s.age = 0;
      s.maxAge = 0.32 + Math.random() * 0.22;
      s.gravityScale = 0.72;
      s.drag = 2.0;
      s.restitution = 0.38;
      s.baseWidth = 1.05;
      s.lengthFactor = 0.064;
      s.maxLength = 0.58;
      s.swirlPhase = 0;
      s.baseOpacity = this.reduceFlash ? 0.48 : 1.0;
      s.material.blending = THREE.AdditiveBlending;
      s.material.uniforms.uColorHead.value.setRGB(1.85, 1.56, 0.72);
      s.material.uniforms.uColorTail.value.setRGB(1.45, 0.22, 0.26);
      s.material.uniforms.uOpacity.value = s.baseOpacity;
      s.mesh.visible = true;
      this.alignSpark(s, 1.0);
    }
  }

  /**
   * 4b. High-contrast stylized crimson-amber tactical spark/energy hit burst on enemy body hits
   * (zero realistic gore; fully pooled with zero per-hit allocations).
   */
  public spawnBodyImpactBurst(
    pos: THREE.Vector3,
    normal: THREE.Vector3,
    isHeadshot: boolean,
  ): void {
    const sparkCount = isHeadshot ? 12 : 8;
    const baseOpacity = this.reduceFlash ? 0.5 : 0.96;

    for (let i = 0; i < sparkCount; i++) {
      const s = this.sparks.acquire();
      s.mesh.position.copy(pos);
      const speed = (isHeadshot ? 3.2 : 2.2) + Math.random() * 2.8;
      s.velocity.set(
        normal.x * speed * 0.72 + (Math.random() - 0.5) * speed * 0.9,
        Math.abs(normal.y) * 0.8 + 0.6 + Math.random() * 2.4,
        normal.z * speed * 0.72 + (Math.random() - 0.5) * speed * 0.9,
      );
      s.kind = 'metal';
      s.age = 0;
      s.maxAge = (isHeadshot ? 0.28 : 0.22) + Math.random() * 0.14;
      s.gravityScale = 0.68;
      s.drag = 2.6;
      s.restitution = 0.2;
      s.baseWidth = isHeadshot ? 1.15 : 0.9;
      s.lengthFactor = 0.055;
      s.maxLength = 0.42;
      s.swirlPhase = 0;
      s.baseOpacity = baseOpacity;
      s.material.blending = THREE.AdditiveBlending;
      if (isHeadshot) {
        s.material.uniforms.uColorHead.value.setRGB(1.9, 1.55, 0.72);
        s.material.uniforms.uColorTail.value.setRGB(1.6, 0.14, 0.18);
      } else {
        s.material.uniforms.uColorHead.value.setRGB(1.65, 0.34, 0.28);
        s.material.uniforms.uColorTail.value.setRGB(0.95, 0.05, 0.08);
      }
      s.material.uniforms.uOpacity.value = baseOpacity;
      s.mesh.visible = true;
      this.alignSpark(s, 1.0);
    }

    // Crisp crimson energy mist puffs for readable hit confirmation at range
    const puffCount = isHeadshot ? 3 : 2;
    for (let i = 0; i < puffCount; i++) {
      const p = this.smokePuffs.acquire();
      p.sprite.position.set(
        pos.x + (Math.random() - 0.5) * 0.12,
        pos.y + (Math.random() - 0.5) * 0.12,
        pos.z + (Math.random() - 0.5) * 0.12,
      );
      p.material.color.setHex(isHeadshot && i === 0 ? 0xffcb52 : 0xd91822);
      p.material.blending = THREE.AdditiveBlending;
      p.material.rotation = Math.random() * Math.PI * 2;
      p.startScale = isHeadshot ? 0.28 : 0.22;
      p.endScale = isHeadshot ? 0.95 : 0.72;
      p.sprite.scale.set(p.startScale, p.startScale, 1);
      p.velocity.set(
        normal.x * 0.55 + (Math.random() - 0.5) * 0.55,
        0.5 + Math.random() * 0.65,
        normal.z * 0.55 + (Math.random() - 0.5) * 0.55,
      );
      p.baseOpacity = (isHeadshot ? 0.62 : 0.5) * (this.reduceFlash ? 0.45 : 1.0);
      p.material.opacity = p.baseOpacity;
      p.age = 0;
      p.maxAge = 0.28 + Math.random() * 0.14;
      p.spinSpeed = (Math.random() - 0.5) * 1.8;
      p.swirlPhase = Math.random() * Math.PI * 2;
      p.swirlAmp = 0.18;
      p.buoyancy = 0.4;
      p.drag = 3.2;
      p.sprite.visible = true;
    }
  }

  /**
   * 5. Pooled additive hollow pressure/flame cone erupting forward from the muzzle.
   */
  public spawnMuzzleBlastCone(
    origin: THREE.Vector3,
    forwardDir: THREE.Vector3,
    isSniper: boolean,
  ): void {
    this.tmpDir.copy(forwardDir);
    if (this.tmpDir.lengthSq() < MIN_VECTOR_LEN_SQ) return;
    this.tmpDir.normalize();

    const cone = this.muzzleCones.acquire();
    cone.mesh.position.copy(origin);
    this.tmpQuat.setFromUnitVectors(UP_AXIS, this.tmpDir);
    cone.mesh.quaternion.copy(this.tmpQuat);
    cone.mesh.rotateY(Math.random() * Math.PI * 2);

    cone.age = 0;
    cone.isSniper = isSniper;
    cone.maxAge = isSniper ? 0.14 : 0.09;
    cone.startLength = isSniper ? 0.85 : 0.38;
    cone.endLength = isSniper ? 1.85 : 0.74;
    cone.startRadiusScale = isSniper ? 0.62 : 0.38;
    cone.endRadiusScale = isSniper ? 1.48 : 0.78;

    cone.mesh.scale.set(cone.startRadiusScale, cone.startLength, cone.startRadiusScale);
    cone.material.uniforms.uProgress.value = 0;
    cone.material.uniforms.uTime.value = this.elapsedTime;
    cone.material.uniforms.uIsSniper.value = isSniper ? 1.0 : 0.0;
    cone.material.uniforms.uReduceFlash.value = this.reduceFlash ? 1.0 : 0.0;
    cone.mesh.visible = true;
  }

  public update(dt: number): void {
    if (dt <= 0) return;
    this.elapsedTime += dt;

    // Track brightest active explosion for the single pooled transient PointLight
    let strongestLight = 0;
    let lightX = 0;
    let lightY = -100;
    let lightZ = 0;

    // 1. Update explosions
    this.explosions.forEachActive((exp) => {
      exp.age += dt;
      const totalDuration = exp.hasScorch
        ? exp.scorchDuration
        : Math.max(exp.fireballDuration, exp.shockwaveDuration, exp.lightDuration);
      if (exp.age >= totalDuration) {
        this.explosions.release(exp);
        return;
      }

      if (exp.age < exp.fireballDuration) {
        const p = exp.age / exp.fireballDuration;
        // Blazing HDR fireball core swells from 0.55 -> 3.4 m
        const swell = 0.55 + Math.pow(p, 0.34) * 2.85;
        exp.fireball.scale.setScalar(swell);
        exp.fireball.position.y = Math.max(0.55, exp.origin.y + 0.55) + p * 1.3;
        exp.fireballMat.uniforms.uTime.value = this.elapsedTime;
        exp.fireballMat.uniforms.uProgress.value = p;
        exp.fireballMat.uniforms.uReduceFlash.value = this.reduceFlash ? 1.0 : 0.0;
      } else {
        exp.fireball.visible = false;
      }

      if (exp.age < exp.shockwaveDuration) {
        const p = exp.age / exp.shockwaveDuration;
        const eased = 1.0 - Math.pow(1.0 - p, 3.0);
        // 3D spherical pressure shockwave shell expands 0.6 -> 5.6 m
        const radius = 0.6 + eased * (SHOCKWAVE_MAX_RADIUS - 0.6);
        exp.shockwave.scale.setScalar(radius);
        exp.shockwaveMat.uniforms.uProgress.value = p;
        exp.shockwaveMat.uniforms.uReduceFlash.value = this.reduceFlash ? 1.0 : 0.0;
      } else {
        exp.shockwave.visible = false;
      }

      if (exp.hasScorch) {
        const sp = exp.age / exp.scorchDuration;
        exp.scorchMat.uniforms.uProgress.value = sp;
        exp.scorchMat.uniforms.uEmber.value = Math.max(0, 1.0 - exp.age / 2.8);
      }

      if (exp.age < exp.lightDuration) {
        const lp = exp.age / exp.lightDuration;
        const intensity = Math.pow(1.0 - lp, 2.3) * (this.reduceFlash ? 5.2 : 24.0);
        if (intensity > strongestLight) {
          strongestLight = intensity;
          lightX = exp.origin.x;
          lightY = Math.max(0.9, exp.origin.y + 0.9);
          lightZ = exp.origin.z;
        }
      }
    });

    if (strongestLight > 0.02) {
      this.explosionLight.position.set(lightX, lightY, lightZ);
      this.explosionLight.intensity = strongestLight;
    } else {
      this.explosionLight.intensity = 0;
    }

    // 2. Update velocity-stretched spark streaks
    this.sparks.forEachActive((s) => {
      s.age += dt;
      if (s.age >= s.maxAge) {
        this.sparks.release(s);
        return;
      }

      const p = s.age / s.maxAge;
      const damp = Math.exp(-s.drag * dt);
      s.velocity.x *= damp;
      s.velocity.z *= damp;
      s.velocity.y -= GRAVITY * s.gravityScale * dt;

      if (s.kind === 'ember') {
        s.velocity.x += Math.sin(this.elapsedTime * 7.5 + s.swirlPhase) * 2.2 * dt;
        s.velocity.z += Math.cos(this.elapsedTime * 6.8 + s.swirlPhase) * 2.2 * dt;
      }

      s.mesh.position.addScaledVector(s.velocity, dt);

      if (s.mesh.position.y < 0.015) {
        s.mesh.position.y = 0.015;
        if (s.velocity.y < 0) {
          s.velocity.y = -s.velocity.y * s.restitution;
          s.velocity.x *= 0.72;
          s.velocity.z *= 0.72;
        }
      }

      const widthFade = 1.0 - p * 0.52;
      this.alignSpark(s, widthFade);
      s.material.uniforms.uOpacity.value = (1.0 - p * p) * s.baseOpacity;
    });

    // 3. Update sniper corkscrew vapor trails
    this.vaporTrails.forEachActive((trail) => {
      trail.age += dt;
      if (trail.age >= trail.maxAge) {
        this.vaporTrails.release(trail);
        return;
      }
      const p = trail.age / trail.maxAge;
      const radius = trail.startRadius + Math.pow(p, 0.72) * (trail.endRadius - trail.startRadius);
      trail.mesh.scale.set(radius, trail.length, radius);
      trail.material.uniforms.uTime.value = this.elapsedTime;
      trail.material.uniforms.uProgress.value = p;
      trail.material.uniforms.uReduceFlash.value = this.reduceFlash ? 1.0 : 0.0;
    });

    // 4. Update visor crystal shards
    this.visorShards.forEachActive((shard) => {
      shard.age += dt;
      if (shard.age >= shard.maxAge) {
        this.visorShards.release(shard);
        return;
      }
      const p = shard.age / shard.maxAge;
      shard.velocity.y -= GRAVITY * dt;
      shard.mesh.position.addScaledVector(shard.velocity, dt);

      if (shard.mesh.position.y < 0.025) {
        shard.mesh.position.y = 0.025;
        if (shard.velocity.y < 0) {
          shard.velocity.y = -shard.velocity.y * 0.42;
          shard.velocity.x *= 0.68;
          shard.velocity.z *= 0.68;
          shard.spin.multiplyScalar(0.75);
        }
      }

      shard.mesh.rotation.x += shard.spin.x * dt;
      shard.mesh.rotation.y += shard.spin.y * dt;
      shard.mesh.rotation.z += shard.spin.z * dt;

      if (p > 0.68) {
        const shrink = Math.max(0.01, 1.0 - (p - 0.68) / 0.32);
        shard.mesh.scale.copy(shard.baseScale).multiplyScalar(shrink);
      }
    });

    // 4b. Update headshot crimson-gold impact flash shock-rings
    this.visorRings.forEachActive((ring) => {
      ring.age += dt;
      if (ring.age >= ring.maxAge) {
        this.visorRings.release(ring);
        return;
      }
      const p = ring.age / ring.maxAge;
      const eased = 1.0 - Math.pow(1.0 - p, 2.4);
      ring.mesh.scale.setScalar(ring.startScale + eased * (ring.endScale - ring.startScale));
      ring.material.uniforms.uProgress.value = p;
      ring.material.uniforms.uReduceFlash.value = this.reduceFlash ? 1.0 : 0.0;
    });

    // 4c. Update rising smoke clouds & headshot energy-spark mist puffs
    this.smokePuffs.forEachActive((puff) => {
      puff.age += dt;
      if (puff.age >= puff.maxAge) {
        this.smokePuffs.release(puff);
        return;
      }
      const p = puff.age / puff.maxAge;
      const damp = Math.exp(-puff.drag * dt);
      puff.velocity.x *= damp;
      puff.velocity.z *= damp;
      puff.velocity.y += puff.buoyancy * dt * (1.0 - p * 0.7);
      puff.velocity.x += Math.sin(this.elapsedTime * 2.2 + puff.swirlPhase) * puff.swirlAmp * dt;
      puff.velocity.z += Math.cos(this.elapsedTime * 1.9 + puff.swirlPhase) * puff.swirlAmp * dt;
      puff.sprite.position.addScaledVector(puff.velocity, dt);

      const scale = puff.startScale + Math.pow(p, 0.78) * (puff.endScale - puff.startScale);
      puff.sprite.scale.set(scale, scale, 1);
      puff.material.rotation += puff.spinSpeed * dt;

      // Quick fade-in then smooth billowing fade-out
      const fadeIn = Math.min(1.0, p / 0.1);
      const fadeOut = 1.0 - Math.pow(p, 1.45);
      puff.material.opacity = puff.baseOpacity * fadeIn * fadeOut;
    });

    // 5. Update muzzle blast shock cones
    this.muzzleCones.forEachActive((cone) => {
      cone.age += dt;
      if (cone.age >= cone.maxAge) {
        this.muzzleCones.release(cone);
        return;
      }
      const p = cone.age / cone.maxAge;
      const eased = 1.0 - Math.pow(1.0 - p, 2.5);
      const len = cone.startLength + eased * (cone.endLength - cone.startLength);
      const rad = cone.startRadiusScale + eased * (cone.endRadiusScale - cone.startRadiusScale);
      cone.mesh.scale.set(rad, len, rad);
      cone.material.uniforms.uProgress.value = p;
      cone.material.uniforms.uTime.value = this.elapsedTime;
      cone.material.uniforms.uReduceFlash.value = this.reduceFlash ? 1.0 : 0.0;
    });
  }

  private alignSpark(s: SparkItem, widthScale: number): void {
    const speedSq = s.velocity.lengthSq();
    const speed = speedSq > MIN_VECTOR_LEN_SQ ? Math.sqrt(speedSq) : 0.01;
    if (speedSq > MIN_VECTOR_LEN_SQ) {
      this.tmpDir.copy(s.velocity).divideScalar(speed);
    } else {
      this.tmpDir.copy(UP_AXIS);
    }
    this.tmpQuat.setFromUnitVectors(UP_AXIS, this.tmpDir);
    s.mesh.quaternion.copy(this.tmpQuat);

    const len = Math.min(s.maxLength, Math.max(0.075, speed * s.lengthFactor));
    const width = s.baseWidth * widthScale;
    s.mesh.scale.set(width, len, width);
  }

  public dispose(): void {
    this.explosions.releaseAll();
    this.sparks.releaseAll();
    this.vaporTrails.releaseAll();
    this.visorShards.releaseAll();
    this.visorRings.releaseAll();
    this.smokePuffs.releaseAll();
    this.muzzleCones.releaseAll();

    this.group.parent?.remove(this.group);

    this.fireballGeo.dispose();
    this.shockwaveGeo.dispose();
    this.scorchGeo.dispose();
    this.sparkGeo.dispose();
    this.vaporGeo.dispose();
    this.visorShardGeo.dispose();
    this.visorRingGeo.dispose();
    this.muzzleConeGeo.dispose();
    this.smokeCloudTex?.dispose();

    for (let i = 0; i < this.ownedMaterials.length; i++) {
      this.ownedMaterials[i].dispose();
    }
    this.ownedMaterials.length = 0;
  }
}
