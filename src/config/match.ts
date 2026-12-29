import type { PrimaryWeaponId } from './weapons';

export type DifficultyId = 'easy' | 'medium' | 'hard';

export interface MatchSetupOptions {
  alliesCount: number;
  enemiesCount: number;
  difficulty: DifficultyId;
  primaryWeapon: PrimaryWeaponId;
}

export const MATCH_CONFIG = {
  defaultAllies: 4,
  minAllies: 0,
  maxAllies: 4,
  defaultEnemies: 5,
  minEnemies: 3,
  maxEnemies: 8,

  scoreLimit: 40,
  timeLimitSeconds: 480, // 8 minutes

  respawnDelaySeconds: 3.0,
  spawnProtectionSeconds: 2.0,

  playerMaxHp: 100,
  botMaxHp: 100,

  spawnSafeMinDistance: 12.0,
  spawnMinSeparation: 1.6,

  killFeedMaxEntries: 5,
  killFeedDuration: 6.0,

  lowHpVignetteThreshold: 35,
  damageIndicatorDuration: 1.1,
} as const;

export const DEFAULT_MATCH_SETUP: Readonly<MatchSetupOptions> = {
  alliesCount: MATCH_CONFIG.defaultAllies,
  enemiesCount: MATCH_CONFIG.defaultEnemies,
  difficulty: 'medium',
  primaryWeapon: 'qargi',
};

export function clampMatchSetup(input: Partial<MatchSetupOptions>): MatchSetupOptions {
  const allies = Number.isFinite(input.alliesCount)
    ? Math.round(
        Math.min(MATCH_CONFIG.maxAllies, Math.max(MATCH_CONFIG.minAllies, input.alliesCount!)),
      )
    : DEFAULT_MATCH_SETUP.alliesCount;

  const enemies = Number.isFinite(input.enemiesCount)
    ? Math.round(
        Math.min(MATCH_CONFIG.maxEnemies, Math.max(MATCH_CONFIG.minEnemies, input.enemiesCount!)),
      )
    : DEFAULT_MATCH_SETUP.enemiesCount;

  const difficulty: DifficultyId =
    input.difficulty === 'easy' || input.difficulty === 'medium' || input.difficulty === 'hard'
      ? input.difficulty
      : DEFAULT_MATCH_SETUP.difficulty;

  const primaryWeapon: PrimaryWeaponId =
    input.primaryWeapon === 'qargi' ||
    input.primaryWeapon === 'burulgan' ||
    input.primaryWeapon === 'awm' ||
    input.primaryWeapon === 'leylek'
      ? input.primaryWeapon
      : DEFAULT_MATCH_SETUP.primaryWeapon;

  return { alliesCount: allies, enemiesCount: enemies, difficulty, primaryWeapon };
}

export interface BotDifficultySpec {
  reactionMs: number;
  aimErrorDeg: number;
  firstShotsInaccurateCount: number;
  firstShotExtraErrorDeg: number;
  burstMin: number;
  burstMax: number;
  burstPauseMin: number;
  burstPauseMax: number;
  hearRadius: number;
  sightRange: number;
  sniperSightRange: number;
  speedScale: number;
  headshotChance: number;
}

export const BOT_DIFFICULTY: Record<DifficultyId, BotDifficultySpec> = {
  easy: {
    reactionMs: 450,
    aimErrorDeg: 6.2,
    firstShotsInaccurateCount: 3,
    firstShotExtraErrorDeg: 5.5,
    burstMin: 0.35,
    burstMax: 0.7,
    burstPauseMin: 0.55,
    burstPauseMax: 0.95,
    hearRadius: 24,
    sightRange: 44,
    sniperSightRange: 64,
    speedScale: 0.88,
    headshotChance: 0.06,
  },
  medium: {
    reactionMs: 280,
    aimErrorDeg: 3.6,
    firstShotsInaccurateCount: 2,
    firstShotExtraErrorDeg: 4.0,
    burstMin: 0.45,
    burstMax: 0.9,
    burstPauseMin: 0.35,
    burstPauseMax: 0.7,
    hearRadius: 32,
    sightRange: 52,
    sniperSightRange: 68,
    speedScale: 0.96,
    headshotChance: 0.14,
  },
  hard: {
    reactionMs: 180,
    aimErrorDeg: 1.9,
    firstShotsInaccurateCount: 2,
    firstShotExtraErrorDeg: 2.8,
    burstMin: 0.55,
    burstMax: 1.1,
    burstPauseMin: 0.25,
    burstPauseMax: 0.55,
    hearRadius: 42,
    sightRange: 60,
    sniperSightRange: 72,
    speedScale: 1.0,
    headshotChance: 0.24,
  },
};

export const BOT_CONFIG = {
  moveSpeed: 5.1,
  eyeHeight: 1.55,
  radius: 0.38,
  height: 1.75,
  fovHalfDeg: 62,
  lastSeenDuration: 4.5,
  investigateDuration: 3.5,
  coverSeekHpRatio: 0.45,
  sniperGlintMinDistance: 14,
  repathIntervalMin: 0.45,
  repathIntervalMax: 0.75,
  waypointReachRadius: 0.85,
  strafeIntervalMin: 1.0,
  strafeIntervalMax: 2.0,
  assaultDamageScale: 0.52,
  sniperDamageScale: 0.48,
  minimapRevealDuration: 2.6,
  stuckCheckInterval: 1.2,
  stuckMinDistance: 0.35,
} as const;

export const BOT_NAMES_ALPHA: readonly string[] = [
  'KÜLƏK',
  'QAYA',
  'DALĞA',
  'MAYAK',
  'QARTAL',
  'ŞİMŞƏK',
  'DƏMİR',
  'TORPAQ',
];

export const BOT_NAMES_BRAVO: readonly string[] = [
  'PAS',
  'DUZ',
  'LÖVBƏR',
  'SÜKAN',
  'DUMAN',
  'KÖLGƏ',
  'ZƏNCİR',
  'TUFAN',
];
