import { describe, expect, it } from 'vitest';
import { selectSafeSpawnPoint } from '../combat/SpawnSelector';
import { DUZ_ZAVODU_MAP } from '../config/map';

describe('SpawnSelector', () => {
  it('avoids spawning enemy bots inside the player line of sight', () => {
    // Player pushes into Bravo side near [28.5, 0, -3.5]
    const sel = selectSafeSpawnPoint('bravo', DUZ_ZAVODU_MAP, [
      {
        id: 'player',
        team: 'alpha',
        position: [26, 0, -4.5],
        alive: true,
        isPlayer: true,
      },
    ]);
    // Must pick one of the valid bravo spawn points and avoid the closest visible spot
    expect(sel.position[0]).toBeGreaterThanOrEqual(28);
    expect(
      Math.hypot(sel.position[0] - 26, sel.position[2] - -4.5),
    ).toBeGreaterThan(2.5);
  });

  it('never picks an occupied spawn point when empty ones exist', () => {
    const alphaPoints = DUZ_ZAVODU_MAP.spawns[0].points;
    const sel = selectSafeSpawnPoint('alpha', DUZ_ZAVODU_MAP, [
      {
        id: 'ally-1',
        team: 'alpha',
        position: alphaPoints[0],
        alive: true,
      },
    ]);
    expect(sel.position).not.toEqual(alphaPoints[0]);
  });

  it('guarantees zero line of sight when player is in normal Alpha spawn', () => {
    const sel = selectSafeSpawnPoint('bravo', DUZ_ZAVODU_MAP, [
      {
        id: 'player',
        team: 'alpha',
        position: [-30, 0, 0],
        alive: true,
        isPlayer: true,
      },
    ]);
    expect(sel.hadLineOfSight).toBe(false);
  });
});
