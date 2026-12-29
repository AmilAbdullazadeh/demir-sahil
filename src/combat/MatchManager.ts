import { getHeadgearById, type HeadgearSpec } from '../config/headgear';
import { AZ } from '../config/i18n';
import type { TeamId } from '../config/map';
import {
  clampMatchSetup,
  DEFAULT_MATCH_SETUP,
  MATCH_CONFIG,
  type MatchSetupOptions,
} from '../config/match';
import { MAX_RANK, MIN_RANK } from '../config/ranks';
import type {
  BotRole,
  CombatantId,
  DamageSourceWeapon,
  EndReason,
  KillFeedEntry,
  MatchOutcome,
  MatchPhase,
  ScoreboardRow,
} from './CombatTypes';

export const PLAYER_ID = 'player';

interface MatchStatEntry {
  id: CombatantId;
  name: string;
  team: TeamId;
  role: BotRole;
  isPlayer: boolean;
  rankNumber: number;
  kills: number;
  deaths: number;
  alive: boolean;
}

export interface PlayerDamageResult {
  applied: boolean;
  blockedByProtection: boolean;
  died: boolean;
  remainingHp: number;
  headshotDeflected?: boolean;
  appliedDamage?: number;
}

export interface MatchUpdateResult {
  shouldRespawnPlayer: boolean;
  matchJustEnded: boolean;
}

/**
 * Pure state machine driving team deathmatch rules:
 * scores (goal 40), timer (8 min), player HP/respawn (3 s), spawn protection
 * (2 s, cleared on attack), kill feed, scoreboard, and win/loss outcome.
 */
export class MatchManager {
  private setup: MatchSetupOptions = { ...DEFAULT_MATCH_SETUP };
  private phase: MatchPhase = 'setup';
  private outcome: MatchOutcome = 'draw';
  private endReason: EndReason = 'time';

  private alphaScore = 0;
  private bravoScore = 0;
  private timeRemaining: number = MATCH_CONFIG.timeLimitSeconds;

  private playerHeadgear: HeadgearSpec = getHeadgearById('none');
  private playerArmorBonusHp = 0;
  private playerArmorDamageFactor = 1.0;
  private playerMaxHp: number = MATCH_CONFIG.playerMaxHp;
  private playerHp: number = MATCH_CONFIG.playerMaxHp;
  private playerHeadshotBlocksRemaining = 0;
  private playerAlive = true;
  private playerRespawnTimer = 0;
  private playerProtectionTimer = 0;
  private lastKillerName = '';
  private lastKillerWeapon: DamageSourceWeapon = 'qargi';

  private readonly stats = new Map<CombatantId, MatchStatEntry>();
  private readonly killFeed: KillFeedEntry[] = [];
  private nextFeedId = 1;

  public setPlayerHeadgear(spec: HeadgearSpec): void {
    this.playerHeadgear = spec;
    this.recomputePlayerMaxHp();
    this.playerHeadshotBlocksRemaining = spec.headshotBlockCharges;
    if (this.phase === 'setup') {
      this.playerHp = this.playerMaxHp;
    } else if (this.playerAlive) {
      this.playerHp = Math.min(this.playerHp, this.playerMaxHp);
    }
  }

  public setPlayerArmor(bonusHp: number, damageFactor: number): void {
    this.playerArmorBonusHp = Math.max(0, Math.round(bonusHp));
    this.playerArmorDamageFactor = Math.max(0.7, Math.min(1.0, damageFactor));
    this.recomputePlayerMaxHp();
    if (this.phase === 'setup') {
      this.playerHp = this.playerMaxHp;
    } else if (this.playerAlive) {
      this.playerHp = Math.min(this.playerHp, this.playerMaxHp);
    }
  }

  private recomputePlayerMaxHp(): void {
    this.playerMaxHp =
      MATCH_CONFIG.playerMaxHp +
      Math.max(0, Math.round(this.playerHeadgear.bonusHp)) +
      this.playerArmorBonusHp;
  }

  public getPlayerArmorDamageFactor(): number {
    return this.playerArmorDamageFactor;
  }

  public getSetup(): MatchSetupOptions {
    return { ...this.setup };
  }

  public returnToSetup(): void {
    this.phase = 'setup';
    this.killFeed.length = 0;
    this.stats.clear();
    this.alphaScore = 0;
    this.bravoScore = 0;
    this.timeRemaining = MATCH_CONFIG.timeLimitSeconds;
    this.playerHp = this.playerMaxHp;
    this.playerHeadshotBlocksRemaining = this.playerHeadgear.headshotBlockCharges;
    this.playerAlive = true;
    this.playerRespawnTimer = 0;
    this.playerProtectionTimer = 0;
  }

  public updateSetup(partial: Partial<MatchSetupOptions>): MatchSetupOptions {
    this.setup = clampMatchSetup({ ...this.setup, ...partial });
    return this.getSetup();
  }

  public getPhase(): MatchPhase {
    return this.phase;
  }

  public getOutcome(): MatchOutcome {
    return this.outcome;
  }

  public getEndReason(): EndReason {
    return this.endReason;
  }

  public getScores(): { alpha: number; bravo: number; limit: number } {
    return {
      alpha: this.alphaScore,
      bravo: this.bravoScore,
      limit: MATCH_CONFIG.scoreLimit,
    };
  }

  public getTimeRemaining(): number {
    return this.timeRemaining;
  }

  public getPlayerState(): {
    hp: number;
    maxHp: number;
    alive: boolean;
    respawnTimer: number;
    protectionTimer: number;
    headshotBlocksRemaining: number;
    lastKillerName: string;
    lastKillerWeapon: DamageSourceWeapon;
  } {
    return {
      hp: this.playerHp,
      maxHp: this.playerMaxHp,
      alive: this.playerAlive,
      respawnTimer: this.playerRespawnTimer,
      protectionTimer: this.playerProtectionTimer,
      headshotBlocksRemaining: this.playerHeadshotBlocksRemaining,
      lastKillerName: this.lastKillerName,
      lastKillerWeapon: this.lastKillerWeapon,
    };
  }

  public getKillFeed(): readonly KillFeedEntry[] {
    return this.killFeed;
  }

  public startMatch(
    bots: readonly {
      id: CombatantId;
      name: string;
      team: TeamId;
      role: BotRole;
      rankNumber?: number;
    }[],
    playerRankNumber = 1,
    playerDisplayName: string = AZ.playerCallsign,
  ): void {
    this.phase = 'playing';
    this.outcome = 'draw';
    this.endReason = 'time';
    this.alphaScore = 0;
    this.bravoScore = 0;
    this.timeRemaining = MATCH_CONFIG.timeLimitSeconds;
    this.killFeed.length = 0;
    this.stats.clear();

    this.stats.set(PLAYER_ID, {
      id: PLAYER_ID,
      name: playerDisplayName,
      team: 'alpha',
      role: this.setup.primaryWeapon === 'leylek' ? 'sniper' : 'assault',
      isPlayer: true,
      rankNumber: Math.max(MIN_RANK, Math.min(MAX_RANK, Math.floor(playerRankNumber))),
      kills: 0,
      deaths: 0,
      alive: true,
    });

    const diffBase =
      this.setup.difficulty === 'hard' ? 35 : this.setup.difficulty === 'medium' ? 24 : 8;
    const diffSpan =
      this.setup.difficulty === 'hard' ? 12 : this.setup.difficulty === 'medium' ? 11 : 9;
    bots.forEach((bot, idx) => {
      const assignedRank =
        bot.rankNumber ?? Math.min(MAX_RANK, diffBase + (idx % diffSpan));
      this.stats.set(bot.id, {
        id: bot.id,
        name: bot.name,
        team: bot.team,
        role: bot.role,
        isPlayer: false,
        rankNumber: assignedRank,
        kills: 0,
        deaths: 0,
        alive: true,
      });
    });

    this.respawnPlayer();
  }

  public setPlayerRank(rankNumber: number): void {
    const row = this.stats.get(PLAYER_ID);
    if (row) {
      row.rankNumber = Math.max(MIN_RANK, Math.min(MAX_RANK, Math.floor(rankNumber)));
    }
  }

  public respawnPlayer(): void {
    this.playerHp = this.playerMaxHp;
    this.playerHeadshotBlocksRemaining = this.playerHeadgear.headshotBlockCharges;
    this.playerAlive = true;
    this.playerRespawnTimer = 0;
    this.playerProtectionTimer = MATCH_CONFIG.spawnProtectionSeconds;
    const row = this.stats.get(PLAYER_ID);
    if (row) row.alive = true;
  }

  public clearPlayerSpawnProtection(): void {
    this.playerProtectionTimer = 0;
  }

  public healPlayerPercent(pct: number): { healed: number; newHp: number; maxHp: number } {
    if (!this.playerAlive || this.playerHp >= this.playerMaxHp || pct <= 0) {
      return { healed: 0, newHp: this.playerHp, maxHp: this.playerMaxHp };
    }
    const rawHeal = Math.round(this.playerMaxHp * pct);
    const prevHp = this.playerHp;
    this.playerHp = Math.min(this.playerMaxHp, this.playerHp + Math.max(1, rawHeal));
    return {
      healed: this.playerHp - prevHp,
      newHp: this.playerHp,
      maxHp: this.playerMaxHp,
    };
  }

  public setBotAlive(botId: CombatantId, alive: boolean): void {
    const row = this.stats.get(botId);
    if (row) row.alive = alive;
  }

  public applyPlayerDamage(
    amount: number,
    attackerId: CombatantId,
    attackerName: string,
    attackerTeam: TeamId,
    weapon: DamageSourceWeapon,
    headshot: boolean,
  ): PlayerDamageResult {
    if (this.phase !== 'playing' || !this.playerAlive || amount <= 0) {
      return {
        applied: false,
        blockedByProtection: false,
        died: false,
        remainingHp: this.playerHp,
        headshotDeflected: false,
        appliedDamage: 0,
      };
    }
    if (this.playerProtectionTimer > 0) {
      return {
        applied: false,
        blockedByProtection: true,
        died: false,
        remainingHp: this.playerHp,
        headshotDeflected: false,
        appliedDamage: 0,
      };
    }

    let finalDamage: number;
    let headshotDeflected = false;
    if (headshot) {
      let scaled =
        amount * this.playerHeadgear.headshotDamageMultiplier * this.playerArmorDamageFactor;
      if (this.playerHeadshotBlocksRemaining > 0) {
        this.playerHeadshotBlocksRemaining -= 1;
        scaled *= this.playerHeadgear.headshotBlockFactor;
        headshotDeflected = true;
      }
      finalDamage = Math.max(1, Math.round(scaled));
    } else {
      finalDamage = Math.max(1, Math.round(amount * this.playerArmorDamageFactor));
    }

    this.playerHp = Math.max(0, this.playerHp - finalDamage);
    if (this.playerHp > 0) {
      return {
        applied: true,
        blockedByProtection: false,
        died: false,
        remainingHp: this.playerHp,
        headshotDeflected,
        appliedDamage: finalDamage,
      };
    }

    this.playerAlive = false;
    this.playerRespawnTimer = MATCH_CONFIG.respawnDelaySeconds;
    this.lastKillerName = attackerName;
    this.lastKillerWeapon = weapon;

    const playerRow = this.stats.get(PLAYER_ID);
    if (playerRow) {
      playerRow.alive = false;
      playerRow.deaths += 1;
    }

    this.recordKillInternal(
      attackerId,
      attackerName,
      attackerTeam,
      PLAYER_ID,
      AZ.playerCallsign,
      'alpha',
      weapon,
      headshot,
      false,
    );

    return {
      applied: true,
      blockedByProtection: false,
      died: true,
      remainingHp: 0,
      headshotDeflected,
      appliedDamage: finalDamage,
    };
  }

  public recordKill(
    killerId: CombatantId,
    killerName: string,
    killerTeam: TeamId,
    victimId: CombatantId,
    victimName: string,
    victimTeam: TeamId,
    weapon: DamageSourceWeapon,
    headshot: boolean,
  ): void {
    if (this.phase !== 'playing') return;
    this.recordKillInternal(
      killerId,
      killerName,
      killerTeam,
      victimId,
      victimName,
      victimTeam,
      weapon,
      headshot,
      true,
    );
  }

  public update(dt: number): MatchUpdateResult {
    let shouldRespawnPlayer = false;
    let matchJustEnded = false;

    // Expire kill feed entries even after death
    for (let i = this.killFeed.length - 1; i >= 0; i--) {
      this.killFeed[i].remainingSeconds -= dt;
      if (this.killFeed[i].remainingSeconds <= 0) {
        this.killFeed.splice(i, 1);
      }
    }

    if (this.phase !== 'playing') {
      return { shouldRespawnPlayer, matchJustEnded };
    }

    this.timeRemaining = Math.max(0, this.timeRemaining - dt);
    if (this.timeRemaining <= 0) {
      this.finishMatch('time');
      matchJustEnded = true;
      return { shouldRespawnPlayer, matchJustEnded };
    }

    if (this.playerProtectionTimer > 0) {
      this.playerProtectionTimer = Math.max(0, this.playerProtectionTimer - dt);
    }

    if (!this.playerAlive) {
      this.playerRespawnTimer = Math.max(0, this.playerRespawnTimer - dt);
      if (this.playerRespawnTimer <= 0) {
        shouldRespawnPlayer = true;
      }
    }

    return { shouldRespawnPlayer, matchJustEnded };
  }

  public getScoreboard(): { alpha: ScoreboardRow[]; bravo: ScoreboardRow[] } {
    const alpha: ScoreboardRow[] = [];
    const bravo: ScoreboardRow[] = [];
    for (const entry of this.stats.values()) {
      const row: ScoreboardRow = { ...entry };
      if (entry.team === 'alpha') alpha.push(row);
      else bravo.push(row);
    }
    const sortFn = (a: ScoreboardRow, b: ScoreboardRow) =>
      b.kills - a.kills || a.deaths - b.deaths || a.name.localeCompare(b.name);
    alpha.sort(sortFn);
    bravo.sort(sortFn);
    return { alpha, bravo };
  }

  private recordKillInternal(
    killerId: CombatantId,
    killerName: string,
    killerTeam: TeamId,
    victimId: CombatantId,
    victimName: string,
    victimTeam: TeamId,
    weapon: DamageSourceWeapon,
    headshot: boolean,
    incrementVictimDeaths: boolean,
  ): void {
    const isSuicide = killerId === victimId;

    if (!isSuicide && killerTeam !== victimTeam) {
      const killerRow = this.stats.get(killerId);
      if (killerRow) killerRow.kills += 1;

      if (killerTeam === 'alpha') this.alphaScore += 1;
      else this.bravoScore += 1;
    }

    if (incrementVictimDeaths) {
      const victimRow = this.stats.get(victimId);
      if (victimRow) {
        victimRow.deaths += 1;
        victimRow.alive = false;
      }
    }

    this.killFeed.unshift({
      id: this.nextFeedId++,
      killerId,
      killerName,
      killerTeam,
      victimId,
      victimName,
      victimTeam,
      weapon,
      headshot,
      remainingSeconds: MATCH_CONFIG.killFeedDuration,
    });
    if (this.killFeed.length > MATCH_CONFIG.killFeedMaxEntries) {
      this.killFeed.length = MATCH_CONFIG.killFeedMaxEntries;
    }

    if (
      this.alphaScore >= MATCH_CONFIG.scoreLimit ||
      this.bravoScore >= MATCH_CONFIG.scoreLimit
    ) {
      this.finishMatch('score');
    }
  }

  private finishMatch(reason: EndReason): void {
    this.phase = 'ended';
    this.endReason = reason;
    if (this.alphaScore > this.bravoScore) this.outcome = 'alpha';
    else if (this.bravoScore > this.alphaScore) this.outcome = 'bravo';
    else this.outcome = 'draw';
  }
}
