import { describe, expect, it } from 'vitest';
import {
  cumulativeXpForRank,
  DEFAULT_STARTING_RANK,
  DEFAULT_STARTING_XP,
  getNewlyUnlockedSkins,
  getRankMeta,
  getRankProgress,
  MATCH_XP_BONUS,
  MAX_RANK,
  MIN_RANK,
  requiredXpForNextRank,
  TOTAL_RANKS,
} from '../config/ranks';

describe('51-Rank EXP progression system (0..50)', () => {
  it('defines 51 ranks from 0 (Başlanğıc) to 50 (Marşal) with Mayor III at rank 33', () => {
    expect(MIN_RANK).toBe(0);
    expect(MAX_RANK).toBe(50);
    expect(TOTAL_RANKS).toBe(51);
    expect(getRankMeta(0).title).toBe('Başlanğıc');
    expect(getRankMeta(1).title).toBe('Əsgər I');
    expect(getRankMeta(33).title).toBe('Mayor III');
    expect(getRankMeta(46).title).toBe('Briqada Generalı');
    expect(getRankMeta(50).title).toBe('Marşal');
  });

  it('matches exact cumulative and next-rank EXP milestones', () => {
    expect(cumulativeXpForRank(0)).toBe(0);
    expect(cumulativeXpForRank(1)).toBe(2_000);
    expect(cumulativeXpForRank(4)).toBe(14_000);
    expect(cumulativeXpForRank(16)).toBe(260_000);
    expect(cumulativeXpForRank(30)).toBe(1_359_000);
    expect(cumulativeXpForRank(33)).toBe(1_902_000);
    expect(cumulativeXpForRank(35)).toBe(2_414_000);
    expect(cumulativeXpForRank(45)).toBe(7_474_000);
    expect(cumulativeXpForRank(50)).toBe(12_179_000);

    expect(requiredXpForNextRank(0)).toBe(2_000);
    expect(requiredXpForNextRank(33)).toBe(241_000);
    expect(requiredXpForNextRank(49)).toBe(1_121_000);
    expect(requiredXpForNextRank(50)).toBe(0);

    expect(DEFAULT_STARTING_RANK).toBe(0);
    expect(DEFAULT_STARTING_XP).toBe(0);
  });

  it('computes rank progress, Mayor III default state, match bonuses, and max rank clamp', () => {
    expect(getRankProgress(0).rankNumber).toBe(0);
    expect(getRankProgress(1_999).rankNumber).toBe(0);
    expect(getRankProgress(2_000).rankNumber).toBe(1);

    const starter = getRankProgress(DEFAULT_STARTING_XP);
    expect(starter.rankNumber).toBe(0);
    expect(starter.title).toBe('Başlanğıc');
    expect(starter.xpNeededForNext).toBe(2_000);
    expect(starter.xpIntoRank).toBe(0);

    const mayor = getRankProgress(1_902_000);
    expect(mayor.rankNumber).toBe(33);
    expect(mayor.title).toBe('Mayor III');
    expect(mayor.xpNeededForNext).toBe(241_000);
    expect(mayor.xpIntoRank).toBe(0);

    const maxProgress = getRankProgress(12_179_000 + 999_999);
    expect(maxProgress.rankNumber).toBe(50);
    expect(maxProgress.isMaxRank).toBe(true);
    expect(maxProgress.progressRatio).toBe(1);

    expect(MATCH_XP_BONUS.win).toBe(300);
    expect(MATCH_XP_BONUS.loss).toBe(100);
  });

  it('unlocks original weapon color finishes when crossing rank thresholds', () => {
    const skins0to5 = getNewlyUnlockedSkins(0, 5);
    expect(skins0to5.map((s) => s.id)).toContain('pas_firtinasi');

    const skins0to33 = getNewlyUnlockedSkins(0, 33);
    expect(skins0to33.map((s) => s.id)).toContain('qizil_mayak');
    expect(skins0to33.length).toBeGreaterThanOrEqual(5);
  });
});
