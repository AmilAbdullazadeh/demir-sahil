import { describe, expect, it } from 'vitest';
import { MatchManager } from '../combat/MatchManager';
import {
  getHeadgearById,
  HEADGEAR_BY_ID,
  HEADGEAR_LIST,
  isHeadgearUnlocked,
  RED_BERET_UNLOCK_RANK,
  resolveEquippedHeadgear,
} from '../config/headgear';
import { MATCH_CONFIG } from '../config/match';

function setupPlayingMatch(headgearId: 'none' | 'helmet' | 'red_beret'): MatchManager {
  const mm = new MatchManager();
  mm.setPlayerHeadgear(getHeadgearById(headgearId));
  mm.startMatch([{ id: 'b1', name: 'DUZ', team: 'bravo', role: 'assault' }]);
  mm.clearPlayerSpawnProtection();
  return mm;
}

describe('Headgear catalog, rank gating, and combat mitigation', () => {
  it('defines the 5 headgear specs including class berets and gates Red Beret at rank 31 (or assault_3)', () => {
    expect(HEADGEAR_LIST).toHaveLength(5);
    expect(RED_BERET_UNLOCK_RANK).toBe(31);
    expect(HEADGEAR_BY_ID.none.unlockRank).toBe(0);
    expect(HEADGEAR_BY_ID.helmet.unlockRank).toBe(0);
    expect(HEADGEAR_BY_ID.red_beret.unlockRank).toBe(31);
    expect(HEADGEAR_BY_ID.blue_beret.unlockRank).toBe(26);
    expect(HEADGEAR_BY_ID.yellow_beret.unlockRank).toBe(26);

    expect(isHeadgearUnlocked('none', 0)).toBe(true);
    expect(isHeadgearUnlocked('helmet', 0)).toBe(true);
    expect(isHeadgearUnlocked('red_beret', 0)).toBe(false);
    expect(isHeadgearUnlocked('red_beret', 30)).toBe(false);
    expect(isHeadgearUnlocked('red_beret', 31)).toBe(true);
    expect(isHeadgearUnlocked('red_beret', 33)).toBe(true);
    expect(isHeadgearUnlocked('red_beret', 17, ['assault_3'])).toBe(true);
    expect(isHeadgearUnlocked('blue_beret', 17, ['recon_3'])).toBe(true);
    expect(isHeadgearUnlocked('yellow_beret', 26)).toBe(true);
  });

  it('resolves equipped headgear safely across locked, valid, and invalid IDs', () => {
    expect(resolveEquippedHeadgear('red_beret', 25).id).toBe('helmet');
    expect(resolveEquippedHeadgear('red_beret', 31).id).toBe('red_beret');
    expect(resolveEquippedHeadgear('helmet', 0).id).toBe('helmet');
    expect(resolveEquippedHeadgear('none', 33).id).toBe('none');
    expect(resolveEquippedHeadgear('invalid', 33).id).toBe('none');
    expect(resolveEquippedHeadgear(undefined, 33).id).toBe('none');
    expect(getHeadgearById('nonexistent').id).toBe('none');
  });

  it('applies headgear bonus HP in MatchManager without mutating MATCH_CONFIG.playerMaxHp', () => {
    expect(MATCH_CONFIG.playerMaxHp).toBe(100);

    const mmNone = setupPlayingMatch('none');
    expect(mmNone.getPlayerState().maxHp).toBe(100);
    expect(mmNone.getPlayerState().hp).toBe(100);
    expect(mmNone.getPlayerState().headshotBlocksRemaining).toBe(0);

    const mmHelmet = setupPlayingMatch('helmet');
    expect(mmHelmet.getPlayerState().maxHp).toBe(110);
    expect(mmHelmet.getPlayerState().hp).toBe(110);
    expect(mmHelmet.getPlayerState().headshotBlocksRemaining).toBe(1);

    const mmBeret = setupPlayingMatch('red_beret');
    expect(mmBeret.getPlayerState().maxHp).toBe(120);
    expect(mmBeret.getPlayerState().hp).toBe(120);
    expect(mmBeret.getPlayerState().headshotBlocksRemaining).toBe(1);

    expect(MATCH_CONFIG.playerMaxHp).toBe(100);
  });

  it('mitigates headshots and consumes 1st-shot deflection charge accurately', () => {
    const mmNone = setupPlayingMatch('none');
    const noneHit = mmNone.applyPlayerDamage(100, 'b1', 'DUZ', 'bravo', 'leylek', true);
    expect(noneHit.applied).toBe(true);
    expect(noneHit.headshotDeflected).toBe(false);
    expect(noneHit.appliedDamage).toBe(100);
    expect(noneHit.died).toBe(true);
    expect(noneHit.remainingHp).toBe(0);

    const mmHelmet = setupPlayingMatch('helmet');
    const helmetFirst = mmHelmet.applyPlayerDamage(100, 'b1', 'DUZ', 'bravo', 'leylek', true);
    expect(helmetFirst.applied).toBe(true);
    expect(helmetFirst.headshotDeflected).toBe(true);
    expect(helmetFirst.appliedDamage).toBe(40);
    expect(helmetFirst.died).toBe(false);
    expect(helmetFirst.remainingHp).toBe(70);
    expect(mmHelmet.getPlayerState().headshotBlocksRemaining).toBe(0);

    const helmetSecond = mmHelmet.applyPlayerDamage(100, 'b1', 'DUZ', 'bravo', 'leylek', true);
    expect(helmetSecond.applied).toBe(true);
    expect(helmetSecond.headshotDeflected).toBe(false);
    expect(helmetSecond.appliedDamage).toBe(72);
    expect(helmetSecond.died).toBe(true);
    expect(helmetSecond.remainingHp).toBe(0);

    const mmBeret = setupPlayingMatch('red_beret');
    const beretFirst = mmBeret.applyPlayerDamage(100, 'b1', 'DUZ', 'bravo', 'leylek', true);
    expect(beretFirst.applied).toBe(true);
    expect(beretFirst.headshotDeflected).toBe(true);
    expect(beretFirst.appliedDamage).toBe(31);
    expect(beretFirst.died).toBe(false);
    expect(beretFirst.remainingHp).toBe(89);
    expect(mmBeret.getPlayerState().headshotBlocksRemaining).toBe(0);

    const beretSecond = mmBeret.applyPlayerDamage(100, 'b1', 'DUZ', 'bravo', 'leylek', true);
    expect(beretSecond.applied).toBe(true);
    expect(beretSecond.headshotDeflected).toBe(false);
    expect(beretSecond.appliedDamage).toBe(62);
    expect(beretSecond.died).toBe(false);
    expect(beretSecond.remainingHp).toBe(27);
  });

  it('restores full headgear maxHp and deflection charges on respawnPlayer', () => {
    const mm = setupPlayingMatch('helmet');
    mm.applyPlayerDamage(100, 'b1', 'DUZ', 'bravo', 'leylek', true);
    expect(mm.getPlayerState().headshotBlocksRemaining).toBe(0);

    mm.applyPlayerDamage(100, 'b1', 'DUZ', 'bravo', 'leylek', true);
    expect(mm.getPlayerState().alive).toBe(false);

    mm.respawnPlayer();
    expect(mm.getPlayerState().alive).toBe(true);
    expect(mm.getPlayerState().hp).toBe(110);
    expect(mm.getPlayerState().maxHp).toBe(110);
    expect(mm.getPlayerState().headshotBlocksRemaining).toBe(1);
  });

  it('does not reduce body shot damage regardless of equipped headgear', () => {
    for (const id of ['none', 'helmet', 'red_beret'] as const) {
      const mm = setupPlayingMatch(id);
      const expectedMaxHp = 100 + HEADGEAR_BY_ID[id].bonusHp;
      const bodyHit = mm.applyPlayerDamage(45, 'b1', 'DUZ', 'bravo', 'qargi', false);
      expect(bodyHit.applied).toBe(true);
      expect(bodyHit.headshotDeflected).toBe(false);
      expect(bodyHit.appliedDamage).toBe(45);
      expect(bodyHit.remainingHp).toBe(expectedMaxHp - 45);
      expect(mm.getPlayerState().headshotBlocksRemaining).toBe(
        HEADGEAR_BY_ID[id].headshotBlockCharges,
      );
    }
  });
});
