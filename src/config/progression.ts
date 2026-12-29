import { getHeadgearById, isHeadgearUnlocked, type HeadgearId } from './headgear';
import type { PlayerProfile } from './storage';
import type { WeaponId } from './weapons';

export type ArmorTierId = 'standard' | 'reinforced_120' | 'heavy_vest_132';
export type AmmoTypeId = 'fmj' | 'hollow_point';
export type TitleBranch = 'assault' | 'recon' | 'sniper' | 'support';
export type TitleId =
  | 'assault_1' | 'assault_2' | 'assault_3'
  | 'recon_1' | 'recon_2' | 'recon_3'
  | 'sniper_1' | 'sniper_2' | 'sniper_3'
  | 'support_1' | 'support_2' | 'support_3';
export type MissionCardId = 'card_assault' | 'card_recon' | 'card_sniper' | 'card_support';

export const QUICK_CHANGE_UNLOCK_RANK = 17; // Kiçik Leytenant I

export interface ArmorTierSpec {
  id: ArmorTierId;
  nameAz: string;
  descAz: string;
  unlockRank: number;
  baseHp: number;
  bonusHp: number; // over standard 100 HP
  armorDamageFactor: number;
}

export const ARMOR_TIERS: readonly ArmorTierSpec[] = [
  {
    id: 'standard',
    nameAz: 'Standart (100 CAN)',
    descAz: 'Zireh x1.00',
    unlockRank: 0,
    baseHp: 100,
    bonusHp: 0,
    armorDamageFactor: 1.0,
  },
  {
    id: 'reinforced_120',
    nameAz: 'Gücləndirilmiş (120 CAN)',
    descAz: '+20 CAN · Zireh x0.96',
    unlockRank: 12,
    baseHp: 120,
    bonusHp: 20,
    armorDamageFactor: 0.96,
  },
  {
    id: 'heavy_vest_132',
    nameAz: 'Ağır Jilet (132 CAN)',
    descAz: '+32 CAN · Zireh x0.92',
    unlockRank: 21,
    baseHp: 132,
    bonusHp: 32,
    armorDamageFactor: 0.92,
  },
] as const;

export const ARMOR_BY_ID: Record<ArmorTierId, ArmorTierSpec> = {
  standard: ARMOR_TIERS[0],
  reinforced_120: ARMOR_TIERS[1],
  heavy_vest_132: ARMOR_TIERS[2],
};

export function isArmorTierId(v: unknown): v is ArmorTierId {
  return v === 'standard' || v === 'reinforced_120' || v === 'heavy_vest_132';
}

export interface AmmoTypeSpec {
  id: AmmoTypeId;
  nameAz: string;
  descAz: string;
  unlockRank: number;
  damageMult: number;
  spreadMult: number;
}

export const AMMO_TYPES: readonly AmmoTypeSpec[] = [
  {
    id: 'fmj',
    nameAz: 'Standart (FMJ)',
    descAz: 'Zərər x1.00 · Dəqiqlik 100%',
    unlockRank: 0,
    damageMult: 1.0,
    spreadMult: 1.0,
  },
  {
    id: 'hollow_point',
    nameAz: 'Hollow Point (+12%)',
    descAz: 'Zərər +12% · Dəqiqlik -18%',
    unlockRank: 8,
    damageMult: 1.12,
    spreadMult: 1.18,
  },
] as const;

export const AMMO_BY_ID: Record<AmmoTypeId, AmmoTypeSpec> = {
  fmj: AMMO_TYPES[0],
  hollow_point: AMMO_TYPES[1],
};

export function isAmmoTypeId(v: unknown): v is AmmoTypeId {
  return v === 'fmj' || v === 'hollow_point';
}

export interface TitleSpec {
  id: TitleId;
  branch: TitleBranch;
  tier: 1 | 2 | 3;
  nameAz: string;
  buffTextAz: string;
  debuffTextAz: string;
  unlockRank: number;
  costRibbons: number;
  costMedals: number;
  costMasterMedals: number;
  prerequisiteTitleId?: TitleId;
  unlocksBeret?: HeadgearId;
  unlocksWeapon?: WeaponId;
  fireRateBonus?: number;
  recoilMult?: number;
  firstShotSpreadMult?: number;
  moveSpeedBonus?: number;
  rangeDamageBonus?: number;
  reloadSpeedBonus?: number;
  weaponSwitchSpeedBonus?: number;
  grenadeThrowBonus?: number;
  grenadeRadiusBonus?: number;
}

export const TITLE_BRANCH_NAMES: Record<TitleBranch, string> = {
  assault: 'Hücum (Assault)',
  recon: 'Kəşfiyyat (SMG)',
  sniper: 'Snayper (Sniper)',
  support: 'Dəstək (Support)',
};

export const TITLES: readonly TitleSpec[] = [
  // Assault branch
  {
    id: 'assault_1',
    branch: 'assault',
    tier: 1,
    nameAz: 'Hücumçu I',
    buffTextAz: 'Atış +4%, Təpmə -5%',
    debuffTextAz: 'İlk güllə +8%',
    unlockRank: 8,
    costRibbons: 2,
    costMedals: 0,
    costMasterMedals: 0,
    fireRateBonus: 0.04,
    recoilMult: 0.95,
    firstShotSpreadMult: 1.08,
  },
  {
    id: 'assault_2',
    branch: 'assault',
    tier: 2,
    nameAz: 'Hücumçu II',
    buffTextAz: 'Atış +7%, Təpmə -10%',
    debuffTextAz: 'Hərəkət -3%',
    unlockRank: 12,
    costRibbons: 4,
    costMedals: 1,
    costMasterMedals: 0,
    prerequisiteTitleId: 'assault_1',
    fireRateBonus: 0.07,
    recoilMult: 0.9,
    moveSpeedBonus: -0.03,
  },
  {
    id: 'assault_3',
    branch: 'assault',
    tier: 3,
    nameAz: 'Hücum Ustası',
    buffTextAz: 'Atış +10%, Təpmə -15% · Qırmızı Bere',
    debuffTextAz: 'Hərəkət -5%',
    unlockRank: 17,
    costRibbons: 6,
    costMedals: 2,
    costMasterMedals: 1,
    prerequisiteTitleId: 'assault_2',
    unlocksBeret: 'red_beret',
    fireRateBonus: 0.1,
    recoilMult: 0.85,
    moveSpeedBonus: -0.05,
  },
  // Recon / SMG branch
  {
    id: 'recon_1',
    branch: 'recon',
    tier: 1,
    nameAz: 'Kəşfiyyatçı I',
    buffTextAz: 'Sürət +4% · ARI kilidi açılır',
    debuffTextAz: 'Təpmə +5%',
    unlockRank: 8,
    costRibbons: 2,
    costMedals: 0,
    costMasterMedals: 0,
    unlocksWeapon: 'burulgan',
    moveSpeedBonus: 0.04,
    recoilMult: 1.05,
  },
  {
    id: 'recon_2',
    branch: 'recon',
    tier: 2,
    nameAz: 'Kəşfiyyatçı II',
    buffTextAz: 'Sürət +7%, Switch +10%',
    debuffTextAz: 'Uzaq zərər -4%',
    unlockRank: 12,
    costRibbons: 4,
    costMedals: 1,
    costMasterMedals: 0,
    prerequisiteTitleId: 'recon_1',
    moveSpeedBonus: 0.07,
    weaponSwitchSpeedBonus: 0.1,
    rangeDamageBonus: -0.04,
  },
  {
    id: 'recon_3',
    branch: 'recon',
    tier: 3,
    nameAz: 'Kəşfiyyat Ustası',
    buffTextAz: 'Sürət +10%, Switch +16% · Mavi Bere',
    debuffTextAz: 'Təpmə +8%',
    unlockRank: 17,
    costRibbons: 6,
    costMedals: 2,
    costMasterMedals: 1,
    prerequisiteTitleId: 'recon_2',
    unlocksBeret: 'blue_beret',
    moveSpeedBonus: 0.1,
    weaponSwitchSpeedBonus: 0.16,
    recoilMult: 1.08,
  },
  // Sniper branch
  {
    id: 'sniper_1',
    branch: 'sniper',
    tier: 1,
    nameAz: 'Nişançı I',
    buffTextAz: 'Uzaq zərər +6%, İlk güllə -12%',
    debuffTextAz: 'Atış -4%',
    unlockRank: 8,
    costRibbons: 2,
    costMedals: 0,
    costMasterMedals: 0,
    rangeDamageBonus: 0.06,
    firstShotSpreadMult: 0.88,
    fireRateBonus: -0.04,
  },
  {
    id: 'sniper_2',
    branch: 'sniper',
    tier: 2,
    nameAz: 'Nişançı II',
    buffTextAz: 'Uzaq zərər +10%, İlk güllə -20% · AWM kilidi',
    debuffTextAz: 'Hərəkət -4%',
    unlockRank: 17,
    costRibbons: 4,
    costMedals: 1,
    costMasterMedals: 0,
    prerequisiteTitleId: 'sniper_1',
    unlocksWeapon: 'awm',
    rangeDamageBonus: 0.1,
    firstShotSpreadMult: 0.8,
    moveSpeedBonus: -0.04,
  },
  {
    id: 'sniper_3',
    branch: 'sniper',
    tier: 3,
    nameAz: 'Snayper Ustası',
    buffTextAz: 'Uzaq zərər +15%, Q+Q +14% · Sarı Bere & LEYLƏK',
    debuffTextAz: 'Atış -6%',
    unlockRank: 26,
    costRibbons: 6,
    costMedals: 2,
    costMasterMedals: 1,
    prerequisiteTitleId: 'sniper_2',
    unlocksBeret: 'yellow_beret',
    unlocksWeapon: 'leylek',
    rangeDamageBonus: 0.15,
    weaponSwitchSpeedBonus: 0.14,
    fireRateBonus: -0.06,
  },
  // Support / Explosive branch
  {
    id: 'support_1',
    branch: 'support',
    tier: 1,
    nameAz: 'Dəstək I',
    buffTextAz: 'Reload +8%, Qumbara məsafə +12%',
    debuffTextAz: 'İlk güllə +5%',
    unlockRank: 8,
    costRibbons: 2,
    costMedals: 0,
    costMasterMedals: 0,
    reloadSpeedBonus: 0.08,
    grenadeThrowBonus: 0.12,
    firstShotSpreadMult: 1.05,
  },
  {
    id: 'support_2',
    branch: 'support',
    tier: 2,
    nameAz: 'Dəstək II',
    buffTextAz: 'Reload +14%, Qumbara radius +10%',
    debuffTextAz: 'Hərəkət -3%',
    unlockRank: 12,
    costRibbons: 4,
    costMedals: 1,
    costMasterMedals: 0,
    prerequisiteTitleId: 'support_1',
    reloadSpeedBonus: 0.14,
    grenadeRadiusBonus: 0.1,
    moveSpeedBonus: -0.03,
  },
  {
    id: 'support_3',
    branch: 'support',
    tier: 3,
    nameAz: 'Dəstək Ustası',
    buffTextAz: 'Reload +20%, Qumbara radius +18%',
    debuffTextAz: 'Hərəkət -5%',
    unlockRank: 17,
    costRibbons: 6,
    costMedals: 2,
    costMasterMedals: 1,
    prerequisiteTitleId: 'support_2',
    reloadSpeedBonus: 0.2,
    grenadeRadiusBonus: 0.18,
    moveSpeedBonus: -0.05,
  },
] as const;

export const TITLE_BY_ID: Record<TitleId, TitleSpec> = Object.fromEntries(
  TITLES.map((t) => [t.id, t]),
) as Record<TitleId, TitleSpec>;

export interface MissionTaskSpec {
  id: string;
  labelAz: string;
  target: number;
  kind: 'kill' | 'headshot' | 'sniper_kill' | 'grenade_kill' | 'melee_kill' | 'match_win';
}

export interface MissionCardSpec {
  id: MissionCardId;
  nameAz: string;
  rewardPoints: number;
  rewardXp: number;
  rewardMedals: number;
  rewardMasterMedals: number;
  tasks: readonly MissionTaskSpec[];
}

export const MISSION_CARDS: readonly MissionCardSpec[] = [
  {
    id: 'card_assault',
    nameAz: 'Hücum Missiya Kartı',
    rewardPoints: 450,
    rewardXp: 2500,
    rewardMedals: 1,
    rewardMasterMedals: 0,
    tasks: [
      { id: 'assault_kills', labelAz: '5 düşmən öldür', target: 5, kind: 'kill' },
      { id: 'assault_hs', labelAz: '2 headshot vur', target: 2, kind: 'headshot' },
      { id: 'assault_melee', labelAz: '1 bıçaq (QARMAQ) kill', target: 1, kind: 'melee_kill' },
      { id: 'assault_win', labelAz: '1 matç qazan', target: 1, kind: 'match_win' },
    ],
  },
  {
    id: 'card_recon',
    nameAz: 'Kəşfiyyat Missiya Kartı',
    rewardPoints: 500,
    rewardXp: 2800,
    rewardMedals: 1,
    rewardMasterMedals: 0,
    tasks: [
      { id: 'recon_kills', labelAz: '8 düşmən öldür', target: 8, kind: 'kill' },
      { id: 'recon_hs', labelAz: '3 headshot vur', target: 3, kind: 'headshot' },
      { id: 'recon_melee', labelAz: '2 bıçaq kill', target: 2, kind: 'melee_kill' },
      { id: 'recon_win', labelAz: '1 matç qazan', target: 1, kind: 'match_win' },
    ],
  },
  {
    id: 'card_sniper',
    nameAz: 'Snayper Missiya Kartı',
    rewardPoints: 650,
    rewardXp: 3500,
    rewardMedals: 1,
    rewardMasterMedals: 1,
    tasks: [
      { id: 'sniper_k', labelAz: '5 snayper kill (AWM / LEYLƏK)', target: 5, kind: 'sniper_kill' },
      { id: 'sniper_hs', labelAz: '3 headshot vur', target: 3, kind: 'headshot' },
      { id: 'sniper_total', labelAz: '10 düşmən öldür', target: 10, kind: 'kill' },
      { id: 'sniper_win', labelAz: '1 matç qazan', target: 1, kind: 'match_win' },
    ],
  },
  {
    id: 'card_support',
    nameAz: 'Dəstək Missiya Kartı',
    rewardPoints: 600,
    rewardXp: 3200,
    rewardMedals: 1,
    rewardMasterMedals: 1,
    tasks: [
      { id: 'support_g', labelAz: '2 qumbara kill', target: 2, kind: 'grenade_kill' },
      { id: 'support_k', labelAz: '6 düşmən öldür', target: 6, kind: 'kill' },
      { id: 'support_hs', labelAz: '2 headshot vur', target: 2, kind: 'headshot' },
      { id: 'support_win', labelAz: '1 matç qazan', target: 1, kind: 'match_win' },
    ],
  },
] as const;

export function getUnlockedTitleSlots(rankNumber: number): 0 | 1 | 2 | 3 {
  if (rankNumber >= 17) return 3;
  if (rankNumber >= 12) return 2;
  if (rankNumber >= 8) return 1;
  return 0;
}

export interface WeaponUnlockStatus {
  unlocked: boolean;
  requirementAz: string;
}

export function getWeaponUnlockInfo(
  weaponId: WeaponId,
  rankNumber: number,
  unlockedTitles: readonly string[] = [],
): WeaponUnlockStatus {
  switch (weaponId) {
    case 'qargi':
    case 'caxmaq':
    case 'qarmaq':
    case 'qumbara':
      return { unlocked: true, requirementAz: 'Standart (R0)' };
    case 'burulgan': {
      const ok = rankNumber >= 12 || (rankNumber >= 8 && unlockedTitles.includes('recon_1'));
      return {
        unlocked: ok,
        requirementAz: ok ? 'Açıq' : 'R12 və ya R8 + Kəşfiyyatçı I',
      };
    }
    case 'awm': {
      const ok = rankNumber >= 26 || (rankNumber >= 17 && unlockedTitles.includes('sniper_2'));
      return {
        unlocked: ok,
        requirementAz: ok ? 'Açıq' : 'R26 (Kapitan I) və ya R17 + Nişançı II',
      };
    }
    case 'leylek': {
      const ok = rankNumber >= 31 || (rankNumber >= 26 && unlockedTitles.includes('sniper_3'));
      return {
        unlocked: ok,
        requirementAz: ok ? 'Açıq' : 'R31 (Mayor I) və ya R26 + Snayper Ustası',
      };
    }
  }
}

export function canUnlockTitle(
  titleId: TitleId,
  rankNumber: number,
  profile: Pick<PlayerProfile, 'ribbons' | 'medals' | 'masterMedals' | 'unlockedTitles'>,
): { ok: boolean; reasonAz: string } {
  const spec = TITLE_BY_ID[titleId];
  const unlocked = profile.unlockedTitles ?? [];
  if (unlocked.includes(titleId)) return { ok: false, reasonAz: 'Artıq açıqdır' };
  if (rankNumber < spec.unlockRank) return { ok: false, reasonAz: `R${spec.unlockRank} tələb olunur` };
  if (spec.prerequisiteTitleId && !unlocked.includes(spec.prerequisiteTitleId)) {
    return {
      ok: false,
      reasonAz: `Əvvəlcə ${TITLE_BY_ID[spec.prerequisiteTitleId].nameAz} açılmalıdır`,
    };
  }
  if ((profile.ribbons ?? 0) < spec.costRibbons) {
    return { ok: false, reasonAz: `${spec.costRibbons} Lent lazımdır` };
  }
  if ((profile.medals ?? 0) < spec.costMedals) {
    return { ok: false, reasonAz: `${spec.costMedals} Medal lazımdır` };
  }
  if ((profile.masterMedals ?? 0) < spec.costMasterMedals) {
    return { ok: false, reasonAz: `${spec.costMasterMedals} Usta Medalı lazımdır` };
  }
  return { ok: true, reasonAz: 'Açmağa hazırdır' };
}

export function unlockTitleInProfile(
  profile: PlayerProfile,
  titleId: TitleId,
  rankNumber: number,
): boolean {
  const check = canUnlockTitle(titleId, rankNumber, profile);
  if (!check.ok) return false;
  const spec = TITLE_BY_ID[titleId];
  profile.ribbons = Math.max(0, (profile.ribbons ?? 0) - spec.costRibbons);
  profile.medals = Math.max(0, (profile.medals ?? 0) - spec.costMedals);
  profile.masterMedals = Math.max(0, (profile.masterMedals ?? 0) - spec.costMasterMedals);
  profile.unlockedTitles = [...(profile.unlockedTitles ?? []), titleId];
  return true;
}

export function toggleEquipTitleInProfile(
  profile: PlayerProfile,
  titleId: TitleId,
  rankNumber: number,
): { ok: boolean; reasonAz?: string } {
  const unlocked = profile.unlockedTitles ?? [];
  const equipped = [...(profile.equippedTitles ?? [])];
  const existingIdx = equipped.indexOf(titleId);
  if (existingIdx >= 0) {
    equipped.splice(existingIdx, 1);
    profile.equippedTitles = equipped;
    return { ok: true };
  }
  if (!unlocked.includes(titleId)) {
    return { ok: false, reasonAz: 'Əvvəlcə titulu açın' };
  }
  const slots = getUnlockedTitleSlots(rankNumber);
  if (slots === 0) {
    return { ok: false, reasonAz: 'Titul slotu R8-də açılır' };
  }
  const branch = TITLE_BY_ID[titleId].branch;
  // Max 1 title per branch: replace same branch automatically
  const filtered = equipped.filter((id) => TITLE_BY_ID[id as TitleId]?.branch !== branch);
  if (filtered.length >= slots) {
    return { ok: false, reasonAz: `Maksimum ${slots} slot aktivdir` };
  }
  filtered.push(titleId);
  profile.equippedTitles = filtered;
  return { ok: true };
}

export interface MissionEvent {
  kind: 'kill' | 'headshot' | 'sniper_kill' | 'grenade_kill' | 'melee_kill' | 'match_win';
  amount?: number;
}

export interface MissionAdvanceResult {
  ribbonsEarned: number;
  cardCompleted: boolean;
  pointsEarned: number;
  xpEarned: number;
  medalsEarned: number;
  masterMedalsEarned: number;
}

export function advanceMissionProgress(
  profile: PlayerProfile,
  event: MissionEvent,
): MissionAdvanceResult {
  const cardId = (profile.activeMissionCardId as MissionCardId) || 'card_assault';
  const card = MISSION_CARDS.find((c) => c.id === cardId) ?? MISSION_CARDS[0];
  const counts: Record<string, number> = { ...(profile.missionTaskCounts ?? {}) };
  let ribbonsEarned = 0;

  for (const task of card.tasks) {
    if (task.kind !== event.kind) continue;
    const prev = counts[task.id] ?? 0;
    if (prev >= task.target) continue;
    const next = Math.min(task.target, prev + (event.amount ?? 1));
    counts[task.id] = next;
    if (prev < task.target && next >= task.target) {
      ribbonsEarned += 1;
    }
  }

  profile.missionTaskCounts = counts;
  profile.ribbons = (profile.ribbons ?? 0) + ribbonsEarned;

  const allDone = card.tasks.every((t) => (counts[t.id] ?? 0) >= t.target);
  if (allDone) {
    profile.medals = (profile.medals ?? 0) + card.rewardMedals;
    profile.masterMedals = (profile.masterMedals ?? 0) + card.rewardMasterMedals;
    profile.points = (profile.points ?? 0) + card.rewardPoints;
    profile.completedCardsCount = (profile.completedCardsCount ?? 0) + 1;
    // Clear only this card's tasks so the player can replay or switch cards
    for (const t of card.tasks) {
      delete counts[t.id];
    }
    profile.missionTaskCounts = counts;
    return {
      ribbonsEarned,
      cardCompleted: true,
      pointsEarned: card.rewardPoints,
      xpEarned: card.rewardXp,
      medalsEarned: card.rewardMedals,
      masterMedalsEarned: card.rewardMasterMedals,
    };
  }

  return {
    ribbonsEarned,
    cardCompleted: false,
    pointsEarned: 0,
    xpEarned: 0,
    medalsEarned: 0,
    masterMedalsEarned: 0,
  };
}

export interface CombatModifiers {
  fireRateMult: number;
  recoilMult: number;
  firstShotSpreadMult: number;
  moveSpeedMult: number;
  rangeDamageBonus: number;
  reloadSpeedMult: number;
  weaponSwitchSpeedMult: number;
  grenadeThrowMult: number;
  grenadeRadiusMult: number;
  ammoDamageMult: number;
  ammoSpreadMult: number;
  armorBonusHp: number;
  armorDamageFactor: number;
  activeTitleCount: number;
  maxTitleSlots: number;
}

export function computeCombatModifiers(
  profile: PlayerProfile,
  rankNumber: number,
): CombatModifiers {
  const maxSlots = getUnlockedTitleSlots(rankNumber);
  const unlocked = profile.unlockedTitles ?? [];
  const rawEquipped = (profile.equippedTitles ?? []).filter(
    (id): id is TitleId => id in TITLE_BY_ID && unlocked.includes(id),
  );
  // Enforce max 1 per branch and <= maxSlots
  const seenBranch = new Set<TitleBranch>();
  const activeTitles: TitleSpec[] = [];
  for (const tid of rawEquipped) {
    if (activeTitles.length >= maxSlots) break;
    const spec = TITLE_BY_ID[tid];
    if (seenBranch.has(spec.branch)) continue;
    seenBranch.add(spec.branch);
    activeTitles.push(spec);
  }

  let fireRateBonus = 0;
  let recoilMult = 1.0;
  let firstShotSpreadMult = 1.0;
  let moveSpeedBonus = 0;
  let rangeDamageBonus = 0;
  let reloadSpeedBonus = 0;
  let switchSpeedBonus = 0;
  let grenadeThrowBonus = 0;
  let grenadeRadiusBonus = 0;

  for (const t of activeTitles) {
    fireRateBonus += t.fireRateBonus ?? 0;
    recoilMult *= t.recoilMult ?? 1.0;
    firstShotSpreadMult *= t.firstShotSpreadMult ?? 1.0;
    moveSpeedBonus += t.moveSpeedBonus ?? 0;
    rangeDamageBonus += t.rangeDamageBonus ?? 0;
    reloadSpeedBonus += t.reloadSpeedBonus ?? 0;
    switchSpeedBonus += t.weaponSwitchSpeedBonus ?? 0;
    grenadeThrowBonus += t.grenadeThrowBonus ?? 0;
    grenadeRadiusBonus += t.grenadeRadiusBonus ?? 0;
  }

  // Equipped headgear/beret bonuses
  const hgId = profile.selectedHeadgearId;
  if (isHeadgearUnlocked(hgId, rankNumber, unlocked)) {
    const hg = getHeadgearById(hgId);
    reloadSpeedBonus += hg.reloadSpeedBonus ?? 0;
    switchSpeedBonus += hg.weaponSwitchSpeedBonus ?? 0;
  }

  // Quick-Change item (unlocks at Rank 17)
  if (profile.quickChangeEnabled && rankNumber >= QUICK_CHANGE_UNLOCK_RANK) {
    switchSpeedBonus += 0.28;
  }

  // Armor tier
  const armorId: ArmorTierId = isArmorTierId(profile.selectedArmorId)
    ? profile.selectedArmorId
    : 'standard';
  const armor =
    rankNumber >= ARMOR_BY_ID[armorId].unlockRank ? ARMOR_BY_ID[armorId] : ARMOR_BY_ID.standard;

  // Ammo type
  const ammoId: AmmoTypeId = isAmmoTypeId(profile.selectedAmmoId)
    ? profile.selectedAmmoId
    : 'fmj';
  const ammo =
    rankNumber >= AMMO_BY_ID[ammoId].unlockRank ? AMMO_BY_ID[ammoId] : AMMO_BY_ID.fmj;

  return {
    fireRateMult: Math.max(0.85, Math.min(1.25, 1 + fireRateBonus)),
    recoilMult: Math.max(0.75, Math.min(1.2, recoilMult)),
    firstShotSpreadMult: Math.max(0.7, Math.min(1.25, firstShotSpreadMult)),
    moveSpeedMult: Math.max(0.88, Math.min(1.18, 1 + moveSpeedBonus)),
    rangeDamageBonus: Math.max(-0.1, Math.min(0.2, rangeDamageBonus)),
    reloadSpeedMult: Math.max(0.9, Math.min(1.45, 1 + reloadSpeedBonus)),
    weaponSwitchSpeedMult: Math.max(0.9, Math.min(1.65, 1 + switchSpeedBonus)),
    grenadeThrowMult: Math.max(0.9, Math.min(1.3, 1 + grenadeThrowBonus)),
    grenadeRadiusMult: Math.max(0.9, Math.min(1.3, 1 + grenadeRadiusBonus)),
    ammoDamageMult: ammo.damageMult,
    ammoSpreadMult: ammo.spreadMult,
    armorBonusHp: armor.bonusHp,
    armorDamageFactor: armor.armorDamageFactor,
    activeTitleCount: activeTitles.length,
    maxTitleSlots: maxSlots,
  };
}
