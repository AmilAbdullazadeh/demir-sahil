import * as THREE from 'three';
import type { StarEffect, StarVariant } from '../config/killSystem';

interface VariantPalette {
  readonly color: number;
  readonly emissive: number;
  readonly emissiveIntensity: number;
  readonly metalness: number;
  readonly roughness: number;
  readonly clearcoat: number;
  readonly clearcoatRoughness: number;
  readonly envMapIntensity: number;
  readonly rimColor: number;
  readonly rimIntensity: number;
  readonly accentColor: number;
  readonly scaleBoost: number;
}

const VARIANT_PALETTES: Record<StarVariant, VariantPalette> = {
  white: {
    color: 0xf4f1ea,
    emissive: 0x3b424a,
    emissiveIntensity: 0.34,
    metalness: 0.96,
    roughness: 0.16,
    clearcoat: 0.72,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.75,
    rimColor: 0xffffff,
    rimIntensity: 1.0,
    accentColor: 0xd8e0e8,
    scaleBoost: 1.0,
  },
  gold: {
    color: 0xffd24d,
    emissive: 0x995806,
    emissiveIntensity: 0.54,
    metalness: 0.96,
    roughness: 0.16,
    clearcoat: 0.72,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.75,
    rimColor: 0xffd85e,
    rimIntensity: 2.3,
    accentColor: 0xfff1a8,
    scaleBoost: 1.06,
  },
  turquoise: {
    color: 0x45ebd6,
    emissive: 0x0e5e66,
    emissiveIntensity: 0.5,
    metalness: 0.96,
    roughness: 0.16,
    clearcoat: 0.72,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.75,
    rimColor: 0x70fff0,
    rimIntensity: 1.85,
    accentColor: 0x1e6068,
    scaleBoost: 1.0,
  },
  red: {
    color: 0xff6b4a,
    emissive: 0x8f2e12,
    emissiveIntensity: 0.48,
    metalness: 0.96,
    roughness: 0.16,
    clearcoat: 0.72,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.75,
    rimColor: 0xffa84d,
    rimIntensity: 1.9,
    accentColor: 0xffcc66,
    scaleBoost: 1.0,
  },
  duotone: {
    color: 0xffd85e,
    emissive: 0x155c63,
    emissiveIntensity: 0.44,
    metalness: 0.96,
    roughness: 0.16,
    clearcoat: 0.72,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.75,
    rimColor: 0x5ef2df,
    rimIntensity: 1.7,
    accentColor: 0x3ad6c8,
    scaleBoost: 1.0,
  },
  twin: {
    color: 0xf6f3ec,
    emissive: 0x7d5712,
    emissiveIntensity: 0.4,
    metalness: 0.96,
    roughness: 0.16,
    clearcoat: 0.72,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.75,
    rimColor: 0xffd154,
    rimIntensity: 1.75,
    accentColor: 0xffcf4a,
    scaleBoost: 0.98,
  },
  grand: {
    color: 0xffe26b,
    emissive: 0xb86600,
    emissiveIntensity: 0.68,
    metalness: 0.96,
    roughness: 0.14,
    clearcoat: 0.78,
    clearcoatRoughness: 0.1,
    envMapIntensity: 1.85,
    rimColor: 0xfff0a3,
    rimIntensity: 2.55,
    accentColor: 0xffffff,
    scaleBoost: 1.15,
  },
};

const STAR_POINTS = 5;
const STAR_RIM_COUNT = STAR_POINTS * 2;
const STAR_OUTER_RADIUS = 0.145;
const STAR_INNER_RADIUS = 0.056;
const Z_PEAK = 0.048;

const BULLET_HOLE_RADIUS = 0.032;
// Deterministic jagged radial variance (±0.0045) aligned to the 10 star ridge/valley rays.
const HOLE_JAGGED_OFFSETS: readonly number[] = [
  0.0038,
  -0.0032,
  0.0044,
  -0.0028,
  0.0026,
  -0.0042,
  0.0035,
  -0.0022,
  0.0041,
  -0.0036,
];

const EXIT_PETAL_COUNT = 5;
const FRACTURE_CRACK_COUNT = 5;
const EXIT_SPARK_COUNT = 16;
const SHATTER_SHARD_COUNT = 12;

// Baked vertex-color crevice AO values.
const AO_APEX = 1.06;
const AO_OUTER_TIP = 0.94;
const AO_INNER_VALLEY = 0.72;

const TOTAL_ANIM_SEC = 1.45;
const SLAM_END_SEC = 0.24;
const HOVER_END_SEC = 1.12;
const SHATTER_LIFE_SEC = 0.74;
const SPARK_LIFE_SEC = 0.54;
const SHOCKWAVE_DURATION_SEC = 0.38;

const ROOT_BASE_X = 0;
const ROOT_BASE_Y = 0.2;
const ROOT_BASE_Z = -1.14;
const GRAVITY = -4.2;

interface PooledParticle {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshStandardMaterial;
  readonly velocity: THREE.Vector3;
  readonly spin: THREE.Vector3;
  age: number;
  maxAge: number;
  active: boolean;
}

interface StarVertexSpec {
  readonly angle: number;
  readonly radius: number;
  readonly isTip: boolean;
  readonly x: number;
  readonly y: number;
}

interface HoleVertexSpec {
  readonly angle: number;
  readonly radius: number;
  readonly isTipRay: boolean;
  readonly x: number;
  readonly y: number;
  readonly zFront: number;
}

function getRimSpecs(): StarVertexSpec[] {
  const rim: StarVertexSpec[] = [];
  for (let i = 0; i < STAR_RIM_COUNT; i++) {
    // Top tip straight UP at +pi/2, progressing counter-clockwise.
    const angle = Math.PI / 2 + (i * Math.PI) / STAR_POINTS;
    const isTip = i % 2 === 0;
    const radius = isTip ? STAR_OUTER_RADIUS : STAR_INNER_RADIUS;
    rim.push({
      angle,
      radius,
      isTip,
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
    });
  }
  return rim;
}

function getJaggedHoleSpecs(rim: readonly StarVertexSpec[]): HoleVertexSpec[] {
  const hole: HoleVertexSpec[] = [];
  for (let i = 0; i < STAR_RIM_COUNT; i++) {
    const rSpec = rim[i];
    const variance = HOLE_JAGGED_OFFSETS[i % HOLE_JAGGED_OFFSETS.length];
    const radius = Math.min(STAR_INNER_RADIUS * 0.74, Math.max(0.022, BULLET_HOLE_RADIUS + variance));
    // Project straight onto the exact pyramidal slope plane along ray i so facets stay razor crisp.
    const slopeFraction = 1 - radius / rSpec.radius;
    const zFront = Math.max(0.012, Z_PEAK * slopeFraction);
    hole.push({
      angle: rSpec.angle,
      radius,
      isTipRay: rSpec.isTip,
      x: Math.cos(rSpec.angle) * radius,
      y: Math.sin(rSpec.angle) * radius,
      zFront,
    });
  }
  return hole;
}

function pushFlatTriangle(
  positions: number[],
  normals: number[],
  colors: number[],
  uvs: number[],
  ax: number,
  ay: number,
  az: number,
  ac: number,
  bx: number,
  by: number,
  bz: number,
  bc: number,
  cx: number,
  cy: number,
  cz: number,
  cc: number,
): void {
  const e1x = bx - ax;
  const e1y = by - ay;
  const e1z = bz - az;
  const e2x = cx - ax;
  const e2y = cy - ay;
  const e2z = cz - az;

  let nx = e1y * e2z - e1z * e2y;
  let ny = e1z * e2x - e1x * e2z;
  let nz = e1x * e2y - e1y * e2x;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;

  positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  colors.push(ac, ac, ac, bc, bc, bc, cc, cc, cc);

  const uvScale = 0.5 / STAR_OUTER_RADIUS;
  uvs.push(
    0.5 + ax * uvScale,
    0.5 + ay * uvScale,
    0.5 + bx * uvScale,
    0.5 + by * uvScale,
    0.5 + cx * uvScale,
    0.5 + cy * uvScale,
  );
}

function finalizeFacetedGeometry(
  positions: number[],
  normals: number[],
  colors: number[],
  uvs: number[],
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

/**
 * Classic 80s-90s raised-ridge 5-pointed pyramidal 3D star.
 * 10 crisp flat-shaded triangular front facets + 10 back facets, each unshared
 * with exact flat face normals and baked vertex-color crevice AO.
 */
function createSolidStarGeometry(): THREE.BufferGeometry {
  const rim = getRimSpecs();
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];

  for (let i = 0; i < STAR_RIM_COUNT; i++) {
    const a = rim[i];
    const b = rim[(i + 1) % STAR_RIM_COUNT];
    const aoA = a.isTip ? AO_OUTER_TIP : AO_INNER_VALLEY;
    const aoB = b.isTip ? AO_OUTER_TIP : AO_INNER_VALLEY;

    // Front facet (CCW around +Z -> nz > 0)
    pushFlatTriangle(
      positions,
      normals,
      colors,
      uvs,
      0,
      0,
      Z_PEAK,
      AO_APEX,
      a.x,
      a.y,
      0,
      aoA,
      b.x,
      b.y,
      0,
      aoB,
    );

    // Back facet (CW around +Z -> nz < 0)
    pushFlatTriangle(
      positions,
      normals,
      colors,
      uvs,
      0,
      0,
      -Z_PEAK,
      AO_APEX,
      b.x,
      b.y,
      0,
      aoB,
      a.x,
      a.y,
      0,
      aoA,
    );
  }

  return finalizeFacetedGeometry(positions, normals, colors, uvs);
}

/**
 * Bullet-pierced 5-pointed pyramidal 3D star.
 * Replaces the central apex with an open jagged circular hole.
 * 10 front faceted arms (each trapezoid split into 2 crisp flat triangles) +
 * 10 back faceted arms. Zero center cap.
 */
function createPiercedStarGeometry(
  rim: readonly StarVertexSpec[],
  hole: readonly HoleVertexSpec[],
): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];

  for (let i = 0; i < STAR_RIM_COUNT; i++) {
    const next = (i + 1) % STAR_RIM_COUNT;
    const rA = rim[i];
    const rB = rim[next];
    const hA = hole[i];
    const hB = hole[next];

    const aoRimA = rA.isTip ? AO_OUTER_TIP : AO_INNER_VALLEY;
    const aoRimB = rB.isTip ? AO_OUTER_TIP : AO_INNER_VALLEY;
    const aoHoleA = hA.isTipRay ? AO_APEX : 0.84;
    const aoHoleB = hB.isTipRay ? AO_APEX : 0.84;

    // Front trapezoid split into 2 coplanar flat triangles (nz > 0).
    pushFlatTriangle(
      positions,
      normals,
      colors,
      uvs,
      hA.x,
      hA.y,
      hA.zFront,
      aoHoleA,
      rA.x,
      rA.y,
      0,
      aoRimA,
      rB.x,
      rB.y,
      0,
      aoRimB,
    );
    pushFlatTriangle(
      positions,
      normals,
      colors,
      uvs,
      hA.x,
      hA.y,
      hA.zFront,
      aoHoleA,
      rB.x,
      rB.y,
      0,
      aoRimB,
      hB.x,
      hB.y,
      hB.zFront,
      aoHoleB,
    );

    // Back trapezoid split into 2 coplanar flat triangles (nz < 0).
    pushFlatTriangle(
      positions,
      normals,
      colors,
      uvs,
      hA.x,
      hA.y,
      -hA.zFront,
      aoHoleA,
      rB.x,
      rB.y,
      0,
      aoRimB,
      rA.x,
      rA.y,
      0,
      aoRimA,
    );
    pushFlatTriangle(
      positions,
      normals,
      colors,
      uvs,
      hA.x,
      hA.y,
      -hA.zFront,
      aoHoleA,
      hB.x,
      hB.y,
      -hB.zFront,
      aoHoleB,
      rB.x,
      rB.y,
      0,
      aoRimB,
    );
  }

  return finalizeFacetedGeometry(positions, normals, colors, uvs);
}

/**
 * Dark scorched inner bore tunnel connecting the front jagged rim to the back
 * jagged rim with zero center cap and strictly inward-facing normals.
 */
function createBoreTunnelGeometry(hole: readonly HoleVertexSpec[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];

  for (let i = 0; i < STAR_RIM_COUNT; i++) {
    const next = (i + 1) % STAR_RIM_COUNT;
    const hA = hole[i];
    const hB = hole[next];

    // Winding chosen so (hB - hA) x (backA - hA) points radially inward toward Z axis.
    pushFlatTriangle(
      positions,
      normals,
      colors,
      uvs,
      hA.x,
      hA.y,
      hA.zFront,
      0.85,
      hB.x,
      hB.y,
      hB.zFront,
      0.85,
      hB.x,
      hB.y,
      -hB.zFront,
      0.65,
    );
    pushFlatTriangle(
      positions,
      normals,
      colors,
      uvs,
      hA.x,
      hA.y,
      hA.zFront,
      0.85,
      hB.x,
      hB.y,
      -hB.zFront,
      0.65,
      hA.x,
      hA.y,
      -hA.zFront,
      0.65,
    );
  }

  return finalizeFacetedGeometry(positions, normals, colors, uvs);
}

/**
 * Builds a closed conformal jagged loop ribbon/tube that tightly hugs the
 * sloped pyramidal bullet-hole rim without floating in the star valleys.
 */
function createConformalJaggedRingGeometry(
  hole: readonly HoleVertexSpec[],
  radialOffset: number,
  zSign: 1 | -1,
  zLift: number,
  tubeRadius: number,
  sides: number,
): THREE.BufferGeometry {
  const loopPts: THREE.Vector3[] = [];
  for (let i = 0; i < hole.length; i++) {
    const h = hole[i];
    const r = h.radius + radialOffset;
    const baseZ = zSign * (Z_PEAK * Math.max(0.08, 1 - r / (h.isTipRay ? STAR_OUTER_RADIUS : STAR_INNER_RADIUS)) + zLift);
    loopPts.push(new THREE.Vector3(Math.cos(h.angle) * r, Math.sin(h.angle) * r, baseZ));
  }

  const positions: number[] = [];
  const indices: number[] = [];
  const count = loopPts.length;
  const upRef = new THREE.Vector3(0, 0, zSign);
  const tangent = new THREE.Vector3();
  const sideVec = new THREE.Vector3();
  const normalVec = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    const prev = loopPts[(i - 1 + count) % count];
    const curr = loopPts[i];
    const next = loopPts[(i + 1) % count];

    tangent.subVectors(next, prev).normalize();
    sideVec.crossVectors(tangent, upRef).normalize();
    if (sideVec.lengthSq() < 1e-6) {
      sideVec.set(1, 0, 0);
    }
    normalVec.crossVectors(sideVec, tangent).normalize();

    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const ca = Math.cos(a) * tubeRadius;
      const sa = Math.sin(a) * tubeRadius;
      positions.push(
        curr.x + sideVec.x * ca + normalVec.x * sa,
        curr.y + sideVec.y * ca + normalVec.y * sa,
        curr.z + sideVec.z * ca + normalVec.z * sa,
      );
    }
  }

  for (let i = 0; i < count; i++) {
    const iNext = (i + 1) % count;
    for (let s = 0; s < sides; s++) {
      const sNext = (s + 1) % sides;
      const a = i * sides + s;
      const b = iNext * sides + s;
      const c = iNext * sides + sNext;
      const d = i * sides + sNext;
      indices.push(a, b, c, a, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sharp curled torn-metal exit petal that flares outward from the jagged hole.
 */
function createExitPetalGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  // Base sits at y=0, tip curls outward in -Z and narrows to a sharp jagged point.
  const verts = new Float32Array([
    // Front face (outer curl)
    -0.0115, 0.0, 0.0,
     0.0115, 0.0, 0.0,
     0.0068, 0.012, -0.0045,

    -0.0115, 0.0, 0.0,
     0.0068, 0.012, -0.0045,
    -0.0072, 0.013, -0.0042,

    -0.0072, 0.013, -0.0042,
     0.0068, 0.012, -0.0045,
     0.0012, 0.025, -0.012,

    // Back thickness face so petals stay solid when spinning 360 degrees
    -0.0115, 0.0, -0.0028,
     0.0068, 0.012, -0.0073,
     0.0115, 0.0, -0.0028,

    -0.0115, 0.0, -0.0028,
    -0.0072, 0.013, -0.0070,
     0.0068, 0.012, -0.0073,

    -0.0072, 0.013, -0.0070,
     0.0012, 0.025, -0.0145,
     0.0068, 0.012, -0.0073,
  ]);
  const ao = new Float32Array([
    0.82, 0.82, 0.98,
    0.82, 0.98, 0.98,
    0.98, 0.98, 1.06,
    0.72, 0.88, 0.72,
    0.72, 0.88, 0.88,
    0.88, 1.02, 0.88,
  ]);
  const colors = new Float32Array(ao.length * 3);
  for (let i = 0; i < ao.length; i++) {
    colors[i * 3] = ao[i];
    colors[i * 3 + 1] = ao[i];
    colors[i * 3 + 2] = ao[i];
  }
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Fine stress-fracture crack strips radiating slightly down the 5 star ridges.
 */
function createFractureCracksGeometry(hole: readonly HoleVertexSpec[]): THREE.BufferGeometry {
  const positions: number[] = [];

  for (let p = 0; p < FRACTURE_CRACK_COUNT; p++) {
    const h = hole[p * 2]; // ridge rays (0, 2, 4, 6, 8)
    const dirX = Math.cos(h.angle);
    const dirY = Math.sin(h.angle);
    const perpX = -dirY;
    const perpY = dirX;

    const rStart = h.radius + 0.002;
    const rMid = h.radius + 0.022 + (p % 2) * 0.006;
    const rEnd = h.radius + 0.046 + (p % 3) * 0.007;
    const kink = (p % 2 === 0 ? 1 : -1) * 0.0038;

    const halfWStart = 0.0014;
    const halfWMid = 0.0011;

    for (const zSign of [1, -1] as const) {
      const zAt = (r: number) => zSign * (Z_PEAK * Math.max(0.05, 1 - r / STAR_OUTER_RADIUS) + 0.0012);

      const s0x = dirX * rStart;
      const s0y = dirY * rStart;
      const s0z = zAt(rStart);

      const s1x = dirX * rMid + perpX * kink;
      const s1y = dirY * rMid + perpY * kink;
      const s1z = zAt(rMid);

      const s2x = dirX * rEnd - perpX * (kink * 0.5);
      const s2y = dirY * rEnd - perpY * (kink * 0.5);
      const s2z = zAt(rEnd);

      const pushQuad = (
        ax: number,
        ay: number,
        az: number,
        bx: number,
        by: number,
        bz: number,
        cx: number,
        cy: number,
        cz: number,
        dx: number,
        dy: number,
        dz: number,
      ) => {
        if (zSign > 0) {
          positions.push(ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz);
        } else {
          positions.push(ax, ay, az, cx, cy, cz, bx, by, bz, ax, ay, az, dx, dy, dz, cx, cy, cz);
        }
      };

      pushQuad(
        s0x - perpX * halfWStart,
        s0y - perpY * halfWStart,
        s0z,
        s0x + perpX * halfWStart,
        s0y + perpY * halfWStart,
        s0z,
        s1x + perpX * halfWMid,
        s1y + perpY * halfWMid,
        s1z,
        s1x - perpX * halfWMid,
        s1y - perpY * halfWMid,
        s1z,
      );

      // Taper to sharp tip
      if (zSign > 0) {
        positions.push(
          s1x - perpX * halfWMid,
          s1y - perpY * halfWMid,
          s1z,
          s1x + perpX * halfWMid,
          s1y + perpY * halfWMid,
          s1z,
          s2x,
          s2y,
          s2z,
        );
      } else {
        positions.push(
          s1x - perpX * halfWMid,
          s1y - perpY * halfWMid,
          s1z,
          s2x,
          s2y,
          s2z,
          s1x + perpX * halfWMid,
          s1y + perpY * halfWMid,
          s1z,
        );
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Faceted triangular metallic shard geometry for shatter fragments.
 */
function createTriangularShardGeometry(): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const top: [number, number, number] = [0.0, 0.022, 0.0];
  const bl: [number, number, number] = [-0.014, -0.012, 0.0];
  const br: [number, number, number] = [0.014, -0.012, 0.0];
  const fApex: [number, number, number] = [0.0, 0.001, 0.007];
  const bApex: [number, number, number] = [0.0, 0.001, -0.007];

  const verts = new Float32Array([
    ...fApex, ...bl, ...br,
    ...fApex, ...br, ...top,
    ...fApex, ...top, ...bl,
    ...bApex, ...br, ...bl,
    ...bApex, ...top, ...br,
    ...bApex, ...bl, ...top,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  return geo;
}

function createSparkGeometry(): THREE.BufferGeometry {
  const geo = new THREE.OctahedronGeometry(0.0062, 0);
  geo.scale(0.5, 2.45, 0.5);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a compact shared 64x64 procedural brushed-metal bump CanvasTexture.
 * Guarded for headless Vitest/Node environments where `document` is undefined.
 */
function createBrushedMetalBumpTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 64, 64);

  let seed = 4219;
  const nextRand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let y = 0; y < 64; y++) {
    const shade = Math.round(112 + nextRand() * 34);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    ctx.fillRect(0, y, 64, 1);

    const streaks = 2 + Math.floor(nextRand() * 3);
    for (let s = 0; s < streaks; s++) {
      const sx = Math.floor(nextRand() * 64);
      const sw = 8 + Math.floor(nextRand() * 24);
      const hi = Math.round(92 + nextRand() * 72);
      ctx.fillStyle = `rgba(${hi},${hi},${hi},0.35)`;
      ctx.fillRect(sx, y, sw, 1);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = t - 1;
  return 1 + c3 * x * x * x + c1 * x * x;
}

function easeInCubic(t: number): number {
  return t * t * t;
}

/**
 * Viewmodel-space classic 80s-90s raised-ridge 3D pyramidal 5-pointed Kill Star VFX.
 * Standard kills render a gleaming 20-facet metallic 5-star with baked crevice AO
 * and physical clearcoat brushed-metal shading.
 * Headshots and gold kills render a real bullet-pierced 5-star with an open jagged
 * see-through center hole, scorched bore tunnel and collars, 5 flared torn-metal
 * exit petals, HDR glowing molten-gold fracture rim, 5 fine stress-fracture crack
 * lines, and 16 pooled 3D metallic exit sparks.
 */
export class KillStar3D {
  public readonly root: THREE.Group;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly bumpTexture: THREE.CanvasTexture | null;

  private readonly starGroup: THREE.Group;
  private readonly solidStarMesh: THREE.Mesh;
  private readonly solidStarMat: THREE.MeshPhysicalMaterial;

  private readonly piercedAssembly: THREE.Group;
  private readonly piercedStarMesh: THREE.Mesh;
  private readonly piercedStarMat: THREE.MeshPhysicalMaterial;
  private readonly boreTunnelMesh: THREE.Mesh;
  private readonly moltenRimMat: THREE.MeshStandardMaterial;
  private readonly petalMat: THREE.MeshPhysicalMaterial;

  private readonly twinSecondaryMesh: THREE.Mesh;
  private readonly twinSecondaryMat: THREE.MeshPhysicalMaterial;

  private readonly grandCrownMesh: THREE.Mesh;
  private readonly grandCrownMat: THREE.MeshPhysicalMaterial;

  private readonly accentRingMesh: THREE.Mesh;
  private readonly accentRingMat: THREE.MeshStandardMaterial;

  private readonly shockwaveRingMesh: THREE.Mesh;
  private readonly shockwaveRingMat: THREE.MeshBasicMaterial;

  private readonly sparkGroup: THREE.Group;
  private readonly sparks: PooledParticle[] = [];

  private readonly shatterGroup: THREE.Group;
  private readonly shards: PooledParticle[] = [];

  private active = false;
  private shattering = false;
  private shockwaveActive = false;
  private reduceFlash = false;
  private elapsed = 0;
  private shockwaveElapsed = 0;
  private baseScale = 1.0;
  private activePalette: VariantPalette = VARIANT_PALETTES.white;
  private activeEffect: StarEffect = 'none';
  private activePierced = false;
  private activeVariant: StarVariant = 'white';

  constructor() {
    this.root = new THREE.Group();
    this.root.name = 'KillStar3D';
    this.root.position.set(ROOT_BASE_X, ROOT_BASE_Y, ROOT_BASE_Z);
    this.root.visible = false;

    this.starGroup = new THREE.Group();
    this.root.add(this.starGroup);

    this.bumpTexture = createBrushedMetalBumpTexture();

    const rimSpecs = getRimSpecs();
    const holeSpecs = getJaggedHoleSpecs(rimSpecs);

    // Pre-build both solid and bullet-pierced 5-pointed pyramidal BufferGeometries once.
    const solidStarGeo = this.trackGeo(createSolidStarGeometry());
    const piercedStarGeo = this.trackGeo(createPiercedStarGeometry(rimSpecs, holeSpecs));
    const boreTunnelGeo = this.trackGeo(createBoreTunnelGeometry(holeSpecs));

    // Solid 20-facet pyramidal metallic 5-star (standard variants).
    this.solidStarMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xf4f1ea,
        emissive: 0x3b424a,
        emissiveIntensity: 0.34,
        metalness: 0.96,
        roughness: 0.16,
        clearcoat: 0.72,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.75,
        flatShading: true,
        vertexColors: true,
        bumpMap: this.bumpTexture,
        bumpScale: 0.0022,
      }),
    );
    this.solidStarMesh = new THREE.Mesh(solidStarGeo, this.solidStarMat);
    this.solidStarMesh.name = 'SolidStar5';
    this.solidStarMesh.castShadow = false;
    this.solidStarMesh.receiveShadow = false;
    this.starGroup.add(this.solidStarMesh);

    // Secondary interlocked 5-star for 'twin' collateral kills (reuses solidStarGeo).
    this.twinSecondaryMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xffcf4a,
        emissive: 0x8f5206,
        emissiveIntensity: 0.5,
        metalness: 0.96,
        roughness: 0.16,
        clearcoat: 0.72,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.75,
        flatShading: true,
        vertexColors: true,
        bumpMap: this.bumpTexture,
        bumpScale: 0.0022,
      }),
    );
    this.twinSecondaryMesh = new THREE.Mesh(solidStarGeo, this.twinSecondaryMat);
    this.twinSecondaryMesh.position.set(0.082, -0.04, -0.024);
    this.twinSecondaryMesh.scale.setScalar(0.62);
    this.twinSecondaryMesh.rotation.z = 0.22;
    this.twinSecondaryMesh.visible = false;
    this.starGroup.add(this.twinSecondaryMesh);

    // Counter-rotated golden back crown for 'grand' 10-streak kills.
    this.grandCrownMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xfff0a3,
        emissive: 0xffaa00,
        emissiveIntensity: 0.68,
        metalness: 0.96,
        roughness: 0.14,
        clearcoat: 0.78,
        clearcoatRoughness: 0.1,
        envMapIntensity: 1.85,
        flatShading: true,
        vertexColors: true,
        bumpMap: this.bumpTexture,
        bumpScale: 0.002,
      }),
    );
    this.grandCrownMesh = new THREE.Mesh(solidStarGeo, this.grandCrownMat);
    this.grandCrownMesh.position.z = -0.03;
    this.grandCrownMesh.scale.setScalar(1.1);
    this.grandCrownMesh.rotation.z = Math.PI / STAR_POINTS;
    this.grandCrownMesh.visible = false;
    this.starGroup.add(this.grandCrownMesh);

    // Subtle HDR halo pulse ring for special streak effects.
    const accentRingGeo = this.trackGeo(new THREE.TorusGeometry(0.172, 0.005, 8, 48));
    this.accentRingMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x6bf7e6,
        emissive: 0x5ef2df,
        emissiveIntensity: 1.65,
        metalness: 0.85,
        roughness: 0.2,
        transparent: true,
        opacity: 0.0,
        toneMapped: false,
      }),
    );
    this.accentRingMesh = new THREE.Mesh(accentRingGeo, this.accentRingMat);
    this.accentRingMesh.visible = false;
    this.starGroup.add(this.accentRingMesh);

    // Pooled additive 3D radial shockwave ring behind the 5-point star.
    const shockwaveGeo = this.trackGeo(new THREE.RingGeometry(0.082, 0.105, 36));
    this.shockwaveRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfff2cc,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );
    this.shockwaveRingMesh = new THREE.Mesh(shockwaveGeo, this.shockwaveRingMat);
    this.shockwaveRingMesh.name = 'KillStarShockwaveRing';
    this.shockwaveRingMesh.position.set(0, 0, -0.028);
    this.shockwaveRingMesh.visible = false;
    this.root.add(this.shockwaveRingMesh);

    // Bullet-pierced 5-pointed pyramidal 3D star assembly (Headshot / 'gold').
    this.piercedAssembly = new THREE.Group();
    this.piercedAssembly.name = 'PiercedStar5Assembly';
    this.piercedAssembly.visible = false;
    this.starGroup.add(this.piercedAssembly);

    this.piercedStarMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xffd24d,
        emissive: 0x995806,
        emissiveIntensity: 0.54,
        metalness: 0.96,
        roughness: 0.16,
        clearcoat: 0.72,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.75,
        flatShading: true,
        vertexColors: true,
        bumpMap: this.bumpTexture,
        bumpScale: 0.0022,
      }),
    );
    this.piercedStarMesh = new THREE.Mesh(piercedStarGeo, this.piercedStarMat);
    this.piercedStarMesh.name = 'PiercedStar5';
    this.piercedAssembly.add(this.piercedStarMesh);

    // Dark charcoal powder-burn scorch bore tunnel & conformal front/back collars (#15171a).
    const scorchMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x15171a,
        emissive: 0x060607,
        emissiveIntensity: 0.06,
        metalness: 0.25,
        roughness: 0.94,
        flatShading: true,
      }),
    );

    this.boreTunnelMesh = new THREE.Mesh(boreTunnelGeo, scorchMat);
    this.boreTunnelMesh.name = 'BulletBoreTunnel';
    this.piercedAssembly.add(this.boreTunnelMesh);

    const frontScorchCollarGeo = this.trackGeo(
      createConformalJaggedRingGeometry(holeSpecs, 0.0038, 1, 0.001, 0.0034, 6),
    );
    const frontScorchCollar = new THREE.Mesh(frontScorchCollarGeo, scorchMat);
    this.piercedAssembly.add(frontScorchCollar);

    const backScorchCollarGeo = this.trackGeo(
      createConformalJaggedRingGeometry(holeSpecs, 0.0038, -1, 0.001, 0.0034, 6),
    );
    const backScorchCollar = new THREE.Mesh(backScorchCollarGeo, scorchMat);
    this.piercedAssembly.add(backScorchCollar);

    // 5 fine dark stress-fracture crack lines radiating down the 5 star ridges.
    const crackGeo = this.trackGeo(createFractureCracksGeometry(holeSpecs));
    const crackMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x15171a,
        emissive: 0x040405,
        emissiveIntensity: 0.04,
        metalness: 0.2,
        roughness: 0.9,
      }),
    );
    const crackMesh = new THREE.Mesh(crackGeo, crackMat);
    this.piercedAssembly.add(crackMesh);

    // HDR glowing molten-gold fracture rim ring hugging the jagged hole lip.
    this.moltenRimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xffd85e,
        emissive: 0xffc83b,
        emissiveIntensity: 2.3,
        metalness: 0.88,
        roughness: 0.16,
        toneMapped: false,
      }),
    );
    const frontMoltenRimGeo = this.trackGeo(
      createConformalJaggedRingGeometry(holeSpecs, 0.0008, 1, 0.0012, 0.0024, 8),
    );
    const frontMoltenRim = new THREE.Mesh(frontMoltenRimGeo, this.moltenRimMat);
    this.piercedAssembly.add(frontMoltenRim);

    const backMoltenRimGeo = this.trackGeo(
      createConformalJaggedRingGeometry(holeSpecs, 0.0008, -1, 0.0012, 0.0024, 8),
    );
    const backMoltenRim = new THREE.Mesh(backMoltenRimGeo, this.moltenRimMat);
    this.piercedAssembly.add(backMoltenRim);

    // 5 flared bent torn-metal exit petals curled outward catching bright gold specular light.
    const petalGeo = this.trackGeo(createExitPetalGeometry());
    this.petalMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xffd559,
        emissive: 0x995a0a,
        emissiveIntensity: 0.62,
        metalness: 0.96,
        roughness: 0.15,
        clearcoat: 0.78,
        clearcoatRoughness: 0.1,
        envMapIntensity: 1.85,
        flatShading: true,
        vertexColors: true,
        bumpMap: this.bumpTexture,
        bumpScale: 0.002,
      }),
    );
    for (let i = 0; i < EXIT_PETAL_COUNT; i++) {
      const h = holeSpecs[i * 2];
      const petalPivot = new THREE.Group();
      petalPivot.rotation.z = h.angle - Math.PI * 0.5;

      const petalMesh = new THREE.Mesh(petalGeo, this.petalMat);
      petalMesh.position.set(0, h.radius - 0.0025, -h.zFront + 0.001);
      petalMesh.rotation.x = 0.28 + (i % 2) * 0.14;
      petalMesh.rotation.y = (i % 2 === 0 ? 1 : -1) * 0.14;
      petalMesh.scale.set(0.95 + (i % 2) * 0.12, 0.92 + ((i + 1) % 3) * 0.12, 1);

      petalPivot.add(petalMesh);
      this.piercedAssembly.add(petalPivot);
    }

    // 16 pooled 3D metallic exit sparks bursting radially & forward through the hole.
    this.sparkGroup = new THREE.Group();
    this.root.add(this.sparkGroup);
    const sparkGeo = this.trackGeo(createSparkGeometry());
    for (let i = 0; i < EXIT_SPARK_COUNT; i++) {
      const mat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffe484,
          emissive: 0xffc633,
          emissiveIntensity: 2.25,
          metalness: 0.85,
          roughness: 0.2,
          transparent: true,
          opacity: 0,
          toneMapped: false,
        }),
      );
      const mesh = new THREE.Mesh(sparkGeo, mat);
      mesh.visible = false;
      this.sparkGroup.add(mesh);
      this.sparks.push({
        mesh,
        material: mat,
        velocity: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        age: 0,
        maxAge: SPARK_LIFE_SEC,
        active: false,
      });
    }

    // 12 pooled 3D triangular star-shard fragments for triggerShatter().
    this.shatterGroup = new THREE.Group();
    this.root.add(this.shatterGroup);
    const shardGeo = this.trackGeo(createTriangularShardGeometry());
    for (let i = 0; i < SHATTER_SHARD_COUNT; i++) {
      const mat = this.trackMat(
        new THREE.MeshPhysicalMaterial({
          color: 0xffd24d,
          emissive: 0x734206,
          emissiveIntensity: 0.45,
          metalness: 0.96,
          roughness: 0.18,
          clearcoat: 0.65,
          flatShading: true,
          transparent: true,
          opacity: 0,
        }),
      );
      const mesh = new THREE.Mesh(shardGeo, mat);
      mesh.visible = false;
      this.shatterGroup.add(mesh);
      this.shards.push({
        mesh,
        material: mat,
        velocity: new THREE.Vector3(),
        spin: new THREE.Vector3(),
        age: 0,
        maxAge: SHATTER_LIFE_SEC,
        active: false,
      });
    }
  }

  public trigger(variant: StarVariant, effect: StarEffect, headshot: boolean): void {
    this.activeVariant = variant;
    this.activeEffect = effect;
    this.activePalette = VARIANT_PALETTES[variant];
    this.activePierced = headshot || variant === 'gold';
    this.baseScale = this.activePalette.scaleBoost;

    this.active = true;
    this.shattering = false;
    this.elapsed = 0;
    this.root.visible = true;
    this.root.position.set(ROOT_BASE_X, ROOT_BASE_Y, ROOT_BASE_Z);
    this.starGroup.visible = true;

    for (let i = 0; i < this.shards.length; i++) {
      this.shards[i].active = false;
      this.shards[i].mesh.visible = false;
    }

    this.solidStarMesh.visible = !this.activePierced;
    this.piercedAssembly.visible = this.activePierced;
    this.twinSecondaryMesh.visible = variant === 'twin' && !this.activePierced;
    this.grandCrownMesh.visible = variant === 'grand' && !this.activePierced;

    this.applyMaterialTint();

    const showAccentRing =
      variant === 'duotone' ||
      variant === 'grand' ||
      effect === 'sparkle' ||
      effect === 'flame' ||
      effect === 'lightning' ||
      effect === 'marksman_merge' ||
      effect === 'row_ignite' ||
      effect === 'grand_star';
    this.accentRingMesh.visible = showAccentRing;

    let shockwaveColor = 0xfff2cc;
    if (headshot || variant === 'gold' || variant === 'grand') {
      shockwaveColor = headshot ? 0xff5533 : 0xffa63a;
    } else if (variant === 'turquoise') {
      shockwaveColor = 0x5ef7ea;
    } else if (
      variant === 'red' ||
      variant === 'duotone' ||
      effect === 'sparkle' ||
      effect === 'flame' ||
      effect === 'lightning'
    ) {
      shockwaveColor = 0xff7b29;
    }
    this.shockwaveRingMat.color.setHex(shockwaveColor);
    this.shockwaveRingMat.opacity = 0;
    this.shockwaveRingMesh.scale.setScalar(0.55);
    this.shockwaveRingMesh.visible = true;
    this.shockwaveActive = true;
    this.shockwaveElapsed = 0;

    this.starGroup.position.set(0, 0, 0);
    this.starGroup.rotation.set(0.1, Math.PI * 1.6, 0);
    this.starGroup.scale.setScalar(0.15 * this.baseScale);

    if (this.activePierced) {
      this.launchExitSparks();
    } else {
      for (let i = 0; i < this.sparks.length; i++) {
        this.sparks[i].active = false;
        this.sparks[i].mesh.visible = false;
      }
    }
  }

  public triggerShatter(): void {
    const colorHex = this.activePalette.color;
    const emissiveHex = this.activePalette.emissive;
    const flashMult = this.reduceFlash ? 0.35 : 1.0;

    this.active = false;
    this.shattering = true;
    this.shockwaveActive = false;
    this.shockwaveElapsed = 0;
    this.shockwaveRingMesh.visible = false;
    this.shockwaveRingMat.opacity = 0;
    this.starGroup.visible = false;
    this.root.visible = true;
    this.root.position.set(ROOT_BASE_X, ROOT_BASE_Y, ROOT_BASE_Z);

    for (let i = 0; i < this.sparks.length; i++) {
      this.sparks[i].active = false;
      this.sparks[i].mesh.visible = false;
    }

    for (let i = 0; i < this.shards.length; i++) {
      const shard = this.shards[i];
      const angle = (i / SHATTER_SHARD_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const radialSpeed = 0.38 + Math.random() * 0.56;
      shard.active = true;
      shard.age = 0;
      shard.maxAge = 0.58 + Math.random() * 0.24;
      shard.mesh.visible = true;
      shard.mesh.position.set(
        Math.cos(angle) * 0.045,
        Math.sin(angle) * 0.045,
        (Math.random() - 0.5) * 0.032,
      );
      shard.mesh.rotation.set(
        Math.random() * Math.PI,
        Math.random() * Math.PI,
        Math.random() * Math.PI,
      );
      shard.mesh.scale.setScalar(0.85 + Math.random() * 0.6);
      shard.velocity.set(
        Math.cos(angle) * radialSpeed,
        0.55 + Math.sin(angle) * 0.35 + Math.random() * 0.35,
        (Math.random() - 0.5) * 0.45,
      );
      shard.spin.set(
        (Math.random() - 0.5) * 15,
        (Math.random() - 0.5) * 17,
        (Math.random() - 0.5) * 13,
      );
      shard.material.color.setHex(colorHex);
      shard.material.emissive.setHex(emissiveHex);
      shard.material.emissiveIntensity = this.activePalette.emissiveIntensity * flashMult;
      shard.material.opacity = 1;
    }
  }

  public setReduceFlash(reduce: boolean): void {
    this.reduceFlash = reduce;
    this.applyMaterialTint();
  }

  public hide(): void {
    this.active = false;
    this.shattering = false;
    this.shockwaveActive = false;
    this.elapsed = 0;
    this.shockwaveElapsed = 0;
    this.root.visible = false;
    this.starGroup.visible = false;
    this.shockwaveRingMesh.visible = false;
    this.shockwaveRingMat.opacity = 0;
    for (let i = 0; i < this.sparks.length; i++) {
      this.sparks[i].active = false;
      this.sparks[i].mesh.visible = false;
    }
    for (let i = 0; i < this.shards.length; i++) {
      this.shards[i].active = false;
      this.shards[i].mesh.visible = false;
    }
  }

  public update(dt: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    if (safeDt <= 0) return;
    if (!this.active && !this.shattering && !this.shockwaveActive) return;

    if (this.shockwaveActive) {
      this.shockwaveElapsed += safeDt;
      if (this.shockwaveElapsed >= SHOCKWAVE_DURATION_SEC) {
        this.shockwaveActive = false;
        this.shockwaveRingMesh.visible = false;
        this.shockwaveRingMat.opacity = 0;
      } else {
        const p = this.shockwaveElapsed / SHOCKWAVE_DURATION_SEC;
        const scale = 0.55 + (3.4 - 0.55) * easeOutCubic(p);
        this.shockwaveRingMesh.scale.setScalar(scale);
        const peakEnvelope = p < 0.16 ? p / 0.16 : Math.pow(1 - (p - 0.16) / 0.84, 1.5);
        const flashMult = this.reduceFlash ? 0.35 : 1.0;
        this.shockwaveRingMat.opacity = Math.max(0, Math.min(1, 0.92 * peakEnvelope * flashMult));
      }
    }

    let anySparkAlive = false;
    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      if (!sp.active) continue;
      sp.age += safeDt;
      if (sp.age >= sp.maxAge) {
        sp.active = false;
        sp.mesh.visible = false;
        continue;
      }
      anySparkAlive = true;
      const t = sp.age / sp.maxAge;
      sp.velocity.multiplyScalar(Math.max(0, 1 - safeDt * 3.1));
      sp.mesh.position.addScaledVector(sp.velocity, safeDt);
      sp.mesh.rotation.x += sp.spin.x * safeDt;
      sp.mesh.rotation.y += sp.spin.y * safeDt;
      sp.mesh.rotation.z += sp.spin.z * safeDt;
      sp.mesh.scale.setScalar(1.0 - t * 0.72);
      sp.material.opacity = Math.max(0, 1 - easeInCubic(t));
    }

    if (this.shattering) {
      let anyShardAlive = false;
      for (let i = 0; i < this.shards.length; i++) {
        const sh = this.shards[i];
        if (!sh.active) continue;
        sh.age += safeDt;
        if (sh.age >= sh.maxAge) {
          sh.active = false;
          sh.mesh.visible = false;
          continue;
        }
        anyShardAlive = true;
        const t = sh.age / sh.maxAge;
        sh.velocity.y += GRAVITY * safeDt;
        sh.mesh.position.addScaledVector(sh.velocity, safeDt);
        sh.mesh.rotation.x += sh.spin.x * safeDt;
        sh.mesh.rotation.y += sh.spin.y * safeDt;
        sh.mesh.rotation.z += sh.spin.z * safeDt;
        sh.material.opacity = Math.max(0, 1 - t * t);
      }
      if (!anyShardAlive && !anySparkAlive) {
        this.hide();
      }
      return;
    }

    this.elapsed += safeDt;
    const t = this.elapsed;

    if (t >= TOTAL_ANIM_SEC) {
      this.hide();
      return;
    }

    const flashMult = this.reduceFlash ? 0.35 : 1.0;

    if (t < SLAM_END_SEC) {
      // 0.00 -> 0.24 s: energetic rotateY spin-slam + subtle rotateX tilt so pyramidal facets glint.
      const p = t / SLAM_END_SEC;
      let s: number;
      if (p < 0.56) {
        s = 0.15 + (1.26 - 0.15) * easeOutCubic(p / 0.56);
      } else {
        const settleP = (p - 0.56) / 0.44;
        s = 1.26 + (1.0 - 1.26) * easeOutBack(settleP);
      }
      this.starGroup.scale.setScalar(s * this.baseScale);
      const rotP = easeOutCubic(p);
      this.starGroup.rotation.y = Math.PI * 1.6 * (1 - rotP) + 0.32 * rotP;
      this.starGroup.rotation.x = 0.2 * (1 - rotP) + 0.08 * rotP;
      this.starGroup.rotation.z = 0.16 * (1 - rotP);
      this.starGroup.position.y = (1 - rotP) * -0.024;
    } else if (t < HOVER_END_SEC) {
      // 0.24 -> 1.12 s: heroic hover & gentle rock revealing bright/shadowed facets and open bore.
      const p = (t - SLAM_END_SEC) / (HOVER_END_SEC - SLAM_END_SEC);
      const pulse = 1.0 + Math.sin(p * Math.PI * 2.0) * 0.032;
      this.starGroup.scale.setScalar(pulse * this.baseScale);
      this.starGroup.rotation.y = 0.32 + Math.sin(p * Math.PI * 2.0) * 0.28;
      this.starGroup.rotation.x = 0.08 + Math.sin(p * Math.PI * 3.0) * 0.075;
      this.starGroup.rotation.z = Math.sin(p * Math.PI * 2.0) * 0.045;
      this.starGroup.position.y = Math.sin(p * Math.PI * 2.0) * 0.008;
    } else {
      // 1.12 -> 1.45 s: crisp flip out smoothly to hidden.
      const p = (t - HOVER_END_SEC) / (TOTAL_ANIM_SEC - HOVER_END_SEC);
      const ep = easeInCubic(p);
      this.starGroup.scale.setScalar(Math.max(0.01, (1.0 - ep * 0.99) * this.baseScale));
      this.starGroup.rotation.y = 0.32 + ep * Math.PI * 1.2;
      this.starGroup.rotation.x = 0.08 + ep * 0.24;
      this.starGroup.position.y = ep * 0.024;
    }

    if (this.grandCrownMesh.visible) {
      this.grandCrownMesh.rotation.z = Math.PI / STAR_POINTS - t * 0.65;
    }

    if (this.accentRingMesh.visible) {
      const ringLife = Math.min(1, t / 0.65);
      const expand = 0.85 + easeOutCubic(ringLife) * 0.42;
      this.accentRingMesh.scale.setScalar(expand);
      this.accentRingMesh.rotation.z = t * 1.15;
      const baseOpacity =
        this.activeVariant === 'grand' || this.activeVariant === 'duotone' ? 0.55 : 0.7;
      const fade =
        t < HOVER_END_SEC
          ? 1 - ringLife * 0.65
          : Math.max(0, 1 - (t - HOVER_END_SEC) / (TOTAL_ANIM_SEC - HOVER_END_SEC));
      this.accentRingMat.opacity = Math.max(0, baseOpacity * fade * flashMult);
    }

    if (this.activePierced) {
      const moltenPulse = 0.9 + Math.sin(t * 18) * 0.2;
      this.moltenRimMat.emissiveIntensity =
        this.activePalette.rimIntensity * moltenPulse * flashMult;
    }
  }

  public dispose(): void {
    this.hide();
    for (let i = 0; i < this.geometries.length; i++) {
      this.geometries[i].dispose();
    }
    this.geometries.length = 0;
    for (let i = 0; i < this.materials.length; i++) {
      this.materials[i].dispose();
    }
    this.materials.length = 0;
    if (this.bumpTexture) {
      this.bumpTexture.dispose();
    }
    this.root.clear();
  }

  private applyMaterialTint(): void {
    const p = this.activePalette;
    const flashMult = this.reduceFlash ? 0.35 : 1.0;

    this.solidStarMat.color.setHex(p.color);
    this.solidStarMat.emissive.setHex(p.emissive);
    this.solidStarMat.emissiveIntensity = p.emissiveIntensity * flashMult;
    this.solidStarMat.metalness = p.metalness;
    this.solidStarMat.roughness = p.roughness;
    this.solidStarMat.clearcoat = p.clearcoat;
    this.solidStarMat.clearcoatRoughness = p.clearcoatRoughness;
    this.solidStarMat.envMapIntensity = p.envMapIntensity;

    this.piercedStarMat.color.setHex(p.color);
    this.piercedStarMat.emissive.setHex(p.emissive);
    this.piercedStarMat.emissiveIntensity = p.emissiveIntensity * flashMult;
    this.piercedStarMat.metalness = p.metalness;
    this.piercedStarMat.roughness = p.roughness;
    this.piercedStarMat.clearcoat = p.clearcoat;
    this.piercedStarMat.clearcoatRoughness = p.clearcoatRoughness;
    this.piercedStarMat.envMapIntensity = p.envMapIntensity;

    this.petalMat.color.setHex(p.color);
    this.petalMat.emissive.setHex(p.emissive);
    this.petalMat.emissiveIntensity = p.emissiveIntensity * 1.15 * flashMult;
    this.petalMat.metalness = p.metalness;
    this.petalMat.roughness = p.roughness;
    this.petalMat.clearcoat = p.clearcoat;
    this.petalMat.envMapIntensity = p.envMapIntensity;

    this.moltenRimMat.color.setHex(0xffd85e);
    this.moltenRimMat.emissive.setHex(0xffc83b);
    this.moltenRimMat.emissiveIntensity = p.rimIntensity * flashMult;

    this.twinSecondaryMat.color.setHex(p.accentColor);
    this.twinSecondaryMat.emissive.setHex(0x8f5206);
    this.twinSecondaryMat.emissiveIntensity = 0.5 * flashMult;

    this.grandCrownMat.color.setHex(0xfff0a3);
    this.grandCrownMat.emissive.setHex(0xffaa00);
    this.grandCrownMat.emissiveIntensity = 0.68 * flashMult;

    let ringHex = p.rimColor;
    if (this.activeEffect === 'flame' || this.activeEffect === 'row_ignite') {
      ringHex = 0xff6b35;
    } else if (this.activeEffect === 'lightning') {
      ringHex = 0x62f2df;
    } else if (this.activeEffect === 'grand_star') {
      ringHex = 0xffe57f;
    } else if (this.activeVariant === 'duotone') {
      ringHex = 0x5ef2df;
    }
    this.accentRingMat.color.setHex(ringHex);
    this.accentRingMat.emissive.setHex(ringHex);
    this.accentRingMat.emissiveIntensity = 1.65 * flashMult;
  }

  private launchExitSparks(): void {
    const flashMult = this.reduceFlash ? 0.35 : 1.0;
    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      const angle = (i / EXIT_SPARK_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
      const radialSpeed = 0.4 + Math.random() * 0.56;
      const forwardSpeed = 0.14 + Math.random() * 0.3;
      sp.active = true;
      sp.age = 0;
      sp.maxAge = 0.36 + Math.random() * 0.24;
      sp.mesh.visible = true;
      sp.mesh.position.set(
        Math.cos(angle) * 0.022,
        Math.sin(angle) * 0.022,
        0.022,
      );
      sp.mesh.rotation.set(0, 0, angle - Math.PI * 0.5);
      sp.mesh.scale.setScalar(0.85 + Math.random() * 0.45);
      sp.velocity.set(
        Math.cos(angle) * radialSpeed,
        Math.sin(angle) * radialSpeed,
        forwardSpeed,
      );
      sp.spin.set(
        (Math.random() - 0.5) * 11,
        (Math.random() - 0.5) * 11,
        (Math.random() - 0.5) * 11,
      );
      sp.material.emissiveIntensity = 2.25 * flashMult;
      sp.material.opacity = 1;
    }
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }
}
