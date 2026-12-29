export type KillEventId =
  | 'kill'
  | 'headshot'
  | 'double'
  | 'triple'
  | 'storm'
  | 'collateral'
  | 'marksman'
  | 'silent'
  | 'explosion'
  | 'revenge'
  | 'streak5'
  | 'streak10';

export type StarVariant =
  | 'white'
  | 'gold'
  | 'turquoise'
  | 'red'
  | 'duotone'
  | 'twin'
  | 'grand';

export type StarEffect =
  | 'none'
  | 'sparkle'
  | 'flame'
  | 'lightning'
  | 'marksman_merge'
  | 'row_ignite'
  | 'grand_star';

export interface KillEventDef {
  id: KillEventId;
  xp: number;
  labelAz: string;
  voiceText: string;
  voiceKey: string;
  priority: number;
  starVariant?: StarVariant;
  starEffect?: StarEffect;
}

export const KILL_SYSTEM_CONFIG = {
  multiKillWindowMs: 4000,
  marksmanHeadshotCount: 3,
  streakFiveCount: 5,
  streakTenCount: 10,
  starsPerGrandStar: 10,
  starDropDurationMs: 250,
  announcerMaxQueueSize: 2,
  announcerStaleMs: 1500,
  announcerDefaultClipMs: 1050,
  rankUpBannerMs: 3600,
  ordinaryKillLines: ['ELIMINATED!', 'TARGET DOWN!', 'CLEAN KILL!'] as const,
  ordinaryKillVoiceKeys: ['kill_1', 'kill_2', 'kill_3'] as const,
} as const;

/**
 * Exact kill event definitions for IRON COAST.
 * Higher `priority` wins queue ordering when multiple events trigger together.
 * `headshot` intentionally has priority 100 so it ALWAYS plays before other kill events.
 */
export const KILL_EVENTS: Record<KillEventId, KillEventDef> = {
  kill: {
    id: 'kill',
    xp: 100,
    labelAz: 'Eliminated!',
    voiceText: 'Eliminated!',
    voiceKey: 'kill_1',
    priority: 10,
    starVariant: 'white',
    starEffect: 'none',
  },
  headshot: {
    id: 'headshot',
    xp: 50,
    labelAz: 'Headshot!',
    voiceText: 'Headshot!',
    voiceKey: 'headshot',
    priority: 100,
    starVariant: 'gold',
    starEffect: 'none',
  },
  double: {
    id: 'double',
    xp: 50,
    labelAz: 'Double Kill!',
    voiceText: 'Double Kill!',
    voiceKey: 'double_kill',
    priority: 60,
    starEffect: 'sparkle',
  },
  triple: {
    id: 'triple',
    xp: 100,
    labelAz: 'Triple Kill!',
    voiceText: 'Triple Kill!',
    voiceKey: 'triple_kill',
    priority: 72,
    starEffect: 'flame',
  },
  storm: {
    id: 'storm',
    xp: 150,
    labelAz: 'Mega Kill!',
    voiceText: 'Mega Kill!',
    voiceKey: 'mega_kill',
    priority: 82,
    starEffect: 'lightning',
  },
  collateral: {
    id: 'collateral',
    xp: 150,
    labelAz: 'Piercing Shot!',
    voiceText: 'Piercing Shot!',
    voiceKey: 'piercing_shot',
    priority: 86,
    starVariant: 'twin',
    starEffect: 'sparkle',
  },
  marksman: {
    id: 'marksman',
    xp: 150,
    labelAz: 'Head Hunter!',
    voiceText: 'Head Hunter!',
    voiceKey: 'head_hunter',
    priority: 80,
    starEffect: 'marksman_merge',
  },
  silent: {
    id: 'silent',
    xp: 75,
    labelAz: 'Silent Kill!',
    voiceText: 'Silent Kill!',
    voiceKey: 'silent_kill',
    priority: 58,
    starVariant: 'turquoise',
    starEffect: 'none',
  },
  explosion: {
    id: 'explosion',
    xp: 50,
    labelAz: 'Boom!',
    voiceText: 'Boom!',
    voiceKey: 'boom',
    priority: 56,
    starVariant: 'red',
    starEffect: 'none',
  },
  revenge: {
    id: 'revenge',
    xp: 50,
    labelAz: 'Revenge!',
    voiceText: 'Revenge!',
    voiceKey: 'revenge',
    priority: 54,
    starVariant: 'duotone',
    starEffect: 'none',
  },
  streak5: {
    id: 'streak5',
    xp: 200,
    labelAz: 'Unstoppable!',
    voiceText: 'Unstoppable!',
    voiceKey: 'unstoppable',
    priority: 76,
    starEffect: 'row_ignite',
  },
  streak10: {
    id: 'streak10',
    xp: 500,
    labelAz: 'Godlike!',
    voiceText: 'Godlike!',
    voiceKey: 'godlike',
    priority: 92,
    starVariant: 'grand',
    starEffect: 'grand_star',
  },
};

export const RANK_UP_ANNOUNCEMENT = {
  id: 'rank_up',
  text: 'RANK UP!',
  voiceKey: 'rank_up',
  priority: 120,
} as const;
