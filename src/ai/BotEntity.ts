import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  applyOperatorCombatPose,
  loadCharacterInstance,
  type ClonedCharacterInstance,
} from '../character/CharacterAssetCache';
import type { BotRole } from '../combat/CombatTypes';
import { CHARACTER_ORDER, type CharacterId } from '../config/characters';
import { GRENADE_ORDER, type GrenadeVariantId } from '../config/grenades';
import { getHeadgearById, type HeadgearId } from '../config/headgear';
import type { TeamId } from '../config/map';
import { BOT_CONFIG, MATCH_CONFIG } from '../config/match';
import { PALETTE } from '../config/palette';
import { TARGET_CONFIG, WEAPONS, type HitZone, type WeaponId } from '../config/weapons';
import { cloneBotWeapon } from '../weapons/BotWeaponCache';

export type BotAIState = 'patrol' | 'engage' | 'seek_cover' | 'reload_hide' | 'investigate';

export interface BotHitUserData {
  kind: 'target';
  targetId: string;
  zone: HitZone;
}

export interface SharedBotAssets {
  torsoGeo: THREE.BufferGeometry;
  pelvisGeo: THREE.BufferGeometry;
  vestGeo: THREE.BufferGeometry;
  pouchGeo: THREE.BufferGeometry;
  packGeo: THREE.BufferGeometry;
  collarGeo: THREE.BufferGeometry;
  beltGeo: THREE.BufferGeometry;
  holsterGeo: THREE.BufferGeometry;
  neckGeo: THREE.BufferGeometry;
  headGeo: THREE.BufferGeometry;
  hairGeo: THREE.BufferGeometry;
  beretGeo: THREE.BufferGeometry;
  capBrimGeo: THREE.BufferGeometry;
  visorGeo: THREE.BufferGeometry;
  earpieceGeo: THREE.BufferGeometry;
  shoulderPadGeo: THREE.BufferGeometry;
  upperArmGeo: THREE.BufferGeometry;
  forearmGeo: THREE.BufferGeometry;
  handGeo: THREE.BufferGeometry;
  thighGeo: THREE.BufferGeometry;
  strapGeo: THREE.BufferGeometry;
  kneePadGeo: THREE.BufferGeometry;
  shinGeo: THREE.BufferGeometry;
  bootGeo: THREE.BufferGeometry;
  gunBodyGeo: THREE.BufferGeometry;
  gunMagGeo: THREE.BufferGeometry;
  sniperBarrelGeo: THREE.BufferGeometry;
  sniperScopeGeo: THREE.BufferGeometry;
  sniperBrakeGeo: THREE.BufferGeometry;
  diamondGeo: THREE.BufferGeometry;
  glintGeo: THREE.BufferGeometry;
  shieldGeo: THREE.BufferGeometry;
  spineDarkGearAgileGeo: THREE.BufferGeometry;
  spineDarkGearHeavyGeo: THREE.BufferGeometry;
  spineAccentRifleGeo: THREE.BufferGeometry;
  spineAccentSniperGeo: THREE.BufferGeometry;
  alphaHeadDarkGearGeo: THREE.BufferGeometry;
  bravoHeadDarkGearGeo: THREE.BufferGeometry;
  thighDarkGearLeftGeo: THREE.BufferGeometry;
  thighDarkGearRightGeo: THREE.BufferGeometry;
  sniperChassisMergedGeo: THREE.BufferGeometry;
  muzzleFlashGeo: THREE.BufferGeometry;
  contactAoGeo: THREE.BufferGeometry;

  clothBumpTex: THREE.CanvasTexture | null;
  muzzleFlashTex: THREE.CanvasTexture | null;
  contactAoTex: THREE.CanvasTexture | null;

  skinMat: THREE.MeshStandardMaterial;
  darkGearMat: THREE.MeshStandardMaterial;
  bootMat: THREE.MeshStandardMaterial;
  hairDarkMat: THREE.MeshStandardMaterial;
  hairBrownMat: THREE.MeshStandardMaterial;
  metalMat: THREE.MeshStandardMaterial;
  allyMarkerMat: THREE.MeshBasicMaterial;
  glintMat: THREE.MeshBasicMaterial;
  shieldMat: THREE.MeshBasicMaterial;
  muzzleFlashMat: THREE.MeshBasicMaterial;
  contactAoMat: THREE.MeshBasicMaterial;
  darkSteelMat: THREE.MeshStandardMaterial;
  dispose: () => void;
}

interface MergePart {
  geo: THREE.BufferGeometry;
  pos?: readonly [number, number, number];
  rot?: readonly [number, number, number];
  scale?: readonly [number, number, number];
}

function mergeStaticParts(parts: readonly MergePart[]): THREE.BufferGeometry {
  const tempGeos: THREE.BufferGeometry[] = [];
  const matrix = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const quat = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3();

  for (const part of parts) {
    const cloned = part.geo.index ? part.geo.toNonIndexed() : part.geo.clone();
    for (const attrName of Object.keys(cloned.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
        cloned.deleteAttribute(attrName);
      }
    }
    if (!cloned.attributes.normal) {
      cloned.computeVertexNormals();
    }
    if (!cloned.attributes.uv) {
      const count = cloned.attributes.position.count;
      cloned.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }

    pos.set(part.pos ? part.pos[0] : 0, part.pos ? part.pos[1] : 0, part.pos ? part.pos[2] : 0);
    euler.set(part.rot ? part.rot[0] : 0, part.rot ? part.rot[1] : 0, part.rot ? part.rot[2] : 0);
    quat.setFromEuler(euler);
    scale.set(
      part.scale ? part.scale[0] : 1,
      part.scale ? part.scale[1] : 1,
      part.scale ? part.scale[2] : 1,
    );
    matrix.compose(pos, quat, scale);
    cloned.applyMatrix4(matrix);
    tempGeos.push(cloned);
  }

  const merged = mergeGeometries(tempGeos, false);
  for (const g of tempGeos) g.dispose();
  if (!merged) {
    throw new Error('Failed to merge static bot sub-part geometries');
  }
  return merged;
}

function createRipstopBumpTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const cell = 16;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Plain cordura weave alternating warp and weft threads
      const warp = ((x >> 1) & 1) === 0;
      const weft = ((y >> 1) & 1) === 0;
      let h = warp === weft ? 118 : 138;

      // Subtle micro-relief inside each yarn strand
      const subX = x & 1;
      const subY = y & 1;
      h += warp ? (subX === 0 ? 10 : -8) : (subY === 0 ? 10 : -8);

      // Reinforced ripstop crosshatch grid every 16 px (tileable across 128 px)
      const gx = x % cell;
      const gy = y % cell;
      if (gx === 0 || gy === 0) {
        h += 58;
      } else if (gx === 1 || gy === 1) {
        h += 24;
      } else if (gx === cell - 1 || gy === cell - 1) {
        h -= 18;
      }

      // Deterministic wrap-safe fiber grain
      const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const frac = n - Math.floor(n);
      h += (frac - 0.5) * 20;

      const v = Math.max(0, Math.min(255, Math.round(h)));
      const idx = (y * size + x) * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

function createMuzzleFlashStarTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const half = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, size, size);

  // Soft outer amber halo
  const halo = ctx.createRadialGradient(half, half, 0, half, half, half);
  halo.addColorStop(0.0, 'rgba(255, 252, 232, 1.0)');
  halo.addColorStop(0.22, 'rgba(255, 224, 130, 0.92)');
  halo.addColorStop(0.5, 'rgba(255, 168, 56, 0.35)');
  halo.addColorStop(1.0, 'rgba(255, 120, 20, 0.0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, size, size);

  // Layered radial star spikes (4 primary + 4 secondary)
  ctx.save();
  ctx.translate(half, half);
  const spikeCount = 8;
  for (let i = 0; i < spikeCount; i++) {
    const isPrimary = i % 2 === 0;
    const len = isPrimary ? half * 0.96 : half * 0.68;
    const width = isPrimary ? 5.2 : 3.2;
    const angle = (i / spikeCount) * Math.PI * 2;
    ctx.save();
    ctx.rotate(angle);
    const grad = ctx.createLinearGradient(0, 0, len, 0);
    grad.addColorStop(0.0, 'rgba(255, 255, 240, 0.95)');
    grad.addColorStop(0.45, 'rgba(255, 214, 110, 0.65)');
    grad.addColorStop(1.0, 'rgba(255, 145, 40, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -width * 0.5);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, width * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createContactAoTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const data = img.data;
  const half = (size - 1) * 0.5;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const dist = Math.min(1, Math.hypot(dx, dy));
      const t = 1 - dist;
      // Smoothstep radial fade from 0.48 opacity at center to 0.0 at edge
      const falloff = t * t * (3 - 2 * t);
      const idx = (y * size + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(falloff * 0.48 * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function applyFresnelRim(
  mat: THREE.MeshStandardMaterial,
  rimHex: number,
  strength: number,
  power = 2.8,
): void {
  const rimColor = new THREE.Color(rimHex);
  mat.customProgramCacheKey = () => 'ds-fresnel-rim-v1';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimColor };
    shader.uniforms.uRimStrength = { value: strength };
    shader.uniforms.uRimPower = { value: power };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform float uRimPower;`,
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 dsRimN = normalize(normal);
vec3 dsRimV = normalize(vViewPosition);
float dsRim = pow(1.0 - clamp(abs(dot(dsRimN, dsRimV)), 0.0, 1.0), uRimPower);
gl_FragColor.rgb += uRimColor * dsRim * uRimStrength;
#include <dithering_fragment>`,
      );
  };
}

function normalizeExtrudeUVs(geo: THREE.BufferGeometry, repeatsPerMeter = 3.2): void {
  const uv = geo.attributes.uv;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * repeatsPerMeter, uv.getY(i) * repeatsPerMeter);
  }
  uv.needsUpdate = true;
}

function createBeveledShapeGeo(
  pointsXY: readonly (readonly [number, number])[],
  depth: number,
  bevel: number,
  bevelSegments = 1,
  uvScale = 3.0,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pointsXY[0][0], pointsXY[0][1]);
  for (let i = 1; i < pointsXY.length; i++) {
    shape.lineTo(pointsXY[i][0], pointsXY[i][1]);
  }
  shape.closePath();

  const innerDepth = Math.max(0.004, depth - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments,
    curveSegments: 5,
  });
  normalizeExtrudeUVs(geo, uvScale);
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Extrudes a 2D side profile expressed in bot-forward (+Z, +Y) coordinates
 * centered across X thickness.
 */
function createBeveledProfileZYGeo(
  pointsZY: readonly (readonly [number, number])[],
  widthX: number,
  bevel: number,
  bevelSegments = 1,
  uvScale = 3.0,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-pointsZY[0][0], pointsZY[0][1]);
  for (let i = 1; i < pointsZY.length; i++) {
    shape.lineTo(-pointsZY[i][0], pointsZY[i][1]);
  }
  shape.closePath();

  const innerDepth = Math.max(0.003, widthX - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments,
    curveSegments: 5,
  });
  normalizeExtrudeUVs(geo, uvScale);
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.rotateY(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Extrudes a solid thick curved arc wrapping symmetrically around +Z.
 */
function createCurvedArcShellGeo(
  innerR: number,
  outerR: number,
  halfAngle: number,
  height: number,
  bevel = 0.003,
  segments = 8,
  bevelSegments = 1,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i <= segments; i++) {
    const t = -halfAngle + (i / segments) * (halfAngle * 2);
    const x = Math.sin(t) * outerR;
    const y = Math.cos(t) * outerR;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = segments; i >= 0; i--) {
    const t = -halfAngle + (i / segments) * (halfAngle * 2);
    shape.lineTo(Math.sin(t) * innerR, Math.cos(t) * innerR);
  }
  shape.closePath();

  const innerHeight = Math.max(0.003, height - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerHeight,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments,
    curveSegments: 4,
  });
  normalizeExtrudeUVs(geo, 4.0);
  geo.translate(0, 0, -innerHeight * 0.5);
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

function buildPlateCarrierParts(widthScale: number): { geo: THREE.BufferGeometry; temps: THREE.BufferGeometry[] } {
  const temps: THREE.BufferGeometry[] = [];
  const track = (g: THREE.BufferGeometry) => {
    temps.push(g);
    return g;
  };

  // Chamfered octagonal SAPI front/back ballistic plates
  const plateGeo = track(
    createBeveledShapeGeo(
      [
        [-0.095, 0.165],
        [0.095, 0.165],
        [0.142, 0.115],
        [0.155, -0.105],
        [0.125, -0.158],
        [-0.125, -0.158],
        [-0.155, -0.105],
        [-0.142, 0.115],
      ],
      0.046,
      0.012,
      1,
      3.5,
    ),
  );
  // Subtle lower rib trim / admin flap across front plate
  const molleBarGeo = track(new THREE.BoxGeometry(0.26, 0.014, 0.014));
  const adminPanelGeo = track(
    createBeveledShapeGeo(
      [
        [-0.088, 0.042],
        [0.088, 0.042],
        [0.096, -0.024],
        [0.072, -0.042],
        [-0.072, -0.042],
        [-0.096, -0.024],
      ],
      0.024,
      0.006,
      1,
      4.0,
    ),
  );

  // Contoured curved shoulder yoke strap connecting front and back plates
  const shoulderStrapGeo = track(
    createBeveledProfileZYGeo(
      [
        [-0.132, 0.145],
        [-0.112, 0.198],
        [-0.045, 0.224],
        [0.048, 0.222],
        [0.118, 0.194],
        [0.136, 0.145],
        [0.104, 0.138],
        [0.082, 0.18],
        [0.036, 0.198],
        [-0.036, 0.199],
        [-0.082, 0.18],
        [-0.102, 0.138],
      ],
      0.068,
      0.008,
      1,
      4.0,
    ),
  );

  // Side cummerbund wrap bands
  const cummerbundBandGeo = track(
    createBeveledProfileZYGeo(
      [
        [-0.128, 0.028],
        [0.132, 0.028],
        [0.132, -0.028],
        [-0.128, -0.028],
      ],
      0.032,
      0.007,
      1,
      4.0,
    ),
  );
  const sidePouchGeo = track(
    createBeveledShapeGeo(
      [
        [-0.038, 0.056],
        [0.038, 0.056],
        [0.042, -0.046],
        [0.032, -0.056],
        [-0.032, -0.056],
        [-0.042, -0.046],
      ],
      0.048,
      0.009,
      1,
      4.0,
    ),
  );

  // Rounded chamfered chest mag pouches
  const chestPouchGeo = track(
    createBeveledShapeGeo(
      [
        [-0.038, 0.052],
        [0.038, 0.052],
        [0.042, -0.044],
        [0.03, -0.058],
        [-0.03, -0.058],
        [-0.042, -0.044],
      ],
      0.052,
      0.009,
      1,
      4.2,
    ),
  );
  const pouchFlapGeo = track(
    createBeveledShapeGeo(
      [
        [-0.042, 0.022],
        [0.042, 0.022],
        [0.038, -0.018],
        [0.0, -0.028],
        [-0.038, -0.018],
      ],
      0.056,
      0.007,
      1,
      4.2,
    ),
  );

  // Rounded chamfered tactical assault pack
  const packMainGeo = track(
    createBeveledShapeGeo(
      [
        [-0.095, 0.135],
        [0.095, 0.135],
        [0.125, 0.075],
        [0.122, -0.105],
        [0.098, -0.138],
        [-0.098, -0.138],
        [-0.122, -0.105],
        [-0.125, 0.075],
      ],
      0.108,
      0.024,
      1,
      3.0,
    ),
  );
  const packTopLidGeo = track(new THREE.CapsuleGeometry(0.046, 0.13, 2, 7));
  packTopLidGeo.rotateZ(Math.PI / 2);
  const packLowerPocketGeo = track(
    createBeveledShapeGeo(
      [
        [-0.088, 0.058],
        [0.088, 0.058],
        [0.098, -0.036],
        [0.076, -0.056],
        [-0.076, -0.056],
        [-0.098, -0.036],
      ],
      0.048,
      0.014,
      1,
      3.5,
    ),
  );
  const packSideTubeGeo = track(new THREE.CapsuleGeometry(0.028, 0.115, 2, 6));
  const packStrapGeo = track(new THREE.BoxGeometry(0.255, 0.018, 0.018));

  const wx = widthScale;
  const parts: MergePart[] = [
    // Front & rear ballistic plates
    { geo: plateGeo, pos: [0, 0.285, 0.136], scale: [wx, 1.0, 1.0], rot: [0.03, 0, 0] },
    { geo: plateGeo, pos: [0, 0.29, -0.132], scale: [wx, 1.0, 1.0], rot: [-0.02, 0, 0] },
    // Upper chest admin panel & horizontal MOLLE ribs
    { geo: adminPanelGeo, pos: [0, 0.375, 0.16], scale: [wx, 1.0, 1.0], rot: [-0.08, 0, 0] },
    { geo: molleBarGeo, pos: [0, 0.295, 0.164], scale: [wx, 1.0, 1.0] },
    { geo: molleBarGeo, pos: [0, 0.258, 0.164], scale: [wx, 1.0, 1.0] },
    // Shoulder yoke straps
    { geo: shoulderStrapGeo, pos: [-0.112 * wx, 0.285, 0.004], rot: [0, 0, 0.08] },
    { geo: shoulderStrapGeo, pos: [0.112 * wx, 0.285, 0.004], rot: [0, 0, -0.08] },
    // Side cummerbund wraps & side pouches
    { geo: cummerbundBandGeo, pos: [-0.168 * wx, 0.255, 0.002], rot: [0, 0.06, 0.06] },
    { geo: cummerbundBandGeo, pos: [-0.162 * wx, 0.188, 0.002], rot: [0, 0.06, 0.06] },
    { geo: cummerbundBandGeo, pos: [0.168 * wx, 0.255, 0.002], rot: [0, -0.06, -0.06] },
    { geo: cummerbundBandGeo, pos: [0.162 * wx, 0.188, 0.002], rot: [0, -0.06, -0.06] },
    { geo: sidePouchGeo, pos: [-0.186 * wx, 0.212, -0.015], rot: [0, Math.PI / 2, 0] },
    { geo: sidePouchGeo, pos: [0.186 * wx, 0.212, -0.015], rot: [0, -Math.PI / 2, 0] },
    // Slightly angled left & right chest magazine pouches + beveled flaps
    { geo: chestPouchGeo, pos: [-0.104 * wx, 0.19, 0.172], rot: [0.06, -0.18, 0.03] },
    { geo: pouchFlapGeo, pos: [-0.106 * wx, 0.232, 0.176], rot: [0.1, -0.18, 0.03] },
    { geo: chestPouchGeo, pos: [0.104 * wx, 0.19, 0.172], rot: [0.06, 0.18, -0.03] },
    { geo: pouchFlapGeo, pos: [0.106 * wx, 0.232, 0.176], rot: [0.1, 0.18, -0.03] },
    // Assault pack
    { geo: packMainGeo, pos: [0, 0.285, -0.198], scale: [0.96 + (wx - 1) * 0.4, 1.0, 1.0] },
    { geo: packTopLidGeo, pos: [0, 0.402, -0.196], scale: [1.0, 0.85, 1.1] },
    { geo: packLowerPocketGeo, pos: [0, 0.215, -0.248] },
    { geo: packSideTubeGeo, pos: [-0.128, 0.275, -0.192] },
    { geo: packSideTubeGeo, pos: [0.128, 0.275, -0.192] },
    { geo: packStrapGeo, pos: [0, 0.315, -0.256] },
  ];

  return { geo: mergeStaticParts(parts), temps };
}

function buildHeadsetAndGoggleFrameParts(): { parts: MergePart[]; temps: THREE.BufferGeometry[] } {
  const temps: THREE.BufferGeometry[] = [];
  const track = (g: THREE.BufferGeometry) => {
    temps.push(g);
    return g;
  };

  // Rounded tactical earcups hugging ears
  const earcupGeo = track(new THREE.SphereGeometry(0.044, 8, 6));
  earcupGeo.scale(0.54, 1.18, 0.92);
  const earRidgeGeo = track(new THREE.CylinderGeometry(0.026, 0.028, 0.016, 8));
  earRidgeGeo.rotateZ(Math.PI / 2);

  // Crown headband arch connecting earcups
  const headbandGeo = track(new THREE.TorusGeometry(0.129, 0.011, 5, 10, Math.PI));

  // Angled boom microphone curving from left earcup toward mouth
  const boomGeo = track(new THREE.CylinderGeometry(0.0045, 0.0055, 0.145, 6));
  const micTipGeo = track(new THREE.CapsuleGeometry(0.009, 0.012, 2, 6));

  // Thin goggle frame rims & elastic wrap-around strap (visor glass stays separate for headshot hide)
  const goggleRimGeo = track(createCurvedArcShellGeo(0.123, 0.142, 0.74, 0.01, 0, 7, 1));
  const goggleSideGeo = track(new THREE.BoxGeometry(0.018, 0.068, 0.022));
  const goggleStrapGeo = track(createCurvedArcShellGeo(0.125, 0.133, 2.38, 0.024, 0, 9, 1));
  goggleStrapGeo.rotateY(Math.PI);

  const parts: MergePart[] = [
    { geo: earcupGeo, pos: [-0.121, 0.16, -0.002], rot: [0.06, 0, -0.05] },
    { geo: earRidgeGeo, pos: [-0.14, 0.16, -0.002] },
    { geo: earcupGeo, pos: [0.121, 0.16, -0.002], rot: [0.06, 0, 0.05] },
    { geo: earRidgeGeo, pos: [0.14, 0.16, -0.002] },
    { geo: headbandGeo, pos: [0, 0.175, -0.006], rot: [-0.08, 0, 0] },
    { geo: boomGeo, pos: [-0.086, 0.126, 0.072], rot: [1.32, -0.48, -0.35] },
    { geo: micTipGeo, pos: [-0.036, 0.112, 0.132], rot: [0, 0.4, Math.PI / 2] },
    { geo: goggleRimGeo, pos: [0, 0.212, 0.005], scale: [0.96, 1.0, 1.02] },
    { geo: goggleRimGeo, pos: [0, 0.152, 0.005], scale: [0.96, 1.0, 1.02] },
    { geo: goggleSideGeo, pos: [-0.089, 0.182, 0.098], rot: [0, -0.74, 0] },
    { geo: goggleSideGeo, pos: [0.089, 0.182, 0.098], rot: [0, 0.74, 0] },
    { geo: goggleStrapGeo, pos: [0, 0.186, -0.004], scale: [0.95, 1.0, 1.0] },
  ];

  return { parts, temps };
}

function buildBravoHelmetGeo(): { geo: THREE.BufferGeometry; temps: THREE.BufferGeometry[] } {
  const temps: THREE.BufferGeometry[] = [];
  const track = (g: THREE.BufferGeometry) => {
    temps.push(g);
    return g;
  };

  // Sculpted high-cut ballistic helmet dome
  const domeGeo = track(new THREE.SphereGeometry(0.144, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56));
  domeGeo.scale(0.96, 0.94, 1.07);

  // Subtle flared rim collar wrapping around upper forehead & rear nape
  const frontRimGeo = track(createCurvedArcShellGeo(0.134, 0.149, 1.55, 0.022, 0.004, 9, 1));
  const rearSkirtGeo = track(createCurvedArcShellGeo(0.132, 0.151, 1.15, 0.056, 0.005, 8, 1));
  rearSkirtGeo.rotateY(Math.PI);

  // Front NVG mount shroud + side ARC rails
  const nvgMountGeo = track(
    createBeveledShapeGeo(
      [
        [-0.024, 0.026],
        [0.024, 0.026],
        [0.032, -0.018],
        [0.02, -0.028],
        [-0.02, -0.028],
        [-0.032, -0.018],
      ],
      0.018,
      0.004,
      1,
      4.0,
    ),
  );
  const arcRailGeo = track(createCurvedArcShellGeo(0.138, 0.15, 0.44, 0.014, 0, 5, 1));

  const headset = buildHeadsetAndGoggleFrameParts();
  temps.push(...headset.temps);

  const parts: MergePart[] = [
    ...headset.parts,
    { geo: domeGeo, pos: [0, 0.194, -0.008], rot: [-0.05, 0, 0] },
    { geo: frontRimGeo, pos: [0, 0.228, -0.004], scale: [0.96, 1.0, 1.03] },
    { geo: rearSkirtGeo, pos: [0, 0.194, -0.016], scale: [0.96, 1.0, 1.04], rot: [0.12, 0, 0] },
    { geo: nvgMountGeo, pos: [0, 0.264, 0.134], rot: [-0.34, 0, 0] },
    { geo: arcRailGeo, pos: [0.0, 0.224, -0.006], rot: [0, -Math.PI / 2, 0], scale: [1.0, 1.0, 0.96] },
    { geo: arcRailGeo, pos: [0.0, 0.224, -0.006], rot: [0, Math.PI / 2, 0], scale: [1.0, 1.0, 0.96] },
  ];

  return { geo: mergeStaticParts(parts), temps };
}

function buildSculptedBeretGeo(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.058),
    new THREE.Vector2(0.072, 0.056),
    new THREE.Vector2(0.128, 0.046),
    new THREE.Vector2(0.152, 0.024),
    new THREE.Vector2(0.146, -0.004),
    new THREE.Vector2(0.128, -0.026),
    new THREE.Vector2(0.124, -0.036),
    new THREE.Vector2(0.0, -0.036),
  ];
  return new THREE.LatheGeometry(pts, 12);
}

function buildSculptedBootGeo(): THREE.BufferGeometry {
  const temps: THREE.BufferGeometry[] = [];
  const track = (g: THREE.BufferGeometry) => {
    temps.push(g);
    return g;
  };

  // Thick lugged rubber outsole with heel notch and slight toe spring (bottom at y = -0.055)
  const soleGeo = track(
    createBeveledProfileZYGeo(
      [
        [-0.105, -0.055],
        [-0.026, -0.055],
        [-0.018, -0.041],
        [-0.002, -0.041],
        [0.006, -0.055],
        [0.095, -0.055],
        [0.132, -0.043],
        [0.132, -0.027],
        [0.098, -0.028],
        [-0.105, -0.028],
      ],
      0.118,
      0.006,
      1,
      4.0,
    ),
  );

  // Tapered leather vamp / instep curving from ankle down to toe box
  const upperGeo = track(
    createBeveledProfileZYGeo(
      [
        [-0.092, 0.052],
        [0.002, 0.052],
        [0.052, 0.014],
        [0.108, -0.004],
        [0.122, -0.032],
        [-0.098, -0.032],
      ],
      0.106,
      0.012,
      1,
      4.0,
    ),
  );

  // Rounded ergonomic toe cap & protective rubber bumper
  const toeCapGeo = track(new THREE.SphereGeometry(0.058, 8, 6));
  toeCapGeo.scale(1.0, 0.62, 1.15);

  // Heel counter stiffener cup
  const heelGeo = track(new THREE.CylinderGeometry(0.054, 0.059, 0.072, 8));

  // Padded ankle collar cuff wrapping the bottom of the shin
  const cuffGeo = track(new THREE.CylinderGeometry(0.068, 0.062, 0.056, 8));

  // Subtle boot lace bridge ribs
  const laceRibGeo = track(new THREE.BoxGeometry(0.064, 0.01, 0.012));

  const merged = mergeStaticParts([
    { geo: soleGeo, pos: [0, 0, 0] },
    { geo: upperGeo, pos: [0, 0, 0] },
    { geo: toeCapGeo, pos: [0, -0.018, 0.072] },
    { geo: heelGeo, pos: [0, -0.004, -0.048] },
    { geo: cuffGeo, pos: [0, 0.046, -0.044], rot: [0.06, 0, 0] },
    { geo: laceRibGeo, pos: [0, 0.022, 0.038], rot: [0.58, 0, 0] },
    { geo: laceRibGeo, pos: [0, 0.004, 0.06], rot: [0.58, 0, 0] },
  ]);

  for (const g of temps) g.dispose();
  return merged;
}

function buildMoldedKneePadGeo(): THREE.BufferGeometry {
  const temps: THREE.BufferGeometry[] = [];
  const track = (g: THREE.BufferGeometry) => {
    temps.push(g);
    return g;
  };

  const shellGeo = track(createCurvedArcShellGeo(0.064, 0.084, 0.72, 0.102, 0.005, 6, 1));
  const capGeo = track(new THREE.SphereGeometry(0.044, 8, 6));
  capGeo.scale(1.06, 1.02, 0.56);
  const ridgeGeo = track(createCurvedArcShellGeo(0.078, 0.09, 0.44, 0.018, 0, 5, 1));

  const merged = mergeStaticParts([
    { geo: shellGeo, pos: [0, 0, 0] },
    { geo: capGeo, pos: [0, 0, 0.076] },
    { geo: ridgeGeo, pos: [0, 0.032, 0.004] },
  ]);

  for (const g of temps) g.dispose();
  return merged;
}

function buildSculptedRifleGeo(): THREE.BufferGeometry {
  const temps: THREE.BufferGeometry[] = [];
  const track = (g: THREE.BufferGeometry) => {
    temps.push(g);
    return g;
  };

  // Chamfered receiver + stock silhouette in (+Z forward, +Y up)
  const receiverGeo = track(
    createBeveledProfileZYGeo(
      [
        [-0.14, -0.024],
        [-0.14, 0.048],
        [0.145, 0.048],
        [0.155, 0.028],
        [0.145, -0.022],
        [0.04, -0.028],
        [-0.11, -0.028],
      ],
      0.056,
      0.007,
      1,
      4.0,
    ),
  );
  // Contoured ergonomic buttstock with cheek rest & angled buttpad
  const stockGeo = track(
    createBeveledProfileZYGeo(
      [
        [-0.335, -0.078],
        [-0.345, 0.032],
        [-0.14, 0.044],
        [-0.138, -0.022],
        [-0.255, -0.036],
        [-0.31, -0.078],
      ],
      0.048,
      0.008,
      1,
      4.0,
    ),
  );
  // Vented tactical handguard shroud
  const handguardGeo = track(
    createBeveledProfileZYGeo(
      [
        [0.125, -0.016],
        [0.125, 0.046],
        [0.255, 0.044],
        [0.268, 0.026],
        [0.258, -0.014],
      ],
      0.046,
      0.008,
      1,
      4.0,
    ),
  );
  // Top picatinny spine strip
  const railGeo = track(new THREE.BoxGeometry(0.026, 0.012, 0.36));
  // Angled pistol grip & trigger guard loop
  const gripGeo = track(
    createBeveledProfileZYGeo(
      [
        [-0.088, -0.02],
        [-0.046, -0.02],
        [-0.072, -0.118],
        [-0.112, -0.112],
      ],
      0.032,
      0.005,
      1,
      4.0,
    ),
  );
  const triggerGuardGeo = track(new THREE.BoxGeometry(0.018, 0.01, 0.075));
  // Curved magazine
  const magGeo = track(
    createBeveledProfileZYGeo(
      [
        [0.032, -0.018],
        [0.092, -0.018],
        [0.118, -0.145],
        [0.062, -0.155],
      ],
      0.03,
      0.004,
      1,
      4.0,
    ),
  );
  // Cylindrical barrel & slotted muzzle device
  const barrelGeo = track(new THREE.CylinderGeometry(0.012, 0.014, 0.14, 8));
  barrelGeo.rotateX(Math.PI / 2);
  const muzzleDevGeo = track(new THREE.CylinderGeometry(0.018, 0.015, 0.062, 8));
  muzzleDevGeo.rotateX(Math.PI / 2);
  // Angled foregrip stub
  const foregripGeo = track(new THREE.CapsuleGeometry(0.014, 0.048, 2, 6));
  // Compact top optic housing + riser base
  const opticRiserGeo = track(new THREE.BoxGeometry(0.032, 0.024, 0.095));
  const opticHousingGeo = track(new THREE.CylinderGeometry(0.021, 0.021, 0.115, 8));
  opticHousingGeo.rotateX(Math.PI / 2);

  const merged = mergeStaticParts([
    { geo: receiverGeo, pos: [0, 0, 0] },
    { geo: stockGeo, pos: [0, 0, 0] },
    { geo: handguardGeo, pos: [0, 0, 0] },
    { geo: railGeo, pos: [0, 0.052, 0.06] },
    { geo: gripGeo, pos: [0, 0, 0] },
    { geo: triggerGuardGeo, pos: [0, -0.056, -0.025] },
    { geo: magGeo, pos: [0, 0, 0] },
    { geo: barrelGeo, pos: [0, 0.02, 0.285] },
    { geo: muzzleDevGeo, pos: [0, 0.02, 0.352] },
    { geo: foregripGeo, pos: [0, -0.044, 0.19], rot: [0.35, 0, 0] },
    { geo: opticRiserGeo, pos: [0, 0.064, -0.01] },
    { geo: opticHousingGeo, pos: [0, 0.088, -0.01] },
  ]);

  for (const g of temps) g.dispose();
  return merged;
}

function buildSculptedSniperChassisGeo(scopeGeo: THREE.BufferGeometry): THREE.BufferGeometry {
  const temps: THREE.BufferGeometry[] = [];
  const track = (g: THREE.BufferGeometry) => {
    temps.push(g);
    return g;
  };

  // Heavy chamfered receiver chassis
  const receiverGeo = track(
    createBeveledProfileZYGeo(
      [
        [-0.16, -0.036],
        [-0.16, 0.052],
        [0.24, 0.052],
        [0.25, 0.032],
        [0.24, -0.032],
        [-0.08, -0.038],
      ],
      0.068,
      0.008,
      1,
      3.5,
    ),
  );
  // Skeletonized adjustable sniper stock
  const strutTopGeo = track(new THREE.CylinderGeometry(0.011, 0.011, 0.25, 6));
  strutTopGeo.rotateX(Math.PI / 2);
  const strutBotGeo = track(new THREE.CylinderGeometry(0.01, 0.01, 0.24, 6));
  strutBotGeo.rotateX(Math.PI / 2);
  const cheekRiserGeo = track(
    createBeveledShapeGeo(
      [
        [-0.024, 0.018],
        [0.024, 0.018],
        [0.026, -0.018],
        [-0.026, -0.018],
      ],
      0.125,
      0.006,
      1,
      4.0,
    ),
  );
  const buttpadGeo = track(
    createBeveledProfileZYGeo(
      [
        [-0.435, -0.085],
        [-0.435, 0.042],
        [-0.398, 0.042],
        [-0.398, -0.085],
      ],
      0.064,
      0.008,
      1,
      4.0,
    ),
  );
  const monopodGeo = track(new THREE.CylinderGeometry(0.01, 0.01, 0.068, 6));
  // Pistol grip
  const gripGeo = track(
    createBeveledProfileZYGeo(
      [
        [-0.105, -0.032],
        [-0.056, -0.032],
        [-0.082, -0.132],
        [-0.126, -0.126],
      ],
      0.036,
      0.005,
      1,
      4.0,
    ),
  );
  // Detachable precision box magazine
  const magGeo = track(
    createBeveledProfileZYGeo(
      [
        [0.055, -0.028],
        [0.145, -0.028],
        [0.155, -0.125],
        [0.065, -0.125],
      ],
      0.04,
      0.005,
      1,
      4.0,
    ),
  );
  // Vented cylindrical forend shroud + folded bipod legs
  const shroudGeo = track(new THREE.CylinderGeometry(0.034, 0.037, 0.3, 8));
  shroudGeo.rotateX(Math.PI / 2);
  const bipodLegGeo = track(new THREE.CylinderGeometry(0.01, 0.01, 0.24, 6));
  bipodLegGeo.rotateX(Math.PI / 2);
  // Scope rings, enlarged objective bell, eyepiece, and elevation turret
  const ringGeo = track(new THREE.BoxGeometry(0.038, 0.048, 0.024));
  const bellGeo = track(new THREE.CylinderGeometry(0.036, 0.023, 0.11, 10));
  bellGeo.rotateX(Math.PI / 2);
  const eyepieceGeo = track(new THREE.CylinderGeometry(0.029, 0.025, 0.06, 8));
  eyepieceGeo.rotateX(Math.PI / 2);
  const turretGeo = track(new THREE.CylinderGeometry(0.014, 0.014, 0.028, 6));

  const merged = mergeStaticParts([
    { geo: receiverGeo, pos: [0, 0, 0] },
    { geo: strutTopGeo, pos: [0, 0.018, -0.28] },
    { geo: strutBotGeo, pos: [0, -0.052, -0.275] },
    { geo: cheekRiserGeo, pos: [0, 0.048, -0.275] },
    { geo: buttpadGeo, pos: [0, 0, 0] },
    { geo: monopodGeo, pos: [0, -0.088, -0.375] },
    { geo: gripGeo, pos: [0, 0, 0] },
    { geo: magGeo, pos: [0, 0, 0] },
    { geo: shroudGeo, pos: [0, 0.014, 0.37] },
    { geo: bipodLegGeo, pos: [-0.044, -0.032, 0.36], rot: [0, -0.06, 0] },
    { geo: bipodLegGeo, pos: [0.044, -0.032, 0.36], rot: [0, 0.06, 0] },
    { geo: scopeGeo, pos: [0, 0.095, 0.04] },
    { geo: ringGeo, pos: [0, 0.066, -0.03] },
    { geo: ringGeo, pos: [0, 0.066, 0.12] },
    { geo: bellGeo, pos: [0, 0.095, 0.215] },
    { geo: eyepieceGeo, pos: [0, 0.095, -0.105] },
    { geo: turretGeo, pos: [0, 0.126, 0.04] },
  ]);

  for (const g of temps) g.dispose();
  return merged;
}

export function createSharedBotAssets(): SharedBotAssets {
  const torsoGeo = new THREE.CapsuleGeometry(0.195, 0.28, 3, 10);
  const pelvisGeo = new THREE.CapsuleGeometry(0.155, 0.08, 3, 8);
  const vestGeo = createBeveledShapeGeo(
    [
      [-0.14, 0.175],
      [0.14, 0.175],
      [0.185, 0.115],
      [0.192, -0.135],
      [0.155, -0.178],
      [-0.155, -0.178],
      [-0.192, -0.135],
      [-0.185, 0.115],
    ],
    0.255,
    0.018,
    1,
    3.2,
  );
  const pouchGeo = createBeveledShapeGeo(
    [
      [-0.038, 0.052],
      [0.038, 0.052],
      [0.042, -0.046],
      [0.032, -0.055],
      [-0.032, -0.055],
      [-0.042, -0.046],
    ],
    0.052,
    0.008,
    1,
    4.2,
  );
  const packGeo = createBeveledShapeGeo(
    [
      [-0.095, 0.135],
      [0.095, 0.135],
      [0.12, 0.08],
      [0.118, -0.105],
      [0.095, -0.135],
      [-0.095, -0.135],
      [-0.118, -0.105],
      [-0.12, 0.08],
    ],
    0.11,
    0.022,
    1,
    3.0,
  );
  const collarGeo = new THREE.TorusGeometry(0.125, 0.036, 6, 12);
  collarGeo.rotateX(Math.PI / 2);
  const beltGeo = new THREE.CylinderGeometry(0.175, 0.18, 0.072, 12);
  const holsterGeo = createBeveledShapeGeo(
    [
      [-0.034, 0.076],
      [0.034, 0.076],
      [0.036, -0.048],
      [0.024, -0.078],
      [-0.024, -0.078],
      [-0.036, -0.048],
    ],
    0.105,
    0.01,
    1,
    4.0,
  );

  const neckGeo = new THREE.CylinderGeometry(0.055, 0.064, 0.11, 8);
  const headGeo = new THREE.SphereGeometry(0.128, 12, 9);
  const hairGeo = new THREE.SphereGeometry(0.132, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const beretGeo = buildSculptedBeretGeo();
  const capBrimGeo = createCurvedArcShellGeo(0.088, 0.168, 0.62, 0.014, 0.002, 8, 1);
  const visorGeo = createCurvedArcShellGeo(0.124, 0.136, 0.72, 0.056, 0.003, 9, 1);
  const earpieceGeo = new THREE.SphereGeometry(0.038, 8, 6);
  earpieceGeo.scale(0.54, 1.15, 0.9);

  const shoulderPadGeo = new THREE.SphereGeometry(0.088, 8, 6);
  const upperArmGeo = new THREE.CapsuleGeometry(0.056, 0.19, 3, 8);
  const forearmGeo = new THREE.CapsuleGeometry(0.048, 0.18, 3, 8);
  const handGeo = new THREE.SphereGeometry(0.048, 8, 6);

  const thighGeo = new THREE.CapsuleGeometry(0.086, 0.24, 3, 10);
  const strapGeo = new THREE.CylinderGeometry(0.092, 0.092, 0.035, 10);
  const kneePadGeo = buildMoldedKneePadGeo();
  const shinGeo = new THREE.CapsuleGeometry(0.068, 0.24, 3, 10);
  const bootGeo = buildSculptedBootGeo();

  const gunBodyGeo = buildSculptedRifleGeo();
  const gunMagGeo = createBeveledProfileZYGeo(
    [
      [-0.032, 0.068],
      [0.03, 0.068],
      [0.044, -0.065],
      [-0.014, -0.072],
    ],
    0.038,
    0.005,
    1,
    4.0,
  );
  const sniperBarrelGeo = new THREE.CylinderGeometry(0.018, 0.023, 0.68, 8);
  sniperBarrelGeo.rotateX(Math.PI / 2);
  const sniperScopeGeo = new THREE.CylinderGeometry(0.026, 0.023, 0.28, 8);
  sniperScopeGeo.rotateX(Math.PI / 2);
  const sniperBrakeGeo = createBeveledShapeGeo(
    [
      [-0.026, 0.019],
      [0.026, 0.019],
      [0.03, 0.0],
      [0.026, -0.019],
      [-0.026, -0.019],
      [-0.03, 0.0],
    ],
    0.105,
    0.004,
    1,
    4.5,
  );

  const diamondGeo = new THREE.OctahedronGeometry(0.125, 0);
  const glintGeo = new THREE.OctahedronGeometry(0.22, 0);
  const shieldGeo = new THREE.CylinderGeometry(0.46, 0.46, 1.8, 12, 1, true);

  // Pre-merged static same-material sub-parts shared across all bots
  const agileCarrier = buildPlateCarrierParts(0.94);
  const heavyCarrier = buildPlateCarrierParts(1.04);
  const spineDarkGearAgileGeo = agileCarrier.geo;
  const spineDarkGearHeavyGeo = heavyCarrier.geo;
  for (const g of agileCarrier.temps) g.dispose();
  for (const g of heavyCarrier.temps) g.dispose();

  const patchAccentGeo = createBeveledShapeGeo(
    [
      [-0.044, 0.018],
      [0.044, 0.018],
      [0.044, -0.018],
      [-0.044, -0.018],
    ],
    0.014,
    0.003,
    1,
    4.0,
  );
  const magBaseAccentGeo = new THREE.BoxGeometry(0.036, 0.018, 0.06);
  const opticAccentRingGeo = new THREE.TorusGeometry(0.023, 0.004, 5, 10);
  const sniperAccentBandGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.016, 8);
  sniperAccentBandGeo.rotateX(Math.PI / 2);

  const spineAccentRifleGeo = mergeStaticParts([
    { geo: pouchGeo, pos: [0, 0.19, 0.172], rot: [0.06, 0, 0] },
    { geo: collarGeo, pos: [0, 0.495, 0.005] },
    { geo: patchAccentGeo, pos: [0, 0.378, 0.176], rot: [-0.08, 0, 0] },
    { geo: magBaseAccentGeo, pos: [0.19, 0.102, 0.37], rot: [-0.22, 0, 0] },
    { geo: opticAccentRingGeo, pos: [0.19, 0.338, 0.255] },
  ]);
  const spineAccentSniperGeo = mergeStaticParts([
    { geo: pouchGeo, pos: [0, 0.19, 0.172], rot: [0.06, 0, 0] },
    { geo: collarGeo, pos: [0, 0.495, 0.005] },
    { geo: patchAccentGeo, pos: [0, 0.378, 0.176], rot: [-0.08, 0, 0] },
    { geo: magBaseAccentGeo, pos: [0.19, 0.128, 0.39], scale: [1.18, 1.1, 1.48] },
    { geo: sniperAccentBandGeo, pos: [0.19, 0.345, 0.235] },
    { geo: sniperBrakeGeo, pos: [0.19, 0.27, 1.2] },
  ]);
  patchAccentGeo.dispose();
  magBaseAccentGeo.dispose();
  opticAccentRingGeo.dispose();
  sniperAccentBandGeo.dispose();

  const alphaHeadsetPack = buildHeadsetAndGoggleFrameParts();
  const alphaHeadDarkGearGeo = mergeStaticParts(alphaHeadsetPack.parts);
  for (const g of alphaHeadsetPack.temps) g.dispose();

  const bravoHelmetPack = buildBravoHelmetGeo();
  const bravoHeadDarkGearGeo = bravoHelmetPack.geo;
  for (const g of bravoHelmetPack.temps) g.dispose();

  const thighDarkGearLeftGeo = mergeStaticParts([
    { geo: strapGeo, pos: [0, -0.22, 0] },
    { geo: pouchGeo, pos: [-0.098, -0.22, 0], rot: [0, Math.PI / 2, 0] },
  ]);
  const thighDarkGearRightGeo = mergeStaticParts([
    { geo: strapGeo, pos: [0, -0.22, 0] },
    { geo: holsterGeo, pos: [0.104, -0.2, 0], rot: [0.06, 0, 0] },
  ]);
  const sniperChassisMergedGeo = buildSculptedSniperChassisGeo(sniperScopeGeo);

  const flashPlaneGeo = new THREE.PlaneGeometry(0.28, 0.28);
  const muzzleFlashGeo = mergeStaticParts([
    { geo: flashPlaneGeo },
    { geo: flashPlaneGeo, rot: [0, Math.PI / 2, 0] },
    { geo: flashPlaneGeo, rot: [Math.PI / 2, 0, 0] },
  ]);
  flashPlaneGeo.dispose();

  const contactAoGeo = new THREE.PlaneGeometry(0.82, 0.82);
  contactAoGeo.rotateX(-Math.PI / 2);

  const clothBumpTex = createRipstopBumpTexture();
  const muzzleFlashTex = createMuzzleFlashStarTexture();
  const contactAoTex = createContactAoTexture();

  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xd4a582,
    roughness: 0.68,
    metalness: 0.02,
  });
  const darkGearMat = new THREE.MeshStandardMaterial({
    color: 0x262c31,
    roughness: 0.72,
    metalness: 0.22,
    ...(clothBumpTex ? { bumpMap: clothBumpTex, bumpScale: 0.0085 } : {}),
  });
  const bootMat = new THREE.MeshStandardMaterial({
    color: 0x1c2024,
    roughness: 0.64,
    metalness: 0.18,
  });
  const hairDarkMat = new THREE.MeshStandardMaterial({
    color: 0x1e2024,
    roughness: 0.85,
    metalness: 0.04,
  });
  const hairBrownMat = new THREE.MeshStandardMaterial({
    color: 0x4b3324,
    roughness: 0.82,
    metalness: 0.04,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x737d85,
    roughness: 0.34,
    metalness: 0.82,
  });
  const allyMarkerMat = new THREE.MeshBasicMaterial({
    color: 0x4de3ce,
    depthTest: true,
  });
  const glintMat = new THREE.MeshBasicMaterial({
    color: 0xfff8d6,
    transparent: true,
    opacity: 0.92,
  });
  const shieldMat = new THREE.MeshBasicMaterial({
    color: PALETTE.signalYellow,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const muzzleFlashMat = new THREE.MeshBasicMaterial({
    color: 0xffd97d,
    ...(muzzleFlashTex ? { map: muzzleFlashTex } : {}),
    transparent: true,
    opacity: 0.96,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const contactAoMat = new THREE.MeshBasicMaterial({
    ...(contactAoTex ? { map: contactAoTex } : {}),
    color: 0x091014,
    transparent: true,
    opacity: contactAoTex ? 1.0 : 0.35,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x2d343a,
    roughness: 0.38,
    metalness: 0.76,
  });

  const allGeos: THREE.BufferGeometry[] = [
    torsoGeo,
    pelvisGeo,
    vestGeo,
    pouchGeo,
    packGeo,
    collarGeo,
    beltGeo,
    holsterGeo,
    neckGeo,
    headGeo,
    hairGeo,
    beretGeo,
    capBrimGeo,
    visorGeo,
    earpieceGeo,
    shoulderPadGeo,
    upperArmGeo,
    forearmGeo,
    handGeo,
    thighGeo,
    strapGeo,
    kneePadGeo,
    shinGeo,
    bootGeo,
    gunBodyGeo,
    gunMagGeo,
    sniperBarrelGeo,
    sniperScopeGeo,
    sniperBrakeGeo,
    diamondGeo,
    glintGeo,
    shieldGeo,
    spineDarkGearAgileGeo,
    spineDarkGearHeavyGeo,
    spineAccentRifleGeo,
    spineAccentSniperGeo,
    alphaHeadDarkGearGeo,
    bravoHeadDarkGearGeo,
    thighDarkGearLeftGeo,
    thighDarkGearRightGeo,
    sniperChassisMergedGeo,
    muzzleFlashGeo,
    contactAoGeo,
  ];
  const allMats: THREE.Material[] = [
    skinMat,
    darkGearMat,
    bootMat,
    hairDarkMat,
    hairBrownMat,
    metalMat,
    allyMarkerMat,
    glintMat,
    shieldMat,
    muzzleFlashMat,
    contactAoMat,
    darkSteelMat,
  ];
  const allTexs: THREE.Texture[] = [];
  if (clothBumpTex) allTexs.push(clothBumpTex);
  if (muzzleFlashTex) allTexs.push(muzzleFlashTex);
  if (contactAoTex) allTexs.push(contactAoTex);

  return {
    torsoGeo,
    pelvisGeo,
    vestGeo,
    pouchGeo,
    packGeo,
    collarGeo,
    beltGeo,
    holsterGeo,
    neckGeo,
    headGeo,
    hairGeo,
    beretGeo,
    capBrimGeo,
    visorGeo,
    earpieceGeo,
    shoulderPadGeo,
    upperArmGeo,
    forearmGeo,
    handGeo,
    thighGeo,
    strapGeo,
    kneePadGeo,
    shinGeo,
    bootGeo,
    gunBodyGeo,
    gunMagGeo,
    sniperBarrelGeo,
    sniperScopeGeo,
    sniperBrakeGeo,
    diamondGeo,
    glintGeo,
    shieldGeo,
    spineDarkGearAgileGeo,
    spineDarkGearHeavyGeo,
    spineAccentRifleGeo,
    spineAccentSniperGeo,
    alphaHeadDarkGearGeo,
    bravoHeadDarkGearGeo,
    thighDarkGearLeftGeo,
    thighDarkGearRightGeo,
    sniperChassisMergedGeo,
    muzzleFlashGeo,
    contactAoGeo,
    clothBumpTex,
    muzzleFlashTex,
    contactAoTex,
    skinMat,
    darkGearMat,
    bootMat,
    hairDarkMat,
    hairBrownMat,
    metalMat,
    allyMarkerMat,
    glintMat,
    shieldMat,
    muzzleFlashMat,
    contactAoMat,
    darkSteelMat,
    dispose: () => {
      for (const g of allGeos) g.dispose();
      for (const m of allMats) m.dispose();
      for (const t of allTexs) t.dispose();
    },
  };
}

function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * Sculpted, articulated tactical operator entity for allies, enemies, Poliqon
 * targets, and the 3D lobby showcase. Features distinct Alpha (sea-teal &
 * navy cap/beret) vs Bravo (rust-crimson scarf/beret & urban recon gear)
 * silhouettes, layered plate-carrier vests, pouches, holsters, armored knee
 * pads, lace-up combat boots, detailed carried rifles, smooth knee-flex run
 * cycle, breathing idle, weapon recoil, and dramatic multi-stage death collapse.
 */
const BOT_WEAPON_MUZZLE_OFFSETS: Record<WeaponId, readonly [number, number, number]> = {
  qargi: [0, 0.04, 0.54],
  leylek: [0, 0.05, 0.86],
  awm: [0, 0.05, 0.84],
  burulgan: [0, 0.03, 0.44],
  caxmaq: [0, 0.03, 0.25],
  qarmaq: [0, 0, 0],
  qumbara: [0, 0, 0],
};

export class BotEntity {
  public readonly id: string;
  public readonly name: string;
  public readonly team: TeamId;
  public readonly role: BotRole;
  public readonly primaryWeaponId: WeaponId;
  public weaponId: WeaponId;
  public readonly characterId: CharacterId;
  public readonly headgearId: HeadgearId;
  public readonly maxHp: number;
  public headgearCharges: number;
  public readonly grenadeVariant: GrenadeVariantId;

  public readonly root = new THREE.Group();
  public readonly bodyPivot = new THREE.Group();
  private readonly glbVisualGroup = new THREE.Group();
  private readonly glbWeaponAnchor = new THREE.Group();
  private readonly glbWeaponCache = new Map<WeaponId, THREE.Group>();
  private glbWeaponLoadToken = 0;
  private glbInstance: ClonedCharacterInstance | null = null;
  private glbHeadgearCap: THREE.Mesh | null = null;
  private glbHeadgearBasePos = new THREE.Vector3();
  private glbHeadgearBaseRot = new THREE.Euler();
  private readonly proceduralVisualMeshes: THREE.Mesh[] = [];
  private readonly proceduralWeaponMeshes: THREE.Object3D[] = [];
  private disposed = false;
  public readonly headMesh: THREE.Mesh;
  public readonly visorMesh: THREE.Mesh;
  public readonly torsoMesh: THREE.Mesh;
  public readonly leftLeg: THREE.Mesh;
  public readonly rightLeg: THREE.Mesh;
  public readonly muzzlePoint = new THREE.Object3D();
  public readonly muzzleFlash: THREE.Mesh;
  public readonly glintMesh: THREE.Mesh | null = null;
  public readonly shieldMesh: THREE.Mesh;
  public readonly allyMarker: THREE.Mesh | null = null;
  public readonly hitMeshes: THREE.Mesh[];
  private readonly contactAoMesh: THREE.Mesh;
  private aoEnabled = true;

  public hp: number;
  public alive = true;
  public respawnTimer = 0;
  public spawnProtectionTimer = 0;
  public hitFlashTimer = 0;
  public bloodStainTimer = 0;
  public muzzleFlashTimer = 0;
  public downAngle = 0;
  public walkPhase = 0;
  public idlePhase = 0;
  public minimapRevealTimer = 0;

  // Player-parity locomotion & combat states (jump, crouch, sprint, melee, grenade)
  public jumpY = 0;
  public jumpVel = 0;
  public jumpCooldown = 0;
  public landSquash = 0;
  public isCrouching = false;
  public crouchBlend = 0;
  public crouchTimer = 0;
  public isSprinting = false;
  public meleeAnimTimer = 0;
  public meleeAnimDuration = 0.45;
  public throwAnimTimer = 0;
  public throwAnimDuration = 0.48;
  public primaryMagAmmo: number;
  public pistolMagAmmo: number = WEAPONS.caxmaq.magSize;
  public grenadesRemaining = 1;
  public grenadeCooldown = 0;

  // Navigation & AI state
  public state: BotAIState = 'patrol';
  public path: THREE.Vector3[] = [];
  public pathIndex = 0;
  public repathTimer = 0;
  public targetGoal: THREE.Vector3 | null = null;

  public currentEnemyId: string | null = null;
  public reactionTimer = 0;
  public shotsAtCurrentTarget = 0;
  public lastSeenPos: THREE.Vector3 | null = null;
  public lastSeenTimer = 0;
  public investigateTimer = 0;

  public magAmmo: number;
  public reloadTimer = 0;
  public fireCooldown = 0;
  public burstTimer = 0;
  public burstPauseTimer = 0;
  public strafeDir = 1;
  public strafeTimer = 0;
  public yaw = 0;

  public stuckCheckTimer = 0;
  public lastStuckPos = new THREE.Vector3();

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

  private deathProgress = 0;
  private deathHeadshot = false;
  private deathMeleeKnockback = false;
  private deathFallDir = 1;
  private deathKnockX = 0;
  private deathKnockZ = -1;
  private deathInitialized = false;
  private readonly droppedWeaponVel = new THREE.Vector3();
  private readonly droppedWeaponSpin = new THREE.Vector3();
  private droppedWeaponBounced = false;
  private droppedWeaponGrounded = false;
  private headgearPopped = false;
  private readonly headgearPopPos = new THREE.Vector3();
  private readonly headgearPopVel = new THREE.Vector3();
  private readonly headgearPopRot = new THREE.Vector3();
  private justLanded = false;
  private prevYaw = 0;
  private turnBank = 0;
  private hitFlinchTimer = 0;
  private hitFlinchSide = 1;
  private prevHitFlashTimer = 0;
  private prevMuzzleFlashTimer = 0;

  private readonly headMat: THREE.MeshStandardMaterial;
  private readonly torsoMat: THREE.MeshStandardMaterial;
  private readonly legMat: THREE.MeshStandardMaterial;
  private readonly accentMat: THREE.MeshStandardMaterial;
  private readonly visorMat: THREE.MeshStandardMaterial;

  constructor(
    id: string,
    name: string,
    team: TeamId,
    role: BotRole,
    assets: SharedBotAssets,
    characterId?: CharacterId,
    primaryWeaponOverride?: WeaponId,
    headgearOverride?: HeadgearId,
  ) {
    this.id = id;
    this.name = name;
    this.team = team;
    this.role = role;
    const h = hashId(id);
    this.primaryWeaponId =
      primaryWeaponOverride ??
      (role === 'sniper' ? (h % 2 === 0 ? 'awm' : 'leylek') : h % 3 === 1 ? 'burulgan' : 'qargi');
    this.weaponId = this.primaryWeaponId;
    this.magAmmo = WEAPONS[this.weaponId].magSize;
    this.primaryMagAmmo = WEAPONS[this.primaryWeaponId].magSize;
    this.pistolMagAmmo = WEAPONS.caxmaq.magSize;
    this.headgearId =
      headgearOverride ??
      (role === 'sniper' ? 'yellow_beret' : h % 5 === 0 ? 'red_beret' : h % 5 === 2 ? 'blue_beret' : 'helmet');
    const gear = getHeadgearById(this.headgearId);
    this.maxHp = MATCH_CONFIG.botMaxHp + gear.bonusHp;
    this.hp = this.maxHp;
    this.headgearCharges = gear.headshotBlockCharges;
    this.grenadeVariant = GRENADE_ORDER[h % GRENADE_ORDER.length];
    this.jumpCooldown = 1.5 + (h % 4) * 0.8;

    this.characterId = characterId ?? CHARACTER_ORDER[h % CHARACTER_ORDER.length];
    const isAgile = h % 2 === 1;
    this.idlePhase = (h % 628) * 0.01;
    this.deathFallDir = h % 2 === 0 ? 1 : -1;

    const primaryColor = team === 'alpha' ? PALETTE.sea : 0x2b3138;
    const accentColor = team === 'alpha' ? 0x4de3ce : PALETTE.rust;
    const pantsColor = team === 'alpha' ? 0x213b47 : 0x2e353d;
    const visorColor = team === 'alpha' ? 0x62f2df : PALETTE.visorGlass;

    const rimColor = team === 'alpha' ? 0x4de3ce : 0xff6e40;
    const rimStrength = team === 'alpha' ? 0.32 : 0.5;

    this.headMat = new THREE.MeshStandardMaterial({
      color: 0xd4a582,
      roughness: 0.68,
      metalness: 0.02,
    });
    this.torsoMat = new THREE.MeshStandardMaterial({
      color: primaryColor,
      roughness: 0.62,
      metalness: 0.18,
      ...(assets.clothBumpTex ? { bumpMap: assets.clothBumpTex, bumpScale: 0.006 } : {}),
    });
    this.legMat = new THREE.MeshStandardMaterial({
      color: pantsColor,
      roughness: 0.72,
      metalness: 0.12,
      ...(assets.clothBumpTex ? { bumpMap: assets.clothBumpTex, bumpScale: 0.006 } : {}),
    });
    this.accentMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      roughness: 0.5,
      metalness: 0.25,
    });
    applyFresnelRim(this.torsoMat, rimColor, rimStrength, 2.8);
    applyFresnelRim(this.accentMat, rimColor, rimStrength, 2.8);
    this.visorMat = new THREE.MeshStandardMaterial({
      color: visorColor,
      emissive: team === 'alpha' ? 0x16786a : 0x22687c,
      emissiveIntensity: 0.55,
      roughness: 0.1,
      metalness: 0.85,
    });

    this.root.add(this.bodyPivot);
    this.glbVisualGroup.name = `bot-glb-${this.characterId}`;
    this.bodyPivot.add(this.glbVisualGroup);
    this.glbWeaponAnchor.name = 'bot-glb-weapon-anchor';
    this.glbWeaponAnchor.position.set(-0.14, 1.24, 0.34);
    this.glbVisualGroup.add(this.glbWeaponAnchor);

    // Hips / pelvis root (standing hip height ~0.88 m)
    this.hipsPivot.position.set(0, 0.88, 0);
    this.bodyPivot.add(this.hipsPivot);

    const pelvis = new THREE.Mesh(assets.pelvisGeo, this.legMat);
    pelvis.rotation.z = Math.PI / 2;
    pelvis.scale.set(0.9, isAgile ? 0.96 : 1.04, 0.82);
    pelvis.castShadow = false;
    this.hipsPivot.add(pelvis);
    this.proceduralVisualMeshes.push(pelvis);

    const belt = new THREE.Mesh(assets.beltGeo, assets.darkGearMat);
    belt.position.y = 0.075;
    belt.scale.set(1.05, 1, 0.82);
    this.hipsPivot.add(belt);
    this.proceduralVisualMeshes.push(belt);

    // Spine & sculpted torso
    this.spinePivot.position.set(0, 0.09, 0);
    this.hipsPivot.add(this.spinePivot);

    this.torsoMesh = new THREE.Mesh(assets.torsoGeo, this.torsoMat);
    this.torsoMesh.position.y = 0.26;
    this.torsoMesh.scale.set(isAgile ? 0.94 : 1.04, 1.0, 0.78);
    this.torsoMesh.castShadow = true;
    this.torsoMesh.receiveShadow = true;
    this.torsoMesh.userData = { kind: 'target', targetId: id, zone: 'body' } satisfies BotHitUserData;
    this.spinePivot.add(this.torsoMesh);

    // Merged tactical plate-carrier vest + side pouches + backpack (1 draw call)
    const spineDarkGear = new THREE.Mesh(
      isAgile ? assets.spineDarkGearAgileGeo : assets.spineDarkGearHeavyGeo,
      assets.darkGearMat,
    );
    spineDarkGear.castShadow = false;
    this.spinePivot.add(spineDarkGear);
    this.proceduralVisualMeshes.push(spineDarkGear);

    // Merged team-colored accent gear (center pouch + collar + weapon mag [+ sniper brake])
    const spineAccent = new THREE.Mesh(
      role === 'sniper' ? assets.spineAccentSniperGeo : assets.spineAccentRifleGeo,
      this.accentMat,
    );
    this.spinePivot.add(spineAccent);
    this.proceduralVisualMeshes.push(spineAccent);

    // Head pivot + neck + sculpted head + beret/cap + hair + earpiece + glass visor
    this.headPivot.position.set(0, 0.51, 0.01);
    this.spinePivot.add(this.headPivot);

    const neck = new THREE.Mesh(assets.neckGeo, assets.skinMat);
    neck.position.y = 0.04;
    this.headPivot.add(neck);
    this.proceduralVisualMeshes.push(neck);

    this.headMesh = new THREE.Mesh(assets.headGeo, this.headMat);
    this.headMesh.position.y = 0.165;
    this.headMesh.scale.set(0.92, 1.08, 0.98);
    this.headMesh.castShadow = true;
    this.headMesh.userData = { kind: 'target', targetId: id, zone: 'head' } satisfies BotHitUserData;
    this.headPivot.add(this.headMesh);

    const hair = new THREE.Mesh(assets.hairGeo, isAgile ? assets.hairBrownMat : assets.hairDarkMat);
    hair.position.set(0, 0.18, -0.01);
    hair.scale.set(0.96, 1.06, 1.0);
    this.headPivot.add(hair);
    this.proceduralVisualMeshes.push(hair);

    // Distinct Alpha sculpted tilted beret + merged headset/goggle frame vs Bravo high-cut ballistic helmet + headset
    if (team === 'alpha') {
      const cap = new THREE.Mesh(assets.beretGeo, this.torsoMat);
      cap.position.set(0.025, 0.272, -0.006);
      cap.rotation.z = -0.2;
      cap.rotation.x = -0.08;
      cap.castShadow = false;
      this.headPivot.add(cap);
      this.proceduralVisualMeshes.push(cap);

      const alphaHeadGear = new THREE.Mesh(assets.alphaHeadDarkGearGeo, assets.darkGearMat);
      alphaHeadGear.castShadow = false;
      this.headPivot.add(alphaHeadGear);
      this.proceduralVisualMeshes.push(alphaHeadGear);
    } else {
      const headDarkGear = new THREE.Mesh(assets.bravoHeadDarkGearGeo, assets.darkGearMat);
      headDarkGear.castShadow = false;
      this.headPivot.add(headDarkGear);
      this.proceduralVisualMeshes.push(headDarkGear);
    }

    // Curved forehead brim peak
    const brim = new THREE.Mesh(assets.capBrimGeo, this.accentMat);
    brim.position.set(0, 0.232, 0.004);
    brim.scale.set(0.96, 1.0, 1.02);
    brim.rotation.x = 0.14;
    this.headPivot.add(brim);
    this.proceduralVisualMeshes.push(brim);

    // Curved glass tactical visor goggles (shatters on headshot while frame rim stays!)
    this.visorMesh = new THREE.Mesh(assets.visorGeo, this.visorMat);
    this.visorMesh.position.set(0, 0.182, 0.005);
    this.visorMesh.scale.set(0.96, 1.0, 1.02);
    this.visorMesh.userData = { kind: 'target', targetId: id, zone: 'head' } satisfies BotHitUserData;
    this.headPivot.add(this.visorMesh);
    this.proceduralVisualMeshes.push(this.visorMesh);

    // Left arm (supports rifle forend)
    const shX = isAgile ? 0.215 : 0.24;
    this.leftShoulderPivot.position.set(-shX, 0.44, 0.0);
    this.spinePivot.add(this.leftShoulderPivot);
    const lPad = new THREE.Mesh(assets.shoulderPadGeo, this.accentMat);
    lPad.scale.set(1.0, 0.78, 1.0);
    this.leftShoulderPivot.add(lPad);
    this.proceduralVisualMeshes.push(lPad);
    const lUpper = new THREE.Mesh(assets.upperArmGeo, this.torsoMat);
    lUpper.position.set(0, -0.145, 0);
    lUpper.castShadow = false;
    this.leftShoulderPivot.add(lUpper);
    this.proceduralVisualMeshes.push(lUpper);

    this.leftElbowPivot.position.set(0, -0.275, 0);
    this.leftShoulderPivot.add(this.leftElbowPivot);
    const lFore = new THREE.Mesh(assets.forearmGeo, assets.skinMat);
    lFore.position.set(0, -0.125, 0);
    lFore.castShadow = false;
    this.leftElbowPivot.add(lFore);
    this.proceduralVisualMeshes.push(lFore);
    const lHand = new THREE.Mesh(assets.handGeo, assets.darkGearMat);
    lHand.position.set(0, -0.245, 0);
    this.leftElbowPivot.add(lHand);
    this.proceduralVisualMeshes.push(lHand);

    // Right arm (holds rifle grip + detailed carried weapon)
    this.rightShoulderPivot.position.set(shX, 0.44, 0.0);
    this.spinePivot.add(this.rightShoulderPivot);
    const rPad = new THREE.Mesh(assets.shoulderPadGeo, this.accentMat);
    rPad.scale.set(1.0, 0.78, 1.0);
    this.rightShoulderPivot.add(rPad);
    this.proceduralVisualMeshes.push(rPad);
    const rUpper = new THREE.Mesh(assets.upperArmGeo, this.torsoMat);
    rUpper.position.set(0, -0.145, 0);
    rUpper.castShadow = false;
    this.rightShoulderPivot.add(rUpper);
    this.proceduralVisualMeshes.push(rUpper);

    this.rightElbowPivot.position.set(0, -0.275, 0);
    this.rightShoulderPivot.add(this.rightElbowPivot);
    const rFore = new THREE.Mesh(assets.forearmGeo, assets.skinMat);
    rFore.position.set(0, -0.125, 0);
    rFore.castShadow = false;
    this.rightElbowPivot.add(rFore);
    this.proceduralVisualMeshes.push(rFore);
    const rHand = new THREE.Mesh(assets.handGeo, assets.darkGearMat);
    rHand.position.set(0, -0.245, 0);
    this.rightElbowPivot.add(rHand);
    this.proceduralVisualMeshes.push(rHand);

    // Detailed carried weapon attached to torso aiming forward
    // Note: weapon magazine (and sniper brake) are merged into spineAccent for draw-call efficiency.
    const weaponGroup = new THREE.Group();
    weaponGroup.position.set(0.16, 0.24, 0.3);

    if (role === 'sniper') {
      const sniperChassis = new THREE.Mesh(assets.sniperChassisMergedGeo, assets.darkSteelMat);
      weaponGroup.add(sniperChassis);
      this.proceduralWeaponMeshes.push(sniperChassis);
      const barrel = new THREE.Mesh(assets.sniperBarrelGeo, assets.metalMat);
      barrel.position.set(0, 0.02, 0.56);
      weaponGroup.add(barrel);
      this.proceduralWeaponMeshes.push(barrel);
      this.muzzlePoint.position.set(0, 0.02, 0.99);

      if (team === 'bravo') {
        this.glintMesh = new THREE.Mesh(assets.glintGeo, assets.glintMat);
        this.glintMesh.position.set(0, 0.095, 0.275);
        this.glintMesh.visible = false;
        weaponGroup.add(this.glintMesh);
      }
    } else {
      const gunBody = new THREE.Mesh(assets.gunBodyGeo, assets.darkSteelMat);
      weaponGroup.add(gunBody);
      this.proceduralWeaponMeshes.push(gunBody);
      this.muzzlePoint.position.set(0, 0.02, 0.39);
    }

    this.muzzleFlash = new THREE.Mesh(assets.muzzleFlashGeo, assets.muzzleFlashMat);
    this.muzzleFlash.visible = false;
    this.muzzlePoint.add(this.muzzleFlash);
    weaponGroup.add(this.muzzlePoint);
    this.spinePivot.add(weaponGroup);

    // Left leg (hip -> thigh -> knee pad -> shin -> boot)
    this.leftHipPivot.position.set(-0.11, -0.02, 0);
    this.hipsPivot.add(this.leftHipPivot);
    this.leftLeg = new THREE.Mesh(assets.thighGeo, this.legMat);
    this.leftLeg.position.set(0, -0.21, 0);
    this.leftLeg.castShadow = true;
    this.leftLeg.userData = { kind: 'target', targetId: id, zone: 'leg' } satisfies BotHitUserData;
    this.leftHipPivot.add(this.leftLeg);
    const lThighGear = new THREE.Mesh(assets.thighDarkGearLeftGeo, assets.darkGearMat);
    this.leftHipPivot.add(lThighGear);
    this.proceduralVisualMeshes.push(lThighGear);

    this.leftKneePivot.position.set(0, -0.42, 0);
    this.leftHipPivot.add(this.leftKneePivot);
    const lKneePad = new THREE.Mesh(assets.kneePadGeo, this.accentMat);
    lKneePad.position.set(0, 0.0, 0.002);
    this.leftKneePivot.add(lKneePad);
    this.proceduralVisualMeshes.push(lKneePad);
    const lShin = new THREE.Mesh(assets.shinGeo, this.legMat);
    lShin.position.set(0, -0.21, 0);
    lShin.castShadow = true;
    this.leftKneePivot.add(lShin);
    this.proceduralVisualMeshes.push(lShin);
    const lBoot = new THREE.Mesh(assets.bootGeo, assets.bootMat);
    lBoot.position.set(0, -0.379, 0.045);
    lBoot.castShadow = false;
    this.leftKneePivot.add(lBoot);
    this.proceduralVisualMeshes.push(lBoot);

    // Right leg (hip -> thigh + holster -> knee pad -> shin -> boot)
    this.rightHipPivot.position.set(0.11, -0.02, 0);
    this.hipsPivot.add(this.rightHipPivot);
    this.rightLeg = new THREE.Mesh(assets.thighGeo, this.legMat);
    this.rightLeg.position.set(0, -0.21, 0);
    this.rightLeg.castShadow = true;
    this.rightLeg.userData = { kind: 'target', targetId: id, zone: 'leg' } satisfies BotHitUserData;
    this.rightHipPivot.add(this.rightLeg);
    const rThighGear = new THREE.Mesh(assets.thighDarkGearRightGeo, assets.darkGearMat);
    this.rightHipPivot.add(rThighGear);
    this.proceduralVisualMeshes.push(rThighGear);

    this.rightKneePivot.position.set(0, -0.42, 0);
    this.rightHipPivot.add(this.rightKneePivot);
    const rKneePad = new THREE.Mesh(assets.kneePadGeo, this.accentMat);
    rKneePad.position.set(0, 0.0, 0.002);
    this.rightKneePivot.add(rKneePad);
    this.proceduralVisualMeshes.push(rKneePad);
    const rShin = new THREE.Mesh(assets.shinGeo, this.legMat);
    rShin.position.set(0, -0.21, 0);
    rShin.castShadow = true;
    this.rightKneePivot.add(rShin);
    this.proceduralVisualMeshes.push(rShin);
    const rBoot = new THREE.Mesh(assets.bootGeo, assets.bootMat);
    rBoot.position.set(0, -0.379, 0.045);
    rBoot.castShadow = false;
    this.rightKneePivot.add(rBoot);
    this.proceduralVisualMeshes.push(rBoot);

    // Soft grounded contact ambient occlusion disc
    this.contactAoMesh = new THREE.Mesh(assets.contactAoGeo, assets.contactAoMat);
    this.contactAoMesh.position.y = 0.015;
    this.contactAoMesh.renderOrder = -1;
    this.root.add(this.contactAoMesh);

    // Spawn protection rim
    this.shieldMesh = new THREE.Mesh(assets.shieldGeo, assets.shieldMat);
    this.shieldMesh.position.y = 0.92;
    this.shieldMesh.visible = false;
    this.root.add(this.shieldMesh);

    if (team === 'alpha') {
      this.allyMarker = new THREE.Mesh(assets.diamondGeo, assets.allyMarkerMat);
      this.allyMarker.position.y = 2.12;
      this.root.add(this.allyMarker);
    }

    // Set aimed combat-ready arm posture
    this.applyAimPose(0);

    // Include key body hitbox parts (same contract as BotManager / Game raycaster)
    this.hitMeshes = [this.leftLeg, this.rightLeg, this.torsoMesh, this.headMesh];

    this.syncGlbMuzzleOffset();
    // Upgrade visual mesh to cached articulated GLB operator + real 3D GLB weapon
    if (typeof window !== 'undefined' && typeof fetch !== 'undefined') {
      this.attachCharacterGlb(team === 'alpha' ? 0x4de3ce : 0xff5538, team === 'alpha' ? 0.3 : 0.48);
      this.ensureGlbWeaponLoaded(this.weaponId);
    }
  }

  public triggerJump(): boolean {
    if (!this.alive || this.jumpY > 0.02 || this.jumpCooldown > 0) return false;
    this.jumpVel = 6.8;
    this.jumpCooldown = 3.2 + Math.random() * 2.4;
    this.isCrouching = false;
    this.crouchTimer = 0;
    return true;
  }

  public setActiveWeapon(id: WeaponId): void {
    if (id === this.weaponId) return;
    // Save current mag count cleanly before switching
    if (this.weaponId === this.primaryWeaponId) {
      this.primaryMagAmmo = this.magAmmo;
    } else if (this.weaponId === 'caxmaq') {
      this.pistolMagAmmo = this.magAmmo;
    }
    this.weaponId = id;
    if (id === this.primaryWeaponId) {
      this.magAmmo = this.primaryMagAmmo;
    } else if (id === 'caxmaq') {
      this.magAmmo = this.pistolMagAmmo;
    } else if (id === 'qumbara') {
      this.magAmmo = this.grenadesRemaining;
    } else {
      this.magAmmo = 0;
    }
    this.reloadTimer = 0;
    this.syncGlbMuzzleOffset();
    if (this.glintMesh && id !== 'leylek') {
      this.glintMesh.visible = false;
    }
    for (const [wid, grp] of this.glbWeaponCache.entries()) {
      grp.visible = wid === id;
    }
    if (typeof window !== 'undefined' && typeof fetch !== 'undefined') {
      this.ensureGlbWeaponLoaded(id);
    }
  }

  private syncGlbMuzzleOffset(): void {
    const off = BOT_WEAPON_MUZZLE_OFFSETS[this.weaponId];
    this.muzzlePoint.position.set(off[0], off[1], off[2]);
  }

  public consumeJustLanded(): boolean {
    if (!this.justLanded) return false;
    this.justLanded = false;
    return true;
  }

  private ensureGlbWeaponLoaded(id: WeaponId): void {
    const existing = this.glbWeaponCache.get(id);
    if (existing) {
      for (const [wid, grp] of this.glbWeaponCache.entries()) {
        grp.visible = wid === id;
      }
      return;
    }
    const token = ++this.glbWeaponLoadToken;
    void cloneBotWeapon(id, this.grenadeVariant).then((cloned) => {
      if (!cloned) return;
      if (this.disposed) return;
      cloned.visible = this.weaponId === id;
      this.glbWeaponCache.set(id, cloned);
      this.glbWeaponAnchor.add(cloned);
      // Hide procedural weapon blocks once real GLB weapon loads
      if (this.weaponId === id && token >= 0) {
        for (const m of this.proceduralWeaponMeshes) {
          m.visible = false;
        }
      }
    });
  }

  private attachCharacterGlb(rimHex: number, rimStrength: number): void {
    void loadCharacterInstance(this.characterId)
      .then((instance) => {
        if (!instance) return;
        if (this.disposed) {
          instance.dispose();
          return;
        }
        for (const mat of instance.materials) {
          applyFresnelRim(mat, rimHex, rimStrength, 2.8);
        }
        this.glbInstance = instance;
        this.glbVisualGroup.add(instance.root);
        // Reparent muzzlePoint onto the real 3D GLB weapon anchor so muzzle flashes fire from the barrel
        this.glbWeaponAnchor.add(this.muzzlePoint);
        this.syncGlbMuzzleOffset();

        // Hide native beret if operator equips helmet so headgear never doubles up
        const isBeret =
          this.headgearId === 'red_beret' ||
          this.headgearId === 'blue_beret' ||
          this.headgearId === 'yellow_beret';
        if (instance.nativeBeret) {
          instance.nativeBeret.visible = this.headgearId === 'red_beret';
        }
        // Attach simple visual tactical helmet/beret cap on headAnchor when available
        if (instance.rig?.headAnchor && this.headgearId !== 'none') {
          const capGeo = isBeret
            ? new THREE.CylinderGeometry(0.115, 0.102, 0.042, 12)
            : new THREE.SphereGeometry(0.118, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);
          const capColor =
            this.headgearId === 'red_beret'
              ? 0x9c1e26
              : this.headgearId === 'blue_beret'
                ? 0x1f5ea8
                : this.headgearId === 'yellow_beret'
                  ? 0xc99b18
                  : this.team === 'alpha'
                    ? 0x26444a
                    : 0x2d3238;
          const capMat = new THREE.MeshStandardMaterial({
            color: capColor,
            roughness: isBeret ? 0.88 : 0.62,
            metalness: isBeret ? 0.02 : 0.25,
          });
          const cap = new THREE.Mesh(capGeo, capMat);
          cap.position.set(isBeret ? -0.015 : 0, 0.055, -0.004);
          if (isBeret) {
            cap.rotation.z = 0.22;
            cap.visible = this.headgearId === 'red_beret' ? !instance.nativeBeret : true;
          }
          cap.castShadow = true;
          instance.rig.headAnchor.add(cap);
          this.glbHeadgearCap = cap;
          this.glbHeadgearBasePos.copy(cap.position);
          this.glbHeadgearBaseRot.copy(cap.rotation);
        }

        // Hide decorative procedural body meshes ONLY; keep hitMeshes visible=true for Three.js Raycaster
        // Expand invisible hitboxes to match full GLB operator silhouette (AYLA / TURAL / NƏRGİZ)
        for (const mesh of this.proceduralVisualMeshes) {
          mesh.visible = false;
        }
        for (const mat of [this.headMat, this.torsoMat, this.legMat]) {
          mat.colorWrite = false;
          mat.depthWrite = false;
        }
        this.headMesh.scale.set(1.48, 1.48, 1.48);
        this.torsoMesh.scale.set(1.38, 1.24, 1.32);
        this.leftLeg.scale.set(1.35, 1.65, 1.35);
        this.rightLeg.scale.set(1.35, 1.65, 1.35);
        for (const hm of this.hitMeshes) {
          hm.castShadow = false;
          hm.receiveShadow = false;
        }
      })
      .catch(() => {
        // Keep procedural bot silhouette if GLB fails to load
      });
  }

  public getPosition(): THREE.Vector3 {
    return this.root.position;
  }

  public getEyePosition(out: THREE.Vector3): THREE.Vector3 {
    const crouchDrop = this.crouchBlend * 0.42;
    return out.set(
      this.root.position.x,
      this.root.position.y + this.jumpY + BOT_CONFIG.eyeHeight - crouchDrop,
      this.root.position.z,
    );
  }

  public getHeadWorldPosition(out: THREE.Vector3): THREE.Vector3 {
    this.headPivot.updateWorldMatrix(true, false);
    this.headPivot.getWorldPosition(out);
    out.y += 0.28;
    return out;
  }

  public getForward(out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  public triggerHitFlash(duration = 0.14): void {
    this.hitFlashTimer = duration;
    this.prevHitFlashTimer = duration;
    this.bloodStainTimer = 3.6;
    this.hitFlinchTimer = 0.16;
    this.hitFlinchSide = -this.hitFlinchSide;
  }

  public setAmbientOcclusion(enabled: boolean): void {
    this.aoEnabled = enabled;
    this.contactAoMesh.visible = this.alive && this.aoEnabled;
  }

  public triggerDeath(
    headshot: boolean,
    meleeKnockback = false,
    impactFromPos?: THREE.Vector3,
  ): void {
    this.deathInitialized = true;
    this.deathProgress = 0;
    this.deathHeadshot = headshot;
    this.deathMeleeKnockback = meleeKnockback;

    if (impactFromPos) {
      const wx = this.root.position.x - impactFromPos.x;
      const wz = this.root.position.z - impactFromPos.z;
      const len = Math.hypot(wx, wz);
      if (len > 1e-4) {
        const nx = wx / len;
        const nz = wz / len;
        // Transform world knockback vector into bot local space (+Z = forward, +X = left)
        const cosY = Math.cos(this.yaw);
        const sinY = Math.sin(this.yaw);
        this.deathKnockX = nx * cosY - nz * sinY;
        this.deathKnockZ = nx * sinY + nz * cosY;
        this.deathFallDir = this.deathKnockX >= 0 ? 1 : -1;
      } else {
        this.deathKnockX = 0;
        this.deathKnockZ = -1;
        this.deathFallDir = Math.random() < 0.5 ? 1 : -1;
      }
    } else {
      this.deathKnockX = 0;
      this.deathKnockZ = -1;
      this.deathFallDir = Math.random() < 0.5 ? 1 : -1;
    }

    // Ballistic weapon drop launch
    this.droppedWeaponVel.set(
      this.deathKnockX * 0.9 + (Math.random() - 0.5) * 1.1,
      1.85 + Math.random() * 0.75,
      this.deathKnockZ * 0.8 + 0.65,
    );
    this.droppedWeaponSpin.set(
      2.6 + Math.random() * 2.2,
      (Math.random() - 0.5) * 3.8,
      (Math.random() < 0.5 ? -1 : 1) * (2.2 + Math.random() * 1.8),
    );
    this.droppedWeaponBounced = false;
    this.droppedWeaponGrounded = false;

    // Pop tactical headgear cap cleanly off on fatal headshot
    if (headshot && this.glbHeadgearCap) {
      this.headgearPopped = true;
      this.headgearPopPos.set(0, 1.66, 0);
      this.headgearPopVel.set(
        this.deathKnockX * 1.35 + (Math.random() - 0.5) * 0.6,
        2.6 + Math.random() * 0.8,
        this.deathKnockZ * 1.35 + (Math.random() - 0.5) * 0.6,
      );
      this.headgearPopRot.set(4.5, 2.2 * this.deathFallDir, 3.8 * this.deathFallDir);
      if (this.glbHeadgearCap.parent !== this.bodyPivot) {
        this.bodyPivot.add(this.glbHeadgearCap);
      }
      this.glbHeadgearCap.visible = true;
      this.glbHeadgearCap.position.copy(this.headgearPopPos);
    } else {
      this.headgearPopped = false;
    }

    this.contactAoMesh.visible = false;
    if (headshot) {
      this.visorMesh.visible = false;
    }
  }

  public resetAtSpawn(pos: readonly [number, number, number], lookAt: readonly [number, number, number]): void {
    this.root.position.set(pos[0], pos[1], pos[2]);
    this.lastStuckPos.set(pos[0], pos[1], pos[2]);
    this.yaw = Math.atan2(lookAt[0] - pos[0], lookAt[2] - pos[2]);
    this.prevYaw = this.yaw;
    this.turnBank = 0;
    this.root.rotation.y = this.yaw;

    this.hp = this.maxHp;
    this.headgearCharges = getHeadgearById(this.headgearId).headshotBlockCharges;
    this.alive = true;
    this.respawnTimer = 0;
    this.spawnProtectionTimer = MATCH_CONFIG.spawnProtectionSeconds;
    this.downAngle = 0;
    this.deathProgress = 0;
    this.deathInitialized = false;
    this.deathHeadshot = false;
    this.deathMeleeKnockback = false;
    this.deathKnockX = 0;
    this.deathKnockZ = -1;
    this.droppedWeaponVel.set(0, 0, 0);
    this.droppedWeaponSpin.set(0, 0, 0);
    this.droppedWeaponBounced = false;
    this.droppedWeaponGrounded = false;
    this.headgearPopped = false;
    if (this.glbHeadgearCap && this.glbInstance?.rig?.headAnchor) {
      if (this.glbHeadgearCap.parent !== this.glbInstance.rig.headAnchor) {
        this.glbInstance.rig.headAnchor.add(this.glbHeadgearCap);
      }
      this.glbHeadgearCap.position.copy(this.glbHeadgearBasePos);
      this.glbHeadgearCap.rotation.copy(this.glbHeadgearBaseRot);
      this.glbHeadgearCap.visible =
        this.headgearId === 'red_beret' ? !this.glbInstance.nativeBeret : this.headgearId !== 'none';
    }
    this.glbVisualGroup.position.set(0, 0, 0);
    this.glbVisualGroup.rotation.set(0, 0, 0);
    this.justLanded = false;
    this.hitFlashTimer = 0;
    this.prevHitFlashTimer = 0;
    this.bloodStainTimer = 0;
    this.hitFlinchTimer = 0;
    this.prevMuzzleFlashTimer = 0;

    this.jumpY = 0;
    this.jumpVel = 0;
    this.jumpCooldown = 1.5 + Math.random() * 2.0;
    this.landSquash = 0;
    this.isCrouching = false;
    this.crouchBlend = 0;
    this.crouchTimer = 0;
    this.isSprinting = false;
    this.meleeAnimTimer = 0;
    this.throwAnimTimer = 0;
    this.grenadesRemaining = 1;
    this.grenadeCooldown = 0;
    this.primaryMagAmmo = WEAPONS[this.primaryWeaponId].magSize;
    this.pistolMagAmmo = WEAPONS.caxmaq.magSize;
    this.setActiveWeapon(this.primaryWeaponId);
    this.magAmmo = this.primaryMagAmmo;

    this.bodyPivot.position.set(0, 0, 0);
    this.bodyPivot.rotation.set(0, 0, 0);
    this.hipsPivot.position.set(0, 0.88, 0);
    this.spinePivot.rotation.set(0, 0, 0);
    this.headPivot.rotation.set(0, 0, 0);
    this.leftHipPivot.rotation.set(0, 0, 0);
    this.rightHipPivot.rotation.set(0, 0, 0);
    this.leftKneePivot.rotation.set(0, 0, 0);
    this.rightKneePivot.rotation.set(0, 0, 0);
    this.applyAimPose(0);

    this.visorMesh.visible = !this.glbInstance;
    this.shieldMesh.visible = true;
    this.contactAoMesh.visible = this.aoEnabled;
    if (this.allyMarker) this.allyMarker.visible = true;
    if (this.glintMesh) this.glintMesh.visible = false;

    this.magAmmo = WEAPONS[this.weaponId].magSize;
    this.reloadTimer = 0;
    this.fireCooldown = 0;
    this.currentEnemyId = null;
    this.shotsAtCurrentTarget = 0;
    this.lastSeenPos = null;
    this.lastSeenTimer = 0;
    this.investigateTimer = 0;
    this.state = 'patrol';
    this.path = [];
    this.pathIndex = 0;
    this.repathTimer = 0;
    this.targetGoal = null;
    this.minimapRevealTimer = 0;
  }

  public updateVisuals(dt: number, moveSpeed: number): void {
    // Jump ballistic arc & landing compression squash
    if (this.jumpCooldown > 0) this.jumpCooldown = Math.max(0, this.jumpCooldown - dt);
    if (this.grenadeCooldown > 0) this.grenadeCooldown = Math.max(0, this.grenadeCooldown - dt);
    if (this.meleeAnimTimer > 0) this.meleeAnimTimer = Math.max(0, this.meleeAnimTimer - dt);
    if (this.throwAnimTimer > 0) this.throwAnimTimer = Math.max(0, this.throwAnimTimer - dt);
    if (this.jumpY > 0 || this.jumpVel > 0) {
      this.jumpVel -= 20.0 * dt;
      this.jumpY += this.jumpVel * dt;
      if (this.jumpY <= 0) {
        this.jumpY = 0;
        this.jumpVel = 0;
        this.landSquash = 1.0;
        this.justLanded = true;
      }
    }
    if (this.landSquash > 0) {
      this.landSquash = Math.max(0, this.landSquash - dt * 5.2);
    }

    // Smooth crouch interpolation
    const crouchTarget = this.isCrouching && this.jumpY <= 0.02 && this.alive ? 1 : 0;
    this.crouchBlend = THREE.MathUtils.lerp(this.crouchBlend, crouchTarget, Math.min(1, dt * 11));
    if (Math.abs(crouchTarget - this.crouchBlend) < 0.004) this.crouchBlend = crouchTarget;

    if (this.alive) {
      this.bodyPivot.position.y = this.jumpY;
      const aoScale = Math.max(0.45, 1 - this.jumpY * 0.25);
      this.contactAoMesh.scale.setScalar(aoScale);
    }

    this.contactAoMesh.visible = this.alive && this.aoEnabled;
    this.shieldMesh.visible = this.alive && this.spawnProtectionTimer > 0;
    // Detect direct external hitFlashTimer writes (e.g. from BotManager/Game)
    if (this.hitFlashTimer > this.prevHitFlashTimer + 0.001) {
      this.hitFlinchTimer = 0.16;
      this.hitFlinchSide = -this.hitFlinchSide;
      this.bloodStainTimer = Math.max(this.bloodStainTimer, 3.6);
    }
    if (this.bloodStainTimer > 0) {
      this.bloodStainTimer = Math.max(0, this.bloodStainTimer - dt);
    }
    const stainAmt = Math.min(1, this.bloodStainTimer / 3.6) * 0.45;
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
      const amt = this.hitFlashTimer / TARGET_CONFIG.hitFlashDuration;
      const intensity = Math.max(stainAmt, amt * 1.15);
      this.torsoMat.emissive.setHex(0xe00814);
      this.torsoMat.emissiveIntensity = intensity;
      this.headMat.emissive.setHex(0xff1422);
      this.headMat.emissiveIntensity = Math.max(stainAmt * 0.9, amt * 1.25);
      if (this.glbInstance) {
        for (const m of this.glbInstance.materials) {
          m.emissive.setHex(0xe00814);
          m.emissiveIntensity = intensity;
        }
      }
    } else if (stainAmt > 0.01) {
      this.torsoMat.emissive.setHex(0xb80610);
      this.torsoMat.emissiveIntensity = stainAmt;
      this.headMat.emissive.setHex(0xb80610);
      this.headMat.emissiveIntensity = stainAmt * 0.85;
      if (this.glbInstance) {
        for (const m of this.glbInstance.materials) {
          m.emissive.setHex(0xb80610);
          m.emissiveIntensity = stainAmt;
        }
      }
    } else {
      this.torsoMat.emissiveIntensity = 0;
      this.headMat.emissiveIntensity = 0;
      if (this.glbInstance) {
        for (const m of this.glbInstance.materials) {
          m.emissiveIntensity = 0;
        }
      }
    }
    this.prevHitFlashTimer = this.hitFlashTimer;

    if (this.muzzleFlashTimer > this.prevMuzzleFlashTimer + 0.001) {
      this.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;
      const baseScale = this.weaponId === 'leylek' ? 1.45 : this.weaponId === 'caxmaq' ? 0.85 : 0.98;
      this.muzzleFlash.scale.setScalar(baseScale * (0.85 + Math.random() * 0.35));
    }
    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dt);
      if (this.muzzleFlashTimer <= 0) this.muzzleFlash.visible = false;
    }
    this.prevMuzzleFlashTimer = this.muzzleFlashTimer;

    // Dramatic multi-stage articulated death collapse
    if (!this.alive) {
      if (!this.deathInitialized) {
        this.triggerDeath(false);
      }
      this.deathProgress = Math.min(1, this.deathProgress + dt * (this.deathHeadshot ? 2.65 : 2.15));
      const p = this.deathProgress;
      const easeOut = 1 - Math.pow(1 - p, 3);
      const buckle = Math.sin(Math.min(1, p * 1.45) * Math.PI);

      // Knees buckle then collapse flat; melee knockback drives a dynamic backward spin-launch
      this.hipsPivot.position.y = THREE.MathUtils.lerp(0.88, 0.16, easeOut);
      if (this.deathMeleeKnockback) {
        const arcLift = Math.sin(Math.min(1, p * 1.4) * Math.PI) * 0.14;
        this.bodyPivot.position.set(
          easeOut * 0.14 * this.deathFallDir,
          arcLift,
          -easeOut * 0.68,
        );
        this.bodyPivot.rotation.x = -easeOut * (Math.PI * 0.54);
        this.bodyPivot.rotation.y = easeOut * 0.72 * this.deathFallDir;
        this.bodyPivot.rotation.z = easeOut * 0.3 * this.deathFallDir;
      } else {
        this.bodyPivot.position.set(0, 0, 0);
        this.bodyPivot.rotation.x = -easeOut * (Math.PI * 0.48);
        this.bodyPivot.rotation.y = 0;
        this.bodyPivot.rotation.z = easeOut * 0.18 * this.deathFallDir;
      }

      this.leftHipPivot.rotation.x = buckle * (this.deathMeleeKnockback ? 0.72 : 0.55);
      this.rightHipPivot.rotation.x = buckle * (this.deathMeleeKnockback ? 0.48 : 0.35);
      this.leftKneePivot.rotation.x = buckle * 0.95 + easeOut * 0.25;
      this.rightKneePivot.rotation.x = buckle * 0.65 + easeOut * 0.18;

      // Head snaps back sharply on headshot or heavy melee impact
      this.headPivot.rotation.x =
        easeOut * (this.deathHeadshot ? -0.58 : this.deathMeleeKnockback ? -0.44 : -0.22);
      this.headPivot.rotation.y = easeOut * (this.deathMeleeKnockback ? 0.52 : 0.35) * this.deathFallDir;

      // Arms splay naturally outward as operator falls
      const armSpread = this.deathMeleeKnockback ? 0.88 : 0.72;
      this.leftShoulderPivot.rotation.set(-0.3 * (1 - easeOut), 0, -easeOut * armSpread);
      this.leftElbowPivot.rotation.set(-0.9 * (1 - easeOut) - 0.35 * easeOut, 0, 0);
      this.rightShoulderPivot.rotation.set(-0.35 * (1 - easeOut), 0, easeOut * (armSpread - 0.06));
      this.rightElbowPivot.rotation.set(-0.85 * (1 - easeOut) - 0.25 * easeOut, 0, 0);

      if (this.glintMesh) this.glintMesh.visible = false;
      if (this.allyMarker) this.allyMarker.visible = false;
      if (this.glbInstance?.rig) {
        applyOperatorCombatPose(this.glbInstance.rig, {
          weaponId: this.weaponId,
          moveSpeed: 0,
          walkPhase: this.walkPhase,
          idlePhase: this.idlePhase,
          alive: false,
          deathProgress: this.deathProgress,
          deathHeadshot: this.deathHeadshot,
          deathMeleeKnockback: this.deathMeleeKnockback,
          deathFallDir: this.deathFallDir,
        });
        const kbDist = easeOut * (this.deathMeleeKnockback ? 0.72 : this.deathHeadshot ? 0.32 : 0.22);
        const arcLift = this.deathMeleeKnockback ? Math.sin(Math.min(1, p * 1.35) * Math.PI) * 0.14 : 0;
        this.glbVisualGroup.position.set(
          this.deathKnockX * kbDist,
          arcLift,
          this.deathKnockZ * kbDist,
        );
        this.glbVisualGroup.rotation.set(0, this.deathMeleeKnockback ? easeOut * 0.38 * this.deathFallDir : 0, 0);
        this.glbVisualGroup.scale.set(1, 1, 1);

        // Ballistic weapon drop onto the floor
        if (!this.droppedWeaponGrounded) {
          this.droppedWeaponVel.y -= 18.0 * dt;
          this.glbWeaponAnchor.position.addScaledVector(this.droppedWeaponVel, dt);
          this.glbWeaponAnchor.rotation.x += this.droppedWeaponSpin.x * dt;
          this.glbWeaponAnchor.rotation.y += this.droppedWeaponSpin.y * dt;
          this.glbWeaponAnchor.rotation.z += this.droppedWeaponSpin.z * dt;
          if (this.glbWeaponAnchor.position.y <= 0.06) {
            this.glbWeaponAnchor.position.y = 0.06;
            if (!this.droppedWeaponBounced && Math.abs(this.droppedWeaponVel.y) > 1.2) {
              this.droppedWeaponBounced = true;
              this.droppedWeaponVel.y = Math.abs(this.droppedWeaponVel.y) * 0.32;
              this.droppedWeaponVel.x *= 0.45;
              this.droppedWeaponVel.z *= 0.45;
              this.droppedWeaponSpin.multiplyScalar(0.4);
            } else {
              this.droppedWeaponGrounded = true;
              this.droppedWeaponVel.set(0, 0, 0);
              this.droppedWeaponSpin.set(0, 0, 0);
              this.glbWeaponAnchor.rotation.x = Math.PI * 0.48;
            }
          }
        }
      } else {
        this.glbVisualGroup.position.set(0, 0, 0);
        this.glbVisualGroup.rotation.set(0, 0, 0);
        this.glbVisualGroup.scale.set(1, 1, 1);
      }

      // Popped tactical headgear ballistic arc on headshot
      if (this.headgearPopped && this.glbHeadgearCap) {
        if (this.headgearPopPos.y > 0.06 || this.headgearPopVel.y > 0) {
          this.headgearPopVel.y -= 18.0 * dt;
          this.headgearPopPos.addScaledVector(this.headgearPopVel, dt);
          this.glbHeadgearCap.rotation.x += this.headgearPopRot.x * dt;
          this.glbHeadgearCap.rotation.y += this.headgearPopRot.y * dt;
          this.glbHeadgearCap.rotation.z += this.headgearPopRot.z * dt;
          if (this.headgearPopPos.y <= 0.06) {
            this.headgearPopPos.y = 0.06;
            if (Math.abs(this.headgearPopVel.y) > 1.1) {
              this.headgearPopVel.y = Math.abs(this.headgearPopVel.y) * 0.28;
              this.headgearPopVel.x *= 0.45;
              this.headgearPopVel.z *= 0.45;
              this.headgearPopRot.multiplyScalar(0.35);
            } else {
              this.headgearPopVel.set(0, 0, 0);
              this.headgearPopRot.set(0, 0, 0);
            }
          }
          this.glbHeadgearCap.position.copy(this.headgearPopPos);
        }
      }
      return;
    }

    this.idlePhase += dt * 2.2;
    const recoilKick = this.muzzleFlashTimer > 0 ? 0.14 : 0;

    // Smooth lateral banking into turns
    let dyaw = this.yaw - this.prevYaw;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    this.prevYaw = this.yaw;
    const turnRate = dt > 1e-4 ? dyaw / dt : 0;
    const targetBank =
      moveSpeed > 0.25
        ? THREE.MathUtils.clamp(-turnRate * 0.032 * Math.min(1, moveSpeed / 4.2), -0.11, 0.11)
        : 0;
    this.turnBank = THREE.MathUtils.lerp(this.turnBank, targetBank, Math.min(1, dt * 10));

    let lateralLean = this.turnBank;

    if (moveSpeed > 0.25) {
      // Smooth athletic walk/sprint cycle with knee flexion, hip bounce & torso twist
      const speedNorm = Math.min(1, moveSpeed / 5.4);
      const sprintBoost = moveSpeed > 4.0 ? Math.min(1, (moveSpeed - 4.0) / 2.2) : 0;
      this.walkPhase += dt * (4.2 + moveSpeed * (1.42 + sprintBoost * 0.18));
      const s = Math.sin(this.walkPhase);
      const c = Math.cos(this.walkPhase);

      const hipSwing = s * (0.42 + speedNorm * 0.22 + sprintBoost * 0.1);
      this.leftHipPivot.rotation.x = hipSwing;
      this.rightHipPivot.rotation.x = -hipSwing;

      // Trailing leg bends smoothly at the knee
      const kneeAmp = 0.72 * speedNorm + sprintBoost * 0.18;
      this.leftKneePivot.rotation.x = Math.max(0.08, -c * kneeAmp);
      this.rightKneePivot.rotation.x = Math.max(0.08, c * kneeAmp);

      // Pelvis bounce + crouch drop + sprint forward lean + counter-rotating torso twist
      const crouchDrop = this.crouchBlend * 0.34;
      this.hipsPivot.position.y =
        0.87 - crouchDrop - this.landSquash * 0.1 + Math.abs(c) * (0.055 * speedNorm + sprintBoost * 0.02);
      this.spinePivot.rotation.x = 0.12 * speedNorm + 0.075 * sprintBoost - recoilKick * 0.3;
      this.spinePivot.rotation.y = -s * (0.11 * speedNorm + 0.04 * sprintBoost);
      lateralLean += s * 0.028 * speedNorm + s * 0.015 * sprintBoost;
      this.headPivot.rotation.x = -(0.06 * speedNorm + 0.04 * sprintBoost);
      this.headPivot.rotation.y = s * (0.06 * speedNorm + 0.025 * sprintBoost);
      this.applyAimPose(recoilKick + s * (0.045 * speedNorm + 0.02 * sprintBoost));
    } else {
      // Crisp combat-ready breathing & subtle target-scan head motion
      const breathe = Math.sin(this.idlePhase);
      const crouchDrop = this.crouchBlend * 0.36;
      this.hipsPivot.position.y = THREE.MathUtils.lerp(
        this.hipsPivot.position.y,
        0.87 - crouchDrop - this.landSquash * 0.1,
        dt * 10,
      );
      this.leftHipPivot.rotation.x = THREE.MathUtils.lerp(this.leftHipPivot.rotation.x, -0.06, dt * 8);
      this.rightHipPivot.rotation.x = THREE.MathUtils.lerp(this.rightHipPivot.rotation.x, 0.08, dt * 8);
      this.leftKneePivot.rotation.x = THREE.MathUtils.lerp(this.leftKneePivot.rotation.x, 0.1, dt * 8);
      this.rightKneePivot.rotation.x = THREE.MathUtils.lerp(this.rightKneePivot.rotation.x, 0.1, dt * 8);
      this.spinePivot.rotation.x = breathe * 0.018 - recoilKick * 0.35;
      this.spinePivot.rotation.y = THREE.MathUtils.lerp(this.spinePivot.rotation.y, 0, dt * 8);
      this.headPivot.rotation.x = -breathe * 0.015;
      this.headPivot.rotation.y = Math.sin(this.idlePhase * 0.55) * 0.09;
      this.applyAimPose(recoilKick + breathe * 0.012);
    }

    // Snappy hit-flinch stagger kick layered on top of locomotion/idle pose + turn bank
    this.spinePivot.rotation.z = lateralLean;
    if (this.hitFlinchTimer > 0) {
      this.hitFlinchTimer = Math.max(0, this.hitFlinchTimer - dt);
      const flinch = Math.sin((this.hitFlinchTimer / 0.16) * Math.PI);
      this.spinePivot.rotation.x -= flinch * 0.3;
      this.headPivot.rotation.x -= flinch * 0.42;
      this.spinePivot.rotation.z += flinch * 0.11 * this.hitFlinchSide;
    }

    if (this.glbInstance) {
      if (this.glbInstance.rig) {
        const reloadDur = Math.max(0.1, WEAPONS[this.weaponId].reloadTime);
        const reloadProgress =
          this.reloadTimer > 0 ? 1 - Math.min(1, this.reloadTimer / reloadDur) : 0;
        const meleeProgress =
          this.meleeAnimTimer > 0 ? 1 - this.meleeAnimTimer / Math.max(0.1, this.meleeAnimDuration) : 0;
        const throwProgress =
          this.throwAnimTimer > 0 ? 1 - this.throwAnimTimer / Math.max(0.1, this.throwAnimDuration) : 0;
        const flinch =
          this.hitFlinchTimer > 0 ? Math.sin((this.hitFlinchTimer / 0.16) * Math.PI) : 0;

        applyOperatorCombatPose(this.glbInstance.rig, {
          weaponId: this.weaponId,
          moveSpeed,
          isSprinting: this.isSprinting,
          isCrouching: this.isCrouching,
          crouchBlend: this.crouchBlend,
          isAirborne: this.jumpY > 0.04,
          landSquash: this.landSquash,
          walkPhase: this.walkPhase,
          idlePhase: this.idlePhase,
          isReloading: this.reloadTimer > 0,
          reloadProgress,
          recoilKick,
          meleeProgress,
          throwProgress,
          alive: true,
          turnBank: lateralLean,
          hitFlinch: flinch,
          hitFlinchSide: this.hitFlinchSide,
        });

        // Position real 3D GLB weapon cleanly in the operator's bent combat hands
        const cDrop = this.crouchBlend * 0.34 + this.landSquash * 0.1;
        const isPistol = this.weaponId === 'caxmaq';
        const isKnife = this.weaponId === 'qarmaq';
        const isGren = this.weaponId === 'qumbara';
        const isReload = this.reloadTimer > 0;
        const wY = (isPistol ? 1.29 : isKnife ? 1.16 : isGren ? 1.32 : 1.23) - cDrop;
        const wZ = isPistol ? 0.41 : isKnife ? 0.35 : isGren ? 0.38 : 0.35;
        const wX = isPistol ? -0.06 : isKnife ? -0.2 : isGren ? -0.25 : -0.11;
        const sprintTilt = this.isSprinting && !isReload ? 0.32 : 0;
        const slashPitch = meleeProgress > 0 ? -Math.sin(meleeProgress * Math.PI) * 0.85 : 0;
        const reloadTilt = isReload ? Math.sin(reloadProgress * Math.PI) * 0.42 : 0;
        this.glbWeaponAnchor.position.set(wX, wY, wZ - recoilKick * 0.25);
        this.glbWeaponAnchor.rotation.set(
          -recoilKick * 0.22 + sprintTilt * 0.35 + slashPitch,
          sprintTilt * 0.55,
          reloadTilt,
        );
        this.glbVisualGroup.position.set(0, 0, 0);
        this.glbVisualGroup.rotation.set(0, 0, 0);
        this.glbVisualGroup.scale.set(1, 1, 1);
      } else if (moveSpeed > 0.25) {
        const speedNorm = Math.min(1, moveSpeed / 5.4);
        this.glbVisualGroup.position.y = Math.abs(Math.cos(this.walkPhase)) * 0.045 * speedNorm;
        this.glbVisualGroup.rotation.x = 0.08 * speedNorm;
        this.glbVisualGroup.rotation.z = lateralLean + Math.sin(this.walkPhase) * 0.03 * speedNorm;
        this.glbVisualGroup.scale.y = 1.0;
      } else {
        this.glbVisualGroup.position.y = 0;
        this.glbVisualGroup.rotation.x = 0;
        this.glbVisualGroup.rotation.z = lateralLean;
        this.glbVisualGroup.scale.y = 1 + Math.sin(this.idlePhase) * 0.004;
      }
    }

    this.root.rotation.y = this.yaw;
  }

  private applyAimPose(kick: number): void {
    // Left arm reaches across to support the weapon forend
    this.leftShoulderPivot.rotation.set(-0.92 - kick * 0.25, 0.42, 0.22);
    this.leftElbowPivot.rotation.set(-0.82, 0.0, 0.0);
    // Right arm tucks in holding grip/trigger
    this.rightShoulderPivot.rotation.set(-0.78 - kick * 0.35, -0.18, -0.12);
    this.rightElbowPivot.rotation.set(-0.95, 0.0, 0.0);
  }

  public dispose(): void {
    this.disposed = true;
    for (const grp of this.glbWeaponCache.values()) {
      this.glbWeaponAnchor.remove(grp);
    }
    this.glbWeaponCache.clear();
    if (this.glbInstance) {
      this.glbVisualGroup.remove(this.glbInstance.root);
      this.glbInstance.dispose();
      this.glbInstance = null;
    }
    this.headMat.dispose();
    this.torsoMat.dispose();
    this.legMat.dispose();
    this.accentMat.dispose();
    this.visorMat.dispose();
  }
}
