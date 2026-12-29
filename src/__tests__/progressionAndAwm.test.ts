import { describe, expect, it } from 'vitest';
import { MatchManager } from '../combat/MatchManager';
import { isHeadgearUnlocked } from '../config/headgear';
import { KILL_EVENTS, KILL_SYSTEM_CONFIG, RANK_UP_ANNOUNCEMENT } from '../config/killSystem';
import {
  advanceMissionProgress,
  computeCombatModifiers,
  getUnlockedTitleSlots,
  getWeaponUnlockInfo,
  toggleEquipTitleInProfile,
  unlockTitleInProfile,
} from '../config/progression';
import {
  activateFourStarGeneral,
  DEFAULT_PROFILE,
  FOUR_STAR_GENERAL_XP,
  loadProfile,
  restoreSavedCareer,
  type PlayerProfile,
} from '../config/storage';
import { WEAPONS } from '../config/weapons';
import { resolveBulletHits } from '../weapons/Ballistics';
import { WeaponSystem } from '../weapons/WeaponSystem';

const nrm = { x: -1, y: 0, z: 0 };
const fb = { x: 180, y: 1.5, z: 0 };

function makeProfile(overrides: Partial<PlayerProfile> = {}): PlayerProfile {
  return {
    ...DEFAULT_PROFILE,
    unlockedTitles: [],
    equippedTitles: [],
    missionTaskCounts: {},
    ...overrides,
  };
}

describe('Point Blank Progression, AWM & Quick-Swap', () => {
  it('unlocks title slots at Staff Sergeant (R8), SFC (R12), and Lieutenant (R17)', () => {
    expect(getUnlockedTitleSlots(0)).toBe(0);
    expect(getUnlockedTitleSlots(7)).toBe(0);
    expect(getUnlockedTitleSlots(8)).toBe(1);
    expect(getUnlockedTitleSlots(11)).toBe(1);
    expect(getUnlockedTitleSlots(12)).toBe(2);
    expect(getUnlockedTitleSlots(16)).toBe(2);
    expect(getUnlockedTitleSlots(17)).toBe(3);
    expect(getUnlockedTitleSlots(50)).toBe(3);
  });

  it('enforces Rank + Title weapon unlock chains (including AWM and LEYLEK)', () => {
    expect(getWeaponUnlockInfo('qargi', 0).unlocked).toBe(true);
    expect(getWeaponUnlockInfo('caxmaq', 0).unlocked).toBe(true);
    expect(getWeaponUnlockInfo('qarmaq', 0).unlocked).toBe(true);

    expect(getWeaponUnlockInfo('burulgan', 7).unlocked).toBe(false);
    expect(getWeaponUnlockInfo('burulgan', 8, ['recon_1']).unlocked).toBe(true);
    expect(getWeaponUnlockInfo('burulgan', 12).unlocked).toBe(true);

    expect(getWeaponUnlockInfo('awm', 17).unlocked).toBe(false);
    expect(getWeaponUnlockInfo('awm', 17, ['sniper_2']).unlocked).toBe(true);
    expect(getWeaponUnlockInfo('awm', 26).unlocked).toBe(true);

    expect(getWeaponUnlockInfo('leylek', 26).unlocked).toBe(false);
    expect(getWeaponUnlockInfo('leylek', 26, ['sniper_3']).unlocked).toBe(true);
    expect(getWeaponUnlockInfo('leylek', 31).unlocked).toBe(true);
  });

  it('unlocks titles, enforces 1-per-branch & slot cap, aggregates +/- modifiers, and unlocks class berets', () => {
    const p = makeProfile({
      ribbons: 20,
      medals: 6,
      masterMedals: 3,
      selectedHeadgearId: 'yellow_beret',
      selectedArmorId: 'heavy_vest_132',
      selectedAmmoId: 'hollow_point',
      quickChangeEnabled: true,
    });

    expect(unlockTitleInProfile(p, 'sniper_1', 26)).toBe(true);
    expect(unlockTitleInProfile(p, 'sniper_2', 26)).toBe(true);
    expect(unlockTitleInProfile(p, 'sniper_3', 26)).toBe(true);
    expect(isHeadgearUnlocked('yellow_beret', 17, p.unlockedTitles)).toBe(true);

    expect(unlockTitleInProfile(p, 'assault_1', 26)).toBe(true);
    expect(toggleEquipTitleInProfile(p, 'sniper_1', 26).ok).toBe(true);
    // Same branch replaces sniper_1 with sniper_3 cleanly
    expect(toggleEquipTitleInProfile(p, 'sniper_3', 26).ok).toBe(true);
    expect(p.equippedTitles).toEqual(['sniper_3']);

    expect(toggleEquipTitleInProfile(p, 'assault_1', 26).ok).toBe(true);
    expect(p.equippedTitles).toHaveLength(2);

    const mods = computeCombatModifiers(p, 26);
    expect(mods.armorBonusHp).toBe(32); // 132 HP tier
    expect(mods.armorDamageFactor).toBeCloseTo(0.92, 2);
    expect(mods.ammoDamageMult).toBeCloseTo(1.12, 2);
    expect(mods.ammoSpreadMult).toBeCloseTo(1.18, 2);
    expect(mods.rangeDamageBonus).toBeCloseTo(0.15, 2);
    expect(mods.weaponSwitchSpeedMult).toBeGreaterThan(1.5); // sniper_3 + yellow_beret + quickChange
    expect(mods.activeTitleCount).toBe(2);
    expect(mods.maxTitleSlots).toBe(3);
  });

  it('tracks Mission Card progress, awards ribbons/medals/XP, and rolls over completed card', () => {
    const p = makeProfile({ activeMissionCardId: 'card_assault', ribbons: 0, medals: 0, points: 500 });
    expect(advanceMissionProgress(p, { kind: 'kill', amount: 5 }).ribbonsEarned).toBe(1);
    expect(advanceMissionProgress(p, { kind: 'headshot', amount: 2 }).ribbonsEarned).toBe(1);
    expect(advanceMissionProgress(p, { kind: 'melee_kill', amount: 1 }).ribbonsEarned).toBe(1);
    const done = advanceMissionProgress(p, { kind: 'match_win', amount: 1 });
    expect(done.cardCompleted).toBe(true);
    expect(done.medalsEarned).toBe(1);
    expect(done.pointsEarned).toBe(450);
    expect(done.xpEarned).toBe(2500);
    expect(p.ribbons).toBe(4);
    expect(p.medals).toBe(1);
    expect(p.points).toBe(950);
    expect(p.completedCardsCount).toBe(1);
  });

  it('implements Point Blank damage pipeline: AWM chest/leg/HP tiers, SMG dropoff, sniper retention, hollow point', () => {
    // AWM chest = 102 (kills 100 HP, leaves 120/132 HP alive!)
    const awmChest = resolveBulletHits(
      [{ kind: 'target', distance: 40, point: { x: 40, y: 1.1, z: 0 }, normal: nrm, targetId: 't1', zone: 'body' }],
      WEAPONS.awm,
      fb,
    );
    expect(awmChest.targetHits[0].damage).toBe(102);

    // AWM leg = 102 * 0.72 = 73.4 (does NOT 1-shot!)
    const awmLeg = resolveBulletHits(
      [{ kind: 'target', distance: 40, point: { x: 40, y: 0.4, z: 0 }, normal: nrm, targetId: 't1', zone: 'leg' }],
      WEAPONS.awm,
      fb,
    );
    expect(awmLeg.targetHits[0].damage).toBeCloseTo(73.4, 1);

    // AWM holds damage at 100 m
    const awm100m = resolveBulletHits(
      [{ kind: 'target', distance: 100, point: { x: 100, y: 1.1, z: 0 }, normal: nrm, targetId: 't1', zone: 'body' }],
      WEAPONS.awm,
      fb,
    );
    expect(awm100m.targetHits[0].damage).toBe(102);

    // SMG drops sharply at 45 m
    const smgClose = resolveBulletHits(
      [{ kind: 'target', distance: 10, point: { x: 10, y: 1.1, z: 0 }, normal: nrm, targetId: 't1', zone: 'body' }],
      WEAPONS.burulgan,
      fb,
    );
    const smgFar = resolveBulletHits(
      [{ kind: 'target', distance: 45, point: { x: 45, y: 1.1, z: 0 }, normal: nrm, targetId: 't1', zone: 'body' }],
      WEAPONS.burulgan,
      fb,
    );
    expect(smgFar.targetHits[0].damage).toBeLessThan(smgClose.targetHits[0].damage * 0.6);

    // Hollow point +12%
    const awmHp = resolveBulletHits(
      [{ kind: 'target', distance: 25, point: { x: 25, y: 1.1, z: 0 }, normal: nrm, targetId: 't1', zone: 'body' }],
      WEAPONS.awm,
      fb,
      { ammoDamageMult: 1.12 },
    );
    expect(awmHp.targetHits[0].damage).toBeCloseTo(114.2, 1);

    // Armor 132 HP survives AWM chest hit
    const mm = new MatchManager();
    mm.setPlayerArmor(32, 0.92);
    mm.startMatch([{ id: 'b1', name: 'PAS', team: 'bravo', role: 'sniper' }]);
    mm.clearPlayerSpawnProtection();
    const res = mm.applyPlayerDamage(102, 'b1', 'PAS', 'bravo', 'awm', false);
    expect(res.died).toBe(false);
    expect(res.remainingHp).toBeGreaterThan(30);
  });

  it('cancels bolt-action cycle via Point Blank Q + Q Quick-Swap on AWM and LEYLEK', () => {
    const ws = new WeaponSystem();
    ws.resetForRespawn('awm', true);
    const shot1 = ws.update({
      dt: 0.016,
      fireHeld: true,
      firePressed: true,
      reloadPressed: false,
      inspectPressed: false,
      adsPressed: false,
      wheelDelta: 0,
      shiftHeld: false,
      moveSpeed: 0,
      grounded: true,
    });
    expect(shot1?.weaponId).toBe('awm');
    expect(ws.getActiveState().boltTimer).toBeGreaterThan(1.0);

    // Q -> knife/secondary -> Q -> AWM cancels boltTimer and shortens fireCooldown below full 1.3s bolt cycle!
    expect(ws.switchTo('qarmaq')).toBe(true);
    expect(ws.switchTo('awm')).toBe(true);
    expect(ws.getActiveState().boltTimer).toBe(0);
    expect(ws.getActiveState().fireCooldown).toBeLessThan(60 / WEAPONS.awm.rpm);
    expect(ws.getActiveState().fireCooldown).toBeCloseTo(WEAPONS.awm.drawTime + 0.36, 2);
  });

  it('migrates v3 saved profiles (e.g. 1,250 XP) cleanly to v4 without losing XP', () => {
    const store = new Map<string, string>();
    const prev = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
        length: 0,
        key: () => null,
      },
    });
    try {
      store.set(
        'demir_sahil_profile',
        JSON.stringify({ version: 3, data: { totalXp: 1250, totalKills: 0, selectedHeadgearId: 'helmet' } }),
      );
      const loaded = loadProfile();
      expect(loaded.totalXp).toBe(1250);
      expect(loaded.points).toBe(500);
      expect(loaded.selectedArmorId).toBe('standard');
      expect(loaded.selectedAmmoId).toBe('fmj');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prev });
    }
  });

  it('reversibly promotes to 4-star General and restores exact real career snapshot', () => {
    const realCareer = makeProfile({
      totalXp: 7550,
      totalKills: 18,
      totalHeadshots: 2,
      totalStars: 18,
      matchesPlayed: 3,
      matchesWon: 2,
      callsign: 'Amil',
      squadTag: 'DEV',
      points: 1410,
      ribbons: 3,
      selectedHeadgearId: 'helmet',
      selectedArmorId: 'standard',
      selectedAmmoId: 'fmj',
      quickChangeEnabled: false,
      careerEpoch: 1,
    });

    const general = activateFourStarGeneral(realCareer);
    expect(general.totalXp).toBe(FOUR_STAR_GENERAL_XP);
    expect(general.generalBoostActive).toBe(true);
    expect(general.unlockedTitles).toHaveLength(12);
    expect(general.equippedTitles).toEqual(['assault_3', 'sniper_3', 'support_3']);
    expect(general.selectedHeadgearId).toBe('red_beret');
    expect(general.selectedArmorId).toBe('heavy_vest_132');
    expect(general.selectedAmmoId).toBe('hollow_point');
    expect(general.quickChangeEnabled).toBe(true);
    expect(general.savedCareerSnapshot?.totalXp).toBe(7550);
    expect(general.savedCareerSnapshot?.callsign).toBe('Amil');

    const restored = restoreSavedCareer(general);
    expect(restored.generalBoostActive).toBe(false);
    expect(restored.savedCareerSnapshot).toBeNull();
    expect(restored.totalXp).toBe(7550);
    expect(restored.totalKills).toBe(18);
    expect(restored.callsign).toBe('Amil');
    expect(restored.squadTag).toBe('DEV');
    expect(restored.points).toBe(1410);
    expect(restored.ribbons).toBe(3);
    expect(restored.unlockedTitles).toEqual([]);
    expect(restored.selectedArmorId).toBe('standard');
  });

  it('heals player by +40% max HP via MatchManager.healPlayerPercent', () => {
    const mm = new MatchManager();
    mm.setPlayerArmor(32, 0.92); // maxHp = 132
    mm.startMatch([{ id: 'b1', name: 'PAS', team: 'bravo', role: 'assault' }]);
    mm.clearPlayerSpawnProtection();
    mm.applyPlayerDamage(80, 'b1', 'PAS', 'bravo', 'qargi', false);
    const before = mm.getPlayerState().hp;
    expect(before).toBeLessThan(132);

    const healRes = mm.healPlayerPercent(0.4);
    expect(healRes.healed).toBe(Math.round(132 * 0.4));
    expect(healRes.newHp).toBe(Math.min(132, before + Math.round(132 * 0.4)));

    // Full HP should not overheal
    mm.healPlayerPercent(1.0);
    expect(mm.healPlayerPercent(0.4).healed).toBe(0);
  });

  it('auto-holds breath on AWM and LEYLEK while scoped and standing still', () => {
    const ws = new WeaponSystem();
    ws.resetForRespawn('awm', true);
    ws.update({
      dt: 0.016,
      fireHeld: false,
      firePressed: false,
      reloadPressed: false,
      inspectPressed: false,
      adsPressed: true,
      wheelDelta: 0,
      shiftHeld: false,
      moveSpeed: 0,
      grounded: true,
    });
    expect(ws.isSniperScoped()).toBe(true);
    expect(ws.isHoldingBreath()).toBe(true);
    expect(ws.getScopeSway()).toEqual({ yawRad: 0, pitchRad: 0 });
  });

  it('maps all 19 announcer voice keys cleanly to English clip names', () => {
    const requiredKeys = new Set<string>([
      ...KILL_SYSTEM_CONFIG.ordinaryKillVoiceKeys,
      ...Object.values(KILL_EVENTS).map((e) => e.voiceKey),
      RANK_UP_ANNOUNCEMENT.voiceKey,
      'ready_for_war',
      'victory',
      'defeat',
      'draw',
    ]);
    expect(requiredKeys.size).toBe(19);
    for (const key of requiredKeys) {
      expect(key).toMatch(/^[a-z0-9_]+$/);
    }
    expect(KILL_EVENTS.headshot.voiceText).toBe('Headshot!');
    expect(KILL_EVENTS.double.voiceKey).toBe('double_kill');
    expect(KILL_EVENTS.triple.voiceKey).toBe('triple_kill');
    expect(KILL_EVENTS.storm.voiceKey).toBe('mega_kill');
    expect(KILL_EVENTS.collateral.voiceKey).toBe('piercing_shot');
    expect(KILL_EVENTS.marksman.voiceKey).toBe('head_hunter');
  });
});
