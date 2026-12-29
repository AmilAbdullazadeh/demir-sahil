export type HeadgearId = 'none' | 'helmet' | 'red_beret' | 'blue_beret' | 'yellow_beret';

export const RED_BERET_UNLOCK_RANK = 31; // Mayor I (or assault_3 master title)
export const BLUE_BERET_UNLOCK_RANK = 26; // Kapitan I (or recon_3 master title)
export const YELLOW_BERET_UNLOCK_RANK = 26; // Kapitan I (or sniper_3 master title)

export interface HeadgearSpec {
  id: HeadgearId;
  nameAz: string;
  shortDescAz: string;
  unlockRank: number;
  unlockTitleId?: string;
  bonusHp: number;
  headshotDamageMultiplier: number;
  headshotBlockCharges: number;
  headshotBlockFactor: number;
  reloadSpeedBonus?: number;
  weaponSwitchSpeedBonus?: number;
  swatchCss: string;
}

export const HEADGEAR_LIST: readonly HeadgearSpec[] = [
  {
    id: 'none',
    nameAz: 'Başlıqsız',
    shortDescAz: 'Standart (100 CAN)',
    unlockRank: 0,
    bonusHp: 0,
    headshotDamageMultiplier: 1.0,
    headshotBlockCharges: 0,
    headshotBlockFactor: 1.0,
    swatchCss: '#2d3740',
  },
  {
    id: 'helmet',
    nameAz: 'Gücləndirilmiş Kaska',
    shortDescAz: '+10 CAN · Baş -28%',
    unlockRank: 0,
    bonusHp: 10,
    headshotDamageMultiplier: 0.72,
    headshotBlockCharges: 1,
    headshotBlockFactor: 0.55,
    swatchCss: '#384654',
  },
  {
    id: 'red_beret',
    nameAz: 'Qırmızı Komandir Beresi',
    shortDescAz: '+20 CAN · Baş -38% · Reload +10%',
    unlockRank: RED_BERET_UNLOCK_RANK,
    unlockTitleId: 'assault_3',
    bonusHp: 20,
    headshotDamageMultiplier: 0.62,
    headshotBlockCharges: 1,
    headshotBlockFactor: 0.5,
    reloadSpeedBonus: 0.1,
    swatchCss: '#b01c28',
  },
  {
    id: 'blue_beret',
    nameAz: 'Mavi Kəşfiyyat Beresi',
    shortDescAz: '+15 CAN · Baş -35% · Switch +15%',
    unlockRank: BLUE_BERET_UNLOCK_RANK,
    unlockTitleId: 'recon_3',
    bonusHp: 15,
    headshotDamageMultiplier: 0.65,
    headshotBlockCharges: 1,
    headshotBlockFactor: 0.52,
    weaponSwitchSpeedBonus: 0.15,
    swatchCss: '#1f5ea8',
  },
  {
    id: 'yellow_beret',
    nameAz: 'Sarı Snayper Beresi',
    shortDescAz: '+15 CAN · Baş -35% · Q+Q +18%',
    unlockRank: YELLOW_BERET_UNLOCK_RANK,
    unlockTitleId: 'sniper_3',
    bonusHp: 15,
    headshotDamageMultiplier: 0.65,
    headshotBlockCharges: 1,
    headshotBlockFactor: 0.52,
    reloadSpeedBonus: 0.08,
    weaponSwitchSpeedBonus: 0.18,
    swatchCss: '#c99b18',
  },
] as const;

export const HEADGEAR_BY_ID: Record<HeadgearId, HeadgearSpec> = {
  none: HEADGEAR_LIST[0],
  helmet: HEADGEAR_LIST[1],
  red_beret: HEADGEAR_LIST[2],
  blue_beret: HEADGEAR_LIST[3],
  yellow_beret: HEADGEAR_LIST[4],
};

export function isHeadgearId(value: unknown): value is HeadgearId {
  return (
    value === 'none' ||
    value === 'helmet' ||
    value === 'red_beret' ||
    value === 'blue_beret' ||
    value === 'yellow_beret'
  );
}

export function getHeadgearById(id: string | undefined): HeadgearSpec {
  if (isHeadgearId(id)) {
    return HEADGEAR_BY_ID[id];
  }
  return HEADGEAR_BY_ID.none;
}

export function isHeadgearUnlocked(
  id: HeadgearId,
  rankNumber: number,
  unlockedTitles?: readonly string[],
): boolean {
  const spec = HEADGEAR_BY_ID[id];
  if (rankNumber >= spec.unlockRank) return true;
  if (spec.unlockTitleId && unlockedTitles?.includes(spec.unlockTitleId)) return true;
  return false;
}

export function resolveEquippedHeadgear(
  id: string | undefined,
  rankNumber: number,
  unlockedTitles?: readonly string[],
): HeadgearSpec {
  if (!isHeadgearId(id)) {
    return HEADGEAR_BY_ID.none;
  }
  if (!isHeadgearUnlocked(id, rankNumber, unlockedTitles)) {
    return HEADGEAR_BY_ID.helmet;
  }
  return HEADGEAR_BY_ID[id];
}
