import type { SurfaceType } from '../config/palette';
import { HITZONE_MULTIPLIERS, type HitZone, type WeaponConfig } from '../config/weapons';

export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

export interface WallIntersection {
  kind: 'wall';
  distance: number;
  point: Vec3Like;
  normal: Vec3Like;
  blockId: string;
  penetrable: boolean;
  surface: SurfaceType;
}

export interface TargetIntersection {
  kind: 'target';
  distance: number;
  point: Vec3Like;
  normal: Vec3Like;
  targetId: string;
  zone: HitZone;
}

export type BallisticIntersection = WallIntersection | TargetIntersection;

export interface ResolvedWallHit {
  blockId: string;
  point: Vec3Like;
  normal: Vec3Like;
  surface: SurfaceType;
  pierced: boolean;
}

export interface ResolvedTargetHit {
  targetId: string;
  zone: HitZone;
  damage: number;
  distance: number;
  point: Vec3Like;
  normal: Vec3Like;
  piercedCount: number;
  penetrationMultiplier: number;
}

export interface BulletModifiers {
  ammoDamageMult?: number;
  rangeDamageBonus?: number;
  armorFactor?: number;
}

export interface BulletResolution {
  targetHits: ResolvedTargetHit[];
  wallHits: ResolvedWallHit[];
  endPoint: Vec3Like;
  didPenetrate: boolean;
}

/**
 * Pure Point Blank-style damage pipeline:
 *   final = (baseDamage * ammoDamageMult * dropoffMult) * HITZONE_MULTIPLIERS[zone] * penetrationMult * armorFactor
 * Supports hitzone multipliers (head x4.0, body x1.0, leg x0.72), range dropoff,
 * entry/exit wall deduplication, and penetration rules.
 */
export function resolveBulletHits(
  intersections: readonly BallisticIntersection[],
  weapon: WeaponConfig,
  fallbackEndPoint: Vec3Like,
  modifiers?: BulletModifiers,
): BulletResolution {
  const ammoDamageMult = modifiers?.ammoDamageMult ?? 1.0;
  const rangeDamageBonus = modifiers?.rangeDamageBonus ?? 0;
  const armorFactor = modifiers?.armorFactor ?? 1.0;
  const sorted = [...intersections].sort((a, b) => a.distance - b.distance);

  const targetHits: ResolvedTargetHit[] = [];
  const wallHits: ResolvedWallHit[] = [];
  const seenWallIds = new Set<string>();
  const seenTargetIds = new Set<string>();

  let wallsPierced = 0;
  let targetsPierced = 0;
  let cumulativeMultiplier = 1.0;
  let endPoint = fallbackEndPoint;

  for (const hit of sorted) {
    if (hit.kind === 'wall') {
      // Ignore the exit face of a wall we already passed through.
      if (seenWallIds.has(hit.blockId)) {
        continue;
      }
      seenWallIds.add(hit.blockId);

      const canPierceWall =
        hit.penetrable && wallsPierced < weapon.penetration.maxWalls;

      wallHits.push({
        blockId: hit.blockId,
        point: hit.point,
        normal: hit.normal,
        surface: hit.surface,
        pierced: canPierceWall,
      });

      if (canPierceWall) {
        wallsPierced += 1;
        cumulativeMultiplier *= weapon.penetration.damageMultiplier;
        endPoint = hit.point;
        continue;
      }

      endPoint = hit.point;
      break;
    }

    // Target hit: ignore duplicate sub-collider intersections on the same target.
    if (seenTargetIds.has(hit.targetId)) {
      continue;
    }
    seenTargetIds.add(hit.targetId);

    let dropoffMult = 1.0;
    if (weapon.dropoff && hit.distance > weapon.dropoff.startMeters) {
      const span = Math.max(0.01, weapon.dropoff.endMeters - weapon.dropoff.startMeters);
      const t = Math.min(1, (hit.distance - weapon.dropoff.startMeters) / span);
      const rawDrop = 1 - t * (1 - weapon.dropoff.minMultiplier);
      dropoffMult = Math.min(1.0, rawDrop + rangeDamageBonus * t);
    }

    const damage = Math.round(
      weapon.damage *
        ammoDamageMult *
        dropoffMult *
        HITZONE_MULTIPLIERS[hit.zone] *
        cumulativeMultiplier *
        armorFactor *
        10,
    ) / 10;

    targetHits.push({
      targetId: hit.targetId,
      zone: hit.zone,
      damage,
      distance: hit.distance,
      point: hit.point,
      normal: hit.normal,
      piercedCount: wallsPierced + targetsPierced,
      penetrationMultiplier: cumulativeMultiplier,
    });

    endPoint = hit.point;

    if (targetsPierced < weapon.penetration.maxTargets) {
      targetsPierced += 1;
      cumulativeMultiplier *= weapon.penetration.damageMultiplier;
      continue;
    }

    break;
  }

  return {
    targetHits,
    wallHits,
    endPoint,
    didPenetrate: wallsPierced > 0 || targetsPierced > 0,
  };
}

/**
 * Perturbs a unit forward direction within a cone of `spreadDeg` degrees.
 */
export function computeSpreadDirection(
  forward: Vec3Like,
  spreadDeg: number,
  rng: () => number = Math.random,
): Vec3Like {
  if (spreadDeg <= 0.0001) {
    return { x: forward.x, y: forward.y, z: forward.z };
  }

  const spreadRad = (spreadDeg * Math.PI) / 180;
  const r = Math.sqrt(rng()) * Math.tan(spreadRad);
  const theta = rng() * Math.PI * 2;
  const ox = Math.cos(theta) * r;
  const oy = Math.sin(theta) * r;

  // Construct an orthonormal basis around forward.
  const upRef = Math.abs(forward.y) > 0.92 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
  const rx = forward.y * upRef.z - forward.z * upRef.y;
  const ry = forward.z * upRef.x - forward.x * upRef.z;
  const rz = forward.x * upRef.y - forward.y * upRef.x;
  const rLen = Math.hypot(rx, ry, rz) || 1;
  const rightX = rx / rLen;
  const rightY = ry / rLen;
  const rightZ = rz / rLen;

  const ux = rightY * forward.z - rightZ * forward.y;
  const uy = rightZ * forward.x - rightX * forward.z;
  const uz = rightX * forward.y - rightY * forward.x;

  const dx = forward.x + rightX * ox + ux * oy;
  const dy = forward.y + rightY * ox + uy * oy;
  const dz = forward.z + rightZ * ox + uz * oy;
  const len = Math.hypot(dx, dy, dz) || 1;

  return { x: dx / len, y: dy / len, z: dz / len };
}
