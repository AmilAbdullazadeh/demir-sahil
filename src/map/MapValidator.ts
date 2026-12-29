import type { MapBlock, MapDefinition, Vec3Tuple } from '../config/map';

/**
 * Transforms a world-space ray into a block's local axis-aligned space and performs
 * a slab intersection test. Returns true if the segment [from, to] hits the block.
 */
export function segmentIntersectsBlock(
  from: Vec3Tuple,
  to: Vec3Tuple,
  block: MapBlock,
): boolean {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];

  let ox = from[0] - block.pos[0];
  let oy = from[1] - block.pos[1];
  let oz = from[2] - block.pos[2];

  let rdx = dx;
  let rdy = dy;
  let rdz = dz;

  // Apply inverse Euler XYZ rotation when rotated (ramps).
  if (block.rot) {
    const [rx, ry, rz] = block.rot;
    const invO = applyInverseEulerXYZ(ox, oy, oz, rx, ry, rz);
    const invD = applyInverseEulerXYZ(rdx, rdy, rdz, rx, ry, rz);
    ox = invO[0];
    oy = invO[1];
    oz = invO[2];
    rdx = invD[0];
    rdy = invD[1];
    rdz = invD[2];
  }

  const hx = block.size[0] * 0.5;
  const hy = block.size[1] * 0.5;
  const hz = block.size[2] * 0.5;

  let tMin = 0;
  let tMax = 1;

  const slabs: [number, number, number][] = [
    [ox, rdx, hx],
    [oy, rdy, hy],
    [oz, rdz, hz],
  ];

  for (const [origin, dir, half] of slabs) {
    if (Math.abs(dir) < 1e-8) {
      if (origin < -half || origin > half) return false;
      continue;
    }
    const inv = 1 / dir;
    let t1 = (-half - origin) * inv;
    let t2 = (half - origin) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }

  return true;
}

function applyInverseEulerXYZ(
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
): Vec3Tuple {
  // Inverse of R_x * R_y * R_z is R_z(-rz) * R_y(-ry) * R_x(-rx)
  let px = x;
  let py = y;
  let pz = z;

  if (rx !== 0) {
    const c = Math.cos(-rx);
    const s = Math.sin(-rx);
    const ny = py * c - pz * s;
    const nz = py * s + pz * c;
    py = ny;
    pz = nz;
  }
  if (ry !== 0) {
    const c = Math.cos(-ry);
    const s = Math.sin(-ry);
    const nx = px * c + pz * s;
    const nz = -px * s + pz * c;
    px = nx;
    pz = nz;
  }
  if (rz !== 0) {
    const c = Math.cos(-rz);
    const s = Math.sin(-rz);
    const nx = px * c - py * s;
    const ny = px * s + py * c;
    px = nx;
    py = ny;
  }
  return [px, py, pz];
}

export function hasLineOfSight(
  from: Vec3Tuple,
  to: Vec3Tuple,
  blocks: readonly MapBlock[],
): boolean {
  for (const block of blocks) {
    if (block.tag === 'floor') continue;
    if (block.penetrable) continue;
    if (segmentIntersectsBlock(from, to, block)) {
      return false;
    }
  }
  return true;
}

export interface MapValidationReport {
  spawnsBlocked: boolean;
  sniperSightlineClear: boolean;
  sniperSightlineDistanceM: number;
  allPerchesHaveTwoEntrances: boolean;
  connectorCount: number;
  widthM: number;
  depthM: number;
}

export function validateMap(map: MapDefinition): MapValidationReport {
  const alpha = map.spawns.find((s) => s.team === 'alpha');
  const bravo = map.spawns.find((s) => s.team === 'bravo');

  let spawnsBlocked = true;
  if (alpha && bravo) {
    for (const a of alpha.points) {
      for (const b of bravo.points) {
        const aEye: Vec3Tuple = [a[0], a[1] + 1.6, a[2]];
        const bEye: Vec3Tuple = [b[0], b[1] + 1.6, b[2]];
        if (hasLineOfSight(aEye, bEye, map.blocks)) {
          spawnsBlocked = false;
        }
      }
    }
  }

  let sniperSightlineClear = false;
  let sniperSightlineDistanceM = 0;
  if (map.sniperPerches.length >= 2) {
    const [p1, p2] = map.sniperPerches;
    sniperSightlineClear = hasLineOfSight(p1.eyePoint, p2.eyePoint, map.blocks);
    sniperSightlineDistanceM = Math.hypot(
      p2.eyePoint[0] - p1.eyePoint[0],
      p2.eyePoint[1] - p1.eyePoint[1],
      p2.eyePoint[2] - p1.eyePoint[2],
    );
  }

  const allPerchesHaveTwoEntrances = map.sniperPerches.every((p) => p.entrances.length >= 2);

  return {
    spawnsBlocked,
    sniperSightlineClear,
    sniperSightlineDistanceM,
    allPerchesHaveTwoEntrances,
    connectorCount: map.connectors.length,
    widthM: map.maxX - map.minX,
    depthM: map.maxZ - map.minZ,
  };
}
