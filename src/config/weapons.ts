export type WeaponId = 'qargi' | 'leylek' | 'awm' | 'burulgan' | 'caxmaq' | 'qarmaq' | 'qumbara';
export type PrimaryWeaponId = 'qargi' | 'burulgan' | 'awm' | 'leylek';
export type FireMode = 'auto' | 'bolt' | 'semi' | 'melee' | 'throwable';
export type HitZone = 'head' | 'body' | 'leg';

export const HITZONE_MULTIPLIERS: Record<HitZone, number> = {
  head: 4.0,
  body: 1.0,
  leg: 0.72,
};

export interface RangeDropoffConfig {
  startMeters: number;
  endMeters: number;
  minMultiplier: number;
}

export interface RecoilStep {
  pitchDeg: number;
  yawDeg: number;
}

export interface PenetrationConfig {
  maxWalls: number;
  maxTargets: number;
  damageMultiplier: number;
}

export interface HoldBreathConfig {
  maxDuration: number;
  regenRate: number;
  minToActivate: number;
}

export interface WeaponConfig {
  id: WeaponId;
  slot: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  damage: number;
  dropoff?: RangeDropoffConfig;
  backstabDamage?: number;
  backstabDotThreshold?: number;
  heavyDamage?: number;
  heavyBackstabDamage?: number;
  heavyRpm?: number;
  heavyRange?: number;
  rpm: number;
  fireMode: FireMode;
  magSize: number;
  reserveAmmo: number;
  reloadTime: number;
  emptyReloadTime?: number;
  drawTime: number;
  inspectTime: number;
  zoomLevels: readonly number[];
  adsTransitionTime: number;
  moveSpeedMultiplier: number;
  hipSpreadDeg: number;
  adsSpreadDeg: number;
  moveSpreadPenaltyDeg: number;
  airSpreadPenaltyDeg: number;
  accurateShotCount: number;
  recoilPattern: readonly RecoilStep[];
  recoilRecoveryRate: number;
  recoilResetDelay: number;
  cameraKickPitch: number;
  cameraKickYaw: number;
  penetration: PenetrationConfig;
  holdBreath: HoldBreathConfig | null;
  swayAmplitude: number;
  swayFrequency: number;
  range: number;
  tracerDuration: number;
  loudness: boolean;
}

/**
 * Deterministic 30-shot spray pattern for QARGI.
 * First 5 shots are accurate with minimal vertical climb, then a learnable
 * upward + right-then-left S-curve kicks in.
 */
const QARGI_RECOIL_PATTERN: readonly RecoilStep[] = [
  { pitchDeg: 0.08, yawDeg: 0.0 },
  { pitchDeg: 0.12, yawDeg: 0.02 },
  { pitchDeg: 0.16, yawDeg: -0.02 },
  { pitchDeg: 0.2, yawDeg: 0.03 },
  { pitchDeg: 0.25, yawDeg: -0.03 },
  { pitchDeg: 0.72, yawDeg: 0.18 },
  { pitchDeg: 0.95, yawDeg: 0.34 },
  { pitchDeg: 1.05, yawDeg: 0.42 },
  { pitchDeg: 0.98, yawDeg: 0.48 },
  { pitchDeg: 0.92, yawDeg: 0.52 },
  { pitchDeg: 0.85, yawDeg: 0.38 },
  { pitchDeg: 0.78, yawDeg: 0.14 },
  { pitchDeg: 0.7, yawDeg: -0.18 },
  { pitchDeg: 0.65, yawDeg: -0.45 },
  { pitchDeg: 0.62, yawDeg: -0.58 },
  { pitchDeg: 0.58, yawDeg: -0.64 },
  { pitchDeg: 0.55, yawDeg: -0.52 },
  { pitchDeg: 0.5, yawDeg: -0.32 },
  { pitchDeg: 0.48, yawDeg: -0.05 },
  { pitchDeg: 0.45, yawDeg: 0.28 },
  { pitchDeg: 0.42, yawDeg: 0.46 },
  { pitchDeg: 0.4, yawDeg: 0.55 },
  { pitchDeg: 0.38, yawDeg: 0.48 },
  { pitchDeg: 0.36, yawDeg: 0.3 },
  { pitchDeg: 0.35, yawDeg: 0.08 },
  { pitchDeg: 0.34, yawDeg: -0.22 },
  { pitchDeg: 0.34, yawDeg: -0.42 },
  { pitchDeg: 0.32, yawDeg: -0.48 },
  { pitchDeg: 0.32, yawDeg: -0.35 },
  { pitchDeg: 0.3, yawDeg: -0.15 },
];

/**
 * Deterministic 33-shot counter-recoil pattern for BURULGAN.
 * Signature flat vertical climb for the first 7 shots followed by tight
 * alternating horizontal vibration.
 */
const BURULGAN_RECOIL_PATTERN: readonly RecoilStep[] = [
  { pitchDeg: 0.05, yawDeg: 0.0 },
  { pitchDeg: 0.07, yawDeg: 0.03 },
  { pitchDeg: 0.09, yawDeg: -0.04 },
  { pitchDeg: 0.11, yawDeg: 0.05 },
  { pitchDeg: 0.13, yawDeg: -0.05 },
  { pitchDeg: 0.15, yawDeg: 0.07 },
  { pitchDeg: 0.17, yawDeg: -0.07 },
  { pitchDeg: 0.22, yawDeg: 0.12 },
  { pitchDeg: 0.25, yawDeg: -0.14 },
  { pitchDeg: 0.26, yawDeg: 0.16 },
  { pitchDeg: 0.28, yawDeg: -0.18 },
  { pitchDeg: 0.29, yawDeg: 0.2 },
  { pitchDeg: 0.3, yawDeg: -0.22 },
  { pitchDeg: 0.28, yawDeg: 0.24 },
  { pitchDeg: 0.27, yawDeg: -0.24 },
  { pitchDeg: 0.26, yawDeg: 0.22 },
  { pitchDeg: 0.25, yawDeg: -0.2 },
  { pitchDeg: 0.25, yawDeg: 0.18 },
  { pitchDeg: 0.24, yawDeg: -0.18 },
  { pitchDeg: 0.24, yawDeg: 0.2 },
  { pitchDeg: 0.23, yawDeg: -0.22 },
  { pitchDeg: 0.23, yawDeg: 0.24 },
  { pitchDeg: 0.22, yawDeg: -0.24 },
  { pitchDeg: 0.22, yawDeg: 0.22 },
  { pitchDeg: 0.21, yawDeg: -0.2 },
  { pitchDeg: 0.21, yawDeg: 0.18 },
  { pitchDeg: 0.2, yawDeg: -0.16 },
  { pitchDeg: 0.2, yawDeg: 0.14 },
  { pitchDeg: 0.19, yawDeg: -0.14 },
  { pitchDeg: 0.19, yawDeg: 0.12 },
  { pitchDeg: 0.18, yawDeg: -0.12 },
  { pitchDeg: 0.18, yawDeg: 0.1 },
  { pitchDeg: 0.18, yawDeg: -0.1 },
  { pitchDeg: 0.17, yawDeg: 0.09 },
  { pitchDeg: 0.17, yawDeg: -0.09 },
];

export const WEAPON_ORDER: readonly WeaponId[] = [
  'qargi',
  'leylek',
  'awm',
  'burulgan',
  'caxmaq',
  'qarmaq',
  'qumbara',
];

export const WEAPONS: Record<WeaponId, WeaponConfig> = {
  qargi: {
    id: 'qargi',
    slot: 1,
    damage: 27,
    dropoff: { startMeters: 25, endMeters: 65, minMultiplier: 0.8 },
    rpm: 640,
    fireMode: 'auto',
    magSize: 30,
    reserveAmmo: 180,
    reloadTime: 2.4,
    emptyReloadTime: 2.75,
    drawTime: 0.36,
    inspectTime: 1.8,
    zoomLevels: [1.5],
    adsTransitionTime: 0.12,
    moveSpeedMultiplier: 1.00,
    hipSpreadDeg: 1.05,
    adsSpreadDeg: 0.08,
    moveSpreadPenaltyDeg: 0.85,
    airSpreadPenaltyDeg: 2.4,
    accurateShotCount: 5,
    recoilPattern: QARGI_RECOIL_PATTERN,
    recoilRecoveryRate: 9.0,
    recoilResetDelay: 0.22,
    cameraKickPitch: 0.45,
    cameraKickYaw: 0.12,
    penetration: {
      maxWalls: 0,
      maxTargets: 0,
      damageMultiplier: 1.0,
    },
    holdBreath: null,
    swayAmplitude: 0.002,
    swayFrequency: 1.1,
    range: 140,
    tracerDuration: 0.08,
    loudness: true,
  },
  leylek: {
    id: 'leylek',
    slot: 2,
    damage: 120,
    dropoff: { startMeters: 120, endMeters: 180, minMultiplier: 0.96 },
    rpm: 40,
    fireMode: 'bolt',
    magSize: 5,
    reserveAmmo: 35,
    reloadTime: 3.4,
    emptyReloadTime: 3.95,
    drawTime: 0.52,
    inspectTime: 2.2,
    zoomLevels: [4, 8],
    adsTransitionTime: 0.14,
    moveSpeedMultiplier: 0.90,
    hipSpreadDeg: 6.5,
    adsSpreadDeg: 0.02,
    moveSpreadPenaltyDeg: 3.2,
    airSpreadPenaltyDeg: 5.0,
    accurateShotCount: 1,
    recoilPattern: [{ pitchDeg: 3.8, yawDeg: 0.2 }],
    recoilRecoveryRate: 5.5,
    recoilResetDelay: 0.4,
    cameraKickPitch: 2.8,
    cameraKickYaw: 0.35,
    penetration: {
      maxWalls: 1,
      maxTargets: 1,
      damageMultiplier: 0.85,
    },
    holdBreath: {
      maxDuration: 6.0,
      regenRate: 1.5,
      minToActivate: 0.2,
    },
    swayAmplitude: 0.0012,
    swayFrequency: 1.35,
    range: 180,
    tracerDuration: 0.55,
    loudness: true,
  },
  awm: {
    id: 'awm',
    slot: 7,
    damage: 102,
    dropoff: { startMeters: 120, endMeters: 180, minMultiplier: 0.95 },
    rpm: 44,
    fireMode: 'bolt',
    magSize: 5,
    reserveAmmo: 40,
    reloadTime: 2.65,
    emptyReloadTime: 3.35,
    drawTime: 0.44,
    inspectTime: 2.4,
    zoomLevels: [4, 8],
    adsTransitionTime: 0.12,
    moveSpeedMultiplier: 0.94,
    hipSpreadDeg: 5.8,
    adsSpreadDeg: 0.02,
    moveSpreadPenaltyDeg: 2.8,
    airSpreadPenaltyDeg: 4.5,
    accurateShotCount: 1,
    recoilPattern: [{ pitchDeg: 3.1, yawDeg: 0.16 }],
    recoilRecoveryRate: 6.2,
    recoilResetDelay: 0.36,
    cameraKickPitch: 2.3,
    cameraKickYaw: 0.28,
    penetration: {
      maxWalls: 1,
      maxTargets: 0,
      damageMultiplier: 0.8,
    },
    holdBreath: {
      maxDuration: 6.0,
      regenRate: 1.5,
      minToActivate: 0.2,
    },
    swayAmplitude: 0.001,
    swayFrequency: 1.25,
    range: 175,
    tracerDuration: 0.45,
    loudness: true,
  },
  caxmaq: {
    id: 'caxmaq',
    slot: 4,
    damage: 26,
    dropoff: { startMeters: 12, endMeters: 40, minMultiplier: 0.6 },
    rpm: 380,
    fireMode: 'semi',
    magSize: 17,
    reserveAmmo: 85,
    reloadTime: 1.5,
    emptyReloadTime: 1.85,
    drawTime: 0.25,
    inspectTime: 1.4,
    zoomLevels: [1.15],
    adsTransitionTime: 0.10,
    moveSpeedMultiplier: 1.08,
    hipSpreadDeg: 1.25,
    adsSpreadDeg: 0.22,
    moveSpreadPenaltyDeg: 0.9,
    airSpreadPenaltyDeg: 1.8,
    accurateShotCount: 3,
    recoilPattern: [
      { pitchDeg: 0.55, yawDeg: 0.08 },
      { pitchDeg: 0.72, yawDeg: -0.1 },
      { pitchDeg: 0.88, yawDeg: 0.14 },
      { pitchDeg: 0.95, yawDeg: -0.16 },
    ],
    recoilRecoveryRate: 11.0,
    recoilResetDelay: 0.18,
    cameraKickPitch: 0.75,
    cameraKickYaw: 0.18,
    penetration: {
      maxWalls: 0,
      maxTargets: 0,
      damageMultiplier: 1.0,
    },
    holdBreath: null,
    swayAmplitude: 0.0015,
    swayFrequency: 1.0,
    range: 85,
    tracerDuration: 0.06,
    loudness: true,
  },
  qarmaq: {
    id: 'qarmaq',
    slot: 5,
    damage: 55,
    backstabDamage: 100,
    backstabDotThreshold: 0.35,
    heavyDamage: 100,
    heavyBackstabDamage: 120,
    heavyRpm: 68,
    heavyRange: 2.6,
    rpm: 125,
    fireMode: 'melee',
    magSize: 0,
    reserveAmmo: 0,
    reloadTime: 0,
    drawTime: 0.24,
    inspectTime: 1.5,
    zoomLevels: [],
    adsTransitionTime: 0.1,
    moveSpeedMultiplier: 1.16,
    hipSpreadDeg: 0,
    adsSpreadDeg: 0,
    moveSpreadPenaltyDeg: 0,
    airSpreadPenaltyDeg: 0,
    accurateShotCount: 1,
    recoilPattern: [{ pitchDeg: 0, yawDeg: 0 }],
    recoilRecoveryRate: 12,
    recoilResetDelay: 0.1,
    cameraKickPitch: 0.35,
    cameraKickYaw: 0.4,
    penetration: {
      maxWalls: 0,
      maxTargets: 0,
      damageMultiplier: 1.0,
    },
    holdBreath: null,
    swayAmplitude: 0,
    swayFrequency: 1.0,
    range: 2.35,
    tracerDuration: 0,
    loudness: false,
  },
  burulgan: {
    id: 'burulgan',
    slot: 3,
    damage: 22,
    dropoff: { startMeters: 15, endMeters: 45, minMultiplier: 0.55 },
    rpm: 780,
    fireMode: 'auto',
    magSize: 35,
    reserveAmmo: 210,
    reloadTime: 1.9,
    emptyReloadTime: 2.25,
    drawTime: 0.30,
    inspectTime: 1.6,
    zoomLevels: [1.25],
    adsTransitionTime: 0.10,
    moveSpeedMultiplier: 1.06,
    hipSpreadDeg: 0.78,
    adsSpreadDeg: 0.10,
    moveSpreadPenaltyDeg: 0.45,
    airSpreadPenaltyDeg: 1.5,
    accurateShotCount: 7,
    recoilPattern: BURULGAN_RECOIL_PATTERN,
    recoilRecoveryRate: 13.5,
    recoilResetDelay: 0.16,
    cameraKickPitch: 0.22,
    cameraKickYaw: 0.14,
    penetration: {
      maxWalls: 0,
      maxTargets: 0,
      damageMultiplier: 1.0,
    },
    holdBreath: null,
    swayAmplitude: 0.0015,
    swayFrequency: 1.0,
    range: 95,
    tracerDuration: 0.055,
    loudness: true,
  },
  qumbara: {
    id: 'qumbara',
    slot: 6,
    damage: 110,
    rpm: 75,
    fireMode: 'throwable',
    magSize: 1,
    reserveAmmo: 0,
    reloadTime: 0,
    drawTime: 0.26,
    inspectTime: 1.5,
    zoomLevels: [],
    adsTransitionTime: 0.1,
    moveSpeedMultiplier: 1.08,
    hipSpreadDeg: 0,
    adsSpreadDeg: 0,
    moveSpreadPenaltyDeg: 0,
    airSpreadPenaltyDeg: 0,
    accurateShotCount: 1,
    recoilPattern: [{ pitchDeg: 0, yawDeg: 0 }],
    recoilRecoveryRate: 12,
    recoilResetDelay: 0.1,
    cameraKickPitch: 0.4,
    cameraKickYaw: 0.15,
    penetration: {
      maxWalls: 0,
      maxTargets: 0,
      damageMultiplier: 1.0,
    },
    holdBreath: null,
    swayAmplitude: 0,
    swayFrequency: 1.0,
    range: 30,
    tracerDuration: 0,
    loudness: true,
  },
};

export const GRENADE_CONFIG = {
  maxDamage: 110,
  radius: 5.0,
  fuseTime: 2.2,
  throwSpeed: 17.5,
  upwardBoost: 3.8,
  gravity: 20.0,
  bounceRestitution: 0.42,
  friction: 0.68,
  projectileRadius: 0.14,
  countPerLife: 1,
  cooldown: 0.8,
  blastVisualDuration: 0.45,
} as const;

export const TARGET_CONFIG = {
  maxHp: 100,
  respawnTime: 3.0,
  hitFlashDuration: 0.14,
  headRadius: 0.19,
  headCenterY: 1.56,
  bodyWidth: 0.54,
  bodyHeight: 0.68,
  bodyDepth: 0.26,
  bodyCenterY: 1.03,
  legWidth: 0.44,
  legHeight: 0.68,
  legDepth: 0.22,
  legCenterY: 0.34,
} as const;
