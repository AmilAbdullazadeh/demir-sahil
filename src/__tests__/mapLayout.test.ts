import { describe, expect, it } from 'vitest';
import { DUZ_ZAVODU_MAP } from '../config/map';
import { hasLineOfSight, validateMap } from '../map/MapValidator';

describe('DUZ ZAVODU map layout validation', () => {
  const report = validateMap(DUZ_ZAVODU_MAP);

  it('measures 70x50 m footprint', () => {
    expect(report.widthM).toBe(70);
    expect(report.depthM).toBe(50);
  });

  it('blocks every line of sight between team spawns', () => {
    expect(report.spawnsBlocked).toBe(true);
  });

  it('provides an unobstructed ~58-60 m sightline between North sniper perches', () => {
    expect(report.sniperSightlineClear).toBe(true);
    expect(report.sniperSightlineDistanceM).toBeGreaterThanOrEqual(56);
    expect(report.sniperSightlineDistanceM).toBeLessThanOrEqual(64);
  });

  it('gives every sniper perch at least 2 distinct entrances', () => {
    expect(report.allPerchesHaveTwoEntrances).toBe(true);
  });

  it('has at least 4 connectors between the 3 lanes', () => {
    expect(report.connectorCount).toBeGreaterThanOrEqual(4);
  });

  it('places thin penetrable cover between the West yard and the wallbang target', () => {
    const screen = DUZ_ZAVODU_MAP.blocks.find((b) => b.id === 'north-thin-screen-1');
    expect(screen?.penetrable).toBe(true);
    expect(screen?.size[0]).toBeLessThanOrEqual(0.2);
    // Solid LOS check ignores penetrable screens, verifying nothing else blocks the target.
    expect(hasLineOfSight([-5, 1.4, -14.5], [3.5, 1.4, -14.5], DUZ_ZAVODU_MAP.blocks)).toBe(true);
  });
});
