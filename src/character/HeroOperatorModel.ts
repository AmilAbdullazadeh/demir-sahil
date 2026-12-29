import * as THREE from 'three';
import { CHARACTERS, type CharacterId } from '../config/characters';
import type { GrenadeVariantId } from '../config/grenades';
import type { HeadgearId } from '../config/headgear';
import { getSkinById, type WeaponSkinSpec } from '../config/ranks';
import type { WeaponId } from '../config/weapons';
import {
  applyOperatorCombatPose,
  loadCharacterInstance,
  type ClonedCharacterInstance,
} from './CharacterAssetCache';
import { WeaponAssetLoader, type LoadedWeaponAsset } from '../weapons/WeaponAssetLoader';
import {
  createBurulganModel,
  createCaxmaqModel,
  createLeylekModel,
  createQargiModel,
  createQarmaqModel,
  createQumbaraModel,
  type WeaponModelRig,
} from '../weapons/WeaponModels';
import { createWeaponTexturePack, type WeaponTexturePack } from '../weapons/WeaponTextures';
import {
  createHeroCharacterTexturePack,
  type HeroCharacterTexturePack,
} from './HeroCharacterTextures';

export type HeroPreviewAnimKind = 'fire' | 'reload' | 'inspect';

interface GlbWeaponMountSpec {
  readonly pos: readonly [number, number, number];
  readonly rot: readonly [number, number, number];
  readonly scale: number;
  readonly secondaryPos?: readonly [number, number, number];
  readonly secondaryRot?: readonly [number, number, number];
  readonly secondaryScale?: number;
}

// Weapon mount transforms in glbHeroRoot local space (YXZ Euler, +Z forward, meters).
const GLB_WEAPON_MOUNTS: Record<WeaponId | 'burulgan_dual', GlbWeaponMountSpec> = {
  qargi: { pos: [-0.11, 1.23, 0.35], rot: [0.06, Math.PI + 0.14, -0.04], scale: 0.92 },
  leylek: { pos: [-0.11, 1.25, 0.36], rot: [0.06, Math.PI + 0.14, -0.04], scale: 0.78 },
  awm: { pos: [-0.11, 1.25, 0.36], rot: [0.06, Math.PI + 0.14, -0.04], scale: 0.84 },
  burulgan: { pos: [-0.11, 1.23, 0.35], rot: [0.05, Math.PI + 0.12, -0.03], scale: 0.94 },
  burulgan_dual: {
    pos: [-0.23, 1.22, 0.39],
    rot: [0.04, Math.PI, -0.04],
    scale: 0.86,
    secondaryPos: [0.23, 1.22, 0.39],
    secondaryRot: [0.04, Math.PI, 0.04],
    secondaryScale: 0.86,
  },
  caxmaq: { pos: [-0.06, 1.29, 0.41], rot: [0.02, Math.PI, -0.02], scale: 1.0 },
  qarmaq: { pos: [-0.2, 1.16, 0.35], rot: [0.22, Math.PI + 0.18, -0.15], scale: 0.96 },
  qumbara: { pos: [-0.25, 1.32, 0.38], rot: [0.1, Math.PI + 0.08, -0.05], scale: 1.05 },
};

interface CrossSection {
  y: number;
  rx: number;
  rz: number;
  ox?: number;
  oz?: number;
  /** Optional front/back bulge multipliers for anatomical contouring */
  frontScale?: number;
  backScale?: number;
  /** Optional flattening factor on the anterior/posterior wall (0 = circle, >0 = sculpted) */
  squareness?: number;
  ao?: number;
}

interface ActiveWeaponMount {
  id: WeaponId;
  root: THREE.Group;
  magGroup: THREE.Group;
  boltGroup: THREE.Group;
  stockGroup?: THREE.Group;
  applySkin: (skin: WeaponSkinSpec) => void;
  setGrenadeVariant?: (variantId: GrenadeVariantId) => void;
  dispose: () => void;
  isGlb: boolean;
  magBaseY: number;
  boltBaseZ: number;
}

interface PosePreset {
  hipsRot: readonly [number, number, number];
  hipsPosYOffset: number;
  spineRot: readonly [number, number, number];
  headRot: readonly [number, number, number];
  rightShoulderRot: readonly [number, number, number];
  rightElbowRot: readonly [number, number, number];
  leftShoulderRot: readonly [number, number, number];
  leftElbowRot: readonly [number, number, number];
  rightHipRot: readonly [number, number, number];
  rightKneeRot: readonly [number, number, number];
  leftHipRot: readonly [number, number, number];
  leftKneeRot: readonly [number, number, number];
  /** Weapon orientation in character-root space (YXZ order: +Z forward, +Y up, +X left). */
  primaryWorldRot: readonly [number, number, number];
  /** Exact local weapon-space pistol grip / handle coordinate pinned to right palm. */
  primaryGrip: readonly [number, number, number];
  primaryOffset?: readonly [number, number, number];
  primaryScale: number;
  secondaryWorldRot?: readonly [number, number, number];
  secondaryGrip?: readonly [number, number, number];
  secondaryOffset?: readonly [number, number, number];
  secondaryScale?: number;
}

const FOLDED_STOCK_YAW = 2.92;
const DEFAULT_SKIN = getSkinById('duz_standart');

const POSE_PRESETS: Record<WeaponId | 'burulgan_dual', PosePreset> = {
  // Confident two-handed diagonal high-ready rifle hold across upper torso
  qargi: {
    hipsRot: [0, -0.18, 0.02],
    hipsPosYOffset: 0,
    spineRot: [0.02, 0.1, -0.02],
    headRot: [-0.02, 0.08, 0.01],
    rightShoulderRot: [-0.42, 0.22, -0.02],
    rightElbowRot: [-0.96, 0.08, 0.0],
    leftShoulderRot: [-0.9, 0.15, -0.15],
    leftElbowRot: [-0.35, 0.5, 0.0],
    rightHipRot: [-0.05, -0.06, -0.04],
    rightKneeRot: [0.06, 0, 0],
    leftHipRot: [0.05, 0.08, 0.04],
    leftKneeRot: [0.02, 0, 0],
    primaryWorldRot: [0.18, Math.PI + 0.92, -0.06],
    primaryGrip: [0.0, -0.07, 0.032],
    primaryOffset: [0, 0.02, 0],
    primaryScale: 0.88,
  },
  // Dramatic angled heavy sniper hold showcasing the flared scope, fluted barrel, and bipod
  leylek: {
    hipsRot: [0, -0.22, 0.02],
    hipsPosYOffset: 0,
    spineRot: [0.02, 0.12, -0.02],
    headRot: [-0.02, 0.1, 0.01],
    rightShoulderRot: [-0.36, 0.2, -0.06],
    rightElbowRot: [-1.04, 0.1, 0.0],
    leftShoulderRot: [-1.05, -0.6, 0.15],
    leftElbowRot: [-0.35, 0.5, 0.0],
    rightHipRot: [-0.06, -0.08, -0.05],
    rightKneeRot: [0.07, 0, 0],
    leftHipRot: [0.06, 0.08, 0.05],
    leftKneeRot: [0.03, 0, 0],
    primaryWorldRot: [0.22, Math.PI + 0.88, -0.08],
    primaryGrip: [0.014, -0.102, 0.106],
    primaryOffset: [0, 0.025, 0],
    primaryScale: 0.78,
  },
  awm: {
    hipsRot: [0, -0.22, 0.02],
    hipsPosYOffset: 0,
    spineRot: [0.02, 0.12, -0.02],
    headRot: [-0.02, 0.1, 0.01],
    rightShoulderRot: [-0.36, 0.2, -0.06],
    rightElbowRot: [-1.04, 0.1, 0.0],
    leftShoulderRot: [-1.05, -0.6, 0.15],
    leftElbowRot: [-0.35, 0.5, 0.0],
    rightHipRot: [-0.06, -0.08, -0.05],
    rightKneeRot: [0.07, 0, 0],
    leftHipRot: [0.06, 0.08, 0.05],
    leftKneeRot: [0.03, 0, 0],
    primaryWorldRot: [0.22, Math.PI + 0.88, -0.08],
    primaryGrip: [0.014, -0.102, 0.106],
    primaryOffset: [0, 0.025, 0],
    primaryScale: 0.84,
  },
  // Compact single SMG ready hold across upper torso
  burulgan: {
    hipsRot: [0, -0.16, 0.02],
    hipsPosYOffset: 0,
    spineRot: [0.02, 0.08, -0.01],
    headRot: [-0.02, 0.06, 0.01],
    rightShoulderRot: [-0.46, 0.24, 0.0],
    rightElbowRot: [-1.06, 0.06, 0.0],
    leftShoulderRot: [-0.9, -0.9, 0.15],
    leftElbowRot: [-0.35, 0.5, 0.0],
    rightHipRot: [-0.04, -0.05, -0.03],
    rightKneeRot: [0.05, 0, 0],
    leftHipRot: [0.04, 0.06, 0.03],
    leftKneeRot: [0.02, 0, 0],
    primaryWorldRot: [0.16, Math.PI + 0.86, -0.04],
    primaryGrip: [0.014, -0.082, 0.095],
    primaryScale: 0.92,
  },
  // Iconic akimbo dual-SMG pose (right SMG raised beside shoulder, left angled forward/outward)
  burulgan_dual: {
    hipsRot: [0, -0.1, 0.02],
    hipsPosYOffset: 0,
    spineRot: [0.02, 0.06, -0.01],
    headRot: [-0.02, 0.04, 0.01],
    rightShoulderRot: [-0.74, -0.12, -0.24],
    rightElbowRot: [-1.42, 0.08, 0.12],
    leftShoulderRot: [-0.26, 0.28, 0.34],
    leftElbowRot: [-0.62, -0.08, -0.08],
    rightHipRot: [-0.05, -0.08, -0.05],
    rightKneeRot: [0.06, 0, 0],
    leftHipRot: [0.05, 0.08, 0.05],
    leftKneeRot: [0.02, 0, 0],
    primaryWorldRot: [0.24, Math.PI - 0.18, -0.05],
    primaryGrip: [0.014, -0.082, 0.095],
    primaryOffset: [-0.04, 0, 0],
    primaryScale: 0.88,
    secondaryWorldRot: [0.08, Math.PI + 0.22, 0.05],
    secondaryGrip: [0.014, -0.082, 0.095],
    secondaryOffset: [0.05, 0, 0.04],
    secondaryScale: 0.88,
  },
  // Poised low-ready side pistol pose matching reference silhouette (left hand tucked at belt)
  caxmaq: {
    hipsRot: [0, -0.14, 0.03],
    hipsPosYOffset: 0,
    spineRot: [0.01, 0.1, -0.03],
    headRot: [-0.02, 0.08, 0.02],
    rightShoulderRot: [0.08, -0.14, -0.26],
    rightElbowRot: [-0.36, 0.04, 0.04],
    leftShoulderRot: [0.15, 0.0, 0.0],
    leftElbowRot: [-0.95, 0.25, 0.0],
    rightHipRot: [-0.04, -0.06, -0.05],
    rightKneeRot: [0.04, 0, 0],
    leftHipRot: [0.03, 0.1, 0.05],
    leftKneeRot: [0.02, 0, 0],
    primaryWorldRot: [-0.36, Math.PI - 0.22, -0.04],
    primaryGrip: [0.012, -0.102, 0.04],
    primaryScale: 0.98,
  },
  // Confident curved Kukri combat guard hold
  qarmaq: {
    hipsRot: [0, -0.2, 0.02],
    hipsPosYOffset: 0,
    spineRot: [0.03, 0.14, -0.02],
    headRot: [-0.01, 0.09, 0.01],
    rightShoulderRot: [-0.34, -0.16, -0.26],
    rightElbowRot: [-0.88, 0.12, 0.1],
    leftShoulderRot: [-0.34, 0.18, 0.26],
    leftElbowRot: [-1.02, -0.24, -0.12],
    rightHipRot: [-0.05, -0.08, -0.04],
    rightKneeRot: [0.05, 0, 0],
    leftHipRot: [0.05, 0.08, 0.04],
    leftKneeRot: [0.02, 0, 0],
    primaryWorldRot: [0.32, Math.PI + 0.36, -0.18],
    primaryGrip: [0.014, -0.048, 0.072],
    primaryScale: 0.95,
  },
  // Poised tactical raised grenade hold
  qumbara: {
    hipsRot: [0, -0.12, 0.02],
    hipsPosYOffset: 0,
    spineRot: [0.01, 0.08, -0.02],
    headRot: [-0.01, 0.06, 0.01],
    rightShoulderRot: [-0.66, -0.14, -0.24],
    rightElbowRot: [-1.18, 0.14, 0.1],
    leftShoulderRot: [-0.14, 0.2, 0.3],
    leftElbowRot: [-1.12, -0.44, -0.14],
    rightHipRot: [-0.04, -0.06, -0.04],
    rightKneeRot: [0.04, 0, 0],
    leftHipRot: [0.04, 0.08, 0.04],
    leftKneeRot: [0.02, 0, 0],
    primaryWorldRot: [0.16, Math.PI + 0.18, -0.08],
    primaryGrip: [0.022, -0.036, 0.016],
    primaryScale: 1.0,
  },
};

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function setVertexAO(geo: THREE.BufferGeometry, aoFn: (x: number, y: number, z: number) => number): void {
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const ao = Math.max(0.55, Math.min(1.0, aoFn(pos.getX(i), pos.getY(i), pos.getZ(i))));
    colors[i * 3] = ao;
    colors[i * 3 + 1] = ao;
    colors[i * 3 + 2] = ao;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/**
 * Builds a smooth lofted elliptical anatomical geometry across arbitrary cross-sections
 * with per-ring baked crevice AO and optional anterior/posterior sculpting.
 */
function buildLoftGeometry(
  sections: readonly CrossSection[],
  radialSegments = 20,
  capBottom = false,
  capTop = false,
): THREE.BufferGeometry {
  const rings = sections.length;
  const cols = radialSegments + 1;
  const vertCount = rings * cols + (capBottom ? 1 : 0) + (capTop ? 1 : 0);

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  const yMin = sections[0].y;
  const yMax = sections[rings - 1].y;
  const ySpan = Math.max(1e-4, Math.abs(yMax - yMin));

  for (let r = 0; r < rings; r++) {
    const s = sections[r];
    const ox = s.ox ?? 0;
    const oz = s.oz ?? 0;
    const frontScale = s.frontScale ?? 1;
    const backScale = s.backScale ?? 1;
    const sq = s.squareness ?? 0;
    const ao = s.ao ?? 1;
    const v = Math.abs(s.y - yMin) / ySpan;

    for (let c = 0; c <= radialSegments; c++) {
      const u = c / radialSegments;
      const phi = (u - 0.5) * Math.PI * 2; // u = 0.5 -> +Z front
      let sx = Math.sin(phi);
      let cz = Math.cos(phi);

      if (sq > 0) {
        const exp = 1 - sq * 0.35;
        sx = Math.sign(sx) * Math.pow(Math.abs(sx), exp);
        cz = Math.sign(cz) * Math.pow(Math.abs(cz), exp);
      }

      const zMod = cz >= 0 ? frontScale : backScale;
      const px = ox + sx * s.rx;
      const pz = oz + cz * s.rz * zMod;

      const idx = r * cols + c;
      positions[idx * 3] = px;
      positions[idx * 3 + 1] = s.y;
      positions[idx * 3 + 2] = pz;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
      colors[idx * 3] = ao;
      colors[idx * 3 + 1] = ao;
      colors[idx * 3 + 2] = ao;
    }
  }

  // Winding order: ascending y goes up when yMax > yMin, down when yMax < yMin
  const ascendingY = yMax >= yMin;
  for (let r = 0; r < rings - 1; r++) {
    for (let c = 0; c < radialSegments; c++) {
      const a = r * cols + c;
      const b = r * cols + c + 1;
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + c + 1;
      if (ascendingY) {
        // (b - a) = +X, (d - a) = +Y -> (+X) x (+Y) = +Z outward
        indices.push(a, b, d, b, e, d);
      } else {
        indices.push(a, d, b, b, d, e);
      }
    }
  }

  let nextVert = rings * cols;
  if (capBottom) {
    const s = sections[0];
    const centerIdx = nextVert++;
    positions[centerIdx * 3] = s.ox ?? 0;
    positions[centerIdx * 3 + 1] = s.y;
    positions[centerIdx * 3 + 2] = s.oz ?? 0;
    uvs[centerIdx * 2] = 0.5;
    uvs[centerIdx * 2 + 1] = 0;
    const ao = s.ao ?? 0.85;
    colors[centerIdx * 3] = ao;
    colors[centerIdx * 3 + 1] = ao;
    colors[centerIdx * 3 + 2] = ao;
    for (let c = 0; c < radialSegments; c++) {
      if (ascendingY) {
        indices.push(centerIdx, c + 1, c);
      } else {
        indices.push(centerIdx, c, c + 1);
      }
    }
  }

  if (capTop) {
    const s = sections[rings - 1];
    const centerIdx = nextVert++;
    positions[centerIdx * 3] = s.ox ?? 0;
    positions[centerIdx * 3 + 1] = s.y;
    positions[centerIdx * 3 + 2] = s.oz ?? 0;
    uvs[centerIdx * 2] = 0.5;
    uvs[centerIdx * 2 + 1] = 1;
    const ao = s.ao ?? 0.9;
    colors[centerIdx * 3] = ao;
    colors[centerIdx * 3 + 1] = ao;
    colors[centerIdx * 3 + 2] = ao;
    const base = (rings - 1) * cols;
    for (let c = 0; c < radialSegments; c++) {
      if (ascendingY) {
        indices.push(centerIdx, base + c, base + c + 1);
      } else {
        indices.push(centerIdx, base + c + 1, base + c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Normalizes and merges non-indexed BufferGeometries with matching position/normal/uv/color
 * attributes so trim details, buckles, laces, and accessories render in minimal draw calls.
 */
function mergeGeometriesSafe(inputs: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  const nonIndexed = inputs.map((src) => {
    const g = src.index ? src.toNonIndexed() : src.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    totalVerts += g.attributes.position.count;
    return g;
  });

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (const g of nonIndexed) {
    const pos = g.attributes.position;
    const norm = g.attributes.normal;
    const uv = g.attributes.uv;
    const col = g.attributes.color;
    const count = pos.count;

    positions.set(pos.array as Float32Array, offset * 3);
    normals.set(norm.array as Float32Array, offset * 3);
    if (uv) {
      uvs.set(uv.array as Float32Array, offset * 2);
    }
    if (col) {
      colors.set(col.array as Float32Array, offset * 3);
    } else {
      for (let i = 0; i < count * 3; i++) {
        colors[offset * 3 + i] = 1.0;
      }
    }
    offset += count;
    g.dispose();
  }

  for (const src of inputs) {
    src.dispose();
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  out.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

/**
 * Builds the sculpted female operator head geometry.
 *
 * UV CONTRACT (matches createFaceMap in HeroCharacterTextures.ts):
 *   phi = (u - 0.5) * 2 * PI   -> u = 0.5 is dead-center +Z!
 *   theta = (1 - v) * PI       -> v = 1 (theta = 0) is crown top (+Y), v = 0 is chin (-Y).
 *   Triangle winding (a, b, d), (b, c, d) with a=(t,p), b=(t+1,p), c=(t+1,p+1), d=(t,p+1)
 *   gives (-Y) x (+X) = +Z outward normals.
 */
function buildSculptedHeadGeometry(latSegs = 26, lonSegs = 38): THREE.BufferGeometry {
  const cols = lonSegs + 1;
  const rows = latSegs + 1;
  const positions = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const colors = new Float32Array(rows * cols * 3);
  const indices: number[] = [];

  for (let i = 0; i <= latSegs; i++) {
    const vNorm = i / latSegs; // 0 = crown, 1 = chin bottom
    const theta = vNorm * Math.PI;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);

    for (let j = 0; j <= lonSegs; j++) {
      const u = j / lonSegs;
      const phi = (u - 0.5) * Math.PI * 2; // 0 at +Z front
      const sinP = Math.sin(phi);
      const cosP = Math.cos(phi);

      // Refined oval feminine cranium & slender tapered jaw
      let rx = 0.082;
      let ry = 0.114;
      let rz = 0.098;

      const isFront = Math.max(0, cosP);
      const jawFactor = clamp01((vNorm - 0.45) / 0.55);
      // Taper lower jaw width gracefully toward delicate pointed chin
      rx *= 1.0 - jawFactor * jawFactor * 0.34;
      // Subtle forward chin projection
      rz *= 1.0 + Math.exp(-Math.pow((vNorm - 0.78) / 0.11, 2)) * isFront * 0.09;
      // Subtle cheek fullness just below eyes
      const cheekMask =
        Math.exp(-Math.pow((vNorm - 0.54) / 0.1, 2)) *
        Math.exp(-Math.pow((Math.abs(phi) - 0.52) / 0.35, 2));
      rx += cheekMask * 0.008;
      rz += cheekMask * 0.006;

      // Gentle cranial rounding at back occiput
      const backMask = Math.max(0, -cosP) * Math.exp(-Math.pow((vNorm - 0.38) / 0.28, 2));
      rz += backMask * 0.011;

      // Soft brow ridge & subtle orbital recess so eyes sit naturally
      const browMask =
        Math.exp(-Math.pow((vNorm - 0.41) / 0.06, 2)) *
        Math.exp(-Math.pow(phi / 0.65, 2));
      const orbitMask =
        Math.exp(-Math.pow((vNorm - 0.46) / 0.045, 2)) *
        Math.exp(-Math.pow((Math.abs(phi) - 0.38) / 0.17, 2));
      // Sculpted delicate nose bridge & tip
      const noseBridge =
        Math.exp(-Math.pow((vNorm - 0.53) / 0.085, 2)) *
        Math.exp(-Math.pow(phi / 0.14, 2));
      const noseTip =
        Math.exp(-Math.pow((vNorm - 0.585) / 0.036, 2)) *
        Math.exp(-Math.pow(phi / 0.11, 2));
      // Soft natural lips projection
      const upperLip =
        Math.exp(-Math.pow((vNorm - 0.635) / 0.022, 2)) *
        Math.exp(-Math.pow(phi / 0.22, 2));
      const lowerLip =
        Math.exp(-Math.pow((vNorm - 0.665) / 0.024, 2)) *
        Math.exp(-Math.pow(phi / 0.19, 2));

      let x = rx * sinP * sinT;
      let y = ry * cosT;
      let z = rz * cosP * sinT;

      z += browMask * 0.004 - orbitMask * 0.0055;
      z += noseBridge * 0.01 + noseTip * 0.009;
      z += upperLip * 0.0055 + lowerLip * 0.0062;
      // Gently flatten underside of chin
      if (vNorm > 0.84) {
        y += (vNorm - 0.84) * 0.032 * (1 - isFront * 0.4);
      }

      // Soft crevice AO under chin, inside eye sockets, and under nose
      const ao = clamp01(
        1.0 -
          orbitMask * 0.12 -
          Math.max(0, vNorm - 0.78) * 0.62 -
          Math.max(0, -cosP) * 0.08,
      );

      const idx = i * cols + j;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = 1 - vNorm;
      colors[idx * 3] = ao;
      colors[idx * 3 + 1] = ao;
      colors[idx * 3 + 2] = ao;
    }
  }

  for (let i = 0; i < latSegs; i++) {
    for (let j = 0; j < lonSegs; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      // (-Y) x (+X) = +Z outward normals
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sleek rounded tactical curved shell for hair locks, visor, and helmet trim.
 */
function buildCurvedShell(
  phiStart: number,
  phiLength: number,
  thetaStart: number,
  thetaLength: number,
  rx: number,
  ry: number,
  rz: number,
  deform?: (x: number, y: number, z: number, u: number, v: number) => [number, number, number],
  lonSegs = 18,
  latSegs = 10,
): THREE.BufferGeometry {
  const cols = lonSegs + 1;
  const rows = latSegs + 1;
  const positions = new Float32Array(rows * cols * 3);
  const uvs = new Float32Array(rows * cols * 2);
  const colors = new Float32Array(rows * cols * 3);
  const indices: number[] = [];

  for (let i = 0; i <= latSegs; i++) {
    const v = i / latSegs;
    const theta = thetaStart + v * thetaLength;
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    for (let j = 0; j <= lonSegs; j++) {
      const u = j / lonSegs;
      const phi = phiStart + u * phiLength;
      let x = rx * Math.sin(phi) * sinT;
      let y = ry * cosT;
      let z = rz * Math.cos(phi) * sinT;
      if (deform) {
        [x, y, z] = deform(x, y, z, u, v);
      }
      const ao = 0.8 + 0.2 * Math.sin((1 - v) * Math.PI * 0.65);
      const idx = i * cols + j;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = 1 - v;
      colors[idx * 3] = ao;
      colors[idx * 3 + 1] = ao;
      colors[idx * 3 + 2] = ao;
    }
  }

  for (let i = 0; i < latSegs; i++) {
    for (let j = 0; j < lonSegs; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sleek 5-pointed star ExtrudeGeometry for the crimson commander beret gold crest.
 */
function buildGoldStarGeometry(outerR: number, innerR: number, depth: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.45,
    bevelSize: outerR * 0.08,
    bevelSegments: 2,
  });
  geo.center();
  setVertexAO(geo, (_x, y, z) => 0.88 + 0.12 * clamp01(z / depth + 0.5) * (0.9 + 0.1 * (y / outerR)));
  return geo;
}

function buildRoundedBox(
  w: number,
  h: number,
  d: number,
  radius: number,
): THREE.BufferGeometry {
  const hw = w * 0.5 - radius;
  const hh = h * 0.5 - radius;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh - radius);
  shape.lineTo(hw, -hh - radius);
  shape.quadraticCurveTo(hw + radius, -hh - radius, hw + radius, -hh);
  shape.lineTo(hw + radius, hh);
  shape.quadraticCurveTo(hw + radius, hh + radius, hw, hh + radius);
  shape.lineTo(-hw, hh + radius);
  shape.quadraticCurveTo(-hw - radius, hh + radius, -hw - radius, hh);
  shape.lineTo(-hw - radius, -hh);
  shape.quadraticCurveTo(-hw - radius, -hh - radius, -hw, -hh - radius);

  const depth = Math.max(0.002, d - radius * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: radius,
    bevelSize: radius,
    bevelSegments: 1,
    curveSegments: 3,
  });
  geo.center();
  setVertexAO(geo, (_x, y) => 0.8 + 0.2 * clamp01(y / Math.max(0.01, h) + 0.5));
  return geo;
}

/**
 * Builds the contoured heeled knee-high combat boot foot (arched instep, sleek toe box,
 * heel counter, and ~4.6 cm chunky block heel + lugged sole resting strictly at local y = 0.000).
 */
function buildBootFootGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // Contoured ankle-to-toe boot upper loft sculpted over the ~4.6 cm heel arch
  const upperGeo = buildLoftGeometry(
    [
      { y: 0.036, rx: 0.043, rz: 0.118, oz: 0.056, frontScale: 1.12, backScale: 0.86, squareness: 0.34, ao: 0.72 },
      { y: 0.062, rx: 0.045, rz: 0.11, oz: 0.048, frontScale: 1.08, backScale: 0.88, squareness: 0.2, ao: 0.88 },
      { y: 0.094, rx: 0.04, rz: 0.072, oz: 0.02, frontScale: 1.05, backScale: 0.92, ao: 0.96 },
      { y: 0.132, rx: 0.039, rz: 0.05, oz: -0.004, ao: 0.98 },
    ],
    24,
    true,
    false,
  );
  const upPos = upperGeo.attributes.position;
  for (let i = 0; i < upPos.count; i++) {
    const z = upPos.getZ(i);
    const y = upPos.getY(i);
    if (z > 0.088 && y > 0.038) {
      const t = clamp01((z - 0.088) / 0.095);
      upPos.setY(i, y - t * 0.028);
    }
  }
  upperGeo.computeVertexNormals();
  parts.push(upperGeo);

  // Flat lugged forefoot sole resting strictly at y = 0.000
  const soleFront = buildRoundedBox(0.086, 0.022, 0.125, 0.006);
  soleFront.translate(0, 0.011, 0.114);
  parts.push(soleFront);

  // Sculpted chunky ~4.6 cm tactical block heel matching reference side silhouette
  const heel = buildRoundedBox(0.068, 0.046, 0.062, 0.006);
  heel.translate(0, 0.023, -0.012);
  parts.push(heel);

  // Angled arched midsole bridge linking raised heel down cleanly to forefoot sole
  const arch = buildRoundedBox(0.062, 0.02, 0.072, 0.005);
  arch.rotateX(0.32);
  arch.translate(0, 0.028, 0.04);
  parts.push(arch);

  const merged = mergeGeometriesSafe(parts);
  merged.computeBoundingBox();
  if (merged.boundingBox && Math.abs(merged.boundingBox.min.y) > 1e-6) {
    merged.translate(0, -merged.boundingBox.min.y, 0);
  }
  return merged;
}

/**
 * Sculpted anatomical female tactical hero operator (`AYLA`, height ≈ 1.72 m, facing +Z,
 * feet strictly grounded at `minY = 0.000`) with swappable ballistic visor helmet and
 * crimson wool-felt commander beret plus live high-detail GLB weapon holding.
 */
export class HeroOperatorModel {
  public readonly root = new THREE.Group();

  private readonly texPack: HeroCharacterTexturePack;
  private readonly fallbackWeaponTex: WeaponTexturePack;
  private readonly assetLoader = new WeaponAssetLoader();

  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private readonly ownedMats: THREE.Material[] = [];

  // Articulated rig pivots
  private readonly hipsPivot = new THREE.Group();
  private readonly spinePivot = new THREE.Group();
  private readonly headPivot = new THREE.Group();
  private readonly leftShoulderPivot = new THREE.Group();
  private readonly leftElbowPivot = new THREE.Group();
  private readonly rightShoulderPivot = new THREE.Group();
  private readonly rightElbowPivot = new THREE.Group();
  private readonly leftHipPivot = new THREE.Group();
  private readonly leftKneePivot = new THREE.Group();
  private readonly rightHipPivot = new THREE.Group();
  private readonly rightKneePivot = new THREE.Group();

  private readonly rightHandSocket = new THREE.Group();
  private readonly leftHandSocket = new THREE.Group();
  private readonly rightWeaponAnchor = new THREE.Group();
  private readonly leftWeaponAnchor = new THREE.Group();

  // Reusable math temporaries for zero-alloc per-frame anchor alignment
  private readonly tmpRootQuat = new THREE.Quaternion();
  private readonly tmpParentQuat = new THREE.Quaternion();
  private readonly tmpTargetQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

  // Swappable hair / headgear groups
  private readonly hairCrownGroup = new THREE.Group();
  private readonly hairFringeGroup = new THREE.Group();
  private readonly hairSideLGroup = new THREE.Group();
  private readonly hairSideRGroup = new THREE.Group();
  private readonly commsBudGroup = new THREE.Group();
  private readonly helmetGroup = new THREE.Group();
  private readonly beretGroup = new THREE.Group();
  private readonly aoDiscMesh: THREE.Mesh;

  // GLB operator rig (loaded asynchronously; falls back seamlessly to procedural rig)
  private readonly glbHeroRoot = new THREE.Group();
  private readonly glbCharacterAnchor = new THREE.Group();
  private readonly glbWeaponMount = new THREE.Group();
  private readonly glbSecondaryWeaponMount = new THREE.Group();
  private readonly glbHeadgearAnchor = new THREE.Group();
  private readonly glbBeretCrest = new THREE.Group();
  private readonly packPatchMat: THREE.MeshStandardMaterial;
  private readonly brassMat: THREE.MeshStandardMaterial;
  private glbBeretMesh: THREE.Object3D | null = null;
  private glbPackPatchMesh: THREE.Mesh | null = null;
  private glbCharacterInstance: ClonedCharacterInstance | null = null;
  private glbHeroLoaded = false;
  private glbBakedRifle: THREE.Object3D | null = null;
  private readonly glbOwnedGeos: THREE.BufferGeometry[] = [];
  private readonly glbOwnedMats: THREE.Material[] = [];
  private readonly glbOwnedTexs: THREE.Texture[] = [];

  private characterId: CharacterId = 'ayla';
  private charLoadToken = 0;
  private locomotionPhase = 0;
  private locomotionSpeed = 0;
  private crouchBlend = 0;

  private headgearId: HeadgearId = 'none';
  private grenadeVariant: GrenadeVariantId = 'f1';
  private weaponId: WeaponId = 'qargi';
  private burulganDual = false;
  private skin: WeaponSkinSpec = DEFAULT_SKIN;
  private loadToken = 0;
  private disposed = false;

  private primaryWeapon: ActiveWeaponMount | null = null;
  private secondaryWeapon: ActiveWeaponMount | null = null;

  // Live animation state
  private animTime = 0;
  private baseHipsY = 0.91;
  private currentPose: PosePreset = POSE_PRESETS.qargi;
  private previewAnimKind: HeroPreviewAnimKind | null = null;
  private previewAnimTime = 0;
  private previewAnimDuration = 0;

  // Base hair transforms for clean headgear tucking
  private readonly fringeBasePos = new THREE.Vector3();
  private readonly sideLBaseScale = new THREE.Vector3(1, 1, 1);
  private readonly sideRBaseScale = new THREE.Vector3(1, 1, 1);

  constructor() {
    this.root.name = 'hero-operator-ayla';

    this.glbHeroRoot.name = 'hero-operator-glb-root';
    this.glbHeroRoot.visible = false;
    this.glbCharacterAnchor.name = 'hero-operator-glb-character';
    this.glbWeaponMount.name = 'hero-operator-glb-weapon';
    this.glbSecondaryWeaponMount.name = 'hero-operator-glb-weapon-secondary';
    this.glbHeadgearAnchor.name = 'hero-operator-glb-headgear';
    this.glbHeadgearAnchor.position.set(0, 1.592, 0.048);
    this.glbHeadgearAnchor.scale.set(1.04, 1.02, 1.04);
    this.glbBeretCrest.name = 'hero-operator-glb-beret-crest';
    this.glbBeretCrest.position.set(-0.042, 1.654, 0.149);
    this.glbBeretCrest.rotation.set(-0.18, -0.35, 0);
    this.glbHeroRoot.add(
      this.glbCharacterAnchor,
      this.glbWeaponMount,
      this.glbSecondaryWeaponMount,
      this.glbHeadgearAnchor,
      this.glbBeretCrest,
    );
    this.root.add(this.glbHeroRoot);

    this.texPack = createHeroCharacterTexturePack();
    this.fallbackWeaponTex = createWeaponTexturePack();

    // Shared calibrated PBR materials (low draw calls, crisp material separation)
    const faceMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: this.texPack.faceMap ? 0xffffff : 0xd19574,
        map: this.texPack.faceMap,
        normalMap: this.texPack.skinNormal,
        normalScale: new THREE.Vector2(0.14, 0.14),
        roughnessMap: this.texPack.skinRoughness,
        roughness: 0.62,
        metalness: 0.0,
        sheen: 0.14,
        sheenRoughness: 0.72,
        sheenColor: new THREE.Color(0xe6b296),
        clearcoat: 0.02,
        clearcoatRoughness: 0.58,
        vertexColors: true,
        envMapIntensity: 0.68,
      }),
    );

    const bodySkinMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: this.texPack.bodySkinMap ? 0xffffff : 0xdfb49a,
        map: this.texPack.bodySkinMap,
        normalMap: this.texPack.skinNormal,
        normalScale: new THREE.Vector2(0.12, 0.12),
        roughnessMap: this.texPack.skinRoughness,
        roughness: 0.6,
        metalness: 0.0,
        sheen: 0.12,
        sheenRoughness: 0.7,
        sheenColor: new THREE.Color(0xe4b092),
        clearcoat: 0.02,
        clearcoatRoughness: 0.6,
        vertexColors: true,
        envMapIntensity: 0.65,
      }),
    );

    const midriffMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: this.texPack.midriffMap ? 0xffffff : 0xdfb49a,
        map: this.texPack.midriffMap ?? this.texPack.bodySkinMap,
        normalMap: this.texPack.skinNormal,
        normalScale: new THREE.Vector2(0.12, 0.12),
        roughnessMap: this.texPack.skinRoughness,
        roughness: 0.6,
        metalness: 0.0,
        sheen: 0.12,
        sheenRoughness: 0.7,
        sheenColor: new THREE.Color(0xe4b092),
        clearcoat: 0.02,
        clearcoatRoughness: 0.6,
        vertexColors: true,
        envMapIntensity: 0.65,
      }),
    );

    const knitCuffMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: this.texPack.knitCuffMap ? 0xffffff : 0x766754,
        map: this.texPack.knitCuffMap,
        normalMap: this.texPack.knitCuffNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughness: 0.92,
        metalness: 0.0,
        sheen: 0.25,
        sheenRoughness: 0.78,
        sheenColor: new THREE.Color(0xa6947c),
        vertexColors: true,
        envMapIntensity: 0.55,
      }),
    );

    const camoMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: this.texPack.camoMap ? 0xffffff : 0x4e5a38,
        map: this.texPack.camoMap,
        normalMap: this.texPack.clothNormal,
        normalScale: new THREE.Vector2(0.72, 0.72),
        roughnessMap: this.texPack.clothRoughness,
        roughness: 0.88,
        metalness: 0.03,
        sheen: 0.14,
        sheenRoughness: 0.82,
        sheenColor: new THREE.Color(0x9da07c),
        vertexColors: true,
        side: THREE.DoubleSide,
        envMapIntensity: 0.65,
      }),
    );

    const furCollarMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: this.texPack.furCollarMap ? 0xffffff : 0x87714d,
        map: this.texPack.furCollarMap,
        normalMap: this.texPack.furCollarNormal,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughness: 0.94,
        metalness: 0.0,
        sheen: 0.34,
        sheenRoughness: 0.76,
        sheenColor: new THREE.Color(0xbfa97e),
        vertexColors: true,
        side: THREE.DoubleSide,
        envMapIntensity: 0.55,
      }),
    );

    const quiltedTopMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: this.texPack.quiltedTopMap ? 0xffffff : 0x8f2e22,
        map: this.texPack.quiltedTopMap,
        normalMap: this.texPack.quiltedTopNormal,
        normalScale: new THREE.Vector2(1.05, 1.05),
        roughness: 0.68,
        metalness: 0.04,
        sheen: 0.22,
        sheenRoughness: 0.62,
        sheenColor: new THREE.Color(0xc86454),
        vertexColors: true,
        envMapIntensity: 0.75,
      }),
    );

    const denimMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: this.texPack.denimMap ? 0xffffff : 0x3b5778,
        map: this.texPack.denimMap,
        normalMap: this.texPack.denimNormal,
        normalScale: new THREE.Vector2(0.65, 0.65),
        roughness: 0.88,
        metalness: 0.02,
        sheen: 0.16,
        sheenRoughness: 0.82,
        sheenColor: new THREE.Color(0x88a8cc),
        vertexColors: true,
        envMapIntensity: 0.62,
      }),
    );

    const stockingMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: this.texPack.stockingMap ? 0xffffff : 0x3d2b24,
        map: this.texPack.stockingMap,
        normalMap: this.texPack.stockingNormal,
        normalScale: new THREE.Vector2(0.4, 0.4),
        roughness: 0.72,
        metalness: 0.02,
        sheen: 0.24,
        sheenRoughness: 0.52,
        sheenColor: new THREE.Color(0x7d5f52),
        vertexColors: true,
        envMapIntensity: 0.68,
      }),
    );

    const oliveGearMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: this.texPack.oliveGearMap ? 0xffffff : 0x3e3c2d,
        map: this.texPack.oliveGearMap,
        normalMap: this.texPack.oliveGearNormal,
        normalScale: new THREE.Vector2(0.48, 0.48),
        roughness: 0.74,
        metalness: 0.06,
        vertexColors: true,
        envMapIntensity: 0.62,
      }),
    );

    const packPatchMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: this.texPack.packPatchMap ? 0xffffff : 0x24231c,
        map: this.texPack.packPatchMap,
        roughness: 0.82,
        metalness: 0.08,
        envMapIntensity: 0.55,
      }),
    );
    this.packPatchMat = packPatchMat;

    const leatherMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: this.texPack.leatherMap ? 0xffffff : 0x1d1a1d,
        map: this.texPack.leatherMap,
        normalMap: this.texPack.leatherNormal,
        normalScale: new THREE.Vector2(0.24, 0.24),
        roughnessMap: this.texPack.leatherRoughness,
        roughness: 0.62,
        metalness: 0.04,
        vertexColors: true,
        envMapIntensity: 0.58,
      }),
    );

    const metalMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x7e848a,
        roughness: 0.34,
        metalness: 0.86,
        vertexColors: true,
        envMapIntensity: 1.35,
      }),
    );

    const brassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xd8aa48,
        roughness: 0.28,
        metalness: 0.9,
        vertexColors: true,
        envMapIntensity: 1.45,
      }),
    );
    this.brassMat = brassMat;

    const hairMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: this.texPack.hairMap ? 0xffffff : 0xbfa46b,
        map: this.texPack.hairMap,
        normalMap: this.texPack.hairNormal,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughnessMap: this.texPack.hairRoughness,
        roughness: 0.42,
        metalness: 0.06,
        sheen: 0.32,
        sheenRoughness: 0.42,
        sheenColor: new THREE.Color(0xe6cf98),
        vertexColors: true,
        side: THREE.DoubleSide,
        envMapIntensity: 0.95,
      }),
    );

    const helmetShellMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b4132,
        normalMap: this.texPack.leatherNormal,
        normalScale: new THREE.Vector2(0.22, 0.22),
        roughness: 0.58,
        metalness: 0.22,
        vertexColors: true,
        side: THREE.DoubleSide,
        envMapIntensity: 0.95,
      }),
    );

    const visorGlassMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x182a38,
        roughness: 0.06,
        metalness: 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.04,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
        envMapIntensity: 1.75,
      }),
    );

    const beretMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: this.texPack.beretMap ? 0xffffff : 0x6b0f17,
        map: this.texPack.beretMap,
        normalMap: this.texPack.beretNormal,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughnessMap: this.texPack.beretRoughness,
        roughness: 0.9,
        metalness: 0.02,
        sheen: 0.42,
        sheenRoughness: 0.72,
        sheenColor: new THREE.Color(0xa62632),
        vertexColors: true,
        side: THREE.DoubleSide,
        envMapIntensity: 0.6,
      }),
    );

    // Hierarchy setup
    this.hipsPivot.position.set(0, this.baseHipsY, 0);
    this.root.add(this.hipsPivot);

    this.spinePivot.position.set(0, 0.135, 0);
    this.hipsPivot.add(this.spinePivot);

    this.headPivot.position.set(0, 0.39, 0.005);
    this.spinePivot.add(this.headPivot);

    // Character RIGHT is -X, LEFT is +X when facing +Z
    this.rightShoulderPivot.position.set(-0.154, 0.318, -0.004);
    this.spinePivot.add(this.rightShoulderPivot);
    this.rightElbowPivot.position.set(0, -0.255, 0);
    this.rightShoulderPivot.add(this.rightElbowPivot);
    this.rightHandSocket.position.set(0, -0.245, 0.015);
    this.rightElbowPivot.add(this.rightHandSocket);
    this.rightHandSocket.add(this.rightWeaponAnchor);

    this.leftShoulderPivot.position.set(0.154, 0.318, -0.004);
    this.spinePivot.add(this.leftShoulderPivot);
    this.leftElbowPivot.position.set(0, -0.255, 0);
    this.leftShoulderPivot.add(this.leftElbowPivot);
    this.leftHandSocket.position.set(0, -0.245, 0.015);
    this.leftElbowPivot.add(this.leftHandSocket);
    this.leftHandSocket.add(this.leftWeaponAnchor);

    this.rightHipPivot.position.set(-0.092, -0.01, 0);
    this.hipsPivot.add(this.rightHipPivot);
    this.rightKneePivot.position.set(0, -0.415, 0);
    this.rightHipPivot.add(this.rightKneePivot);

    this.leftHipPivot.position.set(0.092, -0.01, 0);
    this.hipsPivot.add(this.leftHipPivot);
    this.leftKneePivot.position.set(0, -0.415, 0);
    this.leftHipPivot.add(this.leftKneePivot);

    // Build sculpted anatomy, outfit, boots, hair, and swappable headgear
    this.buildPelvisShortsAndBelt(denimMat, oliveGearMat, leatherMat, brassMat);
    this.buildTorsoJacketAndHarness(
      camoMat,
      midriffMat,
      quiltedTopMat,
      knitCuffMat,
      furCollarMat,
      oliveGearMat,
      leatherMat,
      packPatchMat,
      brassMat,
    );
    this.buildNeckHeadAndHair(bodySkinMat, faceMat, hairMat, leatherMat);
    this.buildHeadgear(helmetShellMat, leatherMat, metalMat, visorGlassMat, beretMat, brassMat);
    this.buildArm(this.rightShoulderPivot, this.rightElbowPivot, -1, camoMat, bodySkinMat, oliveGearMat, knitCuffMat, leatherMat, brassMat);
    this.buildArm(this.leftShoulderPivot, this.leftElbowPivot, 1, camoMat, bodySkinMat, oliveGearMat, knitCuffMat, leatherMat, brassMat);
    this.buildLeg(this.rightHipPivot, this.rightKneePivot, -1, denimMat, bodySkinMat, stockingMat, oliveGearMat, leatherMat, metalMat, brassMat);
    this.buildLeg(this.leftHipPivot, this.leftKneePivot, 1, denimMat, bodySkinMat, stockingMat, oliveGearMat, leatherMat, metalMat, brassMat);

    // Grounded soft radial Contact AO disc at y = 0.002
    const aoGeo = this.trackGeo(new THREE.PlaneGeometry(0.68, 0.56));
    aoGeo.rotateX(-Math.PI / 2);
    const aoMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: this.texPack.aoDiscMap,
        color: this.texPack.aoDiscMap ? 0xffffff : 0x090d12,
        transparent: true,
        opacity: this.texPack.aoDiscMap ? 0.85 : 0.35,
        depthWrite: false,
      }),
    );
    this.aoDiscMesh = new THREE.Mesh(aoGeo, aoMat);
    this.aoDiscMesh.name = 'hero-contact-ao';
    this.aoDiscMesh.position.set(0, 0.002, 0.03);
    this.aoDiscMesh.renderOrder = 1;
    this.root.add(this.aoDiscMesh);

    // Ground feet EXACTLY at minY = 0.000 in neutral upright stance
    this.applyPoseInstant(POSE_PRESETS.qargi);
    this.groundFeetExactly();

    // Equip initial default headgear & weapon
    this.setHeadgear('none');
    this.setWeapon('qargi', false, DEFAULT_SKIN);

    // Build shared original DƏMİR SAHİL backpack Velcro patch & gold beret crest once
    const patchGeo = new THREE.PlaneGeometry(0.056, 0.056);
    patchGeo.rotateY(Math.PI);
    this.glbOwnedGeos.push(patchGeo);
    const patchMesh = new THREE.Mesh(patchGeo, this.packPatchMat);
    patchMesh.name = 'glb-original-backpack-patch';
    patchMesh.castShadow = false;
    patchMesh.receiveShadow = true;
    patchMesh.visible = false;
    this.glbPackPatchMesh = patchMesh;
    this.glbHeroRoot.add(patchMesh);

    const crestParts: THREE.BufferGeometry[] = [];
    const shieldBack = new THREE.CylinderGeometry(0.022, 0.022, 0.005, 14);
    shieldBack.rotateX(Math.PI * 0.5);
    crestParts.push(shieldBack);
    const star = buildGoldStarGeometry(0.0165, 0.0072, 0.0055);
    star.translate(0, 0.001, 0.004);
    crestParts.push(star);
    for (const side of [-1, 1]) {
      const laurel = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.005, -0.019, 0.003),
        new THREE.Vector3(side * 0.02, -0.012, 0.004),
        new THREE.Vector3(side * 0.025, 0.004, 0.004),
        new THREE.Vector3(side * 0.018, 0.018, 0.003),
      ]);
      crestParts.push(new THREE.TubeGeometry(laurel, 8, 0.0026, 5, false));
    }
    const crestGeo = mergeGeometriesSafe(crestParts);
    this.glbOwnedGeos.push(crestGeo);
    const crestMesh = new THREE.Mesh(crestGeo, this.brassMat);
    crestMesh.name = 'glb-original-beret-crest';
    crestMesh.castShadow = false;
    crestMesh.receiveShadow = true;
    this.glbBeretCrest.add(crestMesh);

    // Upgrade to cached GLB operator asynchronously in browser environments
    if (typeof window !== 'undefined' && typeof fetch !== 'undefined') {
      this.loadCharacterGlb(this.characterId);
    }
  }

  public getCharacter(): CharacterId {
    return this.characterId;
  }

  public setCharacter(id: CharacterId): void {
    if (this.characterId === id && this.glbHeroLoaded) {
      return;
    }
    this.characterId = id;
    if (typeof window !== 'undefined' && typeof fetch !== 'undefined') {
      this.loadCharacterGlb(id);
    }
  }

  private locomotionAirborne = false;

  public setLocomotion(
    moveSpeed: number,
    crouching: boolean,
    dt: number,
    airborne = false,
  ): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.locomotionSpeed = moveSpeed;
    this.locomotionAirborne = airborne;
    const targetCrouch = crouching ? 1 : 0;
    this.crouchBlend = THREE.MathUtils.lerp(
      this.crouchBlend,
      targetCrouch,
      1 - Math.exp(-12 * safeDt),
    );
    if (moveSpeed > 0.25) {
      this.locomotionPhase += safeDt * (4.4 + moveSpeed * 1.45);
    }
  }

  private loadCharacterGlb(id: CharacterId): void {
    const token = ++this.charLoadToken;

    void loadCharacterInstance(id)
      .then((instance) => {
        if (!instance) return;
        if (this.disposed || token !== this.charLoadToken) {
          instance.dispose();
          return;
        }

        if (this.glbCharacterInstance) {
          this.glbCharacterAnchor.remove(this.glbCharacterInstance.root);
          this.glbCharacterInstance.dispose();
          this.glbCharacterInstance = null;
        }

        this.glbCharacterInstance = instance;
        this.glbBeretMesh = instance.nativeBeret;
        this.glbCharacterAnchor.add(instance.root);

        const spec = CHARACTERS[id];
        this.glbHeadgearAnchor.position.set(
          spec.headgearAnchorPos[0],
          spec.headgearAnchorPos[1],
          spec.headgearAnchorPos[2],
        );
        this.glbHeadgearAnchor.scale.set(
          spec.headgearAnchorScale[0],
          spec.headgearAnchorScale[1],
          spec.headgearAnchorScale[2],
        );

        if (this.glbPackPatchMesh) {
          if (spec.backpackPatchPos) {
            this.glbPackPatchMesh.position.set(
              spec.backpackPatchPos[0],
              spec.backpackPatchPos[1],
              spec.backpackPatchPos[2],
            );
            this.glbPackPatchMesh.visible = true;
          } else {
            this.glbPackPatchMesh.visible = false;
          }
        }

        this.glbHeroLoaded = true;
        this.hipsPivot.visible = false;
        this.glbHeroRoot.visible = true;

        if (this.primaryWeapon) {
          this.glbWeaponMount.add(this.primaryWeapon.root);
        }
        if (this.secondaryWeapon) {
          this.glbSecondaryWeaponMount.add(this.secondaryWeapon.root);
        }

        this.setHeadgear(this.headgearId);
        this.applyPoseInstant(this.getActivePose());
      })
      .catch(() => {
        // Keep current hero visible if character GLB cannot be loaded
      });
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.ownedGeos.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.ownedMats.push(mat);
    return mat;
  }

  private addMesh(
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    name: string,
    castShadow = true,
    receiveShadow = true,
  ): THREE.Mesh {
    this.trackGeo(geo);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    parent.add(mesh);
    return mesh;
  }

  private buildPelvisShortsAndBelt(
    denimMat: THREE.Material,
    oliveGearMat: THREE.Material,
    leatherMat: THREE.Material,
    brassMat: THREE.Material,
  ): void {
    // Medium-indigo distressed denim shorts sculpted over hips and pelvis
    const shortsGeo = buildLoftGeometry(
      [
        { y: -0.075, rx: 0.148, rz: 0.098, oz: -0.006, frontScale: 0.94, backScale: 1.09, ao: 0.78 },
        { y: -0.018, rx: 0.163, rz: 0.107, oz: -0.008, frontScale: 0.95, backScale: 1.16, ao: 0.89 },
        { y: 0.045, rx: 0.156, rz: 0.102, oz: -0.004, frontScale: 0.96, backScale: 1.06, ao: 0.96 },
        { y: 0.092, rx: 0.132, rz: 0.088, oz: 0.002, frontScale: 0.96, backScale: 1.0, ao: 0.9 },
      ],
      32,
      true,
      true,
    );
    this.addMesh(this.hipsPivot, shortsGeo, denimMat, 'shorts-pelvis');

    // Dark chocolate-brown leather waist belt strap
    const beltGeo = buildLoftGeometry(
      [
        { y: 0.046, rx: 0.16, rz: 0.107, oz: -0.003, ao: 0.84 },
        { y: 0.084, rx: 0.147, rz: 0.099, oz: 0.0, ao: 0.98 },
      ],
      32,
      false,
      false,
    );
    this.addMesh(this.hipsPivot, beltGeo, leatherMat, 'utility-belt-strap');

    // Wide central rear olive rectangular pouch + twin compact side-hip pouches
    const pouchParts: THREE.BufferGeometry[] = [];
    const rearMain = buildRoundedBox(0.152, 0.082, 0.056, 0.009);
    rearMain.translate(0, 0.056, -0.118);
    pouchParts.push(rearMain);
    const rearFlap = buildRoundedBox(0.156, 0.026, 0.06, 0.007);
    rearFlap.translate(0, 0.086, -0.12);
    pouchParts.push(rearFlap);

    const sideSpecs: [number, number, number, number, number, number, number][] = [
      [0.156, 0.056, -0.004, 0.046, 0.072, 0.066, 0.06],
      [-0.156, 0.056, -0.004, 0.046, 0.072, 0.066, -0.06],
      [0.126, 0.056, 0.072, 0.048, 0.064, 0.036, 0.56],
    ];
    for (const [x, y, z, w, h, d, ry] of sideSpecs) {
      const p = buildRoundedBox(w, h, d, 0.008);
      p.rotateY(ry);
      p.translate(x, y, z);
      pouchParts.push(p);
    }
    this.addMesh(this.hipsPivot, mergeGeometriesSafe(pouchParts), oliveGearMat, 'utility-belt-pouches');

    // Dark vertical snap straps across rear pouch + brass buckle & snap fasteners
    const strapParts: THREE.BufferGeometry[] = [];
    for (const sx of [-0.042, 0.042]) {
      const vStrap = buildRoundedBox(0.014, 0.078, 0.008, 0.002);
      vStrap.translate(sx, 0.056, -0.148);
      strapParts.push(vStrap);
    }
    this.addMesh(this.hipsPivot, mergeGeometriesSafe(strapParts), leatherMat, 'rear-pouch-straps', false, true);

    const buckleParts: THREE.BufferGeometry[] = [];
    const centerBuckle = buildRoundedBox(0.05, 0.04, 0.016, 0.004);
    centerBuckle.translate(0, 0.065, 0.106);
    buckleParts.push(centerBuckle);
    for (const sx of [-0.042, 0.042]) {
      const snap = new THREE.CylinderGeometry(0.0055, 0.0055, 0.01, 8);
      snap.rotateX(Math.PI * 0.5);
      snap.translate(sx, 0.078, -0.151);
      buckleParts.push(snap);
    }
    this.addMesh(this.hipsPivot, mergeGeometriesSafe(buckleParts), brassMat, 'belt-buckles', false, true);
  }

  private buildTorsoJacketAndHarness(
    camoMat: THREE.Material,
    midriffMat: THREE.Material,
    quiltedTopMat: THREE.Material,
    knitCuffMat: THREE.Material,
    furCollarMat: THREE.Material,
    oliveGearMat: THREE.Material,
    leatherMat: THREE.Material,
    packPatchMat: THREE.Material,
    brassMat: THREE.Material,
  ): void {
    // 1. Bare toned athletic midriff & upper chest base (seamless navel + linea alba map)
    const torsoSkinGeo = buildLoftGeometry(
      [
        { y: -0.058, rx: 0.125, rz: 0.085, oz: 0.004, frontScale: 1.0, backScale: 0.96, ao: 0.86 },
        { y: 0.015, rx: 0.109, rz: 0.075, oz: 0.006, frontScale: 1.04, backScale: 0.92, ao: 0.98 },
        { y: 0.095, rx: 0.118, rz: 0.082, oz: 0.004, frontScale: 1.06, backScale: 0.96, ao: 0.9 },
        { y: 0.175, rx: 0.136, rz: 0.098, oz: 0.008, frontScale: 1.24, backScale: 0.94, ao: 0.96 },
        { y: 0.255, rx: 0.146, rz: 0.095, oz: 0.004, frontScale: 1.12, backScale: 0.96, ao: 0.96 },
        { y: 0.335, rx: 0.118, rz: 0.076, oz: -0.002, ao: 0.92 },
        { y: 0.375, rx: 0.062, rz: 0.056, oz: 0.002, ao: 0.88 },
      ],
      28,
      true,
      false,
    );
    this.addMesh(this.spinePivot, torsoSkinGeo, midriffMat, 'torso-skin');

    // 2. Dark olive-brown vertically ribbed knit under-bust hem band (y = 0.094..0.132)
    const underBandGeo = buildLoftGeometry(
      [
        { y: 0.092, rx: 0.122, rz: 0.085, oz: 0.004, frontScale: 1.08, backScale: 0.96, ao: 0.82 },
        { y: 0.13, rx: 0.132, rz: 0.096, oz: 0.008, frontScale: 1.2, backScale: 0.96, ao: 0.95 },
      ],
      28,
      true,
      true,
    );
    this.addMesh(this.spinePivot, underBandGeo, knitCuffMat, 'crop-top-rib-hem');

    // 2b. Open-front deep-V brick-crimson diamond-quilted bust panels (two clean sculpted cups!)
    const cupPanels: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const startPhi = side > 0 ? 0.14 : -1.42;
      const cup = buildCurvedShell(
        startPhi,
        1.28,
        Math.PI * 0.28,
        Math.PI * 0.42,
        0.146,
        0.16,
        0.136,
        (x, y, z, u, v) => {
          // Flare cleanly inward at base (v≈1) while opening a crisp deep-V neckline at top (v≈0)
          const openV = side > 0 ? (1 - u) * (1 - v) * 0.024 : u * (1 - v) * 0.024;
          const nx = x + side * openV * 0.95;
          const nz = z * 0.94 + Math.exp(-Math.pow((v - 0.52) / 0.34, 2)) * 0.018;
          return [nx, y + 0.172, nz + 0.006];
        },
        14,
        10,
      );
      cupPanels.push(cup);
    }
    this.addMesh(this.spinePivot, mergeGeometriesSafe(cupPanels), quiltedTopMat, 'crimson-quilted-top');

    // 3. Open-front cropped woodland-camo bolero jacket (wraps back, shoulders, and outer bust flanks)
    const boleroGeo = buildCurvedShell(
      Math.PI * 0.29,
      Math.PI * 1.42,
      0.1,
      Math.PI * 0.82,
      0.152,
      0.146,
      0.112,
      (x, y, z, _u, v) => {
        const taper = v > 0.72 ? 1 - (v - 0.72) * 0.35 : 1;
        return [x * (1.06 - Math.abs(v - 0.45) * 0.28) * taper, y + 0.228, z * 0.95 - 0.008];
      },
      26,
      12,
    );
    this.addMesh(this.spinePivot, boleroGeo, camoMat, 'bolero-camo-jacket');

    // Horizontal upper-chest strap spanning across the open-V neckline + backpack shoulder straps
    const strapParts: THREE.BufferGeometry[] = [];
    const chestStrapCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.088, 0.258, 0.094),
      new THREE.Vector3(0, 0.258, 0.114),
      new THREE.Vector3(0.088, 0.258, 0.094),
    ]);
    strapParts.push(new THREE.TubeGeometry(chestStrapCurve, 12, 0.0095, 6, false));

    for (const side of [-1, 1]) {
      const sCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.084, 0.13, -0.092),
        new THREE.Vector3(side * 0.098, 0.255, -0.09),
        new THREE.Vector3(side * 0.102, 0.338, 0.0),
        new THREE.Vector3(side * 0.096, 0.268, 0.082),
        new THREE.Vector3(side * 0.082, 0.13, 0.09),
      ]);
      strapParts.push(new THREE.TubeGeometry(sCurve, 20, 0.011, 6, false));
    }
    this.addMesh(this.spinePivot, mergeGeometriesSafe(strapParts), leatherMat, 'chest-strap-harness');

    // Front chest strap brass clasp
    const clasp = buildRoundedBox(0.028, 0.022, 0.012, 0.003);
    clasp.translate(0, 0.258, 0.12);
    this.addMesh(this.spinePivot, clasp, brassMat, 'chest-strap-buckle', false, true);

    // 4. Plush sandy-khaki fur collar wrapping neck & upper shoulders seamlessly
    const furRing = buildLoftGeometry(
      [
        { y: 0.305, rx: 0.114, rz: 0.09, oz: -0.004, frontScale: 1.04, backScale: 1.08, ao: 0.84 },
        { y: 0.338, rx: 0.12, rz: 0.096, oz: -0.006, frontScale: 1.06, backScale: 1.12, ao: 0.98 },
        { y: 0.368, rx: 0.098, rz: 0.082, oz: -0.004, ao: 1.0 },
        { y: 0.386, rx: 0.068, rz: 0.064, oz: -0.002, ao: 0.9 },
      ],
      26,
      true,
      true,
    );
    this.addMesh(this.spinePivot, furRing, furCollarMat, 'jacket-fur-collar');

    // 5. Compact upper-back olive tactical backpack with 2 lower flap pockets, snaps, handle & patch
    const packParts: THREE.BufferGeometry[] = [];
    const mainPack = buildRoundedBox(0.205, 0.23, 0.096, 0.016);
    mainPack.translate(0, 0.208, -0.135);
    packParts.push(mainPack);

    const topFlap = buildRoundedBox(0.192, 0.072, 0.036, 0.01);
    topFlap.translate(0, 0.282, -0.182);
    packParts.push(topFlap);

    for (const side of [-1, 1]) {
      const pocket = buildRoundedBox(0.082, 0.096, 0.044, 0.009);
      pocket.translate(side * 0.052, 0.145, -0.192);
      packParts.push(pocket);

      const flap = buildRoundedBox(0.084, 0.022, 0.048, 0.006);
      flap.translate(side * 0.052, 0.186, -0.194);
      packParts.push(flap);

      const sp = buildRoundedBox(0.032, 0.11, 0.062, 0.008);
      sp.translate(side * 0.112, 0.182, -0.136);
      packParts.push(sp);
    }
    this.addMesh(this.spinePivot, mergeGeometriesSafe(packParts), oliveGearMat, 'tactical-backpack');

    // Twin vertical dark webbing straps + top nylon grab handle loop
    const packWebbing: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const web = buildRoundedBox(0.012, 0.185, 0.008, 0.002);
      web.translate(side * 0.052, 0.196, -0.214);
      packWebbing.push(web);
    }
    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.036, 0.316, -0.135),
      new THREE.Vector3(-0.028, 0.336, -0.135),
      new THREE.Vector3(0.028, 0.336, -0.135),
      new THREE.Vector3(0.036, 0.316, -0.135),
    ]);
    packWebbing.push(new THREE.TubeGeometry(handleCurve, 10, 0.007, 6, false));
    this.addMesh(this.spinePivot, mergeGeometriesSafe(packWebbing), leatherMat, 'backpack-webbing', false, true);

    // 4 brass snaps (2 per lower cargo pocket flap)
    const packSnaps: THREE.BufferGeometry[] = [];
    for (const sx of [-0.068, -0.036, 0.036, 0.068]) {
      const snap = new THREE.CylinderGeometry(0.0045, 0.0045, 0.008, 8);
      snap.rotateX(Math.PI * 0.5);
      snap.translate(sx, 0.184, -0.219);
      packSnaps.push(snap);
    }
    this.addMesh(this.spinePivot, mergeGeometriesSafe(packSnaps), brassMat, 'backpack-snaps', false, true);

    // Original DƏMİR SAHİL Velcro patch centered on upper backpack rear face
    const patchGeo = new THREE.PlaneGeometry(0.058, 0.058);
    patchGeo.rotateY(Math.PI);
    patchGeo.translate(0, 0.246, -0.201);
    this.addMesh(this.spinePivot, patchGeo, packPatchMat, 'backpack-patch', false, true);
  }

  private buildNeckHeadAndHair(
    bodySkinMat: THREE.Material,
    faceMat: THREE.Material,
    hairMat: THREE.Material,
    metalMat: THREE.Material,
  ): void {
    // Slender anatomical neck rising into jaw base, merged with ears (1 draw call)
    const neckGeo = buildLoftGeometry(
      [
        { y: -0.055, rx: 0.052, rz: 0.05, oz: -0.004, ao: 0.84 },
        { y: -0.01, rx: 0.044, rz: 0.044, oz: 0.0, ao: 0.94 },
        { y: 0.055, rx: 0.042, rz: 0.042, oz: 0.004, ao: 0.82 },
      ],
      20,
      false,
      true,
    );
    const headSkinParts: THREE.BufferGeometry[] = [neckGeo];
    for (const side of [-1, 1]) {
      const ear = new THREE.SphereGeometry(0.018, 10, 8);
      ear.scale(0.55, 1.35, 0.85);
      ear.rotateZ(side * -0.14);
      ear.rotateY(side * -0.2);
      ear.translate(side * 0.078, 0.122, -0.004);
      headSkinParts.push(ear);
    }
    this.addMesh(this.headPivot, mergeGeometriesSafe(headSkinParts), bodySkinMat, 'operator-neck-ears', false, true);

    // Sculpted oval female head with exact +Z face UV alignment
    const headGeo = buildSculptedHeadGeometry(26, 38);
    headGeo.translate(0, 0.125, 0.008);
    this.addMesh(this.headPivot, headGeo, faceMat, 'operator-head');

    // Subtle right-ear tactical comms bud (-X is right side)
    this.commsBudGroup.position.set(-0.082, 0.118, 0.002);
    const budParts: THREE.BufferGeometry[] = [];
    const bud = new THREE.CylinderGeometry(0.01, 0.009, 0.014, 12);
    bud.rotateZ(Math.PI * 0.5);
    budParts.push(bud);
    const micCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.004, 0.006),
      new THREE.Vector3(0.01, -0.022, 0.036),
      new THREE.Vector3(0.026, -0.032, 0.068),
    ]);
    budParts.push(new THREE.TubeGeometry(micCurve, 10, 0.0024, 6, false));
    this.addMesh(this.commsBudGroup, mergeGeometriesSafe(budParts), metalMat, 'ear-comms-bud', false, false);
    this.headPivot.add(this.commsBudGroup);

    // Dark curved bilateral cheek/jaw tactical headset strap visible in side profiles
    const strapParts: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const cheekStrap = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.084, 0.148, -0.008),
        new THREE.Vector3(side * 0.086, 0.112, 0.02),
        new THREE.Vector3(side * 0.072, 0.086, 0.056),
      ]);
      strapParts.push(new THREE.TubeGeometry(cheekStrap, 10, 0.0046, 5, false));
    }
    this.addMesh(this.headPivot, mergeGeometriesSafe(strapParts), metalMat, 'cheek-headset-straps', false, true);

    // Sleek layered ash-blonde tactical bob hairstyle
    // 1. Hair crown dome (hidden cleanly whenever helmet or beret is equipped!)
    const crownGeo = buildCurvedShell(
      -Math.PI,
      Math.PI * 2,
      0.02,
      Math.PI * 0.44,
      0.09,
      0.12,
      0.105,
      (x, y, z, _u, v) => {
        const crownLift = (1 - v) * 0.011;
        const frontMask = clamp01((z / 0.105 - 0.12) / 0.88);
        const browClearance = frontMask * v * 0.044;
        const frontPullBack = frontMask * v * 0.008;
        return [x, y + 0.132 + crownLift + browClearance, z + 0.001 - frontPullBack];
      },
      26,
      12,
    );
    this.addMesh(this.hairCrownGroup, crownGeo, hairMat, 'hair-crown');
    this.headPivot.add(this.hairCrownGroup);

    // 2. Sleek back nape bob curving neatly under occiput
    const backHairGeo = buildCurvedShell(
      Math.PI * 0.42,
      Math.PI * 1.16,
      Math.PI * 0.3,
      Math.PI * 0.58,
      0.092,
      0.128,
      0.11,
      (x, y, z, _u, v) => {
        const tuck = v > 0.6 ? (v - 0.6) * 0.026 : 0;
        return [x * (1 - tuck * 3.0), y + 0.112, z - 0.004 + tuck * 0.8];
      },
      22,
      11,
    );
    this.addMesh(this.headPivot, backHairGeo, hairMat, 'hair-back');

    // 3. Left cheekbone-framing sleek side lock (+X, snug to temple and clear of cheek!)
    const sideLGeo = buildCurvedShell(
      0.82,
      0.88,
      Math.PI * 0.3,
      Math.PI * 0.44,
      0.091,
      0.122,
      0.103,
      (x, y, z, u) => {
        const flare = Math.sin(u * Math.PI) * 0.005;
        return [x + 0.003 + flare * 0.5, y + 0.122, z + 0.005];
      },
      12,
      9,
    );
    this.addMesh(this.hairSideLGroup, sideLGeo, hairMat, 'hair-side-left');
    this.headPivot.add(this.hairSideLGroup);

    // 4. Right sleek side lock (-X, snug to temple and clear of cheek!)
    const sideRGeo = buildCurvedShell(
      -1.7,
      0.88,
      Math.PI * 0.28,
      Math.PI * 0.46,
      0.092,
      0.126,
      0.105,
      (x, y, z, u) => {
        const flare = Math.sin(u * Math.PI) * 0.005;
        return [x - 0.004 - flare * 0.5, y + 0.122, z + 0.005];
      },
      12,
      10,
    );
    this.addMesh(this.hairSideRGroup, sideRGeo, hairMat, 'hair-side-right');
    this.headPivot.add(this.hairSideRGroup);

    // 5. High side-swept fringe arching cleanly ABOVE eyebrows so BOTH eyes remain 100% visible!
    const fringeGeo = buildCurvedShell(
      -0.66,
      1.32,
      Math.PI * 0.12,
      Math.PI * 0.19,
      0.092,
      0.116,
      0.112,
      (x, y, z, u, v) => {
        // Gentle asymmetrical sweep dipping slightly at outer temple while clearing both brows
        const diagDrop = (1 - u) * 0.015 * v;
        return [x + u * 0.004, y + 0.142 - diagDrop, z + 0.01 + (1 - u) * 0.003];
      },
      16,
      8,
    );
    this.addMesh(this.hairFringeGroup, fringeGeo, hairMat, 'hair-fringe');
    this.headPivot.add(this.hairFringeGroup);

    this.fringeBasePos.copy(this.hairFringeGroup.position);
    this.sideLBaseScale.copy(this.hairSideLGroup.scale);
    this.sideRBaseScale.copy(this.hairSideRGroup.scale);
  }

  private buildHeadgear(
    helmetShellMat: THREE.Material,
    leatherMat: THREE.Material,
    metalMat: THREE.Material,
    visorGlassMat: THREE.Material,
    beretMat: THREE.Material,
    brassMat: THREE.Material,
  ): void {
    // ================= REINFORCED HIGH-CUT BALLISTIC HELMET =================
    this.helmetGroup.name = 'headgear-helmet';
    // Seated cleanly above eyebrows (eyebrow Y ≈ 0.154, eyes Y ≈ 0.139 in headPivot space)
    this.helmetGroup.position.set(0, 0.17, 0.002);

    // Sculpted ballistic shell dome clearing eyebrows in front while dipping down over nape
    const shellGeo = buildCurvedShell(
      -Math.PI,
      Math.PI * 2,
      0.01,
      Math.PI * 0.48,
      0.105,
      0.112,
      0.123,
      (x, y, z, _u, v) => {
        const rearMask = clamp01((-z + 0.01) / 0.12);
        const browFlare = v > 0.72 && z > 0.03 ? (v - 0.72) * 0.032 : 0;
        const napeDrop = rearMask * v * 0.048;
        const earCut = Math.exp(-Math.pow(Math.abs(x) - 0.102, 2) / 0.0025) *
          Math.exp(-Math.pow(z + 0.006, 2) / 0.0038) *
          v *
          0.022;
        return [x * (1 + browFlare * 0.35), y - napeDrop + earCut, z + browFlare * 0.4];
      },
      28,
      14,
    );
    this.addMesh(this.helmetGroup, shellGeo, helmetShellMat, 'helmet-shell');

    // Dark rubberized edge rim hugging the high-cut perimeter cleanly above eyebrows
    const rimGeo = new THREE.TorusGeometry(0.11, 0.006, 6, 28);
    rimGeo.scale(0.95, 1.11, 1.0);
    rimGeo.rotateX(Math.PI * 0.5 - 0.16);
    rimGeo.translate(0, -0.008, -0.002);
    setVertexAO(rimGeo, (_x, y) => 0.8 + 0.2 * clamp01(y * 12 + 0.5));
    this.addMesh(this.helmetGroup, rimGeo, leatherMat, 'helmet-rim');

    // Helmet hardware (NVG front shroud, twin side ARC rails, rear counterweight pack, comms earcups)
    const hwParts: THREE.BufferGeometry[] = [];
    const nvgShroud = buildRoundedBox(0.054, 0.052, 0.02, 0.005);
    nvgShroud.rotateX(-0.26);
    nvgShroud.translate(0, 0.044, 0.115);
    hwParts.push(nvgShroud);

    const rearPack = buildRoundedBox(0.092, 0.042, 0.032, 0.009);
    rearPack.rotateX(0.18);
    rearPack.translate(0, -0.028, -0.118);
    hwParts.push(rearPack);

    for (const side of [-1, 1]) {
      const arcRail = buildRoundedBox(0.014, 0.02, 0.102, 0.004);
      arcRail.rotateY(side * -0.16);
      arcRail.translate(side * 0.102, -0.002, 0.002);
      hwParts.push(arcRail);

      // Tactical comms earcup mounted cleanly below high-cut rail
      const cup = new THREE.CylinderGeometry(0.036, 0.036, 0.034, 14);
      cup.rotateZ(Math.PI * 0.5);
      cup.translate(side * 0.094, -0.056, -0.006);
      hwParts.push(cup);

      // Visor pivot hinge mount
      const hinge = new THREE.CylinderGeometry(0.014, 0.014, 0.022, 10);
      hinge.rotateZ(Math.PI * 0.5);
      hinge.translate(side * 0.106, -0.016, 0.048);
      hwParts.push(hinge);
    }
    // Flexible boom mic extending from right earcup (-X)
    const boomCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.096, -0.062, 0.012),
      new THREE.Vector3(-0.088, -0.088, 0.056),
      new THREE.Vector3(-0.042, -0.104, 0.098),
    ]);
    hwParts.push(new THREE.TubeGeometry(boomCurve, 10, 0.0042, 6, false));
    this.addMesh(this.helmetGroup, mergeGeometriesSafe(hwParts), metalMat, 'helmet-hardware');

    // Flip-down smoky-tinted protective ballistic glass visor spanning cleanly over eyes
    const visorGeo = buildCurvedShell(
      -Math.PI * 0.44,
      Math.PI * 0.88,
      Math.PI * 0.46,
      Math.PI * 0.25,
      0.114,
      0.132,
      0.132,
      (x, y, z) => [x, y - 0.002, z + 0.012],
      20,
      8,
    );
    this.addMesh(this.helmetGroup, visorGeo, visorGlassMat, 'helmet-visor', false, false);
    this.headPivot.add(this.helmetGroup);

    // ================= CRIMSON COMMANDER BERET =================
    this.beretGroup.name = 'headgear-red-beret';
    this.beretGroup.position.set(0.01, 0.194, 0.002);
    this.beretGroup.rotation.set(0.08, -0.06, -0.18); // Classic stylish drape toward left (+X)

    // Sculpted asymmetrical puffed wool-felt crown
    const beretGeo = buildLoftGeometry(
      [
        { y: -0.008, rx: 0.089, rz: 0.103, ox: 0.0, oz: 0.0, ao: 0.72 },
        { y: 0.018, rx: 0.112, rz: 0.122, ox: 0.018, oz: -0.004, ao: 0.88 },
        { y: 0.048, rx: 0.124, rz: 0.126, ox: 0.036, oz: -0.01, ao: 0.98 },
        { y: 0.072, rx: 0.102, rz: 0.106, ox: 0.028, oz: -0.008, ao: 1.0 },
        { y: 0.084, rx: 0.04, rz: 0.042, ox: 0.012, oz: -0.004, ao: 0.94 },
      ],
      28,
      true,
      true,
    );
    this.addMesh(this.beretGroup, beretGeo, beretMat, 'beret-crown');

    // Crisp dark leather headband rim with tiny rear tie ribbon tails
    const bandParts: THREE.BufferGeometry[] = [];
    const band = buildLoftGeometry(
      [
        { y: -0.016, rx: 0.089, rz: 0.103, ao: 0.82 },
        { y: 0.004, rx: 0.092, rz: 0.106, ao: 0.95 },
      ],
      26,
      false,
      false,
    );
    bandParts.push(band);
    for (const side of [-1, 1]) {
      const tail = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.006, -0.006, -0.103),
        new THREE.Vector3(side * 0.014, -0.032, -0.112),
        new THREE.Vector3(side * 0.022, -0.058, -0.106),
      ]);
      bandParts.push(new THREE.TubeGeometry(tail, 7, 0.0036, 5, false));
    }
    this.addMesh(this.beretGroup, mergeGeometriesSafe(bandParts), leatherMat, 'beret-headband');

    // Proud metallic gold 5-pointed star & twin laurel wreath crest emblem pinned flush on brow
    const crestParts: THREE.BufferGeometry[] = [];
    const shieldBack = new THREE.CylinderGeometry(0.022, 0.022, 0.005, 14);
    shieldBack.rotateX(Math.PI * 0.5);
    crestParts.push(shieldBack);

    const star = buildGoldStarGeometry(0.0165, 0.0072, 0.0055);
    star.translate(0, 0.001, 0.004);
    crestParts.push(star);

    for (const side of [-1, 1]) {
      const laurel = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.005, -0.019, 0.003),
        new THREE.Vector3(side * 0.02, -0.012, 0.004),
        new THREE.Vector3(side * 0.025, 0.004, 0.004),
        new THREE.Vector3(side * 0.018, 0.018, 0.003),
      ]);
      crestParts.push(new THREE.TubeGeometry(laurel, 8, 0.0026, 5, false));
    }
    const crestGeo = mergeGeometriesSafe(crestParts);
    crestGeo.rotateY(-0.5);
    crestGeo.rotateX(-0.18);
    crestGeo.translate(-0.044, 0.024, 0.116);
    this.addMesh(this.beretGroup, crestGeo, brassMat, 'beret-gold-crest', false, true);

    this.headPivot.add(this.beretGroup);
  }

  private buildArm(
    shoulderPivot: THREE.Group,
    elbowPivot: THREE.Group,
    side: -1 | 1,
    camoMat: THREE.Material,
    bodySkinMat: THREE.Material,
    oliveGearMat: THREE.Material,
    knitCuffMat: THREE.Material,
    leatherMat: THREE.Material,
    brassMat: THREE.Material,
  ): void {
    const tag = side < 0 ? 'right' : 'left';

    // Woodland-camo bolero sleeve tapering smoothly down to elbow with tucked shoulder cap
    const sleeveGeo = buildLoftGeometry(
      [
        { y: -0.255, rx: 0.038, rz: 0.038, ao: 0.8 },
        { y: -0.145, rx: 0.044, rz: 0.044, ao: 0.94 },
        { y: -0.055, rx: 0.048, rz: 0.048, ao: 0.98 },
        { y: -0.002, rx: 0.047, rz: 0.046, ox: -side * 0.006, ao: 0.94 },
        { y: 0.016, rx: 0.034, rz: 0.035, ox: -side * 0.014, ao: 0.86 },
      ],
      20,
      true,
      true,
    );
    this.addMesh(shoulderPivot, sleeveGeo, camoMat, `sleeve-upper-${tag}`);

    // Sculpted dark olive padded elbow patch on rear/outer elbow
    const elbowPatch = buildRoundedBox(0.044, 0.064, 0.032, 0.012);
    elbowPatch.translate(side * 0.012, -0.252, -0.032);
    this.addMesh(shoulderPivot, elbowPatch, oliveGearMat, `elbow-patch-${tag}`, false, true);

    // Rolled woodland-camo mid-forearm sleeve transitioning into ribbed knit cuff
    const midSleeveGeo = buildLoftGeometry(
      [
        { y: -0.095, rx: 0.037, rz: 0.036, ao: 0.84 },
        { y: -0.035, rx: 0.041, rz: 0.039, ao: 0.96 },
        { y: 0.015, rx: 0.038, rz: 0.037, ao: 0.92 },
      ],
      18,
      true,
      true,
    );
    this.addMesh(elbowPivot, midSleeveGeo, camoMat, `forearm-sleeve-${tag}`);

    // Warm ribbed khaki-brown knitted sweater wrist cuff matching close-up renders
    const cuffGeo = buildLoftGeometry(
      [
        { y: -0.178, rx: 0.029, rz: 0.027, ao: 0.84 },
        { y: -0.132, rx: 0.032, rz: 0.03, ao: 0.96 },
        { y: -0.09, rx: 0.036, rz: 0.034, ao: 0.9 },
      ],
      18,
      true,
      true,
    );
    this.addMesh(elbowPivot, cuffGeo, knitCuffMat, `wrist-knit-cuff-${tag}`);

    // Narrow bare wrist transition sliver into black fingerless glove
    const wristSkinGeo = buildLoftGeometry(
      [
        { y: -0.195, rx: 0.027, rz: 0.025, ao: 0.88 },
        { y: -0.172, rx: 0.028, rz: 0.026, ao: 0.96 },
      ],
      16,
      false,
      false,
    );
    this.addMesh(elbowPivot, wristSkinGeo, bodySkinMat, `forearm-skin-${tag}`);

    // Fingerless dark leather tactical glove (palm, wrist cuff, curled fingers, thumb)
    const gloveParts: THREE.BufferGeometry[] = [];
    const wrist = buildLoftGeometry(
      [
        { y: -0.205, rx: 0.03, rz: 0.027, ao: 0.86 },
        { y: -0.175, rx: 0.031, rz: 0.028, ao: 0.96 },
      ],
      18,
      false,
      false,
    );
    gloveParts.push(wrist);

    const palm = buildRoundedBox(0.056, 0.068, 0.032, 0.01);
    palm.translate(0, -0.232, 0.006);
    gloveParts.push(palm);

    // Sculpted thumb wrapping forward to grip weapon
    const thumb = new THREE.CapsuleGeometry(0.01, 0.036, 4, 8);
    thumb.rotateX(0.65);
    thumb.rotateZ(side * -0.45);
    thumb.translate(side * -0.024, -0.232, 0.024);
    gloveParts.push(thumb);

    this.addMesh(elbowPivot, mergeGeometriesSafe(gloveParts), leatherMat, `glove-${tag}`);

    // Curled bare fingertips protruding from fingerless glove
    const tipParts: THREE.BufferGeometry[] = [];
    for (let f = 0; f < 4; f++) {
      const fx = (f - 1.5) * 0.0125;
      const finger = new THREE.CapsuleGeometry(0.0058, 0.026, 3, 6);
      finger.rotateX(0.42);
      finger.translate(fx, -0.274, 0.014);
      tipParts.push(finger);
    }
    this.addMesh(elbowPivot, mergeGeometriesSafe(tipParts), bodySkinMat, `fingertips-${tag}`, false, true);

    // Subtle brushed brass glove knuckle rivet
    const snap = new THREE.CylinderGeometry(0.005, 0.005, 0.006, 8);
    snap.rotateX(Math.PI * 0.5);
    snap.translate(0, -0.19, 0.028);
    setVertexAO(snap, () => 0.96);
    this.addMesh(elbowPivot, snap, brassMat, `glove-snap-${tag}`, false, false);
  }

  private buildLeg(
    hipPivot: THREE.Group,
    kneePivot: THREE.Group,
    side: -1 | 1,
    denimMat: THREE.Material,
    bodySkinMat: THREE.Material,
    stockingMat: THREE.Material,
    oliveGearMat: THREE.Material,
    leatherMat: THREE.Material,
    metalMat: THREE.Material,
    brassMat: THREE.Material,
  ): void {
    const tag = side < 0 ? 'right' : 'left';

    // Short distressed indigo denim shorts leg cuff enveloping upper thigh
    const shortsLegGeo = buildLoftGeometry(
      [
        { y: -0.148, rx: 0.079, rz: 0.081, oz: -0.004, frontScale: 1.0, backScale: 1.09, ao: 0.78 },
        { y: -0.076, rx: 0.085, rz: 0.088, oz: -0.004, frontScale: 1.02, backScale: 1.12, ao: 0.94 },
        { y: 0.02, rx: 0.084, rz: 0.088, oz: -0.004, frontScale: 0.98, backScale: 1.12, ao: 0.9 },
      ],
      24,
      false,
      true,
    );
    this.addMesh(hipPivot, shortsLegGeo, denimMat, `shorts-leg-${tag}`);

    if (side === -1) {
      // RIGHT LEG (-X): bare smooth athletic thigh + twin straps + olive drop-leg holster
      const thighGeo = buildLoftGeometry(
        [
          { y: -0.418, rx: 0.05, rz: 0.052, oz: 0.002, frontScale: 1.04, backScale: 0.96, ao: 0.96 },
          { y: -0.36, rx: 0.056, rz: 0.058, oz: 0.002, frontScale: 1.08, backScale: 0.97, ao: 0.97 },
          { y: -0.28, rx: 0.066, rz: 0.069, oz: 0.001, frontScale: 1.12, backScale: 0.99, ao: 0.98 },
          { y: -0.142, rx: 0.075, rz: 0.078, oz: -0.004, frontScale: 1.05, backScale: 1.08, ao: 0.8 },
        ],
        22,
        false,
        false,
      );
      this.addMesh(hipPivot, thighGeo, bodySkinMat, `thigh-skin-${tag}`);

      const buildConformedThighStrap = (sy: number): THREE.BufferGeometry => {
        const t = clamp01((-0.142 - sy) / (-0.142 - -0.31));
        const rx = 0.075 + (0.065 - 0.075) * t + 0.0028;
        const rz = 0.078 + (0.068 - 0.078) * t + 0.0028;
        const oz = -0.004 + (0.002 - -0.004) * t;
        const fScale = 1.05 + (1.12 - 1.05) * t;
        const bScale = 1.08 + (0.98 - 1.08) * t;
        const pts: THREE.Vector3[] = [];
        const segs = 28;
        for (let i = 0; i < segs; i++) {
          const a = (i / segs) * Math.PI * 2;
          const sx = Math.sin(a);
          const cz = Math.cos(a);
          const zm = cz >= 0 ? fScale : bScale;
          pts.push(new THREE.Vector3(sx * rx, sy, oz + cz * rz * zm));
        }
        return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 32, 0.0072, 6, true);
      };

      const strapParts: THREE.BufferGeometry[] = [
        buildConformedThighStrap(-0.205),
        buildConformedThighStrap(-0.275),
      ];
      const hangerCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.082, -0.02, 0.0),
        new THREE.Vector3(-0.078, -0.145, 0.0),
        new THREE.Vector3(-0.073, -0.205, 0.0),
        new THREE.Vector3(-0.069, -0.275, 0.0),
      ]);
      strapParts.push(new THREE.TubeGeometry(hangerCurve, 12, 0.0085, 6, false));
      this.addMesh(hipPivot, mergeGeometriesSafe(strapParts), leatherMat, 'holster-straps');

      // Olive-drab contoured pistol holster shell resting flush on outer right thigh
      const shell = buildRoundedBox(0.042, 0.148, 0.074, 0.01);
      shell.rotateZ(-0.04);
      shell.translate(-0.09, -0.246, 0.004);
      this.addMesh(hipPivot, shell, oliveGearMat, 'drop-leg-holster');

      const hBuckles: THREE.BufferGeometry[] = [];
      for (const [sy, bx] of [[-0.205, -0.072], [-0.275, -0.068]] as const) {
        const b = buildRoundedBox(0.012, 0.02, 0.022, 0.003);
        b.translate(bx, sy, 0.028);
        hBuckles.push(b);
      }
      this.addMesh(hipPivot, mergeGeometriesSafe(hBuckles), brassMat, 'holster-buckles', false, true);

      // Bare right upper calf flowing seamlessly into knee-high olive boot collar
      const calfSkinGeo = buildLoftGeometry(
        [
          { y: -0.14, rx: 0.048, rz: 0.052, oz: -0.004, frontScale: 0.96, backScale: 1.08, ao: 0.8 },
          { y: -0.055, rx: 0.048, rz: 0.05, oz: 0.002, frontScale: 1.05, backScale: 0.98, ao: 0.96 },
          { y: 0.002, rx: 0.05, rz: 0.052, oz: 0.002, frontScale: 1.04, backScale: 0.96, ao: 0.96 },
        ],
        22,
        false,
        false,
      );
      const kneeCapGeo = new THREE.SphereGeometry(0.0475, 16, 12);
      kneeCapGeo.scale(1.0, 1.04, 1.02);
      kneeCapGeo.translate(0, 0.0, 0.002);
      setVertexAO(kneeCapGeo, () => 0.96);
      this.addMesh(kneePivot, mergeGeometriesSafe([calfSkinGeo, kneeCapGeo]), bodySkinMat, `calf-skin-${tag}`);
    } else {
      // LEFT LEG (+X): bare upper thigh strip + garter strap + sheer espresso stocking w/ lace cuff
      const upperThighSkinGeo = buildLoftGeometry(
        [
          { y: -0.21, rx: 0.071, rz: 0.074, oz: -0.001, frontScale: 1.08, backScale: 1.04, ao: 0.94 },
          { y: -0.142, rx: 0.075, rz: 0.078, oz: -0.004, frontScale: 1.05, backScale: 1.08, ao: 0.8 },
        ],
        22,
        false,
        true,
      );
      this.addMesh(hipPivot, upperThighSkinGeo, bodySkinMat, 'thigh-skin-left');

      // Thin vertical dark garter strap linking denim cuff down onto scalloped lace cuff
      const garterCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.004, -0.142, 0.078),
        new THREE.Vector3(0.004, -0.175, 0.082),
        new THREE.Vector3(0.004, -0.212, 0.08),
      ]);
      const garterBackCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.004, -0.142, -0.084),
        new THREE.Vector3(0.004, -0.175, -0.082),
        new THREE.Vector3(0.004, -0.212, -0.076),
      ]);
      const garterGeo = mergeGeometriesSafe([
        new THREE.TubeGeometry(garterCurve, 6, 0.0052, 5, false),
        new THREE.TubeGeometry(garterBackCurve, 6, 0.0052, 5, false),
      ]);
      this.addMesh(hipPivot, garterGeo, leatherMat, 'left-garter-strap', false, true);

      // Sheer espresso-brown thigh-high stocking with scalloped floral lace band at top (v = 1)
      const stockingThighGeo = buildLoftGeometry(
        [
          { y: -0.418, rx: 0.0505, rz: 0.0525, oz: 0.002, frontScale: 1.04, backScale: 0.96, ao: 0.96 },
          { y: -0.36, rx: 0.0565, rz: 0.0585, oz: 0.002, frontScale: 1.08, backScale: 0.97, ao: 0.97 },
          { y: -0.28, rx: 0.0665, rz: 0.0695, oz: 0.001, frontScale: 1.12, backScale: 0.99, ao: 0.98 },
          { y: -0.205, rx: 0.0725, rz: 0.0755, oz: -0.001, frontScale: 1.08, backScale: 1.04, ao: 0.92 },
        ],
        24,
        false,
        false,
      );
      this.addMesh(hipPivot, stockingThighGeo, stockingMat, 'thigh-stocking-left');

      // Stocking knee + calf sharing the exact stockingMat (UV v scaled to sheer knit region below lace)
      const stockingKneeGeo = buildLoftGeometry(
        [
          { y: -0.14, rx: 0.0485, rz: 0.0525, oz: -0.004, frontScale: 0.96, backScale: 1.08, ao: 0.8 },
          { y: -0.055, rx: 0.0485, rz: 0.0505, oz: 0.002, frontScale: 1.05, backScale: 0.98, ao: 0.96 },
          { y: 0.002, rx: 0.0505, rz: 0.0525, oz: 0.002, frontScale: 1.04, backScale: 0.96, ao: 0.96 },
        ],
        22,
        false,
        false,
      );
      const kneeCapGeo = new THREE.SphereGeometry(0.048, 16, 12);
      kneeCapGeo.scale(1.0, 1.04, 1.02);
      kneeCapGeo.translate(0, 0.0, 0.002);
      setVertexAO(kneeCapGeo, () => 0.96);
      const calfStockingGeo = mergeGeometriesSafe([stockingKneeGeo, kneeCapGeo]);
      const calfUv = calfStockingGeo.attributes.uv;
      for (let i = 0; i < calfUv.count; i++) {
        calfUv.setY(i, calfUv.getY(i) * 0.55);
      }
      calfUv.needsUpdate = true;
      this.addMesh(kneePivot, calfStockingGeo, stockingMat, 'calf-stocking-left');
    }

    // Contoured knee-high olive-brown leather lace-up combat boot shaft + block-heeled foot
    const bootShaftGeo = buildLoftGeometry(
      [
        { y: -0.382, rx: 0.038, rz: 0.045, oz: -0.002, ao: 0.8 },
        { y: -0.278, rx: 0.044, rz: 0.049, oz: -0.006, backScale: 1.12, ao: 0.94 },
        { y: -0.188, rx: 0.054, rz: 0.059, oz: -0.008, backScale: 1.18, ao: 1.0 },
        { y: -0.112, rx: 0.052, rz: 0.056, oz: -0.004, frontScale: 1.02, backScale: 1.08, ao: 0.92 },
      ],
      20,
      false,
      true,
    );
    const bootFootGeo = buildBootFootGeometry();
    bootFootGeo.translate(0, -0.502, 0);

    const bootAccents: THREE.BufferGeometry[] = [bootShaftGeo, bootFootGeo];
    const cuffRim = new THREE.TorusGeometry(0.053, 0.007, 6, 20);
    cuffRim.rotateX(Math.PI * 0.5);
    cuffRim.translate(0, -0.112, -0.004);
    bootAccents.push(cuffRim);

    const tongue = buildRoundedBox(0.028, 0.28, 0.012, 0.004);
    tongue.translate(0, -0.252, 0.053);
    bootAccents.push(tongue);

    this.addMesh(kneePivot, mergeGeometriesSafe(bootAccents), oliveGearMat, `combat-boot-${tag}`);

    // Boot hardware: dual metallic cuff buckles + 8 crisp front crossed lace rungs
    const bootHw: THREE.BufferGeometry[] = [];
    for (const by of [-0.142, -0.188]) {
      const strap = new THREE.TorusGeometry(0.0545, 0.0045, 5, 18);
      strap.rotateX(Math.PI * 0.5);
      strap.translate(0, by, -0.006);
      bootHw.push(strap);

      const buckle = buildRoundedBox(0.014, 0.02, 0.028, 0.003);
      buckle.translate(side * 0.054, by, 0.0);
      bootHw.push(buckle);
    }

    for (let i = 0; i < 8; i++) {
      const t = i / 7;
      const ly = -0.372 + t * 0.235;
      const lz = 0.048 + Math.sin(t * Math.PI * 0.85) * 0.011;
      const rung = new THREE.CylinderGeometry(0.0026, 0.0026, 0.032, 5);
      rung.rotateZ(Math.PI * 0.5 + (i % 2 === 0 ? 0.34 : -0.34));
      rung.translate(0, ly, lz);
      bootHw.push(rung);
    }
    this.addMesh(kneePivot, mergeGeometriesSafe(bootHw), metalMat, `boot-hardware-${tag}`, false, true);
  }

  /**
   * Adjusts `hipsPivot.position.y` so the lowest vertex of both combat boots in `this.root`
   * LOCAL space sits strictly at `minY = 0.000`, regardless of where `this.root` is positioned.
   */
  private groundFeetExactly(): void {
    this.root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    let minY = Infinity;
    const v = new THREE.Vector3();
    for (const child of [this.leftKneePivot, this.rightKneePivot]) {
      child.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || !obj.name.startsWith('combat-boot-')) return;
        const pos = obj.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld).applyMatrix4(rootInv);
          if (v.y < minY) minY = v.y;
        }
      });
    }
    if (Number.isFinite(minY)) {
      this.hipsPivot.position.y -= minY;
      this.baseHipsY = this.hipsPivot.position.y;
      this.root.updateMatrixWorld(true);
    }
  }

  /**
   * Orients a weapon anchor so its child weapon rotation is specified cleanly in
   * `this.root` local space (+Z forward, +Y up, +X left), immune to upstream shoulder/elbow twists.
   */
  private orientWeaponAnchor(
    anchor: THREE.Group,
    targetRootEulerYXZ: readonly [number, number, number],
  ): void {
    const parent = anchor.parent;
    if (!parent) return;
    this.root.getWorldQuaternion(this.tmpRootQuat);
    parent.getWorldQuaternion(this.tmpParentQuat);
    this.tmpEuler.set(targetRootEulerYXZ[0], targetRootEulerYXZ[1], targetRootEulerYXZ[2], 'YXZ');
    this.tmpTargetQuat.setFromEuler(this.tmpEuler);
    // anchor.quaternion = inv(parentWorld) * rootWorld * targetRootQuat
    anchor.quaternion.copy(this.tmpParentQuat).invert().multiply(this.tmpRootQuat).multiply(this.tmpTargetQuat);
  }

  public getHeadgear(): HeadgearId {
    return this.headgearId;
  }

  public setHeadgear(id: HeadgearId): void {
    this.headgearId = id;

    if (this.glbHeroLoaded) {
      const spec = CHARACTERS[this.characterId];
      if (spec.hasNativeBeret) {
        if (this.glbBeretMesh) {
          this.glbBeretMesh.visible = id === 'red_beret';
        }
        this.glbBeretCrest.visible = id === 'red_beret';
        this.beretGroup.visible = false;
      } else {
        if (this.glbBeretMesh) {
          this.glbBeretMesh.visible = false;
        }
        this.glbBeretCrest.visible = false;
        this.beretGroup.position.set(0.008, 0.036, 0.002);
        this.beretGroup.rotation.set(0.02, -0.04, -0.14);
        this.beretGroup.scale.setScalar(1.0);
        this.beretGroup.visible = id === 'red_beret';
        if (this.beretGroup.parent !== this.glbHeadgearAnchor) {
          this.glbHeadgearAnchor.add(this.beretGroup);
        }
      }
      this.helmetGroup.position.set(0, 0.012, 0);
      this.helmetGroup.visible = id === 'helmet';
      if (this.helmetGroup.parent !== this.glbHeadgearAnchor) {
        this.glbHeadgearAnchor.add(this.helmetGroup);
      }
      return;
    }

    if (this.helmetGroup.parent !== this.headPivot) {
      this.helmetGroup.position.set(0, 0.17, 0.002);
      this.headPivot.add(this.helmetGroup);
    }
    if (this.beretGroup.parent !== this.headPivot) {
      this.beretGroup.position.set(0.01, 0.194, 0.002);
      this.beretGroup.rotation.set(0.08, -0.06, -0.18);
      this.beretGroup.scale.setScalar(1);
      this.headPivot.add(this.beretGroup);
    }

    const bare = id === 'none';
    this.hairCrownGroup.visible = bare;
    this.commsBudGroup.visible = bare;
    this.helmetGroup.visible = id === 'helmet';
    this.beretGroup.visible = id === 'red_beret';

    if (bare) {
      this.hairFringeGroup.position.copy(this.fringeBasePos);
      this.hairFringeGroup.scale.set(1, 1, 1);
      this.hairSideLGroup.scale.copy(this.sideLBaseScale);
      this.hairSideRGroup.scale.copy(this.sideRBaseScale);
    } else if (id === 'helmet') {
      // Gently tuck fringe & side locks so zero hair pokes through ballistic dome
      this.hairFringeGroup.position.set(
        this.fringeBasePos.x,
        this.fringeBasePos.y - 0.012,
        this.fringeBasePos.z - 0.008,
      );
      this.hairFringeGroup.scale.set(0.92, 0.88, 0.9);
      this.hairSideLGroup.scale.set(0.93, 0.94, 0.9);
      this.hairSideRGroup.scale.set(0.93, 0.94, 0.9);
    } else {
      // Slightly tuck hair cleanly underneath crimson beret leather headband
      this.hairFringeGroup.position.set(
        this.fringeBasePos.x,
        this.fringeBasePos.y - 0.008,
        this.fringeBasePos.z - 0.004,
      );
      this.hairFringeGroup.scale.set(0.94, 0.92, 0.94);
      this.hairSideLGroup.scale.set(0.96, 0.96, 0.94);
      this.hairSideRGroup.scale.set(0.96, 0.96, 0.94);
    }
  }

  public setAmbientOcclusion(enabled: boolean): void {
    this.aoDiscMesh.visible = enabled;
  }

  public setSkin(skin: WeaponSkinSpec): void {
    this.skin = skin;
    this.primaryWeapon?.applySkin(skin);
    this.secondaryWeapon?.applySkin(skin);
  }

  public setGrenadeVariant(id: GrenadeVariantId): void {
    this.grenadeVariant = id;
    if (this.primaryWeapon?.id === 'qumbara') {
      this.primaryWeapon.setGrenadeVariant?.(id);
    }
  }

  private createFallbackWeaponMount(id: WeaponId): ActiveWeaponMount {
    let rig: WeaponModelRig;
    switch (id) {
      case 'qargi':
        rig = createQargiModel(this.fallbackWeaponTex);
        break;
      case 'leylek':
      case 'awm':
        rig = createLeylekModel(this.fallbackWeaponTex);
        break;
      case 'burulgan':
        rig = createBurulganModel(this.fallbackWeaponTex);
        break;
      case 'caxmaq':
        rig = createCaxmaqModel(this.fallbackWeaponTex);
        break;
      case 'qarmaq':
        rig = createQarmaqModel(this.fallbackWeaponTex);
        break;
      case 'qumbara':
        rig = createQumbaraModel(this.fallbackWeaponTex);
        break;
    }

    // Hide floating FPS viewmodel hands inside third-person hero character sockets
    rig.handsGroup.visible = false;
    if (rig.leftHandGroup) rig.leftHandGroup.visible = false;
    if (rig.rightHandGroup) rig.rightHandGroup.visible = false;
    rig.muzzleFlash.visible = false;
    rig.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    return {
      id,
      root: rig.root,
      magGroup: rig.magGroup,
      boltGroup: rig.boltGroup,
      stockGroup: rig.stockGroup,
      applySkin: rig.applySkin,
      dispose: rig.dispose,
      isGlb: false,
      magBaseY: rig.magGroup.position.y,
      boltBaseZ: rig.boltGroup.position.z,
    };
  }

  private wrapGlbWeaponMount(asset: LoadedWeaponAsset): ActiveWeaponMount {
    asset.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    return {
      id: asset.id,
      root: asset.root,
      magGroup: asset.magGroup,
      boltGroup: asset.boltGroup,
      stockGroup: asset.stockGroup,
      applySkin: asset.applySkin,
      setGrenadeVariant: asset.setGrenadeVariant,
      dispose: asset.dispose,
      isGlb: true,
      magBaseY: asset.magGroup.position.y,
      boltBaseZ: asset.boltGroup.position.z,
    };
  }

  private getActivePose(): PosePreset {
    if (this.weaponId === 'burulgan' && this.burulganDual) {
      return POSE_PRESETS.burulgan_dual;
    }
    return POSE_PRESETS[this.weaponId];
  }

  private applyPoseInstant(pose: PosePreset): void {
    this.currentPose = pose;

    if (this.glbHeroLoaded) {
      const mountKey: WeaponId | 'burulgan_dual' =
        this.weaponId === 'burulgan' && this.burulganDual ? 'burulgan_dual' : this.weaponId;
      const cfg = GLB_WEAPON_MOUNTS[mountKey];
      const wOffY = CHARACTERS[this.characterId].weaponHeightOffset;
      this.glbWeaponMount.position.set(cfg.pos[0], cfg.pos[1] + wOffY, cfg.pos[2]);
      this.glbWeaponMount.rotation.order = 'YXZ';
      this.glbWeaponMount.rotation.set(cfg.rot[0], cfg.rot[1], cfg.rot[2]);
      if (this.primaryWeapon) {
        if (this.primaryWeapon.root.parent !== this.glbWeaponMount) {
          this.glbWeaponMount.add(this.primaryWeapon.root);
        }
        this.primaryWeapon.root.position.set(0, 0, 0);
        this.primaryWeapon.root.rotation.set(0, 0, 0);
        this.primaryWeapon.root.scale.setScalar(cfg.scale);
        if (this.primaryWeapon.id === 'burulgan' && this.primaryWeapon.stockGroup) {
          this.primaryWeapon.stockGroup.rotation.y = this.burulganDual ? FOLDED_STOCK_YAW : 0;
        }
      }
      if (this.glbBakedRifle) {
        this.glbBakedRifle.visible = !this.primaryWeapon;
      }
      if (this.secondaryWeapon && cfg.secondaryPos && cfg.secondaryRot) {
        this.glbSecondaryWeaponMount.position.set(
          cfg.secondaryPos[0],
          cfg.secondaryPos[1] + wOffY,
          cfg.secondaryPos[2],
        );
        this.glbSecondaryWeaponMount.rotation.order = 'YXZ';
        this.glbSecondaryWeaponMount.rotation.set(
          cfg.secondaryRot[0],
          cfg.secondaryRot[1],
          cfg.secondaryRot[2],
        );
        if (this.secondaryWeapon.root.parent !== this.glbSecondaryWeaponMount) {
          this.glbSecondaryWeaponMount.add(this.secondaryWeapon.root);
        }
        this.secondaryWeapon.root.position.set(0, 0, 0);
        this.secondaryWeapon.root.rotation.set(0, 0, 0);
        this.secondaryWeapon.root.scale.setScalar(cfg.secondaryScale ?? cfg.scale);
        if (this.secondaryWeapon.stockGroup) {
          this.secondaryWeapon.stockGroup.rotation.y = FOLDED_STOCK_YAW;
        }
      }
      return;
    }

    this.hipsPivot.rotation.set(pose.hipsRot[0], pose.hipsRot[1], pose.hipsRot[2]);
    this.hipsPivot.position.y = this.baseHipsY + pose.hipsPosYOffset;
    this.spinePivot.rotation.set(pose.spineRot[0], pose.spineRot[1], pose.spineRot[2]);
    this.headPivot.rotation.set(pose.headRot[0], pose.headRot[1], pose.headRot[2]);
    this.rightShoulderPivot.rotation.set(pose.rightShoulderRot[0], pose.rightShoulderRot[1], pose.rightShoulderRot[2]);
    this.rightElbowPivot.rotation.set(pose.rightElbowRot[0], pose.rightElbowRot[1], pose.rightElbowRot[2]);
    this.leftShoulderPivot.rotation.set(pose.leftShoulderRot[0], pose.leftShoulderRot[1], pose.leftShoulderRot[2]);
    this.leftElbowPivot.rotation.set(pose.leftElbowRot[0], pose.leftElbowRot[1], pose.leftElbowRot[2]);
    this.rightHipPivot.rotation.set(pose.rightHipRot[0], pose.rightHipRot[1], pose.rightHipRot[2]);
    this.rightKneePivot.rotation.set(pose.rightKneeRot[0], pose.rightKneeRot[1], pose.rightKneeRot[2]);
    this.leftHipPivot.rotation.set(pose.leftHipRot[0], pose.leftHipRot[1], pose.leftHipRot[2]);
    this.leftKneePivot.rotation.set(pose.leftKneeRot[0], pose.leftKneeRot[1], pose.leftKneeRot[2]);

    this.root.updateMatrixWorld(true);
    this.orientWeaponAnchor(this.rightWeaponAnchor, pose.primaryWorldRot);
    if (this.primaryWeapon) {
      const s = pose.primaryScale;
      const off = pose.primaryOffset;
      this.primaryWeapon.root.rotation.set(0, 0, 0);
      this.primaryWeapon.root.scale.setScalar(s);
      this.primaryWeapon.root.position.set(
        -pose.primaryGrip[0] * s + (off ? off[0] : 0),
        -pose.primaryGrip[1] * s + (off ? off[1] : 0),
        -pose.primaryGrip[2] * s + (off ? off[2] : 0),
      );
      if (this.primaryWeapon.id === 'burulgan' && this.primaryWeapon.stockGroup) {
        this.primaryWeapon.stockGroup.rotation.y = this.burulganDual ? FOLDED_STOCK_YAW : 0;
      }
    }

    if (this.secondaryWeapon && pose.secondaryWorldRot && pose.secondaryGrip) {
      this.orientWeaponAnchor(this.leftWeaponAnchor, pose.secondaryWorldRot);
      const s = pose.secondaryScale ?? pose.primaryScale;
      const off = pose.secondaryOffset;
      this.secondaryWeapon.root.rotation.set(0, 0, 0);
      this.secondaryWeapon.root.scale.setScalar(s);
      this.secondaryWeapon.root.position.set(
        -pose.secondaryGrip[0] * s + (off ? off[0] : 0),
        -pose.secondaryGrip[1] * s + (off ? off[1] : 0),
        -pose.secondaryGrip[2] * s + (off ? off[2] : 0),
      );
      if (this.secondaryWeapon.stockGroup) {
        this.secondaryWeapon.stockGroup.rotation.y = FOLDED_STOCK_YAW;
      }
    }

    // Keep boot soles strictly grounded at local minY = 0.000 across every weapon stance
    this.groundFeetExactly();
  }

  private clearMountedWeapons(): void {
    if (this.primaryWeapon) {
      this.primaryWeapon.root.parent?.remove(this.primaryWeapon.root);
      this.primaryWeapon.dispose();
      this.primaryWeapon = null;
    }
    if (this.secondaryWeapon) {
      this.secondaryWeapon.root.parent?.remove(this.secondaryWeapon.root);
      this.secondaryWeapon.dispose();
      this.secondaryWeapon = null;
    }
  }

  public setWeapon(weaponId: WeaponId, burulganDual: boolean, skin: WeaponSkinSpec): void {
    this.weaponId = weaponId;
    this.burulganDual = weaponId === 'burulgan' && burulganDual;
    this.skin = skin;
    this.previewAnimKind = null;
    this.previewAnimTime = 0;

    const token = ++this.loadToken;
    this.clearMountedWeapons();

    const primaryAnchor = this.glbHeroLoaded ? this.glbWeaponMount : this.rightWeaponAnchor;
    const secondaryAnchor = this.glbHeroLoaded
      ? this.glbSecondaryWeaponMount
      : this.leftWeaponAnchor;

    // Instant synchronous procedural fallback so weapon never pops in late
    const primaryFallback = this.createFallbackWeaponMount(weaponId);
    primaryFallback.applySkin(skin);
    this.primaryWeapon = primaryFallback;
    primaryAnchor.add(primaryFallback.root);

    if (this.burulganDual) {
      // Independent non-mirrored second burulgan instance in left hand (NO scale.x = -1)
      const secondaryFallback = this.createFallbackWeaponMount('burulgan');
      secondaryFallback.applySkin(skin);
      this.secondaryWeapon = secondaryFallback;
      secondaryAnchor.add(secondaryFallback.root);
    }

    this.applyPoseInstant(this.getActivePose());

    // Async upgrade to high-detail GLB model(s) when available in browser
    if (typeof window === 'undefined' || typeof fetch === 'undefined') return;

    void this.assetLoader
      .loadWeaponInstance(weaponId)
      .then((asset) => {
        if (!asset) return;
        if (this.disposed || token !== this.loadToken) {
          asset.dispose();
          return;
        }
        if (this.primaryWeapon) {
          this.primaryWeapon.root.parent?.remove(this.primaryWeapon.root);
          this.primaryWeapon.dispose();
        }
        const mount = this.wrapGlbWeaponMount(asset);
        mount.applySkin(this.skin);
        if (mount.id === 'qumbara') {
          mount.setGrenadeVariant?.(this.grenadeVariant);
        }
        this.primaryWeapon = mount;
        (this.glbHeroLoaded ? this.glbWeaponMount : this.rightWeaponAnchor).add(mount.root);
        this.applyPoseInstant(this.getActivePose());
      })
      .catch(() => {
        // Keep procedural fallback mounted cleanly if GLB cannot be loaded
      });

    if (this.burulganDual) {
      void this.assetLoader
        .loadWeaponInstance('burulgan')
        .then((asset) => {
          if (!asset) return;
          if (this.disposed || token !== this.loadToken || !this.burulganDual) {
            asset.dispose();
            return;
          }
          if (this.secondaryWeapon) {
            this.secondaryWeapon.root.parent?.remove(this.secondaryWeapon.root);
            this.secondaryWeapon.dispose();
          }
          const mount = this.wrapGlbWeaponMount(asset);
          mount.applySkin(this.skin);
          this.secondaryWeapon = mount;
          (this.glbHeroLoaded ? this.glbSecondaryWeaponMount : this.leftWeaponAnchor).add(
            mount.root,
          );
          this.applyPoseInstant(this.getActivePose());
        })
        .catch(() => {
          // Keep procedural dual fallback cleanly
        });
    }
  }

  public triggerPreviewAnim(kind: HeroPreviewAnimKind): void {
    this.previewAnimKind = kind;
    this.previewAnimTime = 0;
    this.previewAnimDuration = kind === 'fire' ? 0.28 : kind === 'reload' ? 1.15 : 1.5;
  }

  public update(dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.animTime += safeDt;

    const p = this.currentPose;
    const breath = Math.sin(this.animTime * 1.9);
    const sway = Math.sin(this.animTime * 0.85);
    const headDrift = Math.sin(this.animTime * 0.62 + 0.8);

    let rShX = 0;
    let rShY = 0;
    let rElX = 0;
    let lShX = 0;
    let lElX = 0;
    let spX = 0;
    let spY = 0;
    let magDrop = 0;
    let boltKick = 0;

    if (this.previewAnimKind) {
      this.previewAnimTime += safeDt;
      const t = clamp01(this.previewAnimTime / Math.max(0.01, this.previewAnimDuration));

      if (this.previewAnimKind === 'fire') {
        const kick = Math.sin(t * Math.PI) * (1 - t * 0.45);
        if (this.weaponId === 'qarmaq') {
          // Diagonal Kukri slash motion
          rShX = -0.35 * kick;
          rShY = 0.58 * kick;
          rElX = 0.28 * kick;
          spY = 0.18 * kick;
        } else {
          rShX = -0.18 * kick;
          rElX = 0.12 * kick;
          spX = -0.05 * kick;
          boltKick = 0.045 * kick;
          if (this.burulganDual) {
            lShX = -0.16 * kick;
            lElX = 0.1 * kick;
          }
        }
      } else if (this.previewAnimKind === 'reload') {
        const dip = Math.sin(t * Math.PI);
        rShX = 0.18 * dip;
        lShX = 0.22 * dip;
        lElX = -0.28 * dip;
        spX = 0.06 * dip;
        if (t > 0.2 && t < 0.72) {
          magDrop = Math.sin(((t - 0.2) / 0.52) * Math.PI) * 0.12;
        }
        if (t > 0.78) {
          boltKick = Math.sin(((t - 0.78) / 0.22) * Math.PI) * 0.04;
        }
      } else if (this.previewAnimKind === 'inspect') {
        const turn = Math.sin(t * Math.PI * 2) * Math.sin(t * Math.PI);
        rShY = 0.28 * turn;
        rShX = -0.2 * Math.sin(t * Math.PI);
        spY = -0.14 * turn;
      }

      if (t >= 1) {
        this.previewAnimKind = null;
        this.previewAnimTime = 0;
      }
    }

    if (this.glbHeroLoaded) {
      const mountKey: WeaponId | 'burulgan_dual' =
        this.weaponId === 'burulgan' && this.burulganDual ? 'burulgan_dual' : this.weaponId;
      const cfg = GLB_WEAPON_MOUNTS[mountKey];
      const wOffY = CHARACTERS[this.characterId].weaponHeightOffset;
      const isMoving = this.locomotionSpeed > 0.25;
      const speedNorm = isMoving ? Math.min(1, this.locomotionSpeed / 5.4) : 0;

      if (this.glbCharacterInstance?.rig) {
        const isReload = this.previewAnimKind === 'reload';
        const reloadP = isReload ? clamp01(this.previewAnimTime / Math.max(0.01, this.previewAnimDuration)) : 0;
        const recoilKick =
          this.previewAnimKind === 'fire'
            ? Math.sin(clamp01(this.previewAnimTime / Math.max(0.01, this.previewAnimDuration)) * Math.PI)
            : 0;
        applyOperatorCombatPose(this.glbCharacterInstance.rig, {
          weaponId: this.weaponId,
          dualWield: this.weaponId === 'burulgan' && this.burulganDual,
          moveSpeed: this.locomotionSpeed,
          isSprinting: this.locomotionSpeed > 4.6,
          crouchBlend: this.crouchBlend,
          isAirborne: this.locomotionAirborne,
          walkPhase: this.locomotionPhase,
          idlePhase: this.animTime * 1.9,
          isReloading: isReload,
          reloadProgress: reloadP,
          recoilKick,
          alive: true,
          showcasePose: this.locomotionSpeed <= 0.25,
        });
        const cDrop = this.crouchBlend * 0.34;
        this.glbHeroRoot.position.y = 0;
        this.glbHeroRoot.scale.y = 1;
        this.glbHeroRoot.rotation.set(0, 0, 0);
        this.glbWeaponMount.position.set(
          cfg.pos[0],
          cfg.pos[1] + wOffY - cDrop + breath * 0.004,
          cfg.pos[2] - rShX * 0.04,
        );
      } else {
        const strideBounce = isMoving ? Math.abs(Math.cos(this.locomotionPhase)) * 0.045 * speedNorm : 0;
        const strideSway = isMoving ? Math.sin(this.locomotionPhase) * 0.032 * speedNorm : 0;
        const crouchScale = 1 - this.crouchBlend * 0.26;
        this.glbHeroRoot.position.y = strideBounce;
        this.glbHeroRoot.scale.y = (1 + breath * 0.0035) * crouchScale;
        this.glbHeroRoot.rotation.x = speedNorm * 0.075;
        this.glbHeroRoot.rotation.y = sway * 0.025;
        this.glbHeroRoot.rotation.z = strideSway;
        this.glbWeaponMount.position.set(
          cfg.pos[0],
          cfg.pos[1] + wOffY + breath * 0.004,
          cfg.pos[2] - rShX * 0.04,
        );
      }
      this.glbWeaponMount.rotation.order = 'YXZ';
      this.glbWeaponMount.rotation.set(
        cfg.rot[0] + rShX * 0.45,
        cfg.rot[1] + rShY * 0.7,
        cfg.rot[2],
      );
      if (this.secondaryWeapon && cfg.secondaryPos && cfg.secondaryRot) {
        this.glbSecondaryWeaponMount.position.set(
          cfg.secondaryPos[0],
          cfg.secondaryPos[1] + wOffY + breath * 0.004,
          cfg.secondaryPos[2] - lShX * 0.04,
        );
        this.glbSecondaryWeaponMount.rotation.order = 'YXZ';
        this.glbSecondaryWeaponMount.rotation.set(
          cfg.secondaryRot[0] + lShX * 0.45,
          cfg.secondaryRot[1],
          cfg.secondaryRot[2],
        );
      }
      if (this.primaryWeapon) {
        this.primaryWeapon.magGroup.position.y = this.primaryWeapon.magBaseY - magDrop;
        this.primaryWeapon.boltGroup.position.z = this.primaryWeapon.boltBaseZ + boltKick;
      }
      if (this.secondaryWeapon) {
        this.secondaryWeapon.magGroup.position.y = this.secondaryWeapon.magBaseY - magDrop;
        this.secondaryWeapon.boltGroup.position.z = this.secondaryWeapon.boltBaseZ + boltKick;
      }
      return;
    }

    // Subtle poised idle breathing, graceful hip shift & micro head gaze
    this.hipsPivot.position.y = this.baseHipsY + p.hipsPosYOffset + breath * 0.004;
    this.hipsPivot.rotation.set(p.hipsRot[0], p.hipsRot[1] + sway * 0.025, p.hipsRot[2] + sway * 0.012);

    this.spinePivot.rotation.set(
      p.spineRot[0] + breath * 0.014 + spX,
      p.spineRot[1] - sway * 0.02 + spY,
      p.spineRot[2] - sway * 0.01,
    );
    this.headPivot.rotation.set(
      p.headRot[0] - breath * 0.01,
      p.headRot[1] + headDrift * 0.045,
      p.headRot[2] + sway * 0.012,
    );

    this.rightShoulderPivot.rotation.set(
      p.rightShoulderRot[0] + breath * 0.015 + rShX,
      p.rightShoulderRot[1] + rShY,
      p.rightShoulderRot[2] - breath * 0.012,
    );
    this.rightElbowPivot.rotation.set(
      p.rightElbowRot[0] + breath * 0.01 + rElX,
      p.rightElbowRot[1],
      p.rightElbowRot[2],
    );
    this.leftShoulderPivot.rotation.set(
      p.leftShoulderRot[0] + breath * 0.014 + lShX,
      p.leftShoulderRot[1],
      p.leftShoulderRot[2] + breath * 0.012,
    );
    this.leftElbowPivot.rotation.set(
      p.leftElbowRot[0] + breath * 0.01 + lElX,
      p.leftElbowRot[1],
      p.leftElbowRot[2],
    );

    this.root.updateMatrixWorld(true);
    this.orientWeaponAnchor(this.rightWeaponAnchor, [
      p.primaryWorldRot[0] - rShX * 0.65,
      p.primaryWorldRot[1] + rShY * 0.7,
      p.primaryWorldRot[2],
    ]);
    if (this.secondaryWeapon && p.secondaryWorldRot) {
      this.orientWeaponAnchor(this.leftWeaponAnchor, [
        p.secondaryWorldRot[0] - lShX * 0.65,
        p.secondaryWorldRot[1],
        p.secondaryWorldRot[2],
      ]);
    }

    if (this.primaryWeapon) {
      this.primaryWeapon.magGroup.position.y = this.primaryWeapon.magBaseY - magDrop;
      this.primaryWeapon.boltGroup.position.z = this.primaryWeapon.boltBaseZ + boltKick;
    }
    if (this.secondaryWeapon) {
      this.secondaryWeapon.magGroup.position.y = this.secondaryWeapon.magBaseY - magDrop;
      this.secondaryWeapon.boltGroup.position.z = this.secondaryWeapon.boltBaseZ + boltKick;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.loadToken++;
    this.charLoadToken++;
    this.clearMountedWeapons();
    if (this.glbCharacterInstance) {
      this.glbCharacterAnchor.remove(this.glbCharacterInstance.root);
      this.glbCharacterInstance.dispose();
      this.glbCharacterInstance = null;
    }
    this.assetLoader.dispose();
    for (const geo of this.ownedGeos) geo.dispose();
    for (const mat of this.ownedMats) mat.dispose();
    for (const geo of this.glbOwnedGeos) geo.dispose();
    for (const mat of this.glbOwnedMats) mat.dispose();
    for (const tex of this.glbOwnedTexs) tex.dispose();
    this.ownedGeos.length = 0;
    this.ownedMats.length = 0;
    this.glbOwnedGeos.length = 0;
    this.glbOwnedMats.length = 0;
    this.glbOwnedTexs.length = 0;
    this.texPack.dispose();
    this.fallbackWeaponTex.dispose();
  }
}
