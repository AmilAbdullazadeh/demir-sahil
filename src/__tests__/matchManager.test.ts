import { describe, expect, it } from 'vitest';
import { MatchManager, PLAYER_ID } from '../combat/MatchManager';
import { MATCH_CONFIG } from '../config/match';

describe('MatchManager', () => {
  it('clamps setup options to valid ally (0-4) and enemy (3-8) bounds', () => {
    const mm = new MatchManager();
    const clampedLow = mm.updateSetup({ alliesCount: -2, enemiesCount: 1 });
    expect(clampedLow.alliesCount).toBe(0);
    expect(clampedLow.enemiesCount).toBe(3);

    const clampedHigh = mm.updateSetup({ alliesCount: 9, enemiesCount: 15 });
    expect(clampedHigh.alliesCount).toBe(4);
    expect(clampedHigh.enemiesCount).toBe(8);
  });

  it('blocks player damage during 2 s spawn protection and clears it immediately on attack', () => {
    const mm = new MatchManager();
    mm.startMatch([{ id: 'b1', name: 'PAS', team: 'bravo', role: 'assault' }]);

    const blocked = mm.applyPlayerDamage(40, 'b1', 'PAS', 'bravo', 'qargi', false);
    expect(blocked.applied).toBe(false);
    expect(blocked.blockedByProtection).toBe(true);
    expect(mm.getPlayerState().hp).toBe(100);

    // Firing cancels spawn protection immediately
    mm.clearPlayerSpawnProtection();
    const hit = mm.applyPlayerDamage(35, 'b1', 'PAS', 'bravo', 'qargi', false);
    expect(hit.applied).toBe(true);
    expect(hit.remainingHp).toBe(65);
  });

  it('triggers 3 s respawn timer on death and signals respawn accurately', () => {
    const mm = new MatchManager();
    mm.startMatch([{ id: 'b1', name: 'DUZ', team: 'bravo', role: 'sniper' }]);
    mm.clearPlayerSpawnProtection();

    const fatal = mm.applyPlayerDamage(120, 'b1', 'DUZ', 'bravo', 'leylek', true);
    expect(fatal.died).toBe(true);
    expect(mm.getPlayerState().alive).toBe(false);
    expect(mm.getScores().bravo).toBe(1);
    expect(mm.getKillFeed()).toHaveLength(1);

    const early = mm.update(2.0);
    expect(early.shouldRespawnPlayer).toBe(false);

    const ready = mm.update(1.1);
    expect(ready.shouldRespawnPlayer).toBe(true);
    mm.respawnPlayer();
    expect(mm.getPlayerState().alive).toBe(true);
    expect(mm.getPlayerState().hp).toBe(100);
    expect(mm.getPlayerState().protectionTimer).toBe(MATCH_CONFIG.spawnProtectionSeconds);
  });

  it('ends the match at 40 kills or when the 8-minute timer expires', () => {
    const mmScore = new MatchManager();
    mmScore.startMatch([{ id: 'b1', name: 'PAS', team: 'bravo', role: 'assault' }]);
    for (let i = 0; i < MATCH_CONFIG.scoreLimit; i++) {
      mmScore.recordKill(PLAYER_ID, 'YOU', 'alpha', 'b1', 'RUST', 'bravo', 'qargi', false);
    }
    expect(mmScore.getPhase()).toBe('ended');
    expect(mmScore.getOutcome()).toBe('alpha');
    expect(mmScore.getEndReason()).toBe('score');

    const mmTime = new MatchManager();
    mmTime.startMatch([{ id: 'b1', name: 'PAS', team: 'bravo', role: 'assault' }]);
    mmTime.update(MATCH_CONFIG.timeLimitSeconds + 1);
    expect(mmTime.getPhase()).toBe('ended');
    expect(mmTime.getOutcome()).toBe('draw');
    expect(mmTime.getEndReason()).toBe('time');
  });

  it('returns cleanly to setup state', () => {
    const mm = new MatchManager();
    mm.startMatch([{ id: 'b1', name: 'PAS', team: 'bravo', role: 'assault' }]);
    mm.returnToSetup();
    expect(mm.getPhase()).toBe('setup');
    expect(mm.getScores().alpha).toBe(0);
    expect(mm.getKillFeed()).toHaveLength(0);
  });
});
