export type HeadgearId = 'none' | 'helmet' | 'red_beret';

export const RED_BERET_UNLOCK_RANK = 31; // Mayor I

export interface HeadgearSpec {
  id: HeadgearId;
  nameAz: string;
  shortDescAz: string;
  unlockRank: number;
  bonusHp: number;
  headshotDamageMultiplier: number;
  headshotBlockCharges: number;
  headshotBlockFactor: number;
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
    shortDescAz: '+20 CAN · Baş -38%',
    unlockRank: RED_BERET_UNLOCK_RANK,
    bonusHp: 20,
    headshotDamageMultiplier: 0.62,
    headshotBlockCharges: 1,
    headshotBlockFactor: 0.5,
    swatchCss: '#b01c28',
  },
] as const;

export const HEADGEAR_BY_ID: Record<HeadgearId, HeadgearSpec> = {
  none: HEADGEAR_LIST[0],
  helmet: HEADGEAR_LIST[1],
  red_beret: HEADGEAR_LIST[2],
};

export function isHeadgearId(value: unknown): value is HeadgearId {
  return value === 'none' || value === 'helmet' || value === 'red_beret';
}

export function getHeadgearById(id: string | undefined): HeadgearSpec {
  if (isHeadgearId(id)) {
    return HEADGEAR_BY_ID[id];
  }
  return HEADGEAR_BY_ID.none;
}

export function isHeadgearUnlocked(id: HeadgearId, rankNumber: number): boolean {
  return rankNumber >= HEADGEAR_BY_ID[id].unlockRank;
}

export function resolveEquippedHeadgear(id: string | undefined, rankNumber: number): HeadgearSpec {
  if (!isHeadgearId(id)) {
    return HEADGEAR_BY_ID.none;
  }
  if (!isHeadgearUnlocked(id, rankNumber)) {
    return HEADGEAR_BY_ID.helmet;
  }
  return HEADGEAR_BY_ID[id];
}
