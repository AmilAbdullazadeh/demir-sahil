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
  ordinaryKillLines: ['Vuruldu!', 'Hədəf düşdü!', 'Təmiz!'] as const,
  ordinaryKillVoiceKeys: ['vuruldu', 'hedef_dusdu', 'temiz'] as const,
} as const;

/**
 * Exact kill event definitions matching DƏMİR SAHİL specification.
 * Higher `priority` wins queue ordering when multiple events trigger together.
 * `headshot` intentionally has priority 100 so it ALWAYS plays before other kill events.
 */
export const KILL_EVENTS: Record<KillEventId, KillEventDef> = {
  kill: {
    id: 'kill',
    xp: 100,
    labelAz: 'Vuruldu!',
    voiceText: 'Vuruldu!',
    voiceKey: 'vuruldu',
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
    labelAz: 'İkiqat!',
    voiceText: 'İkiqat!',
    voiceKey: 'ikiqat',
    priority: 60,
    starEffect: 'sparkle',
  },
  triple: {
    id: 'triple',
    xp: 100,
    labelAz: 'Üçqat!',
    voiceText: 'Üçqat!',
    voiceKey: 'ucqat',
    priority: 72,
    starEffect: 'flame',
  },
  storm: {
    id: 'storm',
    xp: 150,
    labelAz: 'Fırtına!',
    voiceText: 'Fırtına!',
    voiceKey: 'firtina',
    priority: 82,
    starEffect: 'lightning',
  },
  collateral: {
    id: 'collateral',
    xp: 150,
    labelAz: 'Bir gülləyə iki!',
    voiceText: 'Bir gülləyə iki!',
    voiceKey: 'bir_gulleye_iki',
    priority: 86,
    starVariant: 'twin',
    starEffect: 'sparkle',
  },
  marksman: {
    id: 'marksman',
    xp: 150,
    labelAz: 'Nişançı!',
    voiceText: 'Nişançı!',
    voiceKey: 'nisanci',
    priority: 80,
    starEffect: 'marksman_merge',
  },
  silent: {
    id: 'silent',
    xp: 75,
    labelAz: 'Səssiz!',
    voiceText: 'Səssiz!',
    voiceKey: 'sessiz',
    priority: 58,
    starVariant: 'turquoise',
    starEffect: 'none',
  },
  explosion: {
    id: 'explosion',
    xp: 50,
    labelAz: 'Partladı!',
    voiceText: 'Partladı!',
    voiceKey: 'partladi',
    priority: 56,
    starVariant: 'red',
    starEffect: 'none',
  },
  revenge: {
    id: 'revenge',
    xp: 50,
    labelAz: 'Qisas!',
    voiceText: 'Qisas!',
    voiceKey: 'qisas',
    priority: 54,
    starVariant: 'duotone',
    starEffect: 'none',
  },
  streak5: {
    id: 'streak5',
    xp: 200,
    labelAz: 'Dayandırılmaz!',
    voiceText: 'Dayandırılmaz!',
    voiceKey: 'dayandirilmaz',
    priority: 76,
    starEffect: 'row_ignite',
  },
  streak10: {
    id: 'streak10',
    xp: 500,
    labelAz: 'Sahilin sahibi!',
    voiceText: 'Sahilin sahibi!',
    voiceKey: 'sahilin_sahibi',
    priority: 92,
    starVariant: 'grand',
    starEffect: 'grand_star',
  },
};

export const RANK_UP_ANNOUNCEMENT = {
  id: 'rank_up',
  text: 'Yeni rütbə!',
  voiceKey: 'yeni_rutbe',
  priority: 120,
} as const;
