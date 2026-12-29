export const MIN_RANK = 0;
export const MAX_RANK = 50;
export const TOTAL_RANKS = MAX_RANK - MIN_RANK + 1; // 51 ranks (0..50)
export const DEFAULT_STARTING_RANK = 0; // Başlanğıc (0 XP)

export const MATCH_XP_BONUS = {
  win: 300,
  loss: 100,
} as const;

export type RankVisualFamily = 'recruit' | 'bars' | 'chevron' | 'diamond' | 'rosette' | 'star';

export interface RankTierVisual {
  family: RankVisualFamily;
  symbolCount: number; // 1..5
  pips: number; // 0..4 corner diamond pips
  gold: boolean;
  primaryColor: string;
  secondaryColor: string;
  borderColor: string;
  glowColor: string;
}

export interface RankDef {
  rankNumber: number; // 0..50
  title: string;
  cumulativeXp: number;
  xpToNext: number;
  visual: RankTierVisual;
}

interface RawRankRow {
  rankNumber: number;
  title: string;
  cumulativeXp: number;
  xpToNext: number;
  family: RankVisualFamily;
  symbolCount: number;
  pips: number;
  gold: boolean;
}

const RAW_RANK_ROWS: readonly RawRankRow[] = [
  // Recruit (0)
  { rankNumber: 0, title: 'Trainee', cumulativeXp: 0, xpToNext: 2_000, family: 'recruit', symbolCount: 1, pips: 0, gold: false },

  // Bars (1..4)
  { rankNumber: 1, title: 'Private I', cumulativeXp: 2_000, xpToNext: 3_000, family: 'bars', symbolCount: 1, pips: 0, gold: false },
  { rankNumber: 2, title: 'Private II', cumulativeXp: 5_000, xpToNext: 4_000, family: 'bars', symbolCount: 2, pips: 0, gold: false },
  { rankNumber: 3, title: 'Private III', cumulativeXp: 9_000, xpToNext: 5_000, family: 'bars', symbolCount: 3, pips: 0, gold: false },
  { rankNumber: 4, title: 'Private IV', cumulativeXp: 14_000, xpToNext: 7_000, family: 'bars', symbolCount: 4, pips: 0, gold: false },

  // Chevrons — Corporal (5..7)
  { rankNumber: 5, title: 'Corporal I', cumulativeXp: 21_000, xpToNext: 9_000, family: 'chevron', symbolCount: 1, pips: 1, gold: false },
  { rankNumber: 6, title: 'Corporal II', cumulativeXp: 30_000, xpToNext: 11_000, family: 'chevron', symbolCount: 1, pips: 2, gold: false },
  { rankNumber: 7, title: 'Corporal III', cumulativeXp: 41_000, xpToNext: 14_000, family: 'chevron', symbolCount: 1, pips: 0, gold: true },

  // Chevrons — Staff Sergeant (8..11)
  { rankNumber: 8, title: 'Staff Sergeant I', cumulativeXp: 55_000, xpToNext: 16_000, family: 'chevron', symbolCount: 2, pips: 1, gold: false },
  { rankNumber: 9, title: 'Staff Sergeant II', cumulativeXp: 71_000, xpToNext: 18_000, family: 'chevron', symbolCount: 2, pips: 2, gold: false },
  { rankNumber: 10, title: 'Staff Sergeant III', cumulativeXp: 89_000, xpToNext: 21_000, family: 'chevron', symbolCount: 2, pips: 3, gold: false },
  { rankNumber: 11, title: 'Staff Sergeant IV', cumulativeXp: 110_000, xpToNext: 24_000, family: 'chevron', symbolCount: 2, pips: 0, gold: true },

  // Chevrons — Sergeant First Class (12..16)
  { rankNumber: 12, title: 'Sergeant First Class I', cumulativeXp: 134_000, xpToNext: 27_000, family: 'chevron', symbolCount: 3, pips: 1, gold: false },
  { rankNumber: 13, title: 'Sergeant First Class II', cumulativeXp: 161_000, xpToNext: 30_000, family: 'chevron', symbolCount: 3, pips: 2, gold: false },
  { rankNumber: 14, title: 'Sergeant First Class III', cumulativeXp: 191_000, xpToNext: 33_000, family: 'chevron', symbolCount: 3, pips: 3, gold: false },
  { rankNumber: 15, title: 'Sergeant First Class IV', cumulativeXp: 224_000, xpToNext: 36_000, family: 'chevron', symbolCount: 3, pips: 4, gold: false },
  { rankNumber: 16, title: 'Sergeant First Class V', cumulativeXp: 260_000, xpToNext: 41_000, family: 'chevron', symbolCount: 3, pips: 0, gold: true },

  // Diamonds — 2nd Lieutenant (17..20)
  { rankNumber: 17, title: '2nd Lieutenant I', cumulativeXp: 301_000, xpToNext: 46_000, family: 'diamond', symbolCount: 1, pips: 1, gold: false },
  { rankNumber: 18, title: '2nd Lieutenant II', cumulativeXp: 347_000, xpToNext: 51_000, family: 'diamond', symbolCount: 1, pips: 2, gold: false },
  { rankNumber: 19, title: '2nd Lieutenant III', cumulativeXp: 398_000, xpToNext: 56_000, family: 'diamond', symbolCount: 1, pips: 3, gold: false },
  { rankNumber: 20, title: '2nd Lieutenant IV', cumulativeXp: 454_000, xpToNext: 62_000, family: 'diamond', symbolCount: 1, pips: 0, gold: true },

  // Diamonds — 1st Lieutenant (21..25)
  { rankNumber: 21, title: '1st Lieutenant I', cumulativeXp: 516_000, xpToNext: 68_000, family: 'diamond', symbolCount: 2, pips: 1, gold: false },
  { rankNumber: 22, title: '1st Lieutenant II', cumulativeXp: 584_000, xpToNext: 74_000, family: 'diamond', symbolCount: 2, pips: 2, gold: false },
  { rankNumber: 23, title: '1st Lieutenant III', cumulativeXp: 658_000, xpToNext: 80_000, family: 'diamond', symbolCount: 2, pips: 3, gold: false },
  { rankNumber: 24, title: '1st Lieutenant IV', cumulativeXp: 738_000, xpToNext: 86_000, family: 'diamond', symbolCount: 2, pips: 4, gold: false },
  { rankNumber: 25, title: '1st Lieutenant V', cumulativeXp: 824_000, xpToNext: 93_000, family: 'diamond', symbolCount: 2, pips: 0, gold: true },

  // Diamonds — Captain (26..30)
  { rankNumber: 26, title: 'Captain I', cumulativeXp: 917_000, xpToNext: 100_000, family: 'diamond', symbolCount: 3, pips: 1, gold: false },
  { rankNumber: 27, title: 'Captain II', cumulativeXp: 1_017_000, xpToNext: 107_000, family: 'diamond', symbolCount: 3, pips: 2, gold: false },
  { rankNumber: 28, title: 'Captain III', cumulativeXp: 1_124_000, xpToNext: 114_000, family: 'diamond', symbolCount: 3, pips: 3, gold: false },
  { rankNumber: 29, title: 'Captain IV', cumulativeXp: 1_238_000, xpToNext: 121_000, family: 'diamond', symbolCount: 3, pips: 4, gold: false },
  { rankNumber: 30, title: 'Captain V', cumulativeXp: 1_359_000, xpToNext: 151_000, family: 'diamond', symbolCount: 3, pips: 0, gold: true },

  // Rosettes — Major (31..35)
  { rankNumber: 31, title: 'Major I', cumulativeXp: 1_510_000, xpToNext: 181_000, family: 'rosette', symbolCount: 1, pips: 1, gold: false },
  { rankNumber: 32, title: 'Major II', cumulativeXp: 1_691_000, xpToNext: 211_000, family: 'rosette', symbolCount: 1, pips: 2, gold: false },
  { rankNumber: 33, title: 'Major III', cumulativeXp: 1_902_000, xpToNext: 241_000, family: 'rosette', symbolCount: 1, pips: 3, gold: false },
  { rankNumber: 34, title: 'Major IV', cumulativeXp: 2_143_000, xpToNext: 271_000, family: 'rosette', symbolCount: 1, pips: 4, gold: false },
  { rankNumber: 35, title: 'Major V', cumulativeXp: 2_414_000, xpToNext: 311_000, family: 'rosette', symbolCount: 1, pips: 0, gold: true },

  // Rosettes — Lt. Colonel (36..40)
  { rankNumber: 36, title: 'Lt. Colonel I', cumulativeXp: 2_725_000, xpToNext: 351_000, family: 'rosette', symbolCount: 2, pips: 1, gold: false },
  { rankNumber: 37, title: 'Lt. Colonel II', cumulativeXp: 3_076_000, xpToNext: 391_000, family: 'rosette', symbolCount: 2, pips: 2, gold: false },
  { rankNumber: 38, title: 'Lt. Colonel III', cumulativeXp: 3_467_000, xpToNext: 431_000, family: 'rosette', symbolCount: 2, pips: 3, gold: false },
  { rankNumber: 39, title: 'Lt. Colonel IV', cumulativeXp: 3_898_000, xpToNext: 471_000, family: 'rosette', symbolCount: 2, pips: 4, gold: false },
  { rankNumber: 40, title: 'Lt. Colonel V', cumulativeXp: 4_369_000, xpToNext: 521_000, family: 'rosette', symbolCount: 2, pips: 0, gold: true },

  // Rosettes — Colonel (41..45)
  { rankNumber: 41, title: 'Colonel I', cumulativeXp: 4_890_000, xpToNext: 571_000, family: 'rosette', symbolCount: 3, pips: 1, gold: false },
  { rankNumber: 42, title: 'Colonel II', cumulativeXp: 5_461_000, xpToNext: 621_000, family: 'rosette', symbolCount: 3, pips: 2, gold: false },
  { rankNumber: 43, title: 'Colonel III', cumulativeXp: 6_082_000, xpToNext: 671_000, family: 'rosette', symbolCount: 3, pips: 3, gold: false },
  { rankNumber: 44, title: 'Colonel IV', cumulativeXp: 6_753_000, xpToNext: 721_000, family: 'rosette', symbolCount: 3, pips: 4, gold: false },
  { rankNumber: 45, title: 'Colonel V', cumulativeXp: 7_474_000, xpToNext: 781_000, family: 'rosette', symbolCount: 3, pips: 0, gold: true },

  // Stars — Generals & Marshal (46..50)
  { rankNumber: 46, title: 'Brigadier General', cumulativeXp: 8_255_000, xpToNext: 851_000, family: 'star', symbolCount: 1, pips: 0, gold: true },
  { rankNumber: 47, title: 'Major General', cumulativeXp: 9_106_000, xpToNext: 931_000, family: 'star', symbolCount: 2, pips: 0, gold: true },
  { rankNumber: 48, title: 'Lieutenant General', cumulativeXp: 10_037_000, xpToNext: 1_021_000, family: 'star', symbolCount: 3, pips: 0, gold: true },
  { rankNumber: 49, title: 'General (4-Star)', cumulativeXp: 11_058_000, xpToNext: 1_121_000, family: 'star', symbolCount: 4, pips: 0, gold: true },
  { rankNumber: 50, title: 'Marshal', cumulativeXp: 12_179_000, xpToNext: 0, family: 'star', symbolCount: 5, pips: 0, gold: true },
];

function buildVisual(row: RawRankRow): RankTierVisual {
  const { family, symbolCount, pips, gold } = row;
  switch (family) {
    case 'recruit':
      return {
        family,
        symbolCount,
        pips,
        gold,
        primaryColor: '#2a3136',
        secondaryColor: '#c9d0d6',
        borderColor: '#7b858d',
        glowColor: 'rgba(154, 164, 171, 0.3)',
      };
    case 'bars':
      return {
        family,
        symbolCount,
        pips,
        gold,
        primaryColor: '#363d43',
        secondaryColor: '#eef2f5',
        borderColor: '#98a3ab',
        glowColor: 'rgba(180, 192, 200, 0.32)',
      };
    case 'chevron':
      return {
        family,
        symbolCount,
        pips,
        gold,
        primaryColor: gold ? '#4c2c16' : '#3d2515',
        secondaryColor: gold ? '#ffd85e' : '#e6eaee',
        borderColor: gold ? '#f2b632' : '#b8764b',
        glowColor: gold ? 'rgba(242, 182, 50, 0.48)' : 'rgba(184, 118, 75, 0.36)',
      };
    case 'diamond':
      return {
        family,
        symbolCount,
        pips,
        gold,
        primaryColor: gold ? '#1b4776' : '#18365c',
        secondaryColor: gold ? '#ffd85e' : '#dcecff',
        borderColor: gold ? '#f2b632' : '#4a8fd6',
        glowColor: gold ? 'rgba(242, 182, 50, 0.5)' : 'rgba(74, 143, 214, 0.42)',
      };
    case 'rosette':
      return {
        family,
        symbolCount,
        pips,
        gold,
        primaryColor: gold ? '#154e54' : '#143e44',
        secondaryColor: gold ? '#ffd85e' : '#e6fffb',
        borderColor: gold ? '#f2b632' : '#4de3ce',
        glowColor: gold ? 'rgba(242, 182, 50, 0.58)' : 'rgba(77, 227, 206, 0.48)',
      };
    case 'star':
      return {
        family,
        symbolCount,
        pips,
        gold: true,
        primaryColor: '#591c15',
        secondaryColor: '#ffd85e',
        borderColor: '#f2b632',
        glowColor: 'rgba(242, 182, 50, 0.68)',
      };
  }
}

export const RANK_TABLE: readonly RankDef[] = RAW_RANK_ROWS.map((row) => ({
  rankNumber: row.rankNumber,
  title: row.title,
  cumulativeXp: row.cumulativeXp,
  xpToNext: row.xpToNext,
  visual: buildVisual(row),
}));

export interface WeaponSkinSpec {
  id: string;
  nameAz: string;
  unlockRank: number;
  bodyHex: number;
  accentHex: number;
  detailHex: number;
  swatchCss: string;
}

export const WEAPON_SKINS: readonly WeaponSkinSpec[] = [
  {
    id: 'duz_standart',
    nameAz: 'Salt White',
    unlockRank: 0,
    bodyHex: 0xe6e4de,
    accentHex: 0x262c30,
    detailHex: 0x1e2226,
    swatchCss: 'linear-gradient(135deg, #e6e4de 58%, #262c30 58%)',
  },
  {
    id: 'zeytun_taktiki',
    nameAz: 'Olive Tactical',
    unlockRank: 0,
    bodyHex: 0x55614e,
    accentHex: 0x232824,
    detailHex: 0x1c201d,
    swatchCss: 'linear-gradient(135deg, #55614e 58%, #232824 58%)',
  },
  {
    id: 'sehra_qumu',
    nameAz: 'Desert Sand',
    unlockRank: 0,
    bodyHex: 0xb5a182,
    accentHex: 0x282520,
    detailHex: 0x1f1d19,
    swatchCss: 'linear-gradient(135deg, #b5a182 58%, #282520 58%)',
  },
  {
    id: 'taktiki_qara',
    nameAz: 'Tactical Black',
    unlockRank: 0,
    bodyHex: 0x2a2f35,
    accentHex: 0x1a1d21,
    detailHex: 0x14171a,
    swatchCss: 'linear-gradient(135deg, #2a2f35 58%, #14171a 58%)',
  },
  {
    id: 'cehrayi_taktiki',
    nameAz: 'Pink Ops',
    unlockRank: 0,
    bodyHex: 0xff5fa2,
    accentHex: 0x22262b,
    detailHex: 0x181b1f,
    swatchCss: 'linear-gradient(135deg, #ff5fa2 58%, #22262b 58%)',
  },
  {
    id: 'pas_firtinasi',
    nameAz: 'Rust Storm',
    unlockRank: 5,
    bodyHex: 0xa8482a,
    accentHex: 0xd98352,
    detailHex: 0x3b221a,
    swatchCss: 'linear-gradient(135deg, #a8482a 55%, #d98352 55%)',
  },
  {
    id: 'xezer_gecesi',
    nameAz: 'Caspian Night',
    unlockRank: 12,
    bodyHex: 0x1d3145,
    accentHex: 0x4de3ce,
    detailHex: 0x769ec2,
    swatchCss: 'linear-gradient(135deg, #1d3145 55%, #4de3ce 55%)',
  },
  {
    id: 'siqnal_sarisi',
    nameAz: 'Signal Yellow',
    unlockRank: 17,
    bodyHex: 0xf2b632,
    accentHex: 0x262c30,
    detailHex: 0xede8dc,
    swatchCss: 'linear-gradient(135deg, #f2b632 55%, #262c30 55%)',
  },
  {
    id: 'derin_dalga',
    nameAz: 'Deep Tide',
    unlockRank: 25,
    bodyHex: 0x1f5c63,
    accentHex: 0xede8dc,
    detailHex: 0x4de3ce,
    swatchCss: 'linear-gradient(135deg, #1f5c63 55%, #ede8dc 55%)',
  },
  {
    id: 'qizil_mayak',
    nameAz: 'Golden Beacon',
    unlockRank: 31,
    bodyHex: 0x24282b,
    accentHex: 0xffc842,
    detailHex: 0xa8482a,
    swatchCss: 'linear-gradient(135deg, #24282b 55%, #ffc842 55%)',
  },
  {
    id: 'polad_kulek',
    nameAz: 'Steel Wind',
    unlockRank: 40,
    bodyHex: 0xbac3c9,
    accentHex: 0xc93b2e,
    detailHex: 0x252b30,
    swatchCss: 'linear-gradient(135deg, #bac3c9 55%, #c93b2e 55%)',
  },
  {
    id: 'sahilin_sahibi',
    nameAz: 'King of the Coast',
    unlockRank: 50,
    bodyHex: 0x111a1d,
    accentHex: 0xffd45e,
    detailHex: 0x29c7b2,
    swatchCss: 'linear-gradient(135deg, #111a1d 40%, #29c7b2 70%, #ffd45e 100%)',
  },
];

export function requiredXpForNextRank(rankNumber: number): number {
  const n = Math.floor(rankNumber);
  if (n < MIN_RANK || n >= MAX_RANK) return 0;
  return RANK_TABLE[n].xpToNext;
}

export function cumulativeXpForRank(rankNumber: number): number {
  const target = Math.max(MIN_RANK, Math.min(MAX_RANK, Math.floor(rankNumber)));
  return RANK_TABLE[target].cumulativeXp;
}

export const DEFAULT_STARTING_XP = cumulativeXpForRank(DEFAULT_STARTING_RANK); // 1,902,000 (Mayor III)

export type RankMeta = RankDef;

export function getRankMeta(rankNumber: number): RankMeta {
  const clamped = Math.max(MIN_RANK, Math.min(MAX_RANK, Math.floor(rankNumber)));
  return RANK_TABLE[clamped];
}

export interface RankProgress extends RankMeta {
  totalXp: number;
  xpIntoRank: number;
  xpNeededForNext: number;
  progressRatio: number;
  isMaxRank: boolean;
}

export function getRankProgress(totalXp: number): RankProgress {
  const safeTotal = Math.max(0, Math.floor(Number.isFinite(totalXp) ? totalXp : 0));
  let rankNumber = MIN_RANK;

  for (let i = MAX_RANK; i >= MIN_RANK; i--) {
    if (safeTotal >= RANK_TABLE[i].cumulativeXp) {
      rankNumber = i;
      break;
    }
  }

  const meta = RANK_TABLE[rankNumber];
  const isMaxRank = rankNumber >= MAX_RANK;
  const xpNeededForNext = isMaxRank ? 0 : meta.xpToNext;
  const xpIntoRank = isMaxRank ? 0 : Math.max(0, safeTotal - meta.cumulativeXp);
  const progressRatio = isMaxRank ? 1 : Math.min(1, xpIntoRank / Math.max(1, xpNeededForNext));

  return {
    ...meta,
    totalXp: safeTotal,
    xpIntoRank,
    xpNeededForNext,
    progressRatio: Math.max(0, Math.min(1, progressRatio)),
    isMaxRank,
  };
}

export function getSkinById(skinId: string): WeaponSkinSpec {
  return WEAPON_SKINS.find((s) => s.id === skinId) ?? WEAPON_SKINS[0];
}

export function getUnlockedSkins(rankNumber: number): WeaponSkinSpec[] {
  return WEAPON_SKINS.filter((s) => s.unlockRank <= rankNumber);
}

export function getNewlyUnlockedSkins(oldRank: number, newRank: number): WeaponSkinSpec[] {
  return WEAPON_SKINS.filter((s) => s.unlockRank > oldRank && s.unlockRank <= newRank);
}
