import type { DamageSourceWeapon } from '../combat/CombatTypes';
import {
  KILL_EVENTS,
  KILL_SYSTEM_CONFIG,
  type KillEventId,
  type StarEffect,
  type StarVariant,
} from '../config/killSystem';

export interface KillInput {
  victimId: string;
  weapon: DamageSourceWeapon;
  headshot: boolean;
  shotId?: number;
}

export interface AnnouncerPrompt {
  eventId: KillEventId;
  text: string;
  voiceKey: string;
  priority: number;
}

export interface StarSlot {
  id: number;
  variant: StarVariant;
  effect: StarEffect;
}

export interface KillRecordResult {
  events: KillEventId[];
  xpGained: number;
  announcements: AnnouncerPrompt[];
  addedStars: StarSlot[];
  effect: StarEffect;
  collapsedToGrandStar: boolean;
  currentStreak: number;
  grandStars: number;
  rowIgnited: boolean;
}

export interface DeathRecordResult {
  shatteredCount: number;
  nemesisId: string | null;
}

/**
 * Pure stateful evaluator for all 12 DƏMİR SAHİL kill events, multi-kill chains,
 * headshot streaks, collateral detection, revenge tracking, 8-point star row,
 * 10-star grand-star collapse, and death shatter reset.
 */
export class KillTracker {
  private currentStreak = 0;
  private bestStreak = 0;
  private chainCount = 0;
  private lastKillTimeMs: number | null = null;
  private consecutiveHeadshots = 0;
  private nemesisId: string | null = null;
  private readonly killsByShotId = new Map<number, number>();

  private starRow: StarSlot[] = [];
  private grandStars = 0;
  private rowIgnited = false;
  private nextStarId = 1;

  private matchTotalStars = 0;
  private matchKillXp = 0;
  private matchKills = 0;
  private matchHeadshots = 0;

  constructor(private readonly rng: () => number = Math.random) {}

  public resetForMatch(): void {
    this.currentStreak = 0;
    this.bestStreak = 0;
    this.chainCount = 0;
    this.lastKillTimeMs = null;
    this.consecutiveHeadshots = 0;
    this.nemesisId = null;
    this.killsByShotId.clear();
    this.starRow = [];
    this.grandStars = 0;
    this.rowIgnited = false;
    this.matchTotalStars = 0;
    this.matchKillXp = 0;
    this.matchKills = 0;
    this.matchHeadshots = 0;
  }

  public getState() {
    return {
      currentStreak: this.currentStreak,
      bestStreak: this.bestStreak,
      chainCount: this.chainCount,
      consecutiveHeadshots: this.consecutiveHeadshots,
      nemesisId: this.nemesisId,
      starRow: [...this.starRow],
      grandStars: this.grandStars,
      rowIgnited: this.rowIgnited,
      matchTotalStars: this.matchTotalStars,
      matchKillXp: this.matchKillXp,
      matchKills: this.matchKills,
      matchHeadshots: this.matchHeadshots,
    };
  }

  public recordKill(input: KillInput, nowMs: number): KillRecordResult {
    const events: KillEventId[] = ['kill'];
    let xpGained = KILL_EVENTS.kill.xp;

    this.matchKills += 1;
    this.currentStreak += 1;
    if (this.currentStreak > this.bestStreak) {
      this.bestStreak = this.currentStreak;
    }

    // Multi-kill chain (each kill within 4 s of the previous kill)
    if (
      this.lastKillTimeMs !== null &&
      nowMs - this.lastKillTimeMs <= KILL_SYSTEM_CONFIG.multiKillWindowMs
    ) {
      this.chainCount += 1;
    } else {
      this.chainCount = 1;
    }
    this.lastKillTimeMs = nowMs;

    let effect: StarEffect = 'none';

    // Headshot + consecutive Marksman check
    if (input.headshot) {
      events.push('headshot');
      xpGained += KILL_EVENTS.headshot.xp;
      this.matchHeadshots += 1;
      this.consecutiveHeadshots += 1;
      if (
        this.consecutiveHeadshots > 0 &&
        this.consecutiveHeadshots % KILL_SYSTEM_CONFIG.marksmanHeadshotCount === 0
      ) {
        events.push('marksman');
        xpGained += KILL_EVENTS.marksman.xp;
        effect = 'marksman_merge';
      }
    } else {
      this.consecutiveHeadshots = 0;
    }

    // Multi-kill chain rewards
    if (this.chainCount === 2) {
      events.push('double');
      xpGained += KILL_EVENTS.double.xp;
      if (effect === 'none') effect = 'sparkle';
    } else if (this.chainCount === 3) {
      events.push('triple');
      xpGained += KILL_EVENTS.triple.xp;
      if (effect !== 'marksman_merge') effect = 'flame';
    } else if (this.chainCount >= 4) {
      events.push('storm');
      xpGained += KILL_EVENTS.storm.xp;
      effect = 'lightning';
    }

    // Collateral (one shot, two targets)
    let isCollateral = false;
    if (input.shotId !== undefined) {
      const prevCount = this.killsByShotId.get(input.shotId) ?? 0;
      const newCount = prevCount + 1;
      this.killsByShotId.set(input.shotId, newCount);
      if (newCount === 2) {
        isCollateral = true;
        events.push('collateral');
        xpGained += KILL_EVENTS.collateral.xp;
      }
    }

    // Weapon-specific kill awards
    if (input.weapon === 'qarmaq') {
      events.push('silent');
      xpGained += KILL_EVENTS.silent.xp;
    } else if (input.weapon === 'qumbara') {
      events.push('explosion');
      xpGained += KILL_EVENTS.explosion.xp;
    }

    // Revenge (killing the last combatant who killed you)
    const isRevenge = this.nemesisId !== null && this.nemesisId === input.victimId;
    if (isRevenge) {
      events.push('revenge');
      xpGained += KILL_EVENTS.revenge.xp;
      this.nemesisId = null;
    }

    // Streak milestones
    if (this.currentStreak === KILL_SYSTEM_CONFIG.streakFiveCount) {
      events.push('streak5');
      xpGained += KILL_EVENTS.streak5.xp;
      this.rowIgnited = true;
      effect = 'row_ignite';
    } else if (this.currentStreak === KILL_SYSTEM_CONFIG.streakTenCount) {
      events.push('streak10');
      xpGained += KILL_EVENTS.streak10.xp;
      effect = 'grand_star';
    }

    // Determine primary star variant
    let variant: StarVariant = 'white';
    if (isCollateral) variant = 'twin';
    else if (isRevenge) variant = 'duotone';
    else if (input.headshot) variant = 'gold';
    else if (input.weapon === 'qarmaq') variant = 'turquoise';
    else if (input.weapon === 'qumbara') variant = 'red';

    const starsToAddCount = isCollateral ? 2 : 1;
    const addedStars: StarSlot[] = [];
    let collapsedToGrandStar = false;

    for (let i = 0; i < starsToAddCount; i++) {
      const slot: StarSlot = {
        id: this.nextStarId++,
        variant,
        effect,
      };
      this.starRow.push(slot);
      addedStars.push(slot);
      this.matchTotalStars += 1;

      if (this.starRow.length >= KILL_SYSTEM_CONFIG.starsPerGrandStar) {
        this.starRow.splice(0, KILL_SYSTEM_CONFIG.starsPerGrandStar);
        this.grandStars += 1;
        collapsedToGrandStar = true;
      }
    }

    // Build announcer prompts (ordinary kill picks random phrase from 3 options)
    const announcements = this.buildAnnouncements(events);
    this.matchKillXp += xpGained;

    return {
      events,
      xpGained,
      announcements,
      addedStars,
      effect,
      collapsedToGrandStar,
      currentStreak: this.currentStreak,
      grandStars: this.grandStars,
      rowIgnited: this.rowIgnited,
    };
  }

  public recordPlayerDeath(killerId: string | null): DeathRecordResult {
    const shatteredCount = this.starRow.length + (this.grandStars > 0 ? 1 : 0);
    this.currentStreak = 0;
    this.chainCount = 0;
    this.lastKillTimeMs = null;
    this.consecutiveHeadshots = 0;
    this.starRow = [];
    this.grandStars = 0;
    this.rowIgnited = false;
    this.nemesisId = killerId && killerId !== 'player' ? killerId : null;

    return {
      shatteredCount,
      nemesisId: this.nemesisId,
    };
  }

  private buildAnnouncements(events: readonly KillEventId[]): AnnouncerPrompt[] {
    const specials = events.filter((e) => e !== 'kill');

    if (specials.length === 0) {
      const idx = Math.floor(
        Math.min(0.9999, Math.max(0, this.rng())) * KILL_SYSTEM_CONFIG.ordinaryKillLines.length,
      );
      return [
        {
          eventId: 'kill',
          text: KILL_SYSTEM_CONFIG.ordinaryKillLines[idx],
          voiceKey: KILL_SYSTEM_CONFIG.ordinaryKillVoiceKeys[idx],
          priority: KILL_EVENTS.kill.priority,
        },
      ];
    }

    // Sort highest priority first so Headshot (100) ALWAYS comes before any co-occurring event.
    return specials
      .map((id) => {
        const def = KILL_EVENTS[id];
        return {
          eventId: id,
          text: def.voiceText,
          voiceKey: def.voiceKey,
          priority: def.priority,
        };
      })
      .sort((a, b) => b.priority - a.priority);
  }
}
