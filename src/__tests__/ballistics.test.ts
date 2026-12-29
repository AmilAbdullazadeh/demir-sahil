import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../config/weapons';
import {
  computeSpreadDirection,
  resolveBulletHits,
  type BallisticIntersection,
} from '../weapons/Ballistics';

const originNormal = { x: -1, y: 0, z: 0 };
const fallback = { x: 100, y: 1.5, z: 0 };

describe('Ballistics resolution', () => {
  it('applies Point Blank head x4.0, body x1.0, and leg x0.72 damage multipliers for QARGI', () => {
    const headHit = resolveBulletHits(
      [{ kind: 'target', distance: 10, point: { x: 10, y: 1.6, z: 0 }, normal: originNormal, targetId: 't1', zone: 'head' }],
      WEAPONS.qargi,
      fallback,
    );
    const bodyHit = resolveBulletHits(
      [{ kind: 'target', distance: 10, point: { x: 10, y: 1.0, z: 0 }, normal: originNormal, targetId: 't1', zone: 'body' }],
      WEAPONS.qargi,
      fallback,
    );
    const legHit = resolveBulletHits(
      [{ kind: 'target', distance: 10, point: { x: 10, y: 0.4, z: 0 }, normal: originNormal, targetId: 't1', zone: 'leg' }],
      WEAPONS.qargi,
      fallback,
    );

    expect(headHit.targetHits[0].damage).toBe(108); // 27 * 4.0
    expect(bodyHit.targetHits[0].damage).toBe(27); // 27 * 1.0
    expect(legHit.targetHits[0].damage).toBe(19.4); // 27 * 0.72 rounded to 0.1
  });

  it('stops QARGI on a thin penetrable wall and on the first target', () => {
    const hits: BallisticIntersection[] = [
      { kind: 'wall', distance: 5, point: { x: 5, y: 1.2, z: 0 }, normal: originNormal, blockId: 'thin-1', penetrable: true, surface: 'metal' },
      { kind: 'target', distance: 9, point: { x: 9, y: 1.2, z: 0 }, normal: originNormal, targetId: 't1', zone: 'body' },
    ];
    const resWall = resolveBulletHits(hits, WEAPONS.qargi, fallback);
    expect(resWall.targetHits).toHaveLength(0);
    expect(resWall.wallHits).toHaveLength(1);
    expect(resWall.wallHits[0].pierced).toBe(false);
    expect(resWall.didPenetrate).toBe(false);

    const twoTargets: BallisticIntersection[] = [
      { kind: 'target', distance: 8, point: { x: 8, y: 1.2, z: 0 }, normal: originNormal, targetId: 't1', zone: 'body' },
      { kind: 'target', distance: 12, point: { x: 12, y: 1.2, z: 0 }, normal: originNormal, targetId: 't2', zone: 'body' },
    ];
    const resTargets = resolveBulletHits(twoTargets, WEAPONS.qargi, fallback);
    expect(resTargets.targetHits).toHaveLength(1);
    expect(resTargets.targetHits[0].targetId).toBe('t1');
  });

  it('lets LEYLEK pierce one thin wall at x0.85 and deduplicates entry/exit faces', () => {
    const hits: BallisticIntersection[] = [
      { kind: 'wall', distance: 5, point: { x: 5, y: 1.2, z: 0 }, normal: originNormal, blockId: 'thin-1', penetrable: true, surface: 'metal' },
      { kind: 'wall', distance: 5.16, point: { x: 5.16, y: 1.2, z: 0 }, normal: { x: 1, y: 0, z: 0 }, blockId: 'thin-1', penetrable: true, surface: 'metal' },
      { kind: 'target', distance: 10, point: { x: 10, y: 1.2, z: 0 }, normal: originNormal, targetId: 't1', zone: 'body' },
    ];
    const res = resolveBulletHits(hits, WEAPONS.leylek, fallback);
    expect(res.wallHits).toHaveLength(1);
    expect(res.wallHits[0].pierced).toBe(true);
    expect(res.targetHits).toHaveLength(1);
    expect(res.targetHits[0].damage).toBe(102); // 120 * 0.85
    expect(res.didPenetrate).toBe(true);
  });

  it('lets LEYLEK pierce one target to kill a second aligned target at x0.85', () => {
    const hits: BallisticIntersection[] = [
      { kind: 'target', distance: 10, point: { x: 10, y: 1.2, z: 0 }, normal: originNormal, targetId: 't1', zone: 'body' },
      // Duplicate sub-collider on the same target must be ignored.
      { kind: 'target', distance: 10.1, point: { x: 10.1, y: 1.2, z: 0 }, normal: originNormal, targetId: 't1', zone: 'head' },
      { kind: 'target', distance: 14, point: { x: 14, y: 1.2, z: 0 }, normal: originNormal, targetId: 't2', zone: 'body' },
      { kind: 'target', distance: 18, point: { x: 18, y: 1.2, z: 0 }, normal: originNormal, targetId: 't3', zone: 'body' },
    ];
    const res = resolveBulletHits(hits, WEAPONS.leylek, fallback);
    expect(res.targetHits).toHaveLength(2);
    expect(res.targetHits[0].damage).toBe(120);
    expect(res.targetHits[1].damage).toBe(102);
    expect(res.targetHits[1].targetId).toBe('t2');
  });

  it('combines wall + target penetration multipliers (x0.85 * x0.85) and stops on solid walls', () => {
    const hits: BallisticIntersection[] = [
      { kind: 'wall', distance: 4, point: { x: 4, y: 1.2, z: 0 }, normal: originNormal, blockId: 'thin-1', penetrable: true, surface: 'wood' },
      { kind: 'target', distance: 9, point: { x: 9, y: 1.2, z: 0 }, normal: originNormal, targetId: 't1', zone: 'body' },
      { kind: 'target', distance: 13, point: { x: 13, y: 1.2, z: 0 }, normal: originNormal, targetId: 't2', zone: 'body' },
    ];
    const res = resolveBulletHits(hits, WEAPONS.leylek, fallback);
    expect(res.targetHits).toHaveLength(2);
    expect(res.targetHits[0].damage).toBe(102);
    expect(res.targetHits[1].damage).toBe(86.7); // 120 * 0.85 * 0.85

    const blocked = resolveBulletHits(
      [
        { kind: 'wall', distance: 4, point: { x: 4, y: 1.2, z: 0 }, normal: originNormal, blockId: 'solid-1', penetrable: false, surface: 'concrete' },
        { kind: 'target', distance: 9, point: { x: 9, y: 1.2, z: 0 }, normal: originNormal, targetId: 't1', zone: 'head' },
      ],
      WEAPONS.leylek,
      fallback,
    );
    expect(blocked.targetHits).toHaveLength(0);
    expect(blocked.wallHits[0].pierced).toBe(false);
  });

  it('returns normalized spread directions close to forward vector', () => {
    const forward = { x: 0, y: 0, z: -1 };
    const zero = computeSpreadDirection(forward, 0);
    expect(zero).toEqual(forward);

    const spread = computeSpreadDirection(forward, 3.0, () => 0.5);
    const len = Math.hypot(spread.x, spread.y, spread.z);
    expect(len).toBeCloseTo(1, 5);
    expect(spread.z).toBeLessThan(-0.99);
  });
});
