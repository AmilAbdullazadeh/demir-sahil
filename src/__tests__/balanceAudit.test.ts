import { describe, expect, it } from 'vitest';
import { FINAL_KILL_SLOWMO } from '../config/effects';
import { KILL_EVENTS, KILL_SYSTEM_CONFIG, type KillEventId } from '../config/killSystem';
import { BOT_DIFFICULTY, MATCH_CONFIG } from '../config/match';
import { PALETTE } from '../config/palette';
import {
  cumulativeXpForRank,
  DEFAULT_STARTING_RANK,
  DEFAULT_STARTING_XP,
  MATCH_XP_BONUS,
  MAX_RANK,
  MIN_RANK,
  requiredXpForNextRank,
  TOTAL_RANKS,
} from '../config/ranks';
import { DEFAULT_SETTINGS } from '../config/storage';
import { GRENADE_CONFIG, HITZONE_MULTIPLIERS, WEAPONS } from '../config/weapons';

describe('Balance Audit — DƏMİR SAHİL Specification', () => {
  it('matches weapon damage, RPM, mag size, reload, zoom, and penetration specs', () => {
    expect(WEAPONS.qargi.damage).toBe(27);
    expect(WEAPONS.qargi.rpm).toBe(640);
    expect(WEAPONS.qargi.magSize).toBe(30);
    expect(WEAPONS.qargi.reserveAmmo).toBe(180);
    expect(WEAPONS.qargi.reloadTime).toBe(2.4);
    expect(WEAPONS.qargi.zoomLevels).toEqual([1.5]);
    expect(WEAPONS.qargi.accurateShotCount).toBe(5);
    expect(WEAPONS.qargi.recoilPattern.length).toBe(30);

    expect(WEAPONS.leylek.damage).toBe(120);
    expect(WEAPONS.leylek.rpm).toBe(40);
    expect(WEAPONS.leylek.magSize).toBe(5);
    expect(WEAPONS.leylek.reserveAmmo).toBe(35);
    expect(WEAPONS.leylek.reloadTime).toBe(3.4);
    expect(WEAPONS.leylek.zoomLevels).toEqual([4, 8]);
    expect(WEAPONS.leylek.holdBreath?.maxDuration).toBe(6.0);
    expect(WEAPONS.leylek.penetration).toEqual({
      maxWalls: 1,
      maxTargets: 1,
      damageMultiplier: 0.85,
    });

    expect(WEAPONS.caxmaq.damage).toBe(26);
    expect(WEAPONS.caxmaq.rpm).toBe(380);
    expect(WEAPONS.caxmaq.magSize).toBe(17);
    expect(WEAPONS.caxmaq.reserveAmmo).toBe(85);
    expect(WEAPONS.caxmaq.reloadTime).toBe(1.5);

    expect(WEAPONS.qarmaq.damage).toBe(55);
    expect(WEAPONS.qarmaq.backstabDamage).toBe(100);

    expect(WEAPONS.burulgan.damage).toBe(22);
    expect(WEAPONS.burulgan.rpm).toBe(780);
    expect(WEAPONS.burulgan.magSize).toBe(35);
    expect(WEAPONS.burulgan.reserveAmmo).toBe(210);
    expect(WEAPONS.burulgan.reloadTime).toBe(1.9);
    expect(WEAPONS.burulgan.zoomLevels).toEqual([1.25]);
    expect(WEAPONS.burulgan.accurateShotCount).toBe(7);
    expect(WEAPONS.burulgan.recoilPattern.length).toBe(35);

    expect(GRENADE_CONFIG.maxDamage).toBe(110);
    expect(GRENADE_CONFIG.radius).toBe(5.0);
    expect(GRENADE_CONFIG.countPerLife).toBe(1);

    expect(WEAPONS.qargi.slot).toBe(1);
    expect(WEAPONS.leylek.slot).toBe(2);
    expect(WEAPONS.burulgan.slot).toBe(3);
    expect(WEAPONS.caxmaq.slot).toBe(4);
    expect(WEAPONS.qarmaq.slot).toBe(5);
    expect(WEAPONS.qumbara.slot).toBe(6);
    expect(WEAPONS.awm.slot).toBe(7);
    expect(WEAPONS.awm.damage).toBe(102);
    expect(WEAPONS.awm.fireMode).toBe('bolt');
    expect(WEAPONS.qumbara.fireMode).toBe('throwable');
  });

  it('matches hit-zone multipliers', () => {
    expect(HITZONE_MULTIPLIERS).toEqual({
      head: 4.0,
      body: 1.0,
      leg: 0.72,
    });
  });

  it('matches match rules and bot difficulty parameters', () => {
    expect(MATCH_CONFIG.defaultAllies).toBe(4);
    expect(MATCH_CONFIG.defaultEnemies).toBe(5);
    expect(MATCH_CONFIG.minAllies).toBe(0);
    expect(MATCH_CONFIG.maxAllies).toBe(4);
    expect(MATCH_CONFIG.minEnemies).toBe(3);
    expect(MATCH_CONFIG.maxEnemies).toBe(8);
    expect(MATCH_CONFIG.scoreLimit).toBe(40);
    expect(MATCH_CONFIG.timeLimitSeconds).toBe(480);
    expect(MATCH_CONFIG.respawnDelaySeconds).toBe(3.0);
    expect(MATCH_CONFIG.spawnProtectionSeconds).toBe(2.0);
    expect(MATCH_CONFIG.playerMaxHp).toBe(100);
    expect(MATCH_CONFIG.botMaxHp).toBe(100);

    expect(BOT_DIFFICULTY.easy.reactionMs).toBe(450);
    expect(BOT_DIFFICULTY.medium.reactionMs).toBe(280);
    expect(BOT_DIFFICULTY.hard.reactionMs).toBe(180);
    expect(BOT_DIFFICULTY.easy.aimErrorDeg).toBeGreaterThan(BOT_DIFFICULTY.medium.aimErrorDeg);
    expect(BOT_DIFFICULTY.medium.aimErrorDeg).toBeGreaterThan(BOT_DIFFICULTY.hard.aimErrorDeg);
  });

  it('matches all 12 kill event XP values and announcer queue constraints', () => {
    const expectedXp: Record<KillEventId, number> = {
      kill: 100,
      headshot: 50,
      double: 50,
      triple: 100,
      storm: 150,
      collateral: 150,
      marksman: 150,
      silent: 75,
      explosion: 50,
      revenge: 50,
      streak5: 200,
      streak10: 500,
    };

    const keys = Object.keys(expectedXp) as KillEventId[];
    expect(keys.length).toBe(12);
    for (const id of keys) {
      expect(KILL_EVENTS[id].xp).toBe(expectedXp[id]);
    }

    expect(KILL_SYSTEM_CONFIG.multiKillWindowMs).toBe(4000);
    expect(KILL_SYSTEM_CONFIG.announcerMaxQueueSize).toBe(2);
    expect(KILL_SYSTEM_CONFIG.announcerStaleMs).toBe(1500);
  });

  it('matches 51-rank structure (0..50), Mayor III start, EXP ladder, and match XP bonuses', () => {
    expect(MIN_RANK).toBe(0);
    expect(MAX_RANK).toBe(50);
    expect(TOTAL_RANKS).toBe(51);

    expect(DEFAULT_STARTING_RANK).toBe(0);
    expect(DEFAULT_STARTING_XP).toBe(0);
    expect(cumulativeXpForRank(33)).toBe(1_902_000);
    expect(cumulativeXpForRank(50)).toBe(12_179_000);
    expect(requiredXpForNextRank(33)).toBe(241_000);
    expect(requiredXpForNextRank(50)).toBe(0);

    expect(MATCH_XP_BONUS.win).toBe(300);
    expect(MATCH_XP_BONUS.loss).toBe(100);
  });

  it('matches final-kill slow-mo, palette hex codes, and Ctrl+W safe crouch default', () => {
    expect(FINAL_KILL_SLOWMO.durationRealSec).toBe(0.8);
    expect(FINAL_KILL_SLOWMO.timeScale).toBe(0.35);

    expect(PALETTE.saltWhite).toBe(0xede8dc);
    expect(PALETTE.rust).toBe(0xa8482a);
    expect(PALETTE.sea).toBe(0x1f5c63);
    expect(PALETTE.signalYellow).toBe(0xf2b632);

    expect(DEFAULT_SETTINGS.keybinds.crouch).toBe('KeyC');
    expect(DEFAULT_SETTINGS.keybinds.crouch).not.toMatch(/Control/i);
  });
});
