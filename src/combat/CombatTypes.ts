import type { TeamId } from '../config/map';
import type { WeaponId } from '../config/weapons';

export type CombatantId = string;
export type BotRole = 'assault' | 'sniper';
export type DamageSourceWeapon = WeaponId | 'qumbara';
export type MatchPhase = 'setup' | 'playing' | 'ended';
export type MatchOutcome = 'alpha' | 'bravo' | 'draw';
export type EndReason = 'score' | 'time';

export interface KillFeedEntry {
  id: number;
  killerId: CombatantId;
  killerName: string;
  killerTeam: TeamId;
  victimId: CombatantId;
  victimName: string;
  victimTeam: TeamId;
  weapon: DamageSourceWeapon;
  headshot: boolean;
  remainingSeconds: number;
}

export interface ScoreboardRow {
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

export interface DamageIndicatorEvent {
  attackerX: number;
  attackerZ: number;
  age: number;
  maxAge: number;
}

export interface MiniMapEntity {
  x: number;
  z: number;
  yaw: number;
  team: TeamId;
  isPlayer: boolean;
  isSniper: boolean;
  alive: boolean;
  revealed: boolean;
}
