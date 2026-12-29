import type {
  DamageIndicatorEvent,
  DamageSourceWeapon,
  KillFeedEntry,
  MatchOutcome,
  MatchPhase,
  MiniMapEntity,
  ScoreboardRow,
} from '../combat/CombatTypes';
import {
  CHARACTER_LIST,
  CHARACTERS,
  isCharacterId,
  type CharacterId,
} from '../config/characters';
import {
  GRENADE_LIST,
  GRENADES,
  isGrenadeVariantId,
  type GrenadeVariantId,
} from '../config/grenades';
import {
  HEADGEAR_LIST,
  isHeadgearUnlocked,
  resolveEquippedHeadgear,
  type HeadgearId,
} from '../config/headgear';
import { AZ } from '../config/i18n';
import {
  KILL_EVENTS,
  KILL_SYSTEM_CONFIG,
  type KillEventId,
  type StarEffect,
  type StarVariant,
} from '../config/killSystem';
import type { LaneId, MapDefinition } from '../config/map';
import {
  BOT_NAMES_ALPHA,
  BOT_NAMES_BRAVO,
  MATCH_CONFIG,
  type DifficultyId,
  type MatchSetupOptions,
} from '../config/match';
import {
  AMMO_TYPES,
  ARMOR_TIERS,
  canUnlockTitle,
  computeCombatModifiers,
  getUnlockedTitleSlots,
  getWeaponUnlockInfo,
  MISSION_CARDS,
  QUICK_CHANGE_UNLOCK_RANK,
  TITLE_BRANCH_NAMES,
  TITLES,
  toggleEquipTitleInProfile,
  unlockTitleInProfile,
  type AmmoTypeId,
  type ArmorTierId,
  type TitleBranch,
  type TitleId,
} from '../config/progression';
import {
  getRankProgress,
  MAX_RANK,
  WEAPON_SKINS,
  type RankProgress,
  type WeaponSkinSpec,
} from '../config/ranks';
import {
  CROSSHAIR_COLORS,
  DEFAULT_KEYBINDS,
  type CrosshairStyle,
  type GraphicsQuality,
  type KeybindAction,
  type PlayerProfile,
  type UserSettings,
} from '../config/storage';
import { WEAPONS, type HitZone, type PrimaryWeaponId, type WeaponId } from '../config/weapons';
import type { StarSlot } from '../progression/KillTracker';
import {
  renderAllRanksTableHtml,
  renderKillMedalSvg,
  renderRankBadgeSvg,
  renderStarSvg,
  renderTacticalKillCrestSvg,
  resolveKillCrestKind,
  resolveTrayCrestKind,
} from './RankBadges';

export type HitMarkerKind = 'body' | 'head' | 'kill';
export type PlayerCameraMode = 'first' | 'third' | 'birdseye';

export interface MatchEndSummary {
  outcome: MatchOutcome;
  reason: 'score' | 'time';
  alphaScore: number;
  bravoScore: number;
  board: { alpha: ScoreboardRow[]; bravo: ScoreboardRow[] };
  starsCollected: number;
  killXp: number;
  bonusXp: number;
  totalXpEarned: number;
  rankProgress: RankProgress;
  bestStreak: number;
}

export interface HudSnapshot {
  phase: MatchPhase;
  weaponId: WeaponId;
  magAmmo: number;
  magSize?: number;
  burulganDual?: boolean;
  reserveAmmo: number;
  grenades: number;
  medkitsRemaining?: number;
  medkitProgress?: number;
  isReloading: boolean;
  reloadProgress: number;
  isAds: boolean;
  isSniperScoped: boolean;
  activeZoom: number;
  holdingBreath: boolean;
  breathRatio: number;
  spreadDeg: number;
  lane: LaneId;
  stance: 'standing' | 'crouching' | 'silent' | 'air';
  hp: number;
  maxHp: number;
  alive: boolean;
  respawnTimer: number;
  protectionTimer: number;
  lastKillerName: string;
  lastKillerWeapon: string;
  alphaScore: number;
  bravoScore: number;
  scoreLimit: number;
  timeRemaining: number;
  killFeed: readonly KillFeedEntry[];
  playerYaw: number;
  damageIndicators: readonly DamageIndicatorEvent[];
  playerX: number;
  playerZ: number;
  miniMapEntities: readonly MiniMapEntity[];
  targetedEnemy?: {
    name: string;
    hp: number;
    maxHp: number;
    screenX: number;
    screenY: number;
    recentlyHit: boolean;
  } | null;
  scoreboardVisible: boolean;
  scoreboard: { alpha: ScoreboardRow[]; bravo: ScoreboardRow[] };
  currentStreak: number;
  grandStars: number;
  rowIgnited: boolean;
}

export interface DebugSnapshot {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  x: number;
  y: number;
  z: number;
  speed: number;
  stance: string;
  grounded: boolean;
  weaponId: WeaponId;
  spreadDeg: number;
  botsInfo: string;
  breathSec: number;
  lastHit: string;
}

export interface HudCallbacks {
  onStartOrResume: () => void;
  onEnterPoliqon: () => void;
  onExitPoliqon: () => void;
  onPoliqonSelectWeapon?: (weaponId: WeaponId) => void;
  onToggleBurulganDual?: () => void;
  onGrenadeVariantSelect?: (id: GrenadeVariantId) => void;
  onCycleGrenadeVariant?: () => void;
  onTriggerKillEvent: (eventId: KillEventId) => void;
  onShowcaseChange: (active: boolean, weaponId?: WeaponId) => void;
  onShowcaseOrbit: (dyaw: number, dpitch: number) => void;
  onShowcaseZoom: (delta: number) => void;
  onShowcaseAnim: (kind: 'fire' | 'reload' | 'inspect') => void;
  onPreviewRankUp: () => void;
  onRestartMatch: () => void;
  onBackToSetup: () => void;
  onSettingsChange: (next: UserSettings) => void;
  onSetupChange: (next: MatchSetupOptions) => void;
  onSkinSelect: (skinId: string) => void;
  onHeadgearSelect?: (id: HeadgearId) => void;
  onCharacterSelect?: (id: CharacterId) => void;
  onToggleGeneralBoost?: () => void;
  onResetCareer?: () => void;
  onProfileChange?: (next: PlayerProfile) => void;
  onCycleCameraMode?: () => void;
  onShowcaseModeChange?: (mode: 'character' | 'weapon') => void;
  onProfileIdentityChange: (callsign: string, squadTag: string) => void;
  onRequestKeyCapture: (action: KeybindAction, onCaptured: (code: string | null) => void) => void;
}

const KEYBIND_ORDER: readonly KeybindAction[] = [
  'forward',
  'backward',
  'left',
  'right',
  'jump',
  'crouch',
  'silent',
  'reload',
  'lastWeapon',
  'grenade',
  'inspect',
  'scoreboard',
];

function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code === 'Space') return 'Space';
  return code;
}

function resolveBannerStarCount(eventId: string, streakCount: number): number {
  let tierMin = 1;
  if (eventId === 'double' || eventId === 'collateral') tierMin = 2;
  else if (eventId === 'triple' || eventId === 'marksman') tierMin = 3;
  else if (eventId === 'storm') tierMin = 4;
  else if (eventId === 'streak5' || eventId === 'streak10' || eventId === 'rank_up') tierMin = 5;
  return Math.min(5, Math.max(1, tierMin, Math.round(streakCount)));
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function renderPingMeterHtml(bars: number): string {
  const filled = Math.max(1, Math.min(5, Math.round(bars)));
  const rects: string[] = [];
  for (let i = 0; i < 5; i++) {
    const active = i < filled;
    const h = 4 + i * 2.6;
    const y = 16 - h;
    rects.push(
      `<rect x="${i * 4.5}" y="${y.toFixed(1)}" width="3.1" height="${h.toFixed(1)}" rx="0.6" class="${active ? 'on' : 'off'}"/>`,
    );
  }
  return (
    `<span class="ds-ping-meter" title="${AZ.scoreboard.colPing}: ${filled}/5" aria-label="${AZ.scoreboard.colPing} ${filled}/5">` +
      `<svg width="22" height="16" viewBox="0 0 22 16" xmlns="http://www.w3.org/2000/svg">${rects.join('')}</svg>` +
    `</span>`
  );
}

function renderBrushSlashSvg(): string {
  return (
    `<svg class="ds-ab-svg" viewBox="0 0 560 96" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">` +
      `<defs>` +
        `<linearGradient id="ds-ab-brush-main" x1="0%" y1="45%" x2="100%" y2="55%">` +
          `<stop offset="0%" stop-color="#6e0206" stop-opacity="0.98"/>` +
          `<stop offset="16%" stop-color="#b80a10" stop-opacity="0.96"/>` +
          `<stop offset="52%" stop-color="#dc141c" stop-opacity="0.92"/>` +
          `<stop offset="84%" stop-color="#7c0408" stop-opacity="0.72"/>` +
          `<stop offset="100%" stop-color="#520204" stop-opacity="0"/>` +
        `</linearGradient>` +
        `<linearGradient id="ds-ab-brush-ribbon" x1="0%" y1="0%" x2="100%" y2="0%">` +
          `<stop offset="0%" stop-color="#8c0408" stop-opacity="0.92"/>` +
          `<stop offset="40%" stop-color="#e31a22" stop-opacity="0.92"/>` +
          `<stop offset="82%" stop-color="#a8060c" stop-opacity="0.7"/>` +
          `<stop offset="100%" stop-color="#5a0204" stop-opacity="0"/>` +
        `</linearGradient>` +
      `</defs>` +
      `<path d="M18,52 C14,34 32,21 56,19 C78,17 90,26 128,24 C205,20 315,28 422,40 C470,45 512,52 548,58 C496,55 446,53 386,55 C304,58 214,68 134,74 C88,78 48,79 28,67 C21,63 20,58 18,52 Z" fill="url(#ds-ab-brush-main)"/>` +
      `<path d="M36,29 C70,18 118,15 178,20 C248,25 326,18 408,29 C456,35 500,44 532,50 C486,43 438,37 386,33 C312,27 238,32 162,28 C110,25 66,27 36,36 Z" fill="url(#ds-ab-brush-ribbon)" opacity="0.88"/>` +
      `<path d="M22,63 C56,77 108,82 166,76 C248,68 338,62 426,60 C464,59 494,61 522,65 C484,65 444,65 398,68 C312,74 226,84 146,86 C92,87 46,82 22,63 Z" fill="url(#ds-ab-brush-ribbon)" opacity="0.78"/>` +
      `<path d="M8,43 C22,38 34,40 48,38 C32,44 19,46 8,43 Z" fill="#8f0408"/>` +
      `<path d="M4,56 C22,52 44,51 68,53 C44,57 22,59 4,56 Z" fill="#b0080e"/>` +
      `<circle cx="42" cy="14" r="3.4" fill="#b80a10"/>` +
      `<circle cx="96" cy="84" r="2.8" fill="#c81018"/>` +
      `<circle cx="152" cy="11" r="2.2" fill="#e0161e"/>` +
      `<circle cx="248" cy="85" r="2.6" fill="#9c050a"/>` +
      `<circle cx="332" cy="16" r="2.1" fill="#c80e16"/>` +
      `<circle cx="418" cy="79" r="3.0" fill="#a8080e"/>` +
      `<circle cx="496" cy="36" r="2.2" fill="#d41218"/>` +
      `<circle cx="28" cy="78" r="2.0" fill="#8a0408"/>` +
    `</svg>`
  );
}

function renderKillFeedWeaponSvg(weapon: DamageSourceWeapon): string {
  switch (weapon) {
    case 'qargi':
      return `<svg class="ds-kf-wpn-svg" viewBox="0 0 64 24" aria-hidden="true"><path d="M4,10 L18,9 L22,6 L38,6 L42,9 L58,9 L60,11 L52,12 L48,14 L44,14 L41,21 L37,21 L38,14 L32,14 L30,18 L27,18 L28,14 L21,14 L18,21 L12,21 L14,14 L4,14 Z" fill="#0d1115" stroke="#eef2f5" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
    case 'burulgan':
      return `<svg class="ds-kf-wpn-svg" viewBox="0 0 64 24" aria-hidden="true"><path d="M6,10 L16,10 L18,7 L40,7 L43,10 L56,10 L56,13 L45,13 L43,17 L39,17 L38,13 L30,13 L26,22 L21,21 L24,13 L18,13 L16,19 L12,19 L13,13 L6,13 Z" fill="#0d1115" stroke="#eef2f5" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
    case 'awm':
    case 'leylek':
      return `<svg class="ds-kf-wpn-svg sniper" viewBox="0 0 68 24" aria-hidden="true"><path d="M2,13 L16,11 L22,9 L38,9 L40,10 L65,10 L66,12 L42,13 L38,14 L34,14 L32,19 L29,19 L30,14 L20,14 L17,19 L13,19 L13,14 L2,16 Z" fill="#0d1115" stroke="#eef2f5" stroke-width="1.3" stroke-linejoin="round"/><rect x="24" y="4" width="16" height="4" rx="1" fill="#0d1115" stroke="#eef2f5" stroke-width="1.2"/></svg>`;
    case 'caxmaq':
      return `<svg class="ds-kf-wpn-svg pistol" viewBox="0 0 42 24" aria-hidden="true"><path d="M6,8 L34,8 L35,12 L24,12 L21,21 L15,21 L17,12 L6,12 Z" fill="#0d1115" stroke="#eef2f5" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
    case 'qarmaq':
      return `<svg class="ds-kf-wpn-svg knife" viewBox="0 0 48 24" aria-hidden="true"><path d="M6,17 L14,13 C22,9 32,5 43,6 C41,11 35,15 26,16 C20,16 17,17 15,17 L9,20 Z" fill="#0d1115" stroke="#eef2f5" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
    case 'qumbara':
      return `<svg class="ds-kf-wpn-svg nade" viewBox="0 0 32 24" aria-hidden="true"><rect x="13" y="3" width="6" height="4" fill="#0d1115" stroke="#eef2f5" stroke-width="1.2"/><ellipse cx="16" cy="14" rx="6.5" ry="7.5" fill="#0d1115" stroke="#eef2f5" stroke-width="1.4"/></svg>`;
  }
}

function renderReadyFlareSvg(): string {
  return (
    `<svg class="ds-rb-svg" viewBox="0 0 640 120" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">` +
      `<defs>` +
        `<linearGradient id="ds-rb-band" x1="0%" y1="0%" x2="100%" y2="0%">` +
          `<stop offset="0%" stop-color="#6e0e11" stop-opacity="0"/>` +
          `<stop offset="18%" stop-color="#9e1418" stop-opacity="0.88"/>` +
          `<stop offset="50%" stop-color="#c91b20" stop-opacity="0.92"/>` +
          `<stop offset="82%" stop-color="#9e1418" stop-opacity="0.88"/>` +
          `<stop offset="100%" stop-color="#6e0e11" stop-opacity="0"/>` +
        `</linearGradient>` +
        `<linearGradient id="ds-rb-gold" x1="0%" y1="0%" x2="100%" y2="0%">` +
          `<stop offset="0%" stop-color="#ffd862" stop-opacity="0"/>` +
          `<stop offset="30%" stop-color="#ffe78e" stop-opacity="0.95"/>` +
          `<stop offset="50%" stop-color="#fff8d6" stop-opacity="1"/>` +
          `<stop offset="70%" stop-color="#ffd862" stop-opacity="0.95"/>` +
          `<stop offset="100%" stop-color="#d4721c" stop-opacity="0"/>` +
        `</linearGradient>` +
      `</defs>` +
      `<polygon points="20,40 620,28 602,88 0,96" fill="url(#ds-rb-band)"/>` +
      `<rect x="44" y="25" width="552" height="3" fill="url(#ds-rb-gold)"/>` +
      `<rect x="26" y="92" width="588" height="3" fill="url(#ds-rb-gold)"/>` +
      `<polygon points="0,60 640,54 640,66 0,68" fill="url(#ds-rb-gold)" opacity="0.22"/>` +
    `</svg>`
  );
}

function renderWinnerWreathStampSvg(label: string): string {
  const leafAnglesLeft = [-115, -135, -155, -175, 165, 145, 125];
  const renderLeaf = (angleDeg: number, side: 1 | -1) => {
    const rad = (angleDeg * Math.PI) / 180;
    const cx = 110 + Math.cos(rad) * 58;
    const cy = 62 + Math.sin(rad) * 44;
    const rot = angleDeg + (side === 1 ? 90 : -90);
    return (
      `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="10" ry="4.4" ` +
      `transform="rotate(${rot.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})" fill="url(#ds-stamp-gold-leaf)" stroke="#3a2304" stroke-width="0.9"/>`
    );
  };
  const leaves = [
    ...leafAnglesLeft.map((a) => renderLeaf(a, -1)),
    ...leafAnglesLeft.map((a) => renderLeaf(180 - a, 1)),
  ].join('');
  return (
    `<svg class="ds-er-stamp-svg winner" viewBox="0 0 280 124" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
      `<defs>` +
        `<linearGradient id="ds-stamp-gold-leaf" x1="0%" y1="0%" x2="0%" y2="100%">` +
          `<stop offset="0%" stop-color="#fff4b8"/>` +
          `<stop offset="50%" stop-color="#e3ad2c"/>` +
          `<stop offset="100%" stop-color="#8c5809"/>` +
        `</linearGradient>` +
        `<linearGradient id="ds-stamp-gold-txt" x1="0%" y1="0%" x2="0%" y2="100%">` +
          `<stop offset="0%" stop-color="#fffbe0"/>` +
          `<stop offset="46%" stop-color="#ffd24a"/>` +
          `<stop offset="82%" stop-color="#c98012"/>` +
          `<stop offset="100%" stop-color="#8a4b06"/>` +
        `</linearGradient>` +
      `</defs>` +
      `<g transform="translate(30,0)" opacity="0.94">` +
        `<path d="M72,102 C36,92 36,34 72,22" fill="none" stroke="url(#ds-stamp-gold-leaf)" stroke-width="2.2" opacity="0.65"/>` +
        `<path d="M148,102 C184,92 184,34 148,22" fill="none" stroke="url(#ds-stamp-gold-leaf)" stroke-width="2.2" opacity="0.65"/>` +
        leaves +
        `<polygon points="110,6 113.5,14.5 122.5,15.5 115.6,21.4 117.6,30.2 110,25.5 102.4,30.2 104.4,21.4 97.5,15.5 106.5,14.5" fill="url(#ds-stamp-gold-txt)" stroke="#3d2303" stroke-width="1.2"/>` +
      `</g>` +
      `<text x="140" y="75" text-anchor="middle" font-size="38" font-weight="900" font-style="italic" letter-spacing="1.5" ` +
        `fill="url(#ds-stamp-gold-txt)" stroke="#2d1702" stroke-width="5.5" paint-order="stroke fill">${escapeHtml(label)}</text>` +
      `<text x="140" y="75" text-anchor="middle" font-size="38" font-weight="900" font-style="italic" letter-spacing="1.5" ` +
        `fill="none" stroke="#fff6cf" stroke-width="0.9" opacity="0.72">${escapeHtml(label)}</text>` +
    `</svg>`
  );
}

let svgGradUid = 0;

function renderLoserStampSvg(label: string): string {
  const gradId = `ds-stamp-silver-txt-${++svgGradUid}`;
  return (
    `<svg class="ds-er-stamp-svg loser" viewBox="0 0 280 96" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
      `<defs>` +
        `<linearGradient id="${gradId}" x1="0%" y1="0%" x2="0%" y2="100%">` +
          `<stop offset="0%" stop-color="#f0f4f7"/>` +
          `<stop offset="48%" stop-color="#a8b4be"/>` +
          `<stop offset="100%" stop-color="#58636d"/>` +
        `</linearGradient>` +
      `</defs>` +
      `<line x1="28" y1="22" x2="252" y2="22" stroke="#9aa6b0" stroke-width="1.4" opacity="0.45"/>` +
      `<line x1="28" y1="76" x2="252" y2="76" stroke="#9aa6b0" stroke-width="1.4" opacity="0.45"/>` +
      `<text x="140" y="61" text-anchor="middle" font-size="36" font-weight="900" font-style="italic" letter-spacing="2" ` +
        `fill="url(#${gradId})" stroke="#1b2228" stroke-width="5" paint-order="stroke fill">${escapeHtml(label)}</text>` +
    `</svg>`
  );
}

function renderDamageVignetteSvg(): string {
  return (
    `<svg class="ds-dv-svg" viewBox="0 0 1280 720" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
      `<defs>` +
        `<radialGradient id="ds-dv-radial" cx="50%" cy="50%" r="64%">` +
          `<stop offset="52%" stop-color="#8a0408" stop-opacity="0"/>` +
          `<stop offset="80%" stop-color="#b80c12" stop-opacity="0.46"/>` +
          `<stop offset="100%" stop-color="#6e0306" stop-opacity="0.92"/>` +
        `</radialGradient>` +
      `</defs>` +
      `<rect width="1280" height="720" fill="url(#ds-dv-radial)"/>` +
      // Top-left organic blood splatter
      `<path d="M0,0 L340,0 C285,36 228,18 190,62 C164,92 146,66 112,118 C82,162 46,184 0,255 Z" fill="#780408" opacity="0.86"/>` +
      `<path d="M0,0 L260,0 C222,28 175,38 140,78 C98,125 60,136 0,205 Z" fill="#be0c14" opacity="0.78"/>` +
      `<path d="M40,18 C95,14 148,46 184,82 C132,70 80,58 34,94 C18,62 24,38 40,18 Z" fill="#e61a22" opacity="0.52"/>` +
      // Top-right organic blood splatter
      `<path d="M1280,0 L940,0 C996,34 1060,24 1094,68 C1126,110 1152,82 1184,132 C1214,178 1244,200 1280,268 Z" fill="#780408" opacity="0.86"/>` +
      `<path d="M1280,0 L1020,0 C1062,32 1110,44 1146,84 C1184,126 1222,146 1280,218 Z" fill="#be0c14" opacity="0.78"/>` +
      // Bottom-left organic blood splatter
      `<path d="M0,720 L355,720 C295,686 244,698 198,648 C164,612 132,638 100,588 C68,538 36,506 0,432 Z" fill="#780408" opacity="0.88"/>` +
      `<path d="M0,720 L270,720 C228,690 182,672 142,630 C100,584 58,568 0,488 Z" fill="#be0c14" opacity="0.8"/>` +
      // Bottom-right organic blood splatter
      `<path d="M1280,720 L920,720 C988,684 1044,700 1088,646 C1124,602 1158,632 1192,580 C1222,534 1248,500 1280,425 Z" fill="#780408" opacity="0.88"/>` +
      `<path d="M1280,720 L1008,720 C1054,686 1102,674 1140,628 C1180,580 1224,558 1280,478 Z" fill="#be0c14" opacity="0.8"/>` +
      // Mid-edge splatter streaks
      `<path d="M0,295 C42,302 68,324 58,360 C48,396 30,410 0,420 Z" fill="#a80810" opacity="0.62"/>` +
      `<path d="M1280,285 C1238,295 1214,322 1226,362 C1236,396 1252,412 1280,424 Z" fill="#a80810" opacity="0.62"/>` +
      `<path d="M460,0 C515,28 575,18 618,46 C552,40 492,38 424,22 Z" fill="#be0c14" opacity="0.56"/>` +
      `<path d="M680,720 C735,692 795,700 842,674 C775,682 715,682 642,698 Z" fill="#be0c14" opacity="0.58"/>` +
      // Scattered crimson droplets around the screen perimeter
      `<circle cx="178" cy="148" r="7" fill="#be0c14" opacity="0.82"/>` +
      `<circle cx="216" cy="108" r="4.5" fill="#e61a22" opacity="0.78"/>` +
      `<circle cx="110" cy="242" r="6" fill="#9c050a" opacity="0.76"/>` +
      `<circle cx="1096" cy="152" r="7.5" fill="#be0c14" opacity="0.82"/>` +
      `<circle cx="1044" cy="102" r="4.2" fill="#e61a22" opacity="0.78"/>` +
      `<circle cx="1174" cy="248" r="5.5" fill="#9c050a" opacity="0.76"/>` +
      `<circle cx="192" cy="568" r="8" fill="#be0c14" opacity="0.84"/>` +
      `<circle cx="242" cy="608" r="4.8" fill="#e61a22" opacity="0.8"/>` +
      `<circle cx="108" cy="468" r="6" fill="#9c050a" opacity="0.78"/>` +
      `<circle cx="1082" cy="566" r="8.2" fill="#be0c14" opacity="0.84"/>` +
      `<circle cx="1032" cy="614" r="4.8" fill="#e61a22" opacity="0.8"/>` +
      `<circle cx="1168" cy="462" r="6.2" fill="#9c050a" opacity="0.78"/>` +
      `<circle cx="388" cy="68" r="4.5" fill="#d41218" opacity="0.72"/>` +
      `<circle cx="892" cy="64" r="4.2" fill="#d41218" opacity="0.72"/>` +
      `<circle cx="376" cy="656" r="5.0" fill="#d41218" opacity="0.74"/>` +
      `<circle cx="912" cy="662" r="4.8" fill="#d41218" opacity="0.74"/>` +
    `</svg>`
  );
}

function renderDamageArcSvg(): string {
  const gradId = `ds-da-grad-${++svgGradUid}`;
  return (
    `<svg viewBox="0 0 138 42" width="138" height="42" xmlns="http://www.w3.org/2000/svg">` +
      `<defs>` +
        `<linearGradient id="${gradId}" x1="0%" y1="0%" x2="100%" y2="0%">` +
          `<stop offset="0%" stop-color="#8f080e" stop-opacity="0"/>` +
          `<stop offset="22%" stop-color="#e31922" stop-opacity="0.92"/>` +
          `<stop offset="50%" stop-color="#ff5a4f" stop-opacity="1"/>` +
          `<stop offset="78%" stop-color="#e31922" stop-opacity="0.92"/>` +
          `<stop offset="100%" stop-color="#8f080e" stop-opacity="0"/>` +
        `</linearGradient>` +
      `</defs>` +
      `<path d="M4,36 Q69,-6 134,36 Q69,14 4,36 Z" fill="url(#${gradId})" stroke="#520408" stroke-width="0.8"/>` +
      `<path d="M26,24 Q69,2 112,24" fill="none" stroke="#ffd8cc" stroke-width="1.5" stroke-linecap="round" opacity="0.86"/>` +
    `</svg>`
  );
}

function renderMiniBannerStars(count: number): string {
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    parts.push(
      `<svg class="ds-ab-mini-star" style="--star-i:${i}" width="14" height="14" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg">` +
        `<polygon points="10,1.2 12.6,6.8 18.8,7.6 14.2,11.9 15.4,18.1 10,15.0 4.6,18.1 5.8,11.9 1.2,7.6 7.4,6.8" fill="url(#ds-ab-mini-grad)" stroke="#240b06" stroke-width="1.1" stroke-linejoin="round"/>` +
      `</svg>`,
    );
  }
  return (
    `<svg width="0" height="0" class="ds-ab-defs" aria-hidden="true">` +
      `<defs><linearGradient id="ds-ab-mini-grad" x1="0" y1="0" x2="0" y2="1">` +
        `<stop offset="0%" stop-color="#fff6be"/>` +
        `<stop offset="52%" stop-color="#ffd24d"/>` +
        `<stop offset="100%" stop-color="#d95e1a"/>` +
      `</linearGradient></defs>` +
    `</svg>` +
    parts.join('')
  );
}

/**
 * Owns all DOM HUD, customizable crosshair, Leylek scope overlay, hit markers,
 * 2D canvas mini-map, kill feed, 5-point 3D star reward row, announcer callout,
 * full-screen rank-up celebration, 20-rank progression modal, weapon skin
 * picker, tabbed settings panel (Game, Audio 5ch, Graphics, Crosshair, Keys),
 * final-kill slow-mo overlay, Tab scoreboard, death/respawn, setup/pause/end
 * screens, and F3 debug telemetry.
 */
export class HudController {
  private readonly root: HTMLElement;
  private readonly crosshair: HTMLElement;
  private readonly crossBars: HTMLElement[] = [];
  private readonly crossCorners: HTMLElement[] = [];
  private readonly crossDot: HTMLElement;
  private readonly hitMarker: HTMLElement;
  private readonly scopeOverlay: HTMLElement;
  private readonly reflexOverlay: HTMLElement;
  private readonly reflexMuzzleGlow: HTMLElement;
  private readonly targetHpEl: HTMLElement;
  private readonly scopeZoomLabel: HTMLElement;
  private readonly breathFill: HTMLElement;
  private readonly breathContainer: HTMLElement;
  private readonly hitToast: HTMLElement;
  private readonly announcerBanner: HTMLElement;
  private readonly readyBanner: HTMLElement;
  private readonly killEmblemPop: HTMLElement;
  private readonly finalKillOverlay: HTMLElement;
  private readonly starContainer: HTMLElement;
  private readonly starBarEl: HTMLElement;
  private readonly starRowEl: HTMLElement;
  private readonly grandStarBadge: HTMLElement;
  private readonly streakBadge: HTMLElement;
  private readonly shatterLayer: HTMLElement;
  private readonly rankUpOverlay: HTMLElement;
  private readonly rankUpBadgeEl: HTMLElement;
  private readonly rankUpNameEl: HTMLElement;
  private readonly rankUpSkinEl: HTMLElement;
  private readonly ranksModal: HTMLElement;
  private readonly ranksGrid: HTMLElement;
  private readonly hubRanksGrid: HTMLElement;
  private readonly poliqonBar: HTMLElement;
  private readonly poliqonHintEl: HTMLElement;
  private readonly camModeBtn: HTMLButtonElement;
  private readonly yellowEventsBar: HTMLElement;
  private readonly roomPlanCanvas: HTMLCanvasElement;
  private readonly armoryStage: HTMLElement;
  private readonly armoryStatsEl: HTMLElement;
  private readonly armoryHeadgearEl: HTMLElement;
  private readonly armoryCharEl: HTMLElement;
  private readonly armoryOpTagEl: HTMLElement;
  private readonly menuRankCard: HTMLElement;
  private readonly lobbyCareerEl: HTMLElement;
  private readonly lobbyLoadoutEl: HTMLElement;
  private readonly roomRosterEl: HTMLElement;
  private readonly skinPickerEl: HTMLElement;
  private readonly keybindListEl: HTMLElement;
  private readonly keybindNoticeEl: HTMLElement;
  private readonly lowHpVignette: HTMLElement;
  private readonly damageVignette: HTMLElement;
  private readonly healVignette: HTMLElement;
  private readonly damageArcLayer: HTMLElement;
  private readonly topScoreBar: HTMLElement;
  private readonly alphaScoreEl: HTMLElement;
  private readonly bravoScoreEl: HTMLElement;
  private readonly timerEl: HTMLElement;
  private readonly killFeedEl: HTMLElement;
  private readonly miniMapCanvas: HTMLCanvasElement;
  private readonly miniMapCtx: CanvasRenderingContext2D;
  private readonly hpValueEl: HTMLElement;
  private readonly hpFillEl: HTMLElement;
  private readonly protBadge: HTMLElement;
  private readonly laneBadge: HTMLElement;
  private readonly stanceBadge: HTMLElement;
  private readonly weaponName: HTMLElement;
  private readonly weaponType: HTMLElement;
  private readonly ammoMag: HTMLElement;
  private readonly ammoRes: HTMLElement;
  private readonly grenadeBadge: HTMLElement;
  private readonly medkitBadge: HTMLElement;
  private readonly medkitBar: HTMLElement;
  private readonly medkitBarFill: HTMLElement;
  private readonly zoomBadge: HTMLElement;
  private readonly reloadBar: HTMLElement;
  private readonly reloadFill: HTMLElement;
  private readonly dualToggleBtn: HTMLButtonElement;
  private readonly armoryDualRow: HTMLElement;
  private readonly armoryDualSingleBtn: HTMLButtonElement;
  private readonly armoryDualDualBtn: HTMLButtonElement;
  private readonly armoryGrenadeRow: HTMLElement;
  private readonly armoryGrenadeBtns: HTMLElement;
  private readonly weaponSlotsBar: HTMLElement;
  private readonly slotCards: Record<WeaponId, HTMLElement>;
  private readonly deathOverlay: HTMLElement;
  private readonly deathKillerEl: HTMLElement;
  private readonly deathTimerEl: HTMLElement;
  private readonly scoreboardOverlay: HTMLElement;
  private readonly scoreboardBody: HTMLElement;
  private readonly endOverlay: HTMLElement;
  private readonly endTitleEl: HTMLElement;
  private readonly endReasonEl: HTMLElement;
  private readonly endScoreEl: HTMLElement;
  private readonly endRewardsEl: HTMLElement;
  private readonly endBoardBody: HTMLElement;
  private readonly pauseOverlay: HTMLElement;
  private readonly pauseTitle: HTMLElement;
  private readonly pauseHint: HTMLElement;
  private readonly setupSection: HTMLElement;
  private readonly resumeBtn: HTMLButtonElement;
  private readonly loadingBadge: HTMLElement;
  private readonly debugPanel: HTMLElement;
  private readonly debugContent: HTMLElement;

  private hitMarkerTimer = 0;
  private hitToastTimer = 0;
  private announcerTimer = 0;
  private readyBannerTimer = 0;
  private damageFlash = 0;
  private healFlash = 0;
  private damagePulseClock = 0;
  private reflexGlowTimer = 0;
  private killEmblemTimer = 0;
  private rankUpTimer = 0;
  private debugVisible = false;
  private settings: UserSettings;
  private setup: MatchSetupOptions;
  private profile: PlayerProfile;
  private resetCareerArmed = false;
  private resetCareerTimer: number | null = null;
  private lastFeedSignature = '';
  private renderedStarIds = '';
  private countUpRaf = 0;
  private activeSettingsTab = 'game';
  private activeHubTab: 'room' | 'armory' | 'titles' | 'ranks' | 'settings' = 'room';
  private armoryWeaponId: WeaponId = 'qargi';
  private grenadeVariant: GrenadeVariantId = 'f1';
  private cameraMode: PlayerCameraMode = 'first';
  private showcaseMode: 'character' | 'weapon' = 'character';
  private burulganDual = false;
  private poliqonVisible = false;
  private hasVisibleStars = false;

  constructor(
    container: HTMLElement,
    private readonly map: MapDefinition,
    initialSettings: UserSettings,
    initialSetup: MatchSetupOptions,
    initialProfile: PlayerProfile,
    private readonly callbacks: HudCallbacks,
  ) {
    this.settings = {
      ...initialSettings,
      crosshair: { ...initialSettings.crosshair },
      keybinds: { ...initialSettings.keybinds },
    };
    this.setup = { ...initialSetup };
    this.profile = { ...initialProfile };

    this.root = document.createElement('div');
    this.root.className = 'ds-hud-root setup-hidden';
    this.root.innerHTML = this.buildMarkup(this.settings, initialSetup);
    container.appendChild(this.root);

    this.crosshair = this.mustGet('.ds-crosshair');
    this.crossBars.push(
      this.mustGet('.ds-ch-top'),
      this.mustGet('.ds-ch-bottom'),
      this.mustGet('.ds-ch-left'),
      this.mustGet('.ds-ch-right'),
    );
    this.crossCorners.push(
      this.mustGet('.ds-ch-corner.tl'),
      this.mustGet('.ds-ch-corner.tr'),
      this.mustGet('.ds-ch-corner.bl'),
      this.mustGet('.ds-ch-corner.br'),
    );
    this.crossDot = this.mustGet('.ds-ch-dot');
    this.hitMarker = this.mustGet('.ds-hit-marker');
    this.scopeOverlay = this.mustGet('.ds-scope-overlay');
    this.reflexOverlay = this.mustGet('.ds-reflex-overlay');
    this.reflexMuzzleGlow = this.mustGet('.ds-reflex-muzzle-glow');
    this.targetHpEl = this.mustGet('.ds-target-hp');
    this.scopeZoomLabel = this.mustGet('.ds-scope-zoom');
    this.breathContainer = this.mustGet('.ds-breath-wrap');
    this.breathFill = this.mustGet('.ds-breath-fill');
    this.hitToast = this.mustGet('.ds-hit-toast');
    this.announcerBanner = this.mustGet('.ds-announcer-banner');
    this.readyBanner = this.mustGet('.ds-ready-banner');
    this.killEmblemPop = this.mustGet('.ds-kill-emblem-pop');
    this.finalKillOverlay = this.mustGet('.ds-finalkill-overlay');
    this.starContainer = this.mustGet('.ds-star-hud');
    this.starBarEl = this.mustGet('.ds-star-bar');
    this.starRowEl = this.mustGet('.ds-star-row');
    this.grandStarBadge = this.mustGet('.ds-grand-star');
    this.streakBadge = this.mustGet('.ds-streak-pill');
    this.shatterLayer = this.mustGet('.ds-shatter-layer');
    this.rankUpOverlay = this.mustGet('.ds-rankup-overlay');
    this.rankUpBadgeEl = this.mustGet('.ds-rankup-badge');
    this.rankUpNameEl = this.mustGet('.ds-rankup-name');
    this.rankUpSkinEl = this.mustGet('.ds-rankup-skin');
    this.ranksModal = this.mustGet('.ds-ranks-modal');
    this.ranksGrid = this.mustGet('.ds-ranks-grid');
    this.hubRanksGrid = this.mustGet('.ds-hub-ranks-grid');
    this.poliqonBar = this.mustGet('.ds-poliqon-bar');
    this.poliqonHintEl = this.mustGet('.ds-poliqon-hint');
    this.camModeBtn = this.mustGet('.ds-cam-mode-btn') as HTMLButtonElement;
    this.yellowEventsBar = this.mustGet('.ds-yellow-events');
    this.roomPlanCanvas = this.mustGet('.ds-room-plan') as HTMLCanvasElement;
    this.armoryStage = this.mustGet('.ds-armory-stage');
    this.armoryStatsEl = this.mustGet('.ds-armory-stats');
    this.armoryHeadgearEl = this.mustGet('.ds-armory-headgear-list');
    this.armoryCharEl = this.mustGet('.ds-armory-char-list');
    this.armoryOpTagEl = this.mustGet('.ds-armory-op-tag');
    this.menuRankCard = this.mustGet('.ds-menu-rank-card');
    this.lobbyCareerEl = this.mustGet('.ds-lobby-career');
    this.lobbyLoadoutEl = this.mustGet('.ds-lobby-loadout');
    this.roomRosterEl = this.mustGet('.ds-room-roster');
    this.skinPickerEl = this.mustGet('.ds-skin-picker');
    this.keybindListEl = this.mustGet('.ds-kb-list');
    this.keybindNoticeEl = this.mustGet('.ds-kb-notice');
    this.lowHpVignette = this.mustGet('.ds-lowhp-vignette');
    this.damageVignette = this.mustGet('.ds-damage-vignette');
    this.healVignette = this.mustGet('.ds-heal-vignette');
    this.damageArcLayer = this.mustGet('.ds-dmg-arcs');
    this.topScoreBar = this.mustGet('.ds-top-bar');
    this.alphaScoreEl = this.mustGet('.ds-score-alpha');
    this.bravoScoreEl = this.mustGet('.ds-score-bravo');
    this.timerEl = this.mustGet('.ds-match-timer');
    this.killFeedEl = this.mustGet('.ds-killfeed');
    this.miniMapCanvas = this.mustGet('.ds-minimap') as HTMLCanvasElement;
    const ctx = this.miniMapCanvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for mini-map');
    this.miniMapCtx = ctx;

    this.hpValueEl = this.mustGet('.ds-hp-val');
    this.hpFillEl = this.mustGet('.ds-hp-fill');
    this.protBadge = this.mustGet('.ds-prot-badge');
    this.laneBadge = this.mustGet('.ds-lane-badge');
    this.stanceBadge = this.mustGet('.ds-stance-badge');
    this.weaponName = this.mustGet('.ds-weapon-name');
    this.weaponType = this.mustGet('.ds-weapon-type');
    this.ammoMag = this.mustGet('.ds-ammo-mag');
    this.ammoRes = this.mustGet('.ds-ammo-res');
    this.grenadeBadge = this.mustGet('.ds-grenade-badge');
    this.medkitBadge = this.mustGet('.ds-medkit-badge');
    this.medkitBar = this.mustGet('.ds-medkit-bar');
    this.medkitBarFill = this.mustGet('.ds-medkit-bar-fill');
    this.zoomBadge = this.mustGet('.ds-zoom-badge');
    this.reloadBar = this.mustGet('.ds-reload-bar');
    this.reloadFill = this.mustGet('.ds-reload-fill');
    this.dualToggleBtn = this.mustGet('.ds-dual-toggle-btn') as HTMLButtonElement;
    this.armoryDualRow = this.mustGet('.ds-armory-dual-row');
    this.armoryDualSingleBtn = this.mustGet('[data-armory-dual="single"]') as HTMLButtonElement;
    this.armoryDualDualBtn = this.mustGet('[data-armory-dual="dual"]') as HTMLButtonElement;
    this.armoryGrenadeRow = this.mustGet('.ds-armory-grenade-row');
    this.armoryGrenadeBtns = this.mustGet('.ds-armory-grenade-btns');
    this.weaponSlotsBar = this.mustGet('.ds-weapon-slots');
    this.slotCards = {
      qargi: this.mustGet('[data-slot="qargi"]'),
      leylek: this.mustGet('[data-slot="leylek"]'),
      awm: this.mustGet('[data-slot="awm"]'),
      burulgan: this.mustGet('[data-slot="burulgan"]'),
      caxmaq: this.mustGet('[data-slot="caxmaq"]'),
      qarmaq: this.mustGet('[data-slot="qarmaq"]'),
      qumbara: this.mustGet('[data-slot="qumbara"]'),
    };
    this.deathOverlay = this.mustGet('.ds-death-overlay');
    this.deathKillerEl = this.mustGet('.ds-death-killer');
    this.deathTimerEl = this.mustGet('.ds-death-timer');
    this.scoreboardOverlay = this.mustGet('.ds-scoreboard-overlay');
    this.scoreboardBody = this.mustGet('.ds-scoreboard-body');
    this.endOverlay = this.mustGet('.ds-end-overlay');
    this.endTitleEl = this.mustGet('.ds-end-title');
    this.endReasonEl = this.mustGet('.ds-end-reason');
    this.endScoreEl = this.mustGet('.ds-end-score');
    this.endRewardsEl = this.mustGet('.ds-end-rewards');
    this.endBoardBody = this.mustGet('.ds-end-board');
    this.pauseOverlay = this.mustGet('.ds-pause-overlay');
    this.pauseTitle = this.mustGet('.ds-pause-title');
    this.pauseHint = this.mustGet('.ds-pause-hint');
    this.setupSection = this.mustGet('.ds-setup-section');
    this.resumeBtn = this.mustGet('.ds-btn-start') as HTMLButtonElement;
    this.loadingBadge = this.mustGet('.ds-loading');
    this.debugPanel = this.mustGet('.ds-debug-panel');
    this.debugContent = this.mustGet('.ds-debug-body');

    this.bindControls();
    this.applyCrosshairStyle();
    this.renderKeybindRows();
    this.drawRoomMapPlan();
    this.syncDualUi();
    this.syncGrenadeUi();
    this.syncShowcaseModeUi();
    this.updateArmoryStats(this.armoryWeaponId);
    this.refreshProfileUi(this.profile);
  }

  private syncShowcaseModeUi(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-showcase-mode]').forEach((btn) => {
      const active = btn.dataset.showcaseMode === this.showcaseMode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  public setBurulganDual(dual: boolean): void {
    this.burulganDual = dual;
    this.syncDualUi();
    if (this.armoryWeaponId === 'burulgan') {
      this.updateArmoryStats('burulgan');
    }
  }

  public setGrenadeVariant(id: GrenadeVariantId): void {
    this.grenadeVariant = id;
    this.profile.selectedGrenadeId = id;
    this.syncGrenadeUi();
  }

  private syncGrenadeUi(): void {
    this.armoryGrenadeRow.classList.toggle('hidden', this.armoryWeaponId !== 'qumbara');
    this.armoryGrenadeBtns.innerHTML = GRENADE_LIST.map((spec) => {
      const active = spec.id === this.grenadeVariant;
      return `
        <button type="button" class="ds-btn-mini ds-grenade-chip ${active ? 'active' : ''}" data-grenade-variant="${spec.id}" aria-pressed="${active ? 'true' : 'false'}" title="${spec.fullNameAz}">
          <i class="ds-grenade-swatch" style="background:${spec.swatchCss}"></i>
          <span>${spec.nameAz}</span>
          <small>${spec.typeAz}</small>
        </button>
      `;
    }).join('');
    this.armoryGrenadeBtns
      .querySelectorAll<HTMLButtonElement>('[data-grenade-variant]')
      .forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const vid = btn.dataset.grenadeVariant;
          if (!isGrenadeVariantId(vid)) return;
          this.grenadeVariant = vid;
          this.profile.selectedGrenadeId = vid;
          this.syncGrenadeUi();
          this.callbacks.onGrenadeVariantSelect?.(vid);
        });
      });
  }

  private syncDualUi(): void {
    this.dualToggleBtn.classList.toggle('dual-active', this.burulganDual);
    this.dualToggleBtn.textContent = this.burulganDual
      ? AZ.hud.dualToggleDual
      : AZ.hud.dualToggleSingle;
    this.dualToggleBtn.title = this.dualToggleBtn.textContent;
    this.dualToggleBtn.setAttribute('aria-pressed', String(this.burulganDual));

    this.armoryDualRow.classList.toggle('hidden', this.armoryWeaponId !== 'burulgan');
    this.armoryDualSingleBtn.classList.toggle('active', !this.burulganDual);
    this.armoryDualDualBtn.classList.toggle('active', this.burulganDual);
    this.armoryGrenadeRow.classList.toggle('hidden', this.armoryWeaponId !== 'qumbara');
  }

  public setCameraMode(mode: PlayerCameraMode): void {
    this.cameraMode = mode;
    this.camModeBtn.textContent = AZ.cameraModes[mode];
    this.camModeBtn.classList.toggle('active', mode !== 'first');
  }

  public setSelectedCharacter(id: CharacterId): void {
    this.profile.selectedCharacterId = id;
    this.renderCharacterSelector(this.armoryCharEl, id);
    this.armoryOpTagEl.textContent = CHARACTERS[id].titleAz;
    this.renderLoadoutAndRoom(getRankProgress(this.profile.totalXp).rankNumber);
  }

  public setPoliqonMode(active: boolean, pointerLocked: boolean): void {
    this.poliqonVisible = active;
    this.poliqonBar.classList.toggle('hidden', !active);
    this.yellowEventsBar.classList.toggle('hidden', !active);
    this.weaponSlotsBar.classList.toggle('poliqon-mode', active);
    this.dualToggleBtn.style.pointerEvents = active ? 'auto' : '';
    for (const slotEl of Object.values(this.slotCards)) {
      slotEl.style.pointerEvents = active ? 'auto' : '';
      slotEl.style.cursor = active ? 'pointer' : '';
    }
    this.poliqonHintEl.textContent = pointerLocked
      ? AZ.poliqon.aimHint
      : AZ.poliqon.aimHint;
    if (active) {
      this.root.classList.remove('setup-hidden');
      this.pauseOverlay.classList.add('hidden');
      this.pauseOverlay.classList.remove('armory-mode');
      this.endOverlay.classList.add('hidden');
      this.deathOverlay.classList.add('hidden');
      this.topScoreBar.classList.add('hidden');
      this.miniMapCanvas.classList.add('hidden');
      this.starContainer.classList.toggle('hidden', !this.hasVisibleStars);
    }
  }

  public setLoading(loading: boolean): void {
    this.loadingBadge.classList.toggle('hidden', !loading);
    this.resumeBtn.disabled = loading;
  }

  public setLoadError(message: string): void {
    this.loadingBadge.textContent = message;
    this.loadingBadge.classList.remove('hidden');
    this.resumeBtn.disabled = true;
  }

  public setFinalKillSlowmo(active: boolean): void {
    this.finalKillOverlay.classList.toggle('hidden', !active);
  }

  public setOverlayState(phase: MatchPhase, paused: boolean): void {
    this.root.classList.toggle('setup-hidden', phase === 'setup' && !this.poliqonVisible);
    if (phase === 'ended') {
      this.pauseOverlay.classList.add('hidden');
      this.endOverlay.classList.remove('hidden');
      return;
    }

    this.endOverlay.classList.add('hidden');
    this.pauseOverlay.classList.toggle('hidden', !paused);
    if (paused) {
      this.readyBanner.classList.add('hidden');
    }

    const isSetup = phase === 'setup';
    this.pauseOverlay.classList.toggle('setup-mode', isSetup);
    this.pauseOverlay.classList.toggle('armory-mode', isSetup && this.activeHubTab === 'armory');
    this.pauseTitle.textContent = isSetup ? AZ.gameTitle : AZ.pauseTitle;
    this.pauseHint.classList.toggle('hidden', isSetup);
    this.root.querySelector('.ds-hub-tabs')?.classList.toggle('hidden', !isSetup);
    this.root.querySelector('.ds-btn-poliqon')?.classList.toggle('hidden', !isSetup);
    this.root.querySelector('.ds-btn-pause-exit')?.classList.toggle('hidden', isSetup || !paused);

    if (isSetup) {
      this.applyHubTabVisibility();
    } else {
      this.setupSection.classList.add('hidden');
      this.root.querySelector('[data-hpane="armory"]')?.classList.add('hidden');
      this.root.querySelector('[data-hpane="titles"]')?.classList.add('hidden');
      this.root.querySelector('[data-hpane="ranks"]')?.classList.add('hidden');
      this.root.querySelector('[data-hpane="settings"]')?.classList.remove('hidden');
    }

    this.resumeBtn.textContent = isSetup ? AZ.startButton : AZ.resumeButton;
    if (isSetup) {
      this.killEmblemPop.classList.add('hidden');
      this.killEmblemTimer = 0;
      this.readyBanner.classList.add('hidden');
      this.readyBannerTimer = 0;
      this.damageFlash = 0;
      this.damageVignette.style.opacity = '0';
    }
    if (paused) this.refreshProfileUi(this.profile);
  }

  private applyHubTabVisibility(): void {
    const panes = this.root.querySelectorAll<HTMLElement>('[data-hpane]');
    const btns = this.root.querySelectorAll<HTMLButtonElement>('[data-htab]');
    btns.forEach((b) => b.classList.toggle('active', b.dataset.htab === this.activeHubTab));
    panes.forEach((p) => p.classList.toggle('hidden', p.dataset.hpane !== this.activeHubTab));
    const isArmory = this.activeHubTab === 'armory';
    this.pauseOverlay.classList.toggle('armory-mode', isArmory);
    this.root.querySelector('.ds-room-actions')?.classList.toggle('hidden', this.activeHubTab !== 'room' && this.activeHubTab !== 'settings');
    this.callbacks.onShowcaseChange(isArmory, this.armoryWeaponId);
  }

  public refreshProfileUi(profile: PlayerProfile): void {
    this.profile = { ...profile };
    const progress = getRankProgress(profile.totalXp);
    const nextLabel = progress.isMaxRank
      ? AZ.ranks.maxRank
      : `${AZ.ranks.nextRankXp}: ${progress.xpIntoRank.toLocaleString()} / ${progress.xpNeededForNext.toLocaleString()} XP`;

    this.menuRankCard.innerHTML = `
      <div class="ds-mr-badge">${renderRankBadgeSvg(progress.rankNumber, 46)}</div>
      <div class="ds-mr-info">
        <div class="ds-mr-top">
          <strong>${progress.rankNumber}. ${progress.title}</strong>
          <span>${progress.totalXp.toLocaleString()} XP</span>
        </div>
        <div class="ds-mr-bar"><div style="width:${(progress.progressRatio * 100).toFixed(1)}%"></div></div>
        <div class="ds-mr-sub">${nextLabel}</div>
      </div>
      <button type="button" class="ds-btn-mini ds-open-ranks">${AZ.ranks.viewAll}</button>
    `;

    this.menuRankCard.querySelector('.ds-open-ranks')?.addEventListener('click', () => {
      this.ranksGrid.innerHTML = renderAllRanksTableHtml(progress.rankNumber);
      this.ranksModal.classList.remove('hidden');
    });

    this.hubRanksGrid.innerHTML = renderAllRanksTableHtml(progress.rankNumber);
    this.renderTitlesAndMissions(progress.rankNumber);
    this.syncPrimaryWeaponSelectLocks(progress.rankNumber);

    this.skinPickerEl.innerHTML = WEAPON_SKINS.map((skin) => {
      const unlocked = skin.unlockRank <= progress.rankNumber;
      const selected = skin.id === profile.selectedSkinId;
      return `
        <button type="button"
          class="ds-skin-chip ${unlocked ? '' : 'locked'} ${selected ? 'selected' : ''}"
          data-skin-id="${skin.id}"
          ${unlocked ? '' : 'disabled'}
          title="${unlocked ? skin.nameAz : `${AZ.ranks.lockedAt} ${skin.unlockRank}`}">
          <span class="ds-skin-swatch" style="background:${skin.swatchCss}"></span>
          <span class="ds-skin-label">${skin.nameAz}</span>
          ${unlocked ? '' : `<small>R${skin.unlockRank}</small>`}
        </button>
      `;
    }).join('');

    this.skinPickerEl.querySelectorAll<HTMLButtonElement>('[data-skin-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.skinId;
        if (!id || btn.disabled) return;
        this.profile.selectedSkinId = id;
        this.callbacks.onSkinSelect(id);
        this.refreshProfileUi(this.profile);
      });
    });

    // Career stats grid
    const hsRate =
      profile.totalKills > 0
        ? Math.round((profile.totalHeadshots / profile.totalKills) * 100)
        : 0;
    const boostActive = Boolean(profile.generalBoostActive);
    const snapXp = profile.savedCareerSnapshot?.totalXp ?? 0;
    const boostBtnLabel = boostActive
      ? AZ.lobby.restoreCareerFmt(snapXp)
      : AZ.lobby.generalBoostOn;
    const showBoostBtn = !boostActive || Boolean(profile.savedCareerSnapshot);
    this.lobbyCareerEl.innerHTML = `
      <div class="ds-career-head" style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px;flex-wrap:wrap;">
        <h2 style="margin:0;">${AZ.lobby.careerStats}</h2>
        <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
          ${showBoostBtn ? `<button type="button" class="ds-mini-btn ds-general-toggle-btn" style="background:${boostActive ? 'rgba(242,182,50,0.22)' : 'rgba(22,78,99,0.86)'};border:1px solid ${boostActive ? '#f2b632' : 'rgba(125,211,252,0.5)'};border-radius:5px;color:${boostActive ? '#ffe28a' : '#e0f2fe'};cursor:pointer;font-size:10px;font-weight:700;padding:4px 8px;">${boostBtnLabel}</button>` : ''}
          <button type="button" class="ds-mini-btn ds-career-reset-btn" style="background:${this.resetCareerArmed ? 'rgba(217,48,37,0.22)' : 'rgba(18,28,36,0.92)'};border:1px solid ${this.resetCareerArmed ? '#ff5e47' : 'rgba(255,255,255,0.24)'};border-radius:5px;color:${this.resetCareerArmed ? '#ff9485' : '#e6edf2'};cursor:pointer;font-size:10px;font-weight:600;padding:4px 8px;">
            ${this.resetCareerArmed ? AZ.lobby.resetCareerConfirm : AZ.lobby.resetCareer}
          </button>
        </div>
      </div>
      <div class="ds-career-grid">
        <div><span>${AZ.lobby.kills}</span><strong>${profile.totalKills}</strong></div>
        <div><span>${AZ.lobby.hsRate}</span><strong>${hsRate}%</strong></div>
        <div><span>${AZ.lobby.stars}</span><strong>${profile.totalStars}</strong></div>
        <div><span>${AZ.lobby.wins}/${AZ.lobby.matches}</span><strong>${profile.matchesWon}/${profile.matchesPlayed}</strong></div>
      </div>
    `;
    const boostBtn = this.lobbyCareerEl.querySelector<HTMLButtonElement>('.ds-general-toggle-btn');
    boostBtn?.addEventListener('click', () => {
      this.callbacks.onToggleGeneralBoost?.();
    });
    const resetBtn = this.lobbyCareerEl.querySelector<HTMLButtonElement>('.ds-career-reset-btn');
    resetBtn?.addEventListener('click', () => {
      if (!this.resetCareerArmed) {
        this.resetCareerArmed = true;
        if (this.resetCareerTimer !== null) window.clearTimeout(this.resetCareerTimer);
        this.resetCareerTimer = window.setTimeout(() => {
          this.resetCareerArmed = false;
          this.resetCareerTimer = null;
          this.refreshProfileUi(this.profile);
        }, 4000);
        this.refreshProfileUi(this.profile);
        return;
      }
      this.resetCareerArmed = false;
      if (this.resetCareerTimer !== null) {
        window.clearTimeout(this.resetCareerTimer);
        this.resetCareerTimer = null;
      }
      this.callbacks.onResetCareer?.();
    });

    const selectedChar: CharacterId = isCharacterId(profile.selectedCharacterId)
      ? profile.selectedCharacterId
      : 'ayla';
    this.grenadeVariant = isGrenadeVariantId(profile.selectedGrenadeId)
      ? profile.selectedGrenadeId
      : 'f1';
    this.syncGrenadeUi();
    this.renderCharacterSelector(this.armoryCharEl, selectedChar);
    this.armoryOpTagEl.textContent = CHARACTERS[selectedChar].titleAz;
    this.renderHeadgearSelector(this.armoryHeadgearEl, progress.rankNumber, false);
    this.renderLoadoutAndRoom(progress.rankNumber);
  }

  private renderCharacterSelector(container: HTMLElement, selectedId: CharacterId): void {
    container.innerHTML = CHARACTER_LIST.map((spec) => {
      const isActive = spec.id === selectedId;
      return `
        <button type="button"
          class="ds-char-btn ${isActive ? 'active' : ''}"
          data-character-select="${spec.id}"
          aria-pressed="${isActive ? 'true' : 'false'}"
          title="${spec.titleAz}">
          <strong>${spec.nameAz}</strong>
          <small>${spec.roleAz}</small>
        </button>
      `;
    }).join('');

    container.querySelectorAll<HTMLButtonElement>('[data-character-select]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.characterSelect;
        if (!isCharacterId(id)) return;
        this.profile.selectedCharacterId = id;
        this.callbacks.onCharacterSelect?.(id);
        this.refreshProfileUi(this.profile);
      });
    });
  }

  private syncPrimaryWeaponSelectLocks(rankNumber: number): void {
    const sel = this.root.querySelector<HTMLSelectElement>('#ds-setup-primary');
    if (!sel) return;
    const unlockedTitles = this.profile.unlockedTitles ?? [];
    const primaries: PrimaryWeaponId[] = ['qargi', 'burulgan', 'awm', 'leylek'];
    sel.innerHTML = primaries
      .map((wid) => {
        const info = getWeaponUnlockInfo(wid, rankNumber, unlockedTitles);
        const lockNote = info.unlocked ? '' : ` [${info.requirementAz}]`;
        return `<option value="${wid}" ${this.setup.primaryWeapon === wid ? 'selected' : ''} ${info.unlocked ? '' : 'disabled'}>${AZ.weapons[wid].name} — ${AZ.weapons[wid].type}${lockNote}</option>`;
      })
      .join('');
    if (!getWeaponUnlockInfo(this.setup.primaryWeapon, rankNumber, unlockedTitles).unlocked) {
      sel.value = 'qargi';
    }
  }

  private renderTitlesAndMissions(rankNumber: number): void {
    const panel = this.root.querySelector<HTMLElement>('[data-hpane="titles"]');
    if (!panel) return;

    const p = this.profile;
    const unlocked = p.unlockedTitles ?? [];
    const equipped = p.equippedTitles ?? [];
    const mods = computeCombatModifiers(p, rankNumber);
    const maxSlots = getUnlockedTitleSlots(rankNumber);
    const activeCardId = p.activeMissionCardId ?? 'card_assault';
    const activeCard = MISSION_CARDS.find((c) => c.id === activeCardId) ?? MISSION_CARDS[0];
    const counts = p.missionTaskCounts ?? {};

    const branches: TitleBranch[] = ['assault', 'recon', 'sniper', 'support'];
    const branchColsHtml = branches
      .map((br) => {
        const items = TITLES.filter((t) => t.branch === br);
        const cardsHtml = items
          .map((t) => {
            const isUnlocked = unlocked.includes(t.id);
            const isEquipped = equipped.includes(t.id);
            const check = canUnlockTitle(t.id, rankNumber, p);
            const costParts: string[] = [];
            if (t.costRibbons > 0) costParts.push(`${t.costRibbons} Ribbon${t.costRibbons > 1 ? 's' : ''}`);
            if (t.costMedals > 0) costParts.push(`${t.costMedals} Medal${t.costMedals > 1 ? 's' : ''}`);
            if (t.costMasterMedals > 0) costParts.push(`${t.costMasterMedals} Master`);
            const btnHtml = isUnlocked
              ? `<button type="button" class="ds-title-btn ${isEquipped ? 'active' : ''}" data-title-equip="${t.id}">${isEquipped ? 'Unequip' : 'Equip'}</button>`
              : `<button type="button" class="ds-title-btn unlock" data-title-unlock="${t.id}" ${check.ok ? '' : 'disabled'} title="${escapeHtml(check.reasonAz)}">${check.ok ? 'Unlock' : `R${t.unlockRank}`}</button>`;
            return `
              <div class="ds-title-node ${isUnlocked ? 'unlocked' : ''} ${isEquipped ? 'equipped' : ''}">
                <div class="ds-title-node-top">
                  <strong>${t.nameAz}</strong>
                  <small>R${t.unlockRank}</small>
                </div>
                <div class="ds-title-buff">+ ${t.buffTextAz}</div>
                <div class="ds-title-debuff">- ${t.debuffTextAz}</div>
                <div class="ds-title-foot">
                  <span>${isUnlocked ? (isEquipped ? 'ACTIVE' : 'UNLOCKED') : costParts.join(' · ')}</span>
                  ${btnHtml}
                </div>
              </div>
            `;
          })
          .join('');
        return `<div class="ds-title-col"><h3>${TITLE_BRANCH_NAMES[br]}</h3>${cardsHtml}</div>`;
      })
      .join('');

    const cardsTabsHtml = MISSION_CARDS.map((c) => {
      const act = c.id === activeCard.id;
      return `<button type="button" class="ds-mcard-tab ${act ? 'active' : ''}" data-mcard-id="${c.id}">${c.nameAz}</button>`;
    }).join('');

    const tasksHtml = activeCard.tasks
      .map((t) => {
        const cur = Math.min(t.target, counts[t.id] ?? 0);
        const pct = Math.round((cur / t.target) * 100);
        const done = cur >= t.target;
        return `
          <div class="ds-mtask ${done ? 'done' : ''}">
            <div class="ds-mtask-top">
              <span>${t.labelAz}</span>
              <strong>${cur} / ${t.target} ${done ? '✓' : ''}</strong>
            </div>
            <div class="ds-mtask-bar"><i style="width:${pct}%"></i></div>
          </div>
        `;
      })
      .join('');

    panel.innerHTML = `
      <div class="ds-titles-bar">
        <div class="ds-titles-currencies">
          <span>Points: <strong>${(p.points ?? 500).toLocaleString()}</strong></span>
          <span>Ribbons: <strong>${p.ribbons ?? 0}</strong></span>
          <span>Medals: <strong>${p.medals ?? 0}</strong></span>
          <span>Master: <strong>${p.masterMedals ?? 0}</strong></span>
        </div>
        <div class="ds-titles-slots">
          Slots: <strong>${mods.activeTitleCount} / ${maxSlots}</strong>
          ${maxSlots === 0 ? '<small>(unlocks at R8)</small>' : ''}
        </div>
      </div>
      <div class="ds-mods-strip">
        <span>Fire Rate: <strong>×${mods.fireRateMult.toFixed(2)}</strong></span>
        <span>Recoil: <strong>×${mods.recoilMult.toFixed(2)}</strong></span>
        <span>Speed: <strong>×${mods.moveSpeedMult.toFixed(2)}</strong></span>
        <span>Reload: <strong>×${mods.reloadSpeedMult.toFixed(2)}</strong></span>
        <span>Q+Q Switch: <strong>×${mods.weaponSwitchSpeedMult.toFixed(2)}</strong></span>
        <span>Damage: <strong>×${mods.ammoDamageMult.toFixed(2)}</strong></span>
      </div>
      <div class="ds-titles-grid">${branchColsHtml}</div>
      <div class="ds-missions-box">
        <div class="ds-missions-head">
          <h3>Mission Cards</h3>
          <span>Completed: <strong>${p.completedCardsCount ?? 0}</strong></span>
        </div>
        <div class="ds-mcard-tabs">${cardsTabsHtml}</div>
        <div class="ds-mtasks-grid">${tasksHtml}</div>
        <div class="ds-mcard-reward">
          Reward: +${activeCard.rewardPoints} Points · +${activeCard.rewardXp.toLocaleString()} XP · +${activeCard.rewardMedals} Medal${activeCard.rewardMasterMedals > 0 ? ` · +${activeCard.rewardMasterMedals} Master Medal` : ''}
        </div>
      </div>
    `;

    panel.querySelectorAll<HTMLButtonElement>('[data-title-unlock]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.titleUnlock as TitleId | undefined;
        if (!id || !unlockTitleInProfile(this.profile, id, rankNumber)) return;
        this.callbacks.onProfileChange?.({ ...this.profile });
        this.refreshProfileUi(this.profile);
      });
    });

    panel.querySelectorAll<HTMLButtonElement>('[data-title-equip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.titleEquip as TitleId | undefined;
        if (!id) return;
        toggleEquipTitleInProfile(this.profile, id, rankNumber);
        this.callbacks.onProfileChange?.({ ...this.profile });
        this.refreshProfileUi(this.profile);
      });
    });

    panel.querySelectorAll<HTMLButtonElement>('[data-mcard-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.mcardId;
        if (!id) return;
        this.profile.activeMissionCardId = id;
        this.callbacks.onProfileChange?.({ ...this.profile });
        this.refreshProfileUi(this.profile);
      });
    });
  }

  private renderHeadgearSelector(
    container: HTMLElement,
    rankNumber: number,
    compact: boolean,
  ): void {
    const unlockedTitles = this.profile.unlockedTitles ?? [];
    const equipped = resolveEquippedHeadgear(this.profile.selectedHeadgearId, rankNumber, unlockedTitles);
    container.innerHTML = HEADGEAR_LIST.map((spec) => {
      const unlocked = isHeadgearUnlocked(spec.id, rankNumber, unlockedTitles);
      const isActive = equipped.id === spec.id;
      const hsPct = Math.round((1 - spec.headshotDamageMultiplier) * 100);
      const hpBadge = AZ.headgear.bonusHpFmt(spec.bonusHp);
      const hsBadge = AZ.headgear.hsProtectFmt(hsPct);
      const lockText = spec.unlockTitleId
        ? `R${spec.unlockRank}+ or ${TITLES.find((t) => t.id === spec.unlockTitleId)?.nameAz ?? ''}`
        : AZ.headgear.lockedMayor;
      const metaText = unlocked
        ? compact
          ? spec.bonusHp > 0
            ? `+${spec.bonusHp} · -${hsPct}%`
            : hpBadge
          : `${hpBadge} · ${hsBadge}`
        : lockText;
      const commanderCls =
        spec.id === 'red_beret' || spec.id === 'blue_beret' || spec.id === 'yellow_beret'
          ? 'commander'
          : '';
      return `
        <button type="button"
          class="ds-hg-btn ${commanderCls} ${isActive ? 'active' : ''} ${unlocked ? '' : 'locked'}"
          data-headgear-select="${spec.id}"
          ${unlocked ? '' : 'disabled'}
          title="${unlocked ? `${spec.nameAz} (${hpBadge} · ${hsBadge})` : lockText}">
          <span class="ds-hg-top">
            <i class="ds-hg-swatch" style="background:${spec.swatchCss}"></i>
            <strong class="ds-hg-name">${spec.nameAz}</strong>
            ${isActive ? `<em class="ds-hg-tag">${AZ.headgear.equipped}</em>` : ''}
          </span>
          <small class="ds-hg-meta">${metaText}</small>
        </button>
      `;
    }).join('');

    container.querySelectorAll<HTMLButtonElement>('[data-headgear-select]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.disabled) return;
        const id = btn.dataset.headgearSelect as HeadgearId | undefined;
        if (!id || !isHeadgearUnlocked(id, rankNumber, unlockedTitles)) return;
        this.profile.selectedHeadgearId = id;
        this.callbacks.onHeadgearSelect?.(id);
        this.refreshProfileUi(this.profile);
      });
    });
  }

  private renderLoadoutAndRoom(playerRank: number): void {
    const primary = this.setup.primaryWeapon;
    const skin = WEAPON_SKINS.find((s) => s.id === this.profile.selectedSkinId) ?? WEAPON_SKINS[0];
    const gear = resolveEquippedHeadgear(
      this.profile.selectedHeadgearId,
      playerRank,
      this.profile.unlockedTitles,
    );
    const mods = computeCombatModifiers(this.profile, playerRank);
    const effectiveMaxHp =
      MATCH_CONFIG.playerMaxHp + Math.max(0, Math.round(gear.bonusHp)) + mods.armorBonusHp;
    const armorId: ArmorTierId = this.profile.selectedArmorId ?? 'standard';
    const ammoId: AmmoTypeId = this.profile.selectedAmmoId ?? 'fmj';
    const qcUnlocked = playerRank >= QUICK_CHANGE_UNLOCK_RANK;
    const qcOn = Boolean(this.profile.quickChangeEnabled) && qcUnlocked;
    const armorOpts = ARMOR_TIERS.map((a) => {
      const ok = playerRank >= a.unlockRank;
      return `<option value="${a.id}" ${armorId === a.id ? 'selected' : ''} ${ok ? '' : 'disabled'}>${a.baseHp} HP${ok ? '' : ` (R${a.unlockRank})`}</option>`;
    }).join('');
    const ammoOpts = AMMO_TYPES.map((am) => {
      const ok = playerRank >= am.unlockRank;
      return `<option value="${am.id}" ${ammoId === am.id ? 'selected' : ''} ${ok ? '' : 'disabled'}>${am.id === 'hollow_point' ? 'HP +12%' : 'FMJ'}${ok ? '' : ` (R${am.unlockRank})`}</option>`;
    }).join('');
    this.lobbyLoadoutEl.innerHTML = `
      <div class="ds-loadout-head">
        <h2>${AZ.lobby.loadoutTitle}</h2>
        <span class="ds-skin-mini"><i style="background:${skin.swatchCss}"></i>${skin.nameAz}</span>
      </div>
      <div class="ds-loadout-strip">
        <div class="active"><kbd>1/2/3/8</kbd><strong>${AZ.weapons[primary].name}</strong></div>
        <div><kbd>4</kbd><span>${AZ.weapons.caxmaq.name}</span></div>
        <div><kbd>5</kbd><span>${AZ.weapons.qarmaq.name}</span></div>
        <div><kbd>6/G</kbd><span>${AZ.weapons.qumbara.name}</span></div>
      </div>
      <div class="ds-tac-row">
        <label><span>Armor</span><select id="ds-tac-armor">${armorOpts}</select></label>
        <label><span>Ammo</span><select id="ds-tac-ammo">${ammoOpts}</select></label>
        <button type="button" id="ds-tac-qc" class="ds-qc-btn ${qcOn ? 'active' : ''}" ${qcUnlocked ? '' : 'disabled'} title="${qcUnlocked ? 'Q+Q Quick-Change (+28%)' : `Unlocks at R${QUICK_CHANGE_UNLOCK_RANK}`}">Q+Q ${qcUnlocked ? (qcOn ? 'ON' : 'OFF') : `R${QUICK_CHANGE_UNLOCK_RANK}`}</button>
      </div>
      <div class="ds-lobby-headgear">
        <div class="ds-lobby-hg-head">
          <span>${AZ.characters.title}</span>
        </div>
        <div class="ds-lobby-char-list ds-char-strip ds-char-strip-compact"></div>
      </div>
      <div class="ds-lobby-headgear">
        <div class="ds-lobby-hg-head">
          <span>${AZ.headgear.title}</span>
          <strong class="ds-lobby-maxhp">${effectiveMaxHp} ${AZ.hud.hpLabel}</strong>
        </div>
        <div class="ds-lobby-headgear-list ds-hg-strip ds-hg-strip-compact"></div>
      </div>
    `;
    const lobbyCharEl = this.lobbyLoadoutEl.querySelector<HTMLElement>('.ds-lobby-char-list');
    if (lobbyCharEl) {
      const selectedChar: CharacterId = isCharacterId(this.profile.selectedCharacterId)
        ? this.profile.selectedCharacterId
        : 'ayla';
      this.renderCharacterSelector(lobbyCharEl, selectedChar);
    }
    this.lobbyLoadoutEl.querySelector<HTMLSelectElement>('#ds-tac-armor')?.addEventListener('change', (e) => {
      this.profile.selectedArmorId = (e.target as HTMLSelectElement).value as ArmorTierId;
      this.callbacks.onProfileChange?.({ ...this.profile });
      this.refreshProfileUi(this.profile);
    });
    this.lobbyLoadoutEl.querySelector<HTMLSelectElement>('#ds-tac-ammo')?.addEventListener('change', (e) => {
      this.profile.selectedAmmoId = (e.target as HTMLSelectElement).value as AmmoTypeId;
      this.callbacks.onProfileChange?.({ ...this.profile });
      this.refreshProfileUi(this.profile);
    });
    this.lobbyLoadoutEl.querySelector<HTMLButtonElement>('#ds-tac-qc')?.addEventListener('click', () => {
      if (playerRank < QUICK_CHANGE_UNLOCK_RANK) return;
      this.profile.quickChangeEnabled = !this.profile.quickChangeEnabled;
      this.callbacks.onProfileChange?.({ ...this.profile });
      this.refreshProfileUi(this.profile);
    });
    const lobbyHgEl = this.lobbyLoadoutEl.querySelector<HTMLElement>('.ds-lobby-headgear-list');
    if (lobbyHgEl) {
      this.renderHeadgearSelector(lobbyHgEl, playerRank, true);
    }

    // Local match-room roster preview (Alpha vs Bravo)
    const diffBase =
      this.setup.difficulty === 'hard' ? 35 : this.setup.difficulty === 'medium' ? 24 : 8;
    const diffSpan =
      this.setup.difficulty === 'hard' ? 12 : this.setup.difficulty === 'medium' ? 11 : 9;
    const callsign = (this.profile.callsign ?? AZ.playerCallsign).trim() || AZ.playerCallsign;
    const squadTag = (this.profile.squadTag ?? '').trim();
    const playerLabel = squadTag ? `[${squadTag}] ${callsign}` : callsign;

    const alphaRows: string[] = [
      `<div class="ds-rr-row me">${renderRankBadgeSvg(playerRank, 22)}<span class="ds-rr-name">${escapeHtml(playerLabel)}</span><small>${primary === 'leylek' ? AZ.roles.sniper : AZ.roles.assault}</small><em class="ready">${AZ.lobby.readyBadge}</em></div>`,
    ];
    for (let i = 0; i < this.setup.alliesCount; i++) {
      const rank = Math.min(MAX_RANK, diffBase + (i % diffSpan));
      const role = i === 0 ? AZ.roles.sniper : AZ.roles.assault;
      alphaRows.push(
        `<div class="ds-rr-row">${renderRankBadgeSvg(rank, 22)}<span class="ds-rr-name">${BOT_NAMES_ALPHA[i % BOT_NAMES_ALPHA.length]}</span><small>${role}</small><em>${AZ.lobby.readyBadge}</em></div>`,
      );
    }

    const bravoRows: string[] = [];
    for (let i = 0; i < this.setup.enemiesCount; i++) {
      const rank = Math.min(MAX_RANK, diffBase + ((i + 1) % diffSpan));
      const role = i === 0 ? AZ.roles.sniper : AZ.roles.assault;
      bravoRows.push(
        `<div class="ds-rr-row">${renderRankBadgeSvg(rank, 22)}<span class="ds-rr-name">${BOT_NAMES_BRAVO[i % BOT_NAMES_BRAVO.length]}</span><small>${role}</small><em>${AZ.lobby.readyBadge}</em></div>`,
      );
    }

    this.roomRosterEl.innerHTML = `
      <div class="ds-rr-head">
        <h2>${AZ.lobby.roomTitle}</h2>
        <span>${1 + this.setup.alliesCount}v${this.setup.enemiesCount} · ${AZ.lobby.offlineNote}</span>
      </div>
      <div class="ds-rr-cols">
        <div class="ds-rr-col alpha">
          <div class="ds-rr-team">${AZ.teams.alpha} (${1 + this.setup.alliesCount})</div>
          ${alphaRows.join('')}
        </div>
        <div class="ds-rr-col bravo">
          <div class="ds-rr-team">${AZ.teams.bravo} (${this.setup.enemiesCount})</div>
          ${bravoRows.join('')}
        </div>
      </div>
    `;
  }

  public showReadyForWar(): void {
    const reduced = this.settings.reduceFlash ? ' reduced-flash' : '';
    this.readyBanner.style.opacity = '1';
    this.readyBanner.className = `ds-ready-banner${reduced}`;
    this.readyBanner.classList.remove('hidden');
    void this.readyBanner.offsetWidth;
    this.readyBanner.classList.add('slam');
    this.readyBannerTimer = 2.2;
  }

  public triggerDamageFlash(intensity = 0.75): void {
    const clamped = Math.max(0, Math.min(1, intensity));
    const scale = this.settings.reduceFlash ? 0.45 : 1;
    this.damageFlash = Math.min(1, Math.max(this.damageFlash, clamped * scale));
  }

  public triggerHealFlash(intensity = 0.72): void {
    const clamped = Math.max(0, Math.min(1, intensity));
    const scale = this.settings.reduceFlash ? 0.4 : 1;
    this.healFlash = Math.min(1, Math.max(this.healFlash, clamped * scale));
  }

  public showStatusToast(text: string): void {
    this.hitToast.textContent = text;
    this.hitToast.classList.remove('hidden', 'head', 'kill');
    this.hitToastTimer = 1.25;
  }

  public triggerAdsMuzzleGlow(tintHex = '#ff9a38'): void {
    const strength = this.settings.reduceFlash ? 0.38 : 0.98;
    // Point Blank twin V-shaped fiery orange-gold muzzle flash erupting inside EOTech glass window
    this.reflexMuzzleGlow.style.background =
      `radial-gradient(ellipse 30% 88% at 37% 106%, #fffbe0 0%, ${tintHex} 34%, rgba(255, 86, 18, 0.45) 66%, rgba(0, 0, 0, 0) 100%), ` +
      `radial-gradient(ellipse 30% 88% at 63% 106%, #fffbe0 0%, ${tintHex} 34%, rgba(255, 86, 18, 0.45) 66%, rgba(0, 0, 0, 0) 100%), ` +
      `radial-gradient(ellipse 56% 52% at 50% 108%, rgba(255, 224, 140, 0.72) 0%, rgba(255, 108, 22, 0.32) 55%, rgba(0, 0, 0, 0) 100%)`;
    this.reflexMuzzleGlow.style.opacity = String(strength);
    this.reflexGlowTimer = 0.14;
  }

  public showAnnouncerBanner(
    text: string,
    eventId: string,
    xpDelta?: number,
    streakCount = 1,
  ): void {
    this.announcerBanner.textContent = '';

    const slash = document.createElement('span');
    slash.className = 'ds-ab-slash';
    slash.setAttribute('aria-hidden', 'true');
    slash.innerHTML = `${renderBrushSlashSvg()}<span class="ds-ab-sweep"></span>`;
    this.announcerBanner.appendChild(slash);

    const starCount = resolveBannerStarCount(eventId, streakCount);
    const starsEl = document.createElement('span');
    starsEl.className = 'ds-ab-stars';
    starsEl.setAttribute('aria-hidden', 'true');
    starsEl.innerHTML = renderMiniBannerStars(starCount);
    this.announcerBanner.appendChild(starsEl);

    const resolvedLabel = AZ.killBannerLabels[eventId] ?? text;
    const textEl = document.createElement('span');
    textEl.className = 'ds-ab-text';
    textEl.textContent = resolvedLabel;
    this.announcerBanner.appendChild(textEl);

    if (xpDelta && xpDelta > 0) {
      const xpEl = document.createElement('span');
      xpEl.className = 'ds-ab-xp';
      xpEl.textContent = `+${Math.round(xpDelta)} XP`;
      this.announcerBanner.appendChild(xpEl);
    }

    const reduced = this.settings.reduceFlash ? ' reduced-flash' : '';
    this.announcerBanner.className = `ds-announcer-banner evt-${eventId}${reduced}`;
    this.announcerBanner.classList.remove('hidden');
    void this.announcerBanner.offsetWidth;
    this.announcerBanner.classList.add('pop');
    this.announcerTimer = 1.65;
  }

  public triggerKillEmblem(
    variant: StarVariant,
    effect: StarEffect,
    streakCount: number,
  ): void {
    this.killEmblemPop.textContent = '';

    const aura = document.createElement('div');
    aura.className = 'ds-ke-aura';
    this.killEmblemPop.appendChild(aura);

    const ring = document.createElement('div');
    ring.className = 'ds-ke-ring';
    ring.style.borderRadius = '50%';
    this.killEmblemPop.appendChild(ring);

    const icon = document.createElement('div');
    icon.className = 'ds-ke-icon';
    const crestKind = resolveKillCrestKind(variant, effect);
    icon.innerHTML = renderTacticalKillCrestSvg(crestKind, 96, 'center_impact');
    this.killEmblemPop.appendChild(icon);

    if (streakCount >= 2) {
      const count = document.createElement('div');
      count.className = 'ds-ke-count';
      count.textContent = `×${streakCount}`;
      this.killEmblemPop.appendChild(count);
    }

    const reduced = this.settings.reduceFlash ? ' reduced-flash' : '';
    this.killEmblemPop.className = `ds-kill-emblem-pop var-${variant} fx-${effect}${reduced}`;
    void this.killEmblemPop.offsetWidth;
    this.killEmblemPop.classList.add('slam');
    this.killEmblemTimer = 1.28;
  }

  public updateStarRow(
    stars: readonly StarSlot[],
    effect: StarEffect,
    grandStars: number,
    rowIgnited: boolean,
    collapsedToGrandStar: boolean,
  ): void {
    const isEmpty = stars.length === 0 && grandStars <= 0;
    this.hasVisibleStars = !isEmpty;
    this.starBarEl.classList.toggle('empty', isEmpty);
    this.starBarEl.classList.toggle('hidden', isEmpty);
    if (isEmpty) {
      this.starContainer.classList.add('hidden');
    }

    const sig = `${stars.map((s) => `${s.id}:${s.variant}:${s.effect}`).join(',')}|g${grandStars}|i${rowIgnited ? 1 : 0}`;
    if (sig !== this.renderedStarIds) {
      this.renderedStarIds = sig;
      this.starRowEl.innerHTML = stars
        .map((s, idx) => {
          const iconSize = s.variant === 'grand' ? 36 : 34;
          const kind = resolveTrayCrestKind(s.variant, s.effect);
          return `<div class="ds-star-slot var-${s.variant} kind-${kind} ${idx === stars.length - 1 ? 'drop' : ''} ${s.effect !== 'none' ? `fx-${s.effect}` : ''}">${renderTacticalKillCrestSvg(kind, iconSize, 'tray_silver')}</div>`;
        })
        .join('');
    }

    this.starRowEl.classList.toggle('ignited', rowIgnited);
    if (effect !== 'none') {
      this.starRowEl.classList.remove(
        'fx-pulse-sparkle',
        'fx-pulse-flame',
        'fx-pulse-lightning',
        'fx-pulse-merge',
      );
      void this.starRowEl.offsetWidth;
      if (effect === 'sparkle') this.starRowEl.classList.add('fx-pulse-sparkle');
      else if (effect === 'flame') this.starRowEl.classList.add('fx-pulse-flame');
      else if (effect === 'lightning') this.starRowEl.classList.add('fx-pulse-lightning');
      else if (effect === 'marksman_merge') this.starRowEl.classList.add('fx-pulse-merge');
    }

    this.grandStarBadge.classList.toggle('hidden', grandStars <= 0);
    if (grandStars > 0) {
      this.grandStarBadge.innerHTML = `${renderKillMedalSvg('grand', 46, 'grand_star')}<strong>×${grandStars}</strong>`;
      if (collapsedToGrandStar) {
        this.grandStarBadge.classList.remove('pop');
        void this.grandStarBadge.offsetWidth;
        this.grandStarBadge.classList.add('pop');
      }
    }
  }

  public triggerStarShatter(count: number): void {
    this.renderedStarIds = '';
    this.hasVisibleStars = false;
    this.starRowEl.innerHTML = '';
    this.starRowEl.classList.remove('ignited');
    this.starBarEl.classList.add('empty', 'hidden');
    this.grandStarBadge.classList.add('hidden');
    this.killEmblemPop.classList.add('hidden');
    this.killEmblemTimer = 0;
    if (count <= 0) return;

    const shardCount = Math.min(20, Math.max(5, count * 3));
    const shards: string[] = [];
    for (let i = 0; i < shardCount; i++) {
      const dx = ((Math.random() - 0.5) * 260).toFixed(0);
      const dy = (55 + Math.random() * 110).toFixed(0);
      const rot = ((Math.random() - 0.5) * 540).toFixed(0);
      shards.push(
        `<span class="ds-shatter-shard" style="--dx:${dx}px;--dy:${dy}px;--rot:${rot}deg"></span>`,
      );
    }
    this.shatterLayer.innerHTML = shards.join('');
    window.setTimeout(() => {
      this.shatterLayer.innerHTML = '';
    }, 680);
  }

  public showRankUp(newRank: RankProgress, unlockedSkins: readonly WeaponSkinSpec[]): void {
    this.rankUpBadgeEl.innerHTML = renderRankBadgeSvg(newRank.rankNumber, 96);
    this.rankUpNameEl.textContent = `${newRank.rankNumber}. ${newRank.title}`;
    if (unlockedSkins.length > 0) {
      const skin = unlockedSkins[unlockedSkins.length - 1];
      this.rankUpSkinEl.innerHTML = `${AZ.ranks.skinUnlocked}: <span class="ds-skin-swatch" style="background:${skin.swatchCss}"></span> <strong>${skin.nameAz}</strong>`;
      this.rankUpSkinEl.classList.remove('hidden');
    } else {
      this.rankUpSkinEl.classList.add('hidden');
    }
    this.rankUpOverlay.classList.remove('hidden');
    this.rankUpTimer = KILL_SYSTEM_CONFIG.rankUpBannerMs / 1000;
  }

  public showEndScreen(summary: MatchEndSummary): void {
    this.finalKillOverlay.classList.add('hidden');
    this.killEmblemPop.classList.add('hidden');
    this.killEmblemTimer = 0;
    this.readyBanner.classList.add('hidden');
    this.readyBannerTimer = 0;
    this.damageFlash = 0;
    this.damageVignette.style.opacity = '0';
    this.endOverlay.classList.remove('hidden');
    this.pauseOverlay.classList.add('hidden');
    this.deathOverlay.classList.add('hidden');
    this.scoreboardOverlay.classList.add('hidden');

    this.endTitleEl.textContent =
      summary.outcome === 'alpha'
        ? AZ.match.victory
        : summary.outcome === 'bravo'
          ? AZ.match.defeat
          : AZ.match.draw;
    this.endTitleEl.className = `ds-end-title ${summary.outcome}`;
    this.endReasonEl.textContent =
      summary.reason === 'score' ? AZ.match.scoreReached : AZ.match.timeUp;
    this.endScoreEl.textContent = `${summary.alphaScore} : ${summary.bravoScore}`;
    this.endBoardBody.innerHTML = this.renderEndMatchTables(summary);

    const rp = summary.rankProgress;
    this.endRewardsEl.innerHTML = `
      <div class="ds-er-card">
        <div class="ds-er-stars-row">
          ${renderStarSvg('gold', 34)}
          <div>
            <span>${AZ.match.starsCollected}</span>
            <strong id="ds-end-star-count">0</strong>
          </div>
        </div>
        <div class="ds-er-xp-grid">
          <div><span>${AZ.match.killXp}</span><strong>+${summary.killXp}</strong></div>
          <div><span>${AZ.match.matchBonus}</span><strong>+${summary.bonusXp}</strong></div>
          <div><span>${AZ.match.totalXpEarned}</span><strong class="gold">+${summary.totalXpEarned}</strong></div>
          <div><span>${AZ.ranks.streakLabel}</span><strong>${summary.bestStreak}</strong></div>
        </div>
      </div>
      <div class="ds-er-rank-card">
        ${renderRankBadgeSvg(rp.rankNumber, 52)}
        <div class="ds-er-rank-info">
          <strong>${rp.rankNumber}. ${rp.title}</strong>
          <div class="ds-mr-bar"><div style="width:${(rp.progressRatio * 100).toFixed(1)}%"></div></div>
          <small>${rp.isMaxRank ? AZ.ranks.maxRank : `${rp.xpIntoRank} / ${rp.xpNeededForNext} XP`}</small>
        </div>
      </div>
    `;

    cancelAnimationFrame(this.countUpRaf);
    const countEl = this.endRewardsEl.querySelector('#ds-end-star-count');
    const target = summary.starsCollected;
    const start = performance.now();
    const duration = Math.min(1200, Math.max(450, target * 40));
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      if (countEl) countEl.textContent = String(Math.round(target * eased));
      if (t < 1) this.countUpRaf = requestAnimationFrame(step);
    };
    this.countUpRaf = requestAnimationFrame(step);
  }

  public toggleDebug(): boolean {
    this.debugVisible = !this.debugVisible;
    this.debugPanel.classList.toggle('hidden', !this.debugVisible);
    return this.debugVisible;
  }

  public isDebugVisible(): boolean {
    return this.debugVisible;
  }

  public triggerHitMarker(kind: HitMarkerKind): void {
    this.hitMarker.classList.remove('body', 'head', 'kill', 'hidden', 'flash');
    void this.hitMarker.offsetWidth;
    this.hitMarker.classList.add(kind, 'flash');
    this.hitMarkerTimer = kind === 'kill' ? 0.24 : 0.14;
  }

  public showHitToast(
    zone: HitZone | null,
    damage: number,
    extra: string | null,
    killed: boolean,
  ): void {
    const parts: string[] = [];
    if (zone) parts.push(AZ.hud.hitZones[zone]);
    parts.push(`-${Math.round(damage)} HP`);
    if (extra) parts.push(extra);
    if (killed) parts.push(AZ.hud.targetDown);

    this.hitToast.textContent = parts.join(' · ');
    this.hitToast.classList.remove('hidden', 'head', 'kill');
    if (killed) this.hitToast.classList.add('kill');
    else if (zone === 'head') this.hitToast.classList.add('head');
    this.hitToastTimer = 1.15;
  }

  public update(dt: number, snap: HudSnapshot): void {
    if (this.hitMarkerTimer > 0) {
      this.hitMarkerTimer -= dt;
      if (this.hitMarkerTimer <= 0) this.hitMarker.classList.add('hidden');
    }
    if (this.hitToastTimer > 0) {
      this.hitToastTimer -= dt;
      if (this.hitToastTimer <= 0) this.hitToast.classList.add('hidden');
    }
    if (this.announcerTimer > 0) {
      this.announcerTimer -= dt;
      if (this.announcerTimer <= 0) this.announcerBanner.classList.add('hidden');
    }
    if (this.readyBannerTimer > 0) {
      this.readyBannerTimer -= dt;
      if (this.readyBannerTimer <= 0) {
        this.readyBanner.classList.add('hidden');
      } else if (this.readyBannerTimer < 0.45) {
        this.readyBanner.style.opacity = Math.max(0, this.readyBannerTimer / 0.45).toFixed(2);
      } else {
        this.readyBanner.style.opacity = '1';
      }
    }
    if (this.killEmblemTimer > 0) {
      this.killEmblemTimer -= dt;
      if (this.killEmblemTimer <= 0) this.killEmblemPop.classList.add('hidden');
    }
    if (this.reflexGlowTimer > 0) {
      this.reflexGlowTimer = Math.max(0, this.reflexGlowTimer - dt);
      const t = this.reflexGlowTimer / 0.12;
      const strength = this.settings.reduceFlash ? 0.35 : 0.92;
      this.reflexMuzzleGlow.style.opacity = (t * strength).toFixed(2);
    }
    if (this.rankUpTimer > 0) {
      this.rankUpTimer -= dt;
      if (this.rankUpTimer <= 0) this.rankUpOverlay.classList.add('hidden');
    }

    this.root.classList.toggle('setup-hidden', snap.phase === 'setup' && !this.poliqonVisible);
    const inMatch = snap.phase === 'playing' && !this.poliqonVisible;
    this.topScoreBar.classList.toggle('hidden', !inMatch);
    this.miniMapCanvas.classList.toggle('hidden', !inMatch);
    const showStarHud =
      (inMatch || this.poliqonVisible) &&
      (this.hasVisibleStars ||
        snap.currentStreak > 0 ||
        snap.grandStars > 0 ||
        this.shatterLayer.childElementCount > 0);
    this.starContainer.classList.toggle('hidden', !showStarHud);
    this.streakBadge.classList.toggle('hidden', snap.currentStreak <= 0);
    if (snap.currentStreak > 0) {
      this.streakBadge.textContent = `${AZ.ranks.streakLabel}: ${snap.currentStreak}`;
    }

    this.alphaScoreEl.textContent = String(snap.alphaScore);
    this.bravoScoreEl.textContent = String(snap.bravoScore);
    this.timerEl.textContent = formatTime(snap.timeRemaining);

    const sig = snap.killFeed.map((e) => e.id).join(',');
    if (sig !== this.lastFeedSignature) {
      this.lastFeedSignature = sig;
      this.killFeedEl.innerHTML = snap.killFeed
        .map((e) => {
          const wSvg = renderKillFeedWeaponSvg(e.weapon);
          let stamp = '';
          if (e.headshot) {
            stamp = `<span class="ds-kf-stamp hs">HEAD<br/>SHOT</span>`;
          } else if (e.weapon === 'awm' || e.weapon === 'leylek') {
            stamp = `<span class="ds-kf-stamp sniper">SNIPER</span>`;
          } else if (e.weapon === 'qarmaq') {
            stamp = `<span class="ds-kf-stamp knife">KNIFE</span>`;
          } else if (e.weapon === 'qumbara') {
            stamp = `<span class="ds-kf-stamp boom">BOOM</span>`;
          }
          return `<div class="ds-kf-row"><span class="ds-kf-name ${e.killerTeam}">${escapeHtml(e.killerName)}</span><span class="ds-kf-wpn-wrap">${wSvg}${stamp}</span><span class="ds-kf-name ${e.victimTeam}">${escapeHtml(e.victimName)}</span></div>`;
        })
        .join('');
    }

    const inActiveView = snap.phase === 'playing' || this.poliqonVisible;
    this.killFeedEl.classList.toggle('hidden', !inActiveView);
    this.camModeBtn.classList.toggle('hidden', !inActiveView);
    const isExternalCam = this.cameraMode !== 'first';
    const isReflexWeapon =
      snap.weaponId === 'qargi' || (snap.weaponId === 'burulgan' && !snap.burulganDual);
    const showReflexAds =
      !isExternalCam &&
      snap.isAds &&
      isReflexWeapon &&
      !snap.isSniperScoped &&
      snap.alive &&
      inActiveView;
    const hideCross =
      (!isExternalCam && snap.isSniperScoped) ||
      showReflexAds ||
      !snap.alive ||
      !inActiveView;
    this.scopeOverlay.classList.toggle(
      'hidden',
      !(!isExternalCam && snap.isSniperScoped && snap.alive && inActiveView),
    );
    this.reflexOverlay.classList.toggle('hidden', !showReflexAds);
    this.crosshair.classList.toggle('hidden', hideCross);

    const tgt = snap.targetedEnemy;
    if (tgt && tgt.hp > 0 && snap.alive && inActiveView) {
      const segCount = 8;
      const filledSegs = Math.max(1, Math.min(segCount, Math.ceil((tgt.hp / Math.max(1, tgt.maxHp)) * segCount)));
      let segsHtml = '';
      for (let i = 0; i < segCount; i++) {
        segsHtml += `<i class="${i < filledSegs ? 'on' : ''}"></i>`;
      }
      this.targetHpEl.classList.remove('hidden');
      this.targetHpEl.classList.toggle('hit', tgt.recentlyHit);
      this.targetHpEl.style.transform = `translate3d(${Math.round(tgt.screenX)}px, ${Math.round(tgt.screenY)}px, 0) translate(-50%, -100%)`;
      this.targetHpEl.innerHTML = `<div class="ds-thp-segs">${segsHtml}</div><div class="ds-thp-name">${escapeHtml(tgt.name)}</div>`;
    } else {
      this.targetHpEl.classList.add('hidden');
    }

    if (snap.isSniperScoped) {
      this.scopeZoomLabel.textContent = `${snap.activeZoom.toFixed(0)}× ${AZ.hud.scopeZoom}`;
      this.breathContainer.classList.toggle('active', snap.holdingBreath);
      this.breathFill.style.transform = `scaleX(${Math.max(0, Math.min(1, snap.breathRatio))})`;
    } else if (!hideCross) {
      const gapPx = Math.round(5 + snap.spreadDeg * 5.2);
      const style = this.settings.crosshair.style;
      if (style === 'classic') {
        this.crossBars[0].style.transform = `translate(-50%, -${gapPx}px)`;
        this.crossBars[1].style.transform = `translate(-50%, ${gapPx}px)`;
        this.crossBars[2].style.transform = `translate(-${gapPx}px, -50%)`;
        this.crossBars[3].style.transform = `translate(${gapPx}px, -50%)`;
      } else if (style === 'four_corner') {
        this.crossCorners[0].style.transform = `translate(-${gapPx}px, -${gapPx}px)`;
        this.crossCorners[1].style.transform = `translate(${gapPx}px, -${gapPx}px)`;
        this.crossCorners[2].style.transform = `translate(-${gapPx}px, ${gapPx}px)`;
        this.crossCorners[3].style.transform = `translate(${gapPx}px, ${gapPx}px)`;
      }
    }

    const hpRatio = snap.hp / Math.max(1, snap.maxHp);
    if (this.damageFlash > 0) {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 1.15);
    }
    if (this.healFlash > 0) {
      this.healFlash = Math.max(0, this.healFlash - dt * 1.9);
    }
    this.healVignette.style.opacity = (inActiveView && snap.alive ? this.healFlash : 0).toFixed(2);
    let vignetteOpacity = 0;
    if (inActiveView && snap.alive) {
      if (inMatch && hpRatio < 0.45) {
        this.damagePulseClock += dt * (this.settings.reduceFlash ? 1.8 : 4.2);
        const lowFactor = 1 - hpRatio / 0.45;
        const pulse = this.settings.reduceFlash
          ? 0.28 + lowFactor * 0.22
          : 0.32 + lowFactor * 0.48 + Math.sin(this.damagePulseClock) * 0.08;
        vignetteOpacity = Math.max(vignetteOpacity, pulse);
      }
      if (this.damageFlash > 0) {
        vignetteOpacity = Math.min(1, Math.max(vignetteOpacity, this.damageFlash));
      }
    } else {
      this.damageFlash = 0;
    }
    this.damageVignette.style.opacity = vignetteOpacity.toFixed(2);
    // Avoid double-stacking two red overlays when damageVignette is already active
    if (inMatch && snap.alive && snap.hp <= MATCH_CONFIG.lowHpVignetteThreshold && vignetteOpacity < 0.05) {
      const intensity = 1 - snap.hp / MATCH_CONFIG.lowHpVignetteThreshold;
      const cap = this.settings.reduceFlash ? 0.35 : 0.72;
      this.lowHpVignette.style.opacity = Math.min(cap, 0.22 + intensity * 0.45).toFixed(2);
    } else {
      this.lowHpVignette.style.opacity = '0';
    }

    if (snap.damageIndicators.length > 0 && inActiveView && snap.alive) {
      this.damageArcLayer.innerHTML = snap.damageIndicators
        .map((ind) => {
          const dx = ind.attackerX - snap.playerX;
          const dz = ind.attackerZ - snap.playerZ;
          const fwdX = -Math.sin(snap.playerYaw);
          const fwdZ = -Math.cos(snap.playerYaw);
          const rightX = Math.cos(snap.playerYaw);
          const rightZ = -Math.sin(snap.playerYaw);
          const angleDeg =
            (Math.atan2(dx * rightX + dz * rightZ, dx * fwdX + dz * fwdZ) * 180) / Math.PI;
          const opacity = Math.max(0, 1 - ind.age / ind.maxAge).toFixed(2);
          return `<div class="ds-dmg-arc" style="opacity:${opacity};transform:translate(-50%,-50%) rotate(${angleDeg}deg)">${renderDamageArcSvg()}</div>`;
        })
        .join('');
    } else if (this.damageArcLayer.innerHTML !== '') {
      this.damageArcLayer.innerHTML = '';
    }

    this.hpValueEl.textContent = String(Math.ceil(snap.hp));
    this.hpFillEl.style.transform = `scaleX(${Math.max(0, Math.min(1, hpRatio))})`;
    this.hpFillEl.classList.toggle('low', snap.hp <= MATCH_CONFIG.lowHpVignetteThreshold);
    this.protBadge.classList.toggle('hidden', !(snap.alive && snap.protectionTimer > 0));
    this.laneBadge.textContent = AZ.lanes[snap.lane];
    this.stanceBadge.textContent = AZ.stances[snap.stance];

    if (snap.burulganDual !== undefined && snap.burulganDual !== this.burulganDual) {
      this.setBurulganDual(snap.burulganDual);
    }

    const wText = AZ.weapons[snap.weaponId];
    const isBurulganDual = snap.weaponId === 'burulgan' && this.burulganDual;
    const effectiveMagSize = snap.magSize ?? WEAPONS[snap.weaponId].magSize;
    this.weaponName.textContent = wText.name;
    this.weaponType.textContent = isBurulganDual ? `${wText.type} · DUAL` : wText.type;
    const showTogglePill =
      (snap.weaponId === 'burulgan' || snap.weaponId === 'qumbara') &&
      inActiveView &&
      snap.alive;
    this.dualToggleBtn.classList.toggle('hidden', !showTogglePill);
    if (snap.weaponId === 'qumbara') {
      const gSpec = GRENADES[this.grenadeVariant];
      this.dualToggleBtn.classList.remove('dual-active');
      this.dualToggleBtn.textContent = `${gSpec.fullNameAz} ${AZ.hud.grenadeCycleHint}`;
    } else if (snap.weaponId === 'burulgan') {
      this.dualToggleBtn.classList.toggle('dual-active', this.burulganDual);
      this.dualToggleBtn.textContent = this.burulganDual
        ? AZ.hud.dualToggleDual
        : AZ.hud.dualToggleSingle;
    }
    if (snap.weaponId === 'qarmaq') {
      this.ammoMag.textContent = AZ.hud.meleeReady;
      this.ammoMag.classList.remove('low');
      this.ammoRes.textContent = '';
    } else if (snap.weaponId === 'qumbara') {
      this.ammoMag.textContent = String(snap.grenades);
      this.ammoMag.classList.toggle('low', snap.grenades <= 0);
      this.ammoRes.textContent = `/ 1`;
    } else {
      this.ammoMag.textContent = snap.magAmmo === 0 ? AZ.hud.empty : String(snap.magAmmo);
      this.ammoMag.classList.toggle('low', snap.magAmmo <= Math.ceil(effectiveMagSize * 0.25));
      this.ammoRes.textContent = `/ ${snap.reserveAmmo}`;
    }

    this.grenadeBadge.textContent = `${formatKeyCode(this.settings.keybinds.grenade)} · ${snap.grenades}`;
    this.grenadeBadge.classList.toggle('empty', snap.grenades <= 0);
    const medkits = snap.medkitsRemaining ?? 0;
    const medkitProg = snap.medkitProgress ?? 0;
    const isHealing = medkitProg > 0 && inActiveView && snap.alive;
    this.medkitBadge.innerHTML = `<kbd>7</kbd> ${AZ.hud.medkitLabel} · ${medkits}`;
    this.medkitBadge.classList.toggle('empty', medkits <= 0 && !isHealing);
    this.medkitBadge.classList.toggle('healing', isHealing);
    this.medkitBar.classList.toggle('hidden', !isHealing);
    if (isHealing) {
      this.medkitBarFill.style.transform = `scaleX(${Math.max(0, Math.min(1, medkitProg))})`;
    }
    this.zoomBadge.textContent = snap.isAds ? `${snap.activeZoom}×` : '';
    this.zoomBadge.classList.toggle('hidden', !snap.isAds);

    this.reloadBar.classList.toggle('hidden', !snap.isReloading);
    if (snap.isReloading) {
      this.reloadFill.style.transform = `scaleX(${Math.max(0, Math.min(1, snap.reloadProgress))})`;
    }

    for (const id of ['qargi', 'leylek', 'awm', 'burulgan', 'caxmaq', 'qarmaq', 'qumbara'] as const) {
      this.slotCards[id].classList.toggle('active', snap.weaponId === id);
    }

    const showDeath = inMatch && !snap.alive;
    this.deathOverlay.classList.toggle('hidden', !showDeath);
    if (showDeath) {
      const killerWpn =
        AZ.weapons[snap.lastKillerWeapon as keyof typeof AZ.weapons]?.name ??
        snap.lastKillerWeapon.toUpperCase();
      this.deathKillerEl.textContent = `${AZ.match.killedBy}: ${snap.lastKillerName} (${killerWpn})`;
      this.deathTimerEl.textContent = `${AZ.match.respawningIn}: ${snap.respawnTimer.toFixed(1)} s`;
    }

    const showBoard = inMatch && snap.scoreboardVisible;
    this.scoreboardOverlay.classList.toggle('hidden', !showBoard);
    if (showBoard) {
      this.scoreboardBody.innerHTML = this.renderScoreboardTables(snap.scoreboard);
    }

    if (inMatch) {
      this.drawMiniMap(snap);
    }
  }

  public updateDebug(d: DebugSnapshot): void {
    if (!this.debugVisible) return;
    this.debugContent.innerHTML = [
      `<div><span>${AZ.debug.fps}</span><strong>${d.fps.toFixed(0)}</strong></div>`,
      `<div><span>${AZ.debug.frameMs}</span><strong>${d.frameMs.toFixed(1)}</strong></div>`,
      `<div><span>${AZ.debug.drawCalls}</span><strong class="${d.drawCalls < 150 ? 'ok' : 'warn'}">${d.drawCalls} / 150</strong></div>`,
      `<div><span>${AZ.debug.triangles}</span><strong>${d.triangles}</strong></div>`,
      `<div><span>${AZ.debug.position}</span><strong>${d.x.toFixed(1)}, ${d.y.toFixed(1)}, ${d.z.toFixed(1)}</strong></div>`,
      `<div><span>${AZ.debug.velocity}</span><strong>${d.speed.toFixed(2)} m/s</strong></div>`,
      `<div><span>${AZ.debug.state}</span><strong>${d.stance} (${d.grounded ? 'ground' : 'air'})</strong></div>`,
      `<div><span>${AZ.debug.weapon}</span><strong>${AZ.weapons[d.weaponId].name}</strong></div>`,
      `<div><span>${AZ.debug.spread}</span><strong>${d.spreadDeg.toFixed(2)}°</strong></div>`,
      `<div><span>${AZ.debug.bots}</span><strong>${d.botsInfo}</strong></div>`,
      `<div><span>${AZ.debug.breath}</span><strong>${d.breathSec.toFixed(2)} s</strong></div>`,
      `<div class="wide"><span>${AZ.debug.lastHit}</span><strong>${d.lastHit || AZ.debug.none}</strong></div>`,
    ].join('');
  }

  public dispose(): void {
    cancelAnimationFrame(this.countUpRaf);
    this.root.remove();
  }

  private applyCrosshairStyle(): void {
    const ch = this.settings.crosshair;
    const isDot = ch.style === 'dot';
    const isFourCorner = ch.style === 'four_corner';
    const isClassic = ch.style === 'classic';

    this.crosshair.style.setProperty('--ch-color', ch.color);
    this.crosshair.style.setProperty('--ch-thick', `${ch.thickness}px`);

    this.crossBars[0].style.width = `${ch.thickness}px`;
    this.crossBars[0].style.height = `${ch.size}px`;
    this.crossBars[1].style.width = `${ch.thickness}px`;
    this.crossBars[1].style.height = `${ch.size}px`;
    this.crossBars[2].style.height = `${ch.thickness}px`;
    this.crossBars[2].style.width = `${ch.size}px`;
    this.crossBars[3].style.height = `${ch.thickness}px`;
    this.crossBars[3].style.width = `${ch.size}px`;
    for (const bar of this.crossBars) {
      bar.style.display = isClassic ? 'block' : 'none';
      bar.style.background = ch.color;
    }

    const cornerSize = Math.max(6, ch.size);
    const defaultCornerTransforms = [
      'translate(-5px, -5px)',
      'translate(5px, -5px)',
      'translate(-5px, 5px)',
      'translate(5px, 5px)',
    ];
    this.crossCorners.forEach((corner, idx) => {
      corner.style.display = isFourCorner ? 'block' : 'none';
      corner.style.width = `${cornerSize}px`;
      corner.style.height = `${cornerSize}px`;
      if (!corner.style.transform) {
        corner.style.transform = defaultCornerTransforms[idx];
      }
    });

    if (isDot) {
      const dotSize = Math.max(4, ch.thickness + 3);
      this.crossDot.style.display = 'block';
      this.crossDot.style.width = `${dotSize}px`;
      this.crossDot.style.height = `${dotSize}px`;
      this.crossDot.style.background = ch.color;
      this.crossDot.style.boxShadow = `0 0 0 1.5px rgba(0, 0, 0, 0.92), 0 0 8px ${ch.color}`;
    } else {
      const dotSize = Math.max(3, ch.thickness + 1);
      this.crossDot.style.display = ch.showDot ? 'block' : 'none';
      this.crossDot.style.width = `${dotSize}px`;
      this.crossDot.style.height = `${dotSize}px`;
      this.crossDot.style.background = ch.color;
      this.crossDot.style.boxShadow = '0 0 0 1px rgba(0, 0, 0, 0.85)';
    }
  }

  private renderKeybindRows(): void {
    this.keybindListEl.innerHTML = KEYBIND_ORDER.map((action) => {
      const label = AZ.settings.keyLabels[action];
      const key = formatKeyCode(this.settings.keybinds[action]);
      return `<div class="ds-kb-row"><span>${label}</span><button type="button" class="ds-kb-btn" data-kb-action="${action}">${key}</button></div>`;
    }).join('');

    this.keybindListEl.querySelectorAll<HTMLButtonElement>('[data-kb-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.kbAction as KeybindAction;
        btn.textContent = AZ.settings.pressKey;
        btn.classList.add('listening');
        this.keybindNoticeEl.textContent = '';

        this.callbacks.onRequestKeyCapture(action, (code) => {
          btn.classList.remove('listening');
          if (!code) {
            this.renderKeybindRows();
            return;
          }
          if (action === 'crouch' && (code === 'ControlLeft' || code === 'ControlRight')) {
            this.keybindNoticeEl.textContent = AZ.settings.ctrlBlocked;
            this.renderKeybindRows();
            return;
          }
          this.settings.keybinds[action] = code;
          this.callbacks.onSettingsChange(this.cloneSettings());
          this.renderKeybindRows();
        });
      });
    });
  }

  private drawMiniMap(snap: HudSnapshot): void {
    const ctx = this.miniMapCtx;
    const w = this.miniMapCanvas.width;
    const h = this.miniMapCanvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.fillStyle = 'rgba(13, 22, 26, 0.86)';
    ctx.fillRect(0, 0, w, h);

    const toX = (wx: number) => ((wx - this.map.minX) / this.map.width) * (w - 12) + 6;
    const toY = (wz: number) => ((wz - this.map.minZ) / this.map.depth) * (h - 12) + 6;
    const scaleX = (w - 12) / this.map.width;
    const scaleY = (h - 12) / this.map.depth;

    ctx.fillStyle = 'rgba(237, 232, 220, 0.14)';
    ctx.fillRect(toX(-35), toY(-25), 70 * scaleX, 15 * scaleY);
    ctx.fillStyle = 'rgba(31, 92, 99, 0.18)';
    ctx.fillRect(toX(-35), toY(-10), 70 * scaleX, 20 * scaleY);
    ctx.fillStyle = 'rgba(168, 72, 42, 0.12)';
    ctx.fillRect(toX(-35), toY(10), 70 * scaleX, 15 * scaleY);

    for (const block of this.map.blocks) {
      if (block.tag === 'floor' || block.tag === 'roof') continue;
      if (block.pos[1] > 4.5 && !block.walkable) continue;
      ctx.fillStyle = block.penetrable
        ? 'rgba(242, 182, 50, 0.65)'
        : block.tag === 'ramp'
          ? 'rgba(180, 195, 200, 0.35)'
          : block.tag === 'sniper-perch'
            ? 'rgba(31, 92, 99, 0.5)'
            : 'rgba(237, 232, 220, 0.38)';
      const bx = toX(block.pos[0] - block.size[0] * 0.5);
      const by = toY(block.pos[2] - block.size[2] * 0.5);
      ctx.fillRect(bx, by, Math.max(1.5, block.size[0] * scaleX), Math.max(1.5, block.size[2] * scaleY));
    }

    for (const ent of snap.miniMapEntities) {
      if (!ent.alive) continue;
      if (ent.team === 'bravo' && !ent.revealed) continue;
      const ex = toX(ent.x);
      const ey = toY(ent.z);
      ctx.beginPath();
      ctx.arc(ex, ey, ent.isSniper ? 3.8 : 3.1, 0, Math.PI * 2);
      ctx.fillStyle = ent.team === 'alpha' ? '#4de3ce' : '#ff684a';
      ctx.fill();
    }

    if (snap.alive) {
      const px = toX(snap.playerX);
      const py = toY(snap.playerZ);
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(-snap.playerYaw);
      ctx.fillStyle = '#f2b632';
      ctx.beginPath();
      ctx.moveTo(0, -5.5);
      ctx.lineTo(4.2, 4.2);
      ctx.lineTo(0, 2.0);
      ctx.lineTo(-4.2, 4.2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.strokeStyle = 'rgba(237, 232, 220, 0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1);
  }

  private renderEndMatchTables(summary: MatchEndSummary): string {
    const isDraw = summary.alphaScore === summary.bravoScore;
    const order: readonly ('alpha' | 'bravo')[] =
      summary.alphaScore >= summary.bravoScore ? ['alpha', 'bravo'] : ['bravo', 'alpha'];

    const renderTeamBlock = (team: 'alpha' | 'bravo', slotIdx: number) => {
      const rows = summary.board[team];
      const score = team === 'alpha' ? summary.alphaScore : summary.bravoScore;
      const isWinner = !isDraw && slotIdx === 0;
      const teamTitle = team === 'alpha' ? AZ.match.alphaTeamTitle : AZ.match.bravoTeamTitle;
      const stampHtml = isDraw
        ? renderLoserStampSvg(AZ.match.drawStamp)
        : isWinner
          ? renderWinnerWreathStampSvg(AZ.match.winnersStamp)
          : renderLoserStampSvg(AZ.match.losersStamp);

      const bodyRows = rows
        .map((r, idx) => {
          const seed = stableHash(`${r.id}:${r.name}`);
          const rowXp = r.isPlayer
            ? summary.totalXpEarned
            : Math.max(40, r.kills * 105 + r.deaths * 14 + (isWinner ? 85 : 35) + (seed % 28));
          const rowStars = r.isPlayer
            ? summary.starsCollected
            : Math.max(0, Math.floor(r.kills * 0.65) + (idx === 0 && r.kills > 0 ? 1 : 0));
          const clearMission =
            r.isPlayer || idx === 0 || r.kills >= 4 || (r.kills >= 2 && seed % 2 === 0);
          return `
            <tr class="${r.isPlayer ? 'me' : ''}">
              <td class="ds-er-idx">${idx + 1}</td>
              <td class="ds-er-rank">${renderRankBadgeSvg(r.rankNumber, 22)}</td>
              <td class="ds-er-name">${escapeHtml(r.name)}</td>
              <td class="ds-er-num">${r.kills}</td>
              <td class="ds-er-num">${r.deaths}</td>
              <td class="ds-er-num ds-er-xp">${rowXp}</td>
              <td class="ds-er-num ds-er-star">${renderStarSvg('gold', 13)}<span>${rowStars}</span></td>
              <td class="ds-er-mission">${clearMission ? `<span class="ds-er-clear">${AZ.match.challengeClear}</span>` : ''}</td>
            </tr>
          `;
        })
        .join('');

      return `
        <div class="ds-er-team-block ${team} ${isWinner ? 'is-winner' : 'is-loser'}">
          <div class="ds-er-team-head">
            <span class="ds-er-team-title">${teamTitle}</span>
            <div class="ds-er-total">
              <span>${AZ.match.totalLabel}</span>
              <strong>${score}</strong>
            </div>
          </div>
          <div class="ds-er-table-wrap">
            <table class="ds-er-table">
              <thead>
                <tr>
                  <th class="c-idx">${AZ.scoreboard.colRankIdx}</th>
                  <th class="c-rank">${AZ.scoreboard.colRank}</th>
                  <th class="c-name">${AZ.scoreboard.player}</th>
                  <th class="c-num">KILL</th>
                  <th class="c-num">${AZ.scoreboard.deaths.toUpperCase()}</th>
                  <th class="c-num">${AZ.scoreboard.colXp}</th>
                  <th class="c-num">${AZ.scoreboard.colStars}</th>
                  <th class="c-mission">${AZ.scoreboard.colMission}</th>
                </tr>
              </thead>
              <tbody>${bodyRows}</tbody>
            </table>
            <div class="ds-er-stamp ${isWinner ? 'winner' : 'loser'}">${stampHtml}</div>
          </div>
        </div>
      `;
    };

    return `${renderTeamBlock(order[0], 0)}${renderTeamBlock(order[1], 1)}`;
  }

  private renderScoreboardTables(board: { alpha: ScoreboardRow[]; bravo: ScoreboardRow[] }): string {
    const renderTeam = (team: 'alpha' | 'bravo', rows: ScoreboardRow[]) => {
      const totalKills = rows.reduce((sum, r) => sum + r.kills, 0);
      const teamLabel = team === 'alpha' ? AZ.scoreboard.alphaShort : AZ.scoreboard.bravoShort;
      return `
        <div class="ds-sb-col ${team}">
          <div class="ds-sb-head">
            <h3>${teamLabel}</h3>
            <span>${AZ.teams[team]}</span>
          </div>
          <table>
            <thead>
              <tr>
                <th class="c-idx">#</th>
                <th class="c-rank">${AZ.scoreboard.colRank}</th>
                <th class="c-name">${AZ.scoreboard.player}</th>
                <th class="c-num">KILL</th>
                <th class="c-num">${AZ.scoreboard.deaths.toUpperCase()}</th>
                <th class="c-ping">${AZ.scoreboard.colPing}</th>
              </tr>
            </thead>
            <tbody>
              ${rows
                .map((r, idx) => {
                  const pingBars = r.isPlayer ? 5 : 3 + (stableHash(`${r.id}:${r.name}`) % 3);
                  return (
                    `<tr class="${r.isPlayer ? 'me' : ''} ${r.alive ? '' : 'dead'}">` +
                      `<td class="c-idx">${idx + 1}</td>` +
                      `<td class="c-rank">${renderRankBadgeSvg(r.rankNumber, 20)}</td>` +
                      `<td class="ds-sb-name"><span>${escapeHtml(r.name)}</span></td>` +
                      `<td class="c-num">${r.kills}</td>` +
                      `<td class="c-num">${r.deaths}</td>` +
                      `<td class="c-ping">${renderPingMeterHtml(pingBars)}</td>` +
                    `</tr>`
                  );
                })
                .join('')}
            </tbody>
          </table>
          <div class="ds-sb-footer">
            <span>${AZ.scoreboard.totalKills}</span>
            <strong>${totalKills}</strong>
          </div>
        </div>
      `;
    };
    return `${renderTeam('alpha', board.alpha)}${renderTeam('bravo', board.bravo)}`;
  }

  private updateWeaponStatPreview(weaponId: PrimaryWeaponId): void {
    const cfg = WEAPONS[weaponId];
    const el = this.root.querySelector('.ds-wpn-stats');
    if (!el) return;

    const rows: readonly [string, number, string][] = [
      [AZ.setup.stats.damage, Math.min(100, (cfg.damage / 120) * 100), String(cfg.damage)],
      [AZ.setup.stats.rpm, Math.min(100, (cfg.rpm / 1100) * 100), `${cfg.rpm}`],
      [
        AZ.setup.stats.accuracy,
        Math.min(100, Math.max(10, (1 - cfg.adsSpreadDeg / 1.0) * 100)),
        cfg.adsSpreadDeg <= 0.05 ? '98%' : cfg.adsSpreadDeg <= 0.12 ? '88%' : '84%',
      ],
      [
        AZ.setup.stats.mag,
        Math.min(100, (cfg.magSize / 35) * 100),
        `${cfg.magSize}/${cfg.reserveAmmo}`,
      ],
    ];

    el.innerHTML = rows
      .map(
        ([label, pct, val]) =>
          `<div class="ds-stat-row"><span>${label}</span><div class="ds-stat-track"><div class="ds-stat-fill" style="width:${pct.toFixed(0)}%"></div></div><strong>${val}</strong></div>`,
      )
      .join('');
  }

  private updateArmoryStats(weaponId: WeaponId): void {
    const cfg = WEAPONS[weaponId];
    const isMeleeOrThrow = cfg.fireMode === 'melee' || cfg.fireMode === 'throwable';
    const isDual = weaponId === 'burulgan' && this.burulganDual;
    const effectiveRpm = isDual ? Math.round(cfg.rpm * 1.45) : cfg.rpm;
    const effectiveMag = isDual ? cfg.magSize * 2 : cfg.magSize;
    const effectiveReserve = isDual ? Math.max(0, cfg.reserveAmmo - cfg.magSize) : cfg.reserveAmmo;
    const rows: readonly [string, number, string][] = [
      [AZ.setup.stats.damage, Math.min(100, (cfg.damage / 120) * 100), String(cfg.damage)],
      [AZ.setup.stats.rpm, Math.min(100, (effectiveRpm / 1600) * 100), isMeleeOrThrow ? '—' : `${effectiveRpm}`],
      [
        AZ.setup.stats.accuracy,
        isMeleeOrThrow ? 100 : Math.min(100, Math.max(10, (1 - cfg.adsSpreadDeg / 1.0) * 100)),
        isMeleeOrThrow ? '—' : cfg.adsSpreadDeg <= 0.05 ? '98%' : isDual ? '78%' : '88%',
      ],
      [
        AZ.setup.stats.mag,
        effectiveMag > 0 ? Math.min(100, (effectiveMag / 66) * 100) : 100,
        effectiveMag > 0 ? `${effectiveMag}/${effectiveReserve}` : '1',
      ],
    ];
    this.armoryStatsEl.innerHTML = rows
      .map(
        ([label, pct, val]) =>
          `<div class="ds-stat-row"><span>${label}</span><div class="ds-stat-track"><div class="ds-stat-fill" style="width:${pct.toFixed(0)}%"></div></div><strong>${val}</strong></div>`,
      )
      .join('');
  }

  private drawRoomMapPlan(): void {
    const ctx = this.roomPlanCanvas.getContext('2d');
    if (!ctx) return;
    const w = this.roomPlanCanvas.width;
    const h = this.roomPlanCanvas.height;
    ctx.clearRect(0, 0, w, h);

    // Blueprint dark-teal background
    ctx.fillStyle = '#0d191d';
    ctx.fillRect(0, 0, w, h);

    // Subtle grid lines
    ctx.strokeStyle = 'rgba(77, 227, 206, 0.08)';
    ctx.lineWidth = 1;
    for (let gx = 0; gx < w; gx += 20) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
    }
    for (let gy = 0; gy < h; gy += 20) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
    }

    const pad = 16;
    const toX = (wx: number) => ((wx - this.map.minX) / this.map.width) * (w - pad * 2) + pad;
    const toY = (wz: number) => ((wz - this.map.minZ) / this.map.depth) * (h - pad * 2) + pad;
    const sx = (w - pad * 2) / this.map.width;
    const sy = (h - pad * 2) / this.map.depth;

    // 3 distinct lane fills
    ctx.fillStyle = 'rgba(237, 232, 220, 0.14)';
    ctx.fillRect(toX(-35), toY(-25), 70 * sx, 15 * sy);
    ctx.fillStyle = 'rgba(31, 92, 99, 0.28)';
    ctx.fillRect(toX(-35), toY(-10), 70 * sx, 20 * sy);
    ctx.fillStyle = 'rgba(168, 72, 42, 0.22)';
    ctx.fillRect(toX(-35), toY(10), 70 * sx, 15 * sy);

    // Walls, penetrable panels & perches
    for (const block of this.map.blocks) {
      if (block.tag === 'floor' || block.tag === 'roof') continue;
      if (block.pos[1] > 4.5 && !block.walkable) continue;
      ctx.fillStyle = block.penetrable
        ? '#f2b632'
        : block.tag === 'sniper-perch'
          ? '#4de3ce'
          : block.tag === 'ramp'
            ? 'rgba(237, 232, 220, 0.45)'
            : 'rgba(237, 232, 220, 0.65)';
      ctx.fillRect(
        toX(block.pos[0] - block.size[0] * 0.5),
        toY(block.pos[2] - block.size[2] * 0.5),
        Math.max(2, block.size[0] * sx),
        Math.max(2, block.size[2] * sy),
      );
    }

    // Spawn markers
    for (const sp of this.map.spawns) {
      const cx = toX(sp.points[1][0]);
      const cy = toY(sp.points[1][2]);
      ctx.fillStyle = sp.team === 'alpha' ? '#4de3ce' : '#ff6b52';
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#0d191d';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(sp.team === 'alpha' ? 'A' : 'B', cx, cy + 0.5);
    }

    // Crisp lane labels
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ede8dc';
    ctx.fillText('NORTH · SALT YARD (60 m)', w * 0.5, toY(-18) + 3);
    ctx.fillStyle = '#a6fff3';
    ctx.fillText('CENTER · CONVEYOR HALL (2 floors)', w * 0.5, toY(0) + 3);
    ctx.fillStyle = '#ffd1c4';
    ctx.fillText('SOUTH · STORAGE CORRIDORS', w * 0.5, toY(18) + 3);

    // Outer frame
    ctx.strokeStyle = 'rgba(242, 182, 50, 0.55)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);
  }

  private cloneSettings(): UserSettings {
    return {
      ...this.settings,
      crosshair: { ...this.settings.crosshair },
      keybinds: { ...this.settings.keybinds },
    };
  }

  private mustGet(selector: string): HTMLElement {
    const el = this.root.querySelector(selector);
    if (!el) throw new Error(`HUD element missing: ${selector}`);
    return el as HTMLElement;
  }

  private bindControls(): void {
    this.resumeBtn.addEventListener('click', () => this.callbacks.onStartOrResume());
    this.mustGet('.ds-btn-poliqon').addEventListener('click', () => this.callbacks.onEnterPoliqon());
    this.mustGet('.ds-poliqon-exit').addEventListener('click', () => this.callbacks.onExitPoliqon());
    this.camModeBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.camModeBtn.addEventListener('mousedown', (e) => e.stopPropagation());
    this.camModeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.callbacks.onCycleCameraMode?.();
    });
    for (const [wId, slotEl] of Object.entries(this.slotCards) as [WeaponId, HTMLElement][]) {
      slotEl.addEventListener('click', (e) => {
        if (!this.poliqonVisible) return;
        e.stopPropagation();
        this.callbacks.onPoliqonSelectWeapon?.(wId);
      });
    }
    this.dualToggleBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.dualToggleBtn.addEventListener('mousedown', (e) => e.stopPropagation());
    this.dualToggleBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (this.dualToggleBtn.textContent?.includes('·')) {
        this.callbacks.onCycleGrenadeVariant?.();
      } else {
        this.callbacks.onToggleBurulganDual?.();
      }
    });
    this.armoryDualSingleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.burulganDual) this.callbacks.onToggleBurulganDual?.();
    });
    this.armoryDualDualBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!this.burulganDual) this.callbacks.onToggleBurulganDual?.();
    });
    this.mustGet('.ds-btn-preview-rankup').addEventListener('click', () => this.callbacks.onPreviewRankUp());
    this.mustGet('.ds-btn-restart').addEventListener('click', () => this.callbacks.onRestartMatch());
    this.mustGet('.ds-btn-back-setup').addEventListener('click', () => this.callbacks.onBackToSetup());
    this.mustGet('.ds-btn-pause-exit').addEventListener('click', () => this.callbacks.onBackToSetup());
    this.mustGet('.ds-ranks-close').addEventListener('click', () => this.ranksModal.classList.add('hidden'));

    // Hub main tabs (Otaq / Silahxana / Rütbələr / Ayarlar)
    this.root.querySelectorAll<HTMLButtonElement>('[data-htab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.htab as 'room' | 'armory' | 'titles' | 'ranks' | 'settings';
        if (!next) return;
        this.activeHubTab = next;
        this.applyHubTabVisibility();
      });
    });

    // Armory preview mode segmented toggle (Xanım + Silah vs Yalnız Silah)
    this.root.querySelectorAll<HTMLButtonElement>('[data-showcase-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.showcaseMode as 'character' | 'weapon' | undefined;
        if (!mode || mode === this.showcaseMode) return;
        this.showcaseMode = mode;
        this.syncShowcaseModeUi();
        this.callbacks.onShowcaseModeChange?.(mode);
      });
    });

    // Armory 6-weapon selector chips
    this.root.querySelectorAll<HTMLButtonElement>('[data-armory-wpn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const wId = btn.dataset.armoryWpn as WeaponId;
        if (!wId) return;
        this.armoryWeaponId = wId;
        this.root.querySelectorAll('[data-armory-wpn]').forEach((b) => b.classList.toggle('active', b === btn));
        this.syncDualUi();
        this.updateArmoryStats(wId);
        this.callbacks.onShowcaseChange(true, wId);
      });
    });

    // Armory 4 signature color quick buttons
    this.root.querySelectorAll<HTMLButtonElement>('[data-armory-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const skinId = btn.dataset.armoryColor;
        if (!skinId) return;
        this.profile.selectedSkinId = skinId;
        this.root.querySelectorAll('[data-armory-color]').forEach((b) => b.classList.toggle('active', b === btn));
        this.callbacks.onSkinSelect(skinId);
        this.refreshProfileUi(this.profile);
      });
    });

    // Armory live animation buttons
    this.root.querySelectorAll<HTMLButtonElement>('[data-armory-anim]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const kind = btn.dataset.armoryAnim as 'fire' | 'reload' | 'inspect';
        if (kind) this.callbacks.onShowcaseAnim(kind);
      });
    });

    // 360° drag-to-rotate + scroll zoom on Armory stage
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    this.armoryStage.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      this.armoryStage.setPointerCapture(e.pointerId);
    });
    this.armoryStage.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      this.callbacks.onShowcaseOrbit(dx * 0.011, dy * 0.008);
    });
    this.armoryStage.addEventListener('pointerup', () => {
      dragging = false;
    });
    this.armoryStage.addEventListener('pointercancel', () => {
      dragging = false;
    });
    this.armoryStage.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.callbacks.onShowcaseZoom(Math.sign(e.deltaY) * 0.08);
      },
      { passive: false },
    );

    // Yellow 12-kill-event test bar buttons inside Poliqon
    this.yellowEventsBar.querySelectorAll<HTMLButtonElement>('[data-kill-evt]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const ev = btn.dataset.killEvt as KillEventId;
        if (ev) this.callbacks.onTriggerKillEvent(ev);
      });
    });

    // Settings tab switching
    const tabBtns = this.root.querySelectorAll<HTMLButtonElement>('[data-stab]');
    const tabPanes = this.root.querySelectorAll<HTMLElement>('[data-spane]');
    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.stab ?? 'game';
        this.activeSettingsTab = target;
        tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.stab === this.activeSettingsTab));
        tabPanes.forEach((p) => p.classList.toggle('hidden', p.dataset.spane !== this.activeSettingsTab));
      });
    });

    // Setup bindings
    const alliesInput = this.mustGet('#ds-setup-allies') as HTMLInputElement;
    const alliesVal = this.mustGet('#ds-setup-allies-val');
    const enemiesInput = this.mustGet('#ds-setup-enemies') as HTMLInputElement;
    const enemiesVal = this.mustGet('#ds-setup-enemies-val');
    const diffSelect = this.mustGet('#ds-setup-diff') as HTMLSelectElement;
    const primarySelect = this.mustGet('#ds-setup-primary') as HTMLSelectElement;

    const emitSetup = () => {
      alliesVal.textContent = String(this.setup.alliesCount);
      enemiesVal.textContent = String(this.setup.enemiesCount);
      this.updateWeaponStatPreview(this.setup.primaryWeapon);
      this.renderLoadoutAndRoom(getRankProgress(this.profile.totalXp).rankNumber);
      this.callbacks.onSetupChange({ ...this.setup });
    };
    this.updateWeaponStatPreview(this.setup.primaryWeapon);

    const callsignInput = this.mustGet('#ds-prof-callsign') as HTMLInputElement;
    const squadInput = this.mustGet('#ds-prof-squad') as HTMLInputElement;
    const emitIdentity = () => {
      const nextCall = callsignInput.value.trim().slice(0, 14) || AZ.playerCallsign;
      const nextSquad = squadInput.value.trim().toUpperCase().slice(0, 6);
      this.profile.callsign = nextCall;
      this.profile.squadTag = nextSquad;
      this.renderLoadoutAndRoom(getRankProgress(this.profile.totalXp).rankNumber);
      this.callbacks.onProfileIdentityChange(nextCall, nextSquad);
    };
    callsignInput.addEventListener('input', emitIdentity);
    squadInput.addEventListener('input', emitIdentity);

    alliesInput.addEventListener('input', () => { this.setup.alliesCount = Number(alliesInput.value); emitSetup(); });
    enemiesInput.addEventListener('input', () => { this.setup.enemiesCount = Number(enemiesInput.value); emitSetup(); });
    diffSelect.addEventListener('change', () => { this.setup.difficulty = diffSelect.value as DifficultyId; emitSetup(); });
    primarySelect.addEventListener('change', () => { this.setup.primaryWeapon = primarySelect.value as PrimaryWeaponId; emitSetup(); });

    const emitSettings = () => {
      this.applyCrosshairStyle();
      this.callbacks.onSettingsChange(this.cloneSettings());
    };

    const bindRange = (id: string, valId: string, fmt: (v: number) => string, apply: (v: number) => void) => {
      const inp = this.mustGet(`#${id}`) as HTMLInputElement;
      const val = this.mustGet(`#${valId}`);
      inp.addEventListener('input', () => {
        const num = Number(inp.value);
        apply(num);
        val.textContent = fmt(num);
        emitSettings();
      });
    };

    bindRange('ds-opt-sens', 'ds-opt-sens-val', (v) => v.toFixed(2), (v) => { this.settings.sensitivity = v; });
    bindRange('ds-opt-sniper', 'ds-opt-sniper-val', (v) => v.toFixed(2), (v) => { this.settings.sniperSensitivity = v; });
    bindRange('ds-opt-fov', 'ds-opt-fov-val', (v) => `${v}°`, (v) => { this.settings.fov = v; });

    bindRange('ds-opt-master', 'ds-opt-master-val', (v) => `${Math.round(v * 100)}%`, (v) => { this.settings.masterVolume = v; });
    bindRange('ds-opt-wpnvol', 'ds-opt-wpnvol-val', (v) => `${Math.round(v * 100)}%`, (v) => { this.settings.weaponsVolume = v; });
    bindRange('ds-opt-ann', 'ds-opt-ann-val', (v) => `${Math.round(v * 100)}%`, (v) => { this.settings.announcerVolume = v; });
    bindRange('ds-opt-amb', 'ds-opt-amb-val', (v) => `${Math.round(v * 100)}%`, (v) => { this.settings.ambientVolume = v; });
    bindRange('ds-opt-mus', 'ds-opt-mus-val', (v) => `${Math.round(v * 100)}%`, (v) => { this.settings.musicVolume = v; });

    bindRange('ds-ch-size', 'ds-ch-size-val', (v) => `${v}px`, (v) => { this.settings.crosshair.size = v; });
    bindRange('ds-ch-thick', 'ds-ch-thick-val', (v) => `${v}px`, (v) => { this.settings.crosshair.thickness = v; });

    const shakeInput = this.mustGet('#ds-opt-shake') as HTMLInputElement;
    shakeInput.addEventListener('change', () => { this.settings.reduceShake = shakeInput.checked; emitSettings(); });
    const flashInput = this.mustGet('#ds-opt-flash') as HTMLInputElement;
    flashInput.addEventListener('change', () => { this.settings.reduceFlash = flashInput.checked; emitSettings(); });
    const gfxSelect = this.mustGet('#ds-opt-gfx') as HTMLSelectElement;
    gfxSelect.addEventListener('change', () => {
      this.settings.graphicsQuality = gfxSelect.value as GraphicsQuality;
      emitSettings();
    });
    const dotInput = this.mustGet('#ds-ch-dot') as HTMLInputElement;
    dotInput.addEventListener('change', () => { this.settings.crosshair.showDot = dotInput.checked; emitSettings(); });

    this.root.querySelectorAll<HTMLButtonElement>('[data-ch-style]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const st = btn.dataset.chStyle as CrosshairStyle | undefined;
        if (!st) return;
        this.settings.crosshair.style = st;
        this.root
          .querySelectorAll('[data-ch-style]')
          .forEach((b) => b.classList.toggle('active', b === btn));
        emitSettings();
      });
    });

    this.root.querySelectorAll<HTMLButtonElement>('[data-ch-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const col = btn.dataset.chColor;
        if (!col) return;
        this.settings.crosshair.color = col;
        this.root.querySelectorAll('[data-ch-color]').forEach((b) => b.classList.toggle('active', b === btn));
        emitSettings();
      });
    });

    this.mustGet('.ds-kb-reset').addEventListener('click', () => {
      this.settings.keybinds = { ...DEFAULT_KEYBINDS };
      this.keybindNoticeEl.textContent = '';
      this.renderKeybindRows();
      emitSettings();
    });
  }

  private buildMarkup(s: UserSettings, setup: MatchSetupOptions): string {
    const chStyleOrder: readonly CrosshairStyle[] = ['dot', 'four_corner', 'classic'];
    const chStyleBtns = chStyleOrder
      .map(
        (st) =>
          `<button type="button" class="ds-ch-style-btn ${s.crosshair.style === st ? 'active' : ''}" data-ch-style="${st}">${AZ.settings.crosshairStyles[st]}</button>`,
      )
      .join('');
    const chSwatches = CROSSHAIR_COLORS.map(
      (c) =>
        `<button type="button" class="ds-ch-swatch ${s.crosshair.color.toLowerCase() === c ? 'active' : ''}" data-ch-color="${c}" style="background:${c}"></button>`,
    ).join('');

    return `
      <div class="ds-lowhp-vignette"></div>
      <div class="ds-damage-vignette">${renderDamageVignetteSvg()}</div>
      <div class="ds-heal-vignette"></div>
      <div class="ds-medkit-bar hidden">
        <div class="ds-medkit-bar-label">${AZ.hud.medkitHealing}</div>
        <div class="ds-medkit-bar-track"><div class="ds-medkit-bar-fill"></div></div>
      </div>
      <div class="ds-dmg-arcs"></div>
      <div class="ds-ready-banner hidden">
        <span class="ds-rb-flare" aria-hidden="true">${renderReadyFlareSvg()}</span>
        <span class="ds-rb-title">${AZ.match.readyForWar}</span>
        <span class="ds-rb-sub">${AZ.match.readySub}</span>
      </div>
      <div class="ds-finalkill-overlay hidden">
        <div class="ds-fk-bar top"></div>
        <div class="ds-fk-title">${AZ.finalKill}</div>
        <div class="ds-fk-bar bottom"></div>
      </div>

      <div class="ds-top-bar hidden">
        <div class="ds-team-chip alpha">
          <span>${AZ.teams.alpha}</span>
          <strong class="ds-score-alpha">0</strong>
        </div>
        <div class="ds-timer-box">
          <div class="ds-match-timer">08:00</div>
          <div class="ds-goal-hint">/ ${MATCH_CONFIG.scoreLimit}</div>
        </div>
        <div class="ds-team-chip bravo">
          <strong class="ds-score-bravo">0</strong>
          <span>${AZ.teams.bravo}</span>
        </div>
      </div>

      <div class="ds-announcer-banner hidden"></div>
      <div class="ds-kill-emblem-pop hidden"></div>
      <canvas class="ds-minimap hidden" width="182" height="132"></canvas>
      <div class="ds-killfeed"></div>

      <button type="button" class="ds-cam-mode-btn hidden" title="${AZ.cameraModes.label}">${AZ.cameraModes.first}</button>

      <div class="ds-poliqon-bar hidden">
        <span class="ds-poliqon-pill">${AZ.poliqon.title}</span>
        <span class="ds-poliqon-hint">${AZ.poliqon.aimHint}</span>
        <button type="button" class="ds-btn-mini ds-poliqon-exit">${AZ.poliqon.exitBtn}</button>
      </div>

      <div class="ds-yellow-events hidden">
        <div class="ds-ye-title">${AZ.poliqon.yellowBarTitle}</div>
        <div class="ds-ye-grid">
          ${(Object.keys(KILL_EVENTS) as KillEventId[])
            .map((id) => {
              const def = KILL_EVENTS[id];
              return `<button type="button" class="ds-ye-btn" data-kill-evt="${id}"><strong>${def.labelAz}</strong><span>+${def.xp} XP</span></button>`;
            })
            .join('')}
        </div>
      </div>

      <div class="ds-target-hp hidden"></div>

      <div class="ds-reflex-overlay hidden" aria-hidden="true">
        <div class="ds-reflex-outer">
          <div class="ds-reflex-frame">
            <svg class="ds-reflex-bezel-svg" viewBox="0 0 740 468" preserveAspectRatio="none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <mask id="ds-reflex-cutout">
                  <rect width="740" height="468" fill="white" />
                  <rect x="44" y="34" width="652" height="378" rx="20" fill="black" />
                </mask>
                <linearGradient id="ds-reflex-metal" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stop-color="#555c64" />
                  <stop offset="28%" stop-color="#2e3339" />
                  <stop offset="56%" stop-color="#1d2025" />
                  <stop offset="82%" stop-color="#41474e" />
                  <stop offset="100%" stop-color="#1a1d21" />
                </linearGradient>
                <pattern id="ds-reflex-grain" width="8" height="468" patternUnits="userSpaceOnUse">
                  <rect x="0" y="0" width="2" height="468" fill="rgba(255,255,255,0.032)" />
                  <rect x="3" y="0" width="2" height="468" fill="rgba(0,0,0,0.09)" />
                </pattern>
              </defs>
              <g mask="url(#ds-reflex-cutout)">
                <rect x="1.5" y="1.5" width="737" height="465" rx="35" fill="url(#ds-reflex-metal)" stroke="#6a727b" stroke-width="2.5" />
                <rect x="1.5" y="1.5" width="737" height="465" rx="35" fill="url(#ds-reflex-grain)" />
                <line x1="38" y1="7" x2="702" y2="7" stroke="rgba(255,255,255,0.32)" stroke-width="2" />
                <line x1="38" y1="461" x2="702" y2="461" stroke="rgba(0,0,0,0.65)" stroke-width="3" />
              </g>
              <rect x="44" y="34" width="652" height="378" rx="20" fill="none" stroke="#101317" stroke-width="5" />
              <rect x="41.5" y="31.5" width="657" height="383" rx="22" fill="none" stroke="rgba(210,224,238,0.28)" stroke-width="1.5" />
            </svg>
            <span class="ds-reflex-bolt tl"></span>
            <span class="ds-reflex-bolt tr"></span>
            <span class="ds-reflex-bolt bl"></span>
            <span class="ds-reflex-bolt br"></span>
            <div class="ds-reflex-glass">
              <div class="ds-reflex-glare"></div>
              <div class="ds-reflex-muzzle-glow"></div>
              <svg class="ds-reflex-reticle-svg" viewBox="0 0 80 80" width="54" height="54" aria-hidden="true">
                <circle cx="40" cy="40" r="14" fill="none" stroke="#ff5e2b" stroke-width="2.2" />
                <line x1="40" y1="20" x2="40" y2="29" stroke="#ff7a33" stroke-width="2.2" stroke-linecap="round" />
                <line x1="40" y1="51" x2="40" y2="60" stroke="#ff7a33" stroke-width="2.2" stroke-linecap="round" />
                <line x1="20" y1="40" x2="29" y2="40" stroke="#ff7a33" stroke-width="2.2" stroke-linecap="round" />
                <line x1="51" y1="40" x2="60" y2="40" stroke="#ff7a33" stroke-width="2.2" stroke-linecap="round" />
                <circle cx="40" cy="40" r="2.4" fill="#ffe299" />
              </svg>
            </div>
            <div class="ds-reflex-base">
              <span class="ds-reflex-screw left"></span>
              <span class="ds-reflex-mark">DS · 1.5×</span>
              <span class="ds-reflex-screw right"></span>
            </div>
          </div>
        </div>
      </div>

      <div class="ds-scope-overlay hidden">
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" class="ds-scope-svg">
          <defs>
            <radialGradient id="ds-scope-vignette" cx="50%" cy="50%" r="48%">
              <stop offset="68%" stop-color="rgba(12,18,22,0)" />
              <stop offset="90%" stop-color="rgba(12,18,22,0.72)" />
              <stop offset="100%" stop-color="rgba(12,18,22,0.98)" />
            </radialGradient>
            <mask id="ds-scope-mask">
              <rect width="1000" height="1000" fill="white" />
              <circle cx="500" cy="500" r="345" fill="black" />
            </mask>
          </defs>
          <rect width="1000" height="1000" fill="#080d10" mask="url(#ds-scope-mask)" />
          <circle cx="500" cy="500" r="345" fill="url(#ds-scope-vignette)" stroke="#1f5c63" stroke-width="5" />
          <line x1="155" y1="500" x2="845" y2="500" stroke="#ede8dc" stroke-width="1.6" stroke-opacity="0.92" />
          <line x1="500" y1="155" x2="500" y2="845" stroke="#ede8dc" stroke-width="1.6" stroke-opacity="0.92" />
          <line x1="500" y1="500" x2="500" y2="845" stroke="#f2b632" stroke-width="2.4" stroke-opacity="0.65" />
          <line x1="420" y1="490" x2="420" y2="510" stroke="#ede8dc" stroke-width="1.6" />
          <line x1="460" y1="493" x2="460" y2="507" stroke="#ede8dc" stroke-width="1.4" />
          <line x1="540" y1="493" x2="540" y2="507" stroke="#ede8dc" stroke-width="1.4" />
          <line x1="580" y1="490" x2="580" y2="510" stroke="#ede8dc" stroke-width="1.6" />
          <line x1="490" y1="540" x2="510" y2="540" stroke="#ede8dc" stroke-width="1.6" />
          <line x1="486" y1="585" x2="514" y2="585" stroke="#f2b632" stroke-width="1.8" />
          <line x1="490" y1="630" x2="510" y2="630" stroke="#ede8dc" stroke-width="1.6" />
          <circle cx="500" cy="500" r="3" fill="#f2b632" />
        </svg>
        <div class="ds-scope-meta">
          <div class="ds-scope-zoom">4× ZOOM</div>
          <div class="ds-breath-wrap">
            <span>${AZ.hud.breath}</span>
            <div class="ds-breath-track"><div class="ds-breath-fill"></div></div>
          </div>
        </div>
      </div>

      <div class="ds-crosshair">
        <span class="ds-ch-bar ds-ch-top"></span>
        <span class="ds-ch-bar ds-ch-bottom"></span>
        <span class="ds-ch-bar ds-ch-left"></span>
        <span class="ds-ch-bar ds-ch-right"></span>
        <span class="ds-ch-corner tl"></span>
        <span class="ds-ch-corner tr"></span>
        <span class="ds-ch-corner bl"></span>
        <span class="ds-ch-corner br"></span>
        <span class="ds-ch-dot"></span>
      </div>

      <div class="ds-hit-marker hidden">
        <span class="ds-hm-seg s1"></span>
        <span class="ds-hm-seg s2"></span>
        <span class="ds-hm-seg s3"></span>
        <span class="ds-hm-seg s4"></span>
      </div>

      <div class="ds-hit-toast hidden"></div>

      <div class="ds-star-hud hidden">
        <div class="ds-streak-pill hidden"></div>
        <div class="ds-star-strip ds-star-bar hidden empty">
          <div class="ds-grand-star hidden"></div>
          <div class="ds-star-row"></div>
        </div>
        <div class="ds-shatter-layer"></div>
      </div>

      <div class="ds-rankup-overlay hidden">
        <div class="ds-rankup-card">
          <div class="ds-rankup-eyebrow">${AZ.ranks.rankUpTitle}</div>
          <div class="ds-rankup-badge"></div>
          <div class="ds-rankup-name"></div>
          <div class="ds-rankup-skin hidden"></div>
        </div>
      </div>

      <div class="ds-hud-bl">
        <div class="ds-prot-badge hidden">${AZ.match.protected}</div>
        <div class="ds-hp-card">
          <div class="ds-hp-head">
            <span>${AZ.hud.hpLabel}</span>
            <strong class="ds-hp-val">100</strong>
          </div>
          <div class="ds-hp-track"><div class="ds-hp-fill"></div></div>
        </div>
        <div class="ds-bl-meta">
          <div class="ds-lane-badge">${AZ.lanes.center}</div>
          <div class="ds-stance-badge">${AZ.stances.standing}</div>
        </div>
      </div>

      <div class="ds-hud-br">
        <div class="ds-weapon-slots">
          <div class="ds-slot active" data-slot="qargi"><kbd>1</kbd> ${AZ.weapons.qargi.name}</div>
          <div class="ds-slot" data-slot="leylek"><kbd>2</kbd> ${AZ.weapons.leylek.name}</div>
          <div class="ds-slot" data-slot="burulgan"><kbd>3</kbd> ${AZ.weapons.burulgan.name}</div>
          <div class="ds-slot" data-slot="caxmaq"><kbd>4</kbd> ${AZ.weapons.caxmaq.name}</div>
          <div class="ds-slot" data-slot="qarmaq"><kbd>5</kbd> ${AZ.weapons.qarmaq.name}</div>
          <div class="ds-slot" data-slot="qumbara"><kbd>6</kbd> ${AZ.weapons.qumbara.name}</div>
          <div class="ds-medkit-badge" data-medkit-slot><kbd>7</kbd> ${AZ.hud.medkitLabel} · 3</div>
          <div class="ds-slot" data-slot="awm"><kbd>8</kbd> ${AZ.weapons.awm.name}</div>
          <div class="ds-grenade-badge">G · 1</div>
        </div>
        <button type="button" class="ds-dual-toggle-btn hidden" title="${AZ.hud.dualToggleSingle}">${AZ.hud.dualToggleSingle}</button>
        <div class="ds-weapon-card">
          <div class="ds-weapon-header">
            <div>
              <div class="ds-weapon-name">${AZ.weapons.qargi.name}</div>
              <div class="ds-weapon-type">${AZ.weapons.qargi.type}</div>
            </div>
            <div class="ds-zoom-badge hidden"></div>
          </div>
          <div class="ds-ammo-row">
            <span class="ds-ammo-mag">30</span>
            <span class="ds-ammo-res">/ 120</span>
          </div>
          <div class="ds-reload-bar hidden">
            <div class="ds-reload-fill"></div>
          </div>
        </div>
      </div>

      <div class="ds-death-overlay hidden">
        <div class="ds-death-box">
          <div class="ds-death-killer"></div>
          <div class="ds-death-timer"></div>
        </div>
      </div>

      <div class="ds-scoreboard-overlay hidden">
        <div class="ds-scoreboard-card">
          <div class="ds-sb-titlebar">
            <h2>${AZ.scoreboard.tableHeader}</h2>
          </div>
          <div class="ds-scoreboard-body ds-sb-grid"></div>
        </div>
      </div>

      <aside class="ds-debug-panel hidden">
        <div class="ds-debug-title">${AZ.debug.title}</div>
        <div class="ds-debug-body"></div>
      </aside>

      <div class="ds-end-overlay hidden">
        <div class="ds-end-card">
          <div class="ds-end-header">
            <div class="ds-end-header-left">
              <div class="ds-eyebrow">${AZ.mapName} · <span class="ds-end-reason"></span></div>
              <h1 class="ds-end-title">${AZ.match.victory}</h1>
            </div>
            <div class="ds-end-header-title">${AZ.match.resultHeader}</div>
            <div class="ds-end-score">40 : 28</div>
          </div>
          <div class="ds-end-board ds-end-stack"></div>
          <div class="ds-end-rewards"></div>
          <div class="ds-end-actions">
            <button class="ds-btn-secondary ds-btn-restart" type="button">${AZ.match.restartShort}</button>
            <button class="ds-btn-metallic ds-btn-back-setup" type="button">${AZ.match.okButton}</button>
          </div>
        </div>
      </div>

      <div class="ds-ranks-modal hidden">
        <div class="ds-ranks-modal-card">
          <div class="ds-ranks-modal-head">
            <h2>${AZ.ranks.title}</h2>
            <button type="button" class="ds-btn-mini ds-ranks-close">${AZ.ranks.close}</button>
          </div>
          <div class="ds-ranks-grid"></div>
        </div>
      </div>

      <div class="ds-pause-overlay setup-mode">
        <div class="ds-lobby-shell">
          <!-- Left sidebar: Operator Rank, Identity, Career & Loadout (setup only) -->
          <aside class="ds-lobby-side">
            <div class="ds-eyebrow">${AZ.mapName} · ${AZ.lobby.offlineNote}</div>
            <h1 class="ds-pause-title">${AZ.gameTitle}</h1>
            <p class="ds-pause-hint hidden">${AZ.pauseHint}</p>
            <div class="ds-loading">${AZ.loading}</div>

            <div class="ds-menu-rank-card"></div>

            <div class="ds-panel-box ds-identity-box">
              <div class="ds-setup-grid">
                <label class="ds-field">
                  <span>${AZ.lobby.callsign}</span>
                  <input id="ds-prof-callsign" type="text" maxlength="14" value="${this.profile.callsign ?? AZ.playerCallsign}" />
                </label>
                <label class="ds-field">
                  <span>${AZ.lobby.squadTag}</span>
                  <input id="ds-prof-squad" type="text" maxlength="6" value="${this.profile.squadTag ?? 'IRON'}" />
                </label>
              </div>
            </div>

            <div class="ds-panel-box ds-lobby-career"></div>
            <div class="ds-panel-box ds-lobby-loadout"></div>
          </aside>

          <!-- Right column: Hub Tabs (Room / Armory / Titles / Ranks / Settings) -->
          <div class="ds-lobby-main">
            <nav class="ds-hub-tabs">
              <button type="button" class="ds-hub-tab active" data-htab="room">${AZ.hubTabs.room}</button>
              <button type="button" class="ds-hub-tab" data-htab="armory">${AZ.hubTabs.armory}</button>
              <button type="button" class="ds-hub-tab" data-htab="titles">${AZ.hubTabs.titles}</button>
              <button type="button" class="ds-hub-tab" data-htab="ranks">${AZ.hubTabs.ranks}</button>
              <button type="button" class="ds-hub-tab" data-htab="settings">${AZ.hubTabs.settings}</button>
            </nav>

            <section class="ds-panel-box ds-hub-titles-panel hidden" data-hpane="titles"></section>

            <section class="ds-panel-box ds-setup-section" data-hpane="room">
              <div class="ds-room-roster"></div>
              <div class="ds-room-plan-wrap">
                <div class="ds-setup-head">
                  <h2>${AZ.roomPlanTitle}</h2>
                  <span>70×50 m · 3 lanes · 6 links</span>
                </div>
                <canvas class="ds-room-plan" width="460" height="220"></canvas>
              </div>
              <div class="ds-setup-head" style="margin-top:10px;">
                <h2>${AZ.setup.title}</h2>
                <span>${AZ.setup.goalLine}</span>
              </div>
              <div class="ds-setup-grid">
                <label class="ds-field">
                  <span>${AZ.setup.allies}: <strong id="ds-setup-allies-val">${setup.alliesCount}</strong></span>
                  <input id="ds-setup-allies" type="range" min="${MATCH_CONFIG.minAllies}" max="${MATCH_CONFIG.maxAllies}" step="1" value="${setup.alliesCount}" />
                </label>
                <label class="ds-field">
                  <span>${AZ.setup.enemies}: <strong id="ds-setup-enemies-val">${setup.enemiesCount}</strong></span>
                  <input id="ds-setup-enemies" type="range" min="${MATCH_CONFIG.minEnemies}" max="${MATCH_CONFIG.maxEnemies}" step="1" value="${setup.enemiesCount}" />
                </label>
                <label class="ds-field">
                  <span>${AZ.setup.difficulty}</span>
                  <select id="ds-setup-diff">
                    <option value="easy" ${setup.difficulty === 'easy' ? 'selected' : ''}>${AZ.difficulty.easy}</option>
                    <option value="medium" ${setup.difficulty === 'medium' ? 'selected' : ''}>${AZ.difficulty.medium}</option>
                    <option value="hard" ${setup.difficulty === 'hard' ? 'selected' : ''}>${AZ.difficulty.hard}</option>
                  </select>
                </label>
                <label class="ds-field">
                  <span>${AZ.setup.primaryWeapon}</span>
                  <select id="ds-setup-primary">
                    <option value="qargi" ${setup.primaryWeapon === 'qargi' ? 'selected' : ''}>${AZ.weapons.qargi.name} — ${AZ.weapons.qargi.type}</option>
                    <option value="burulgan" ${setup.primaryWeapon === 'burulgan' ? 'selected' : ''}>${AZ.weapons.burulgan.name} — ${AZ.weapons.burulgan.type}</option>
                    <option value="awm" ${setup.primaryWeapon === 'awm' ? 'selected' : ''}>${AZ.weapons.awm.name} — ${AZ.weapons.awm.type}</option>
                    <option value="leylek" ${setup.primaryWeapon === 'leylek' ? 'selected' : ''}>${AZ.weapons.leylek.name} — ${AZ.weapons.leylek.type}</option>
                  </select>
                </label>
              </div>
              <div class="ds-wpn-stats"></div>
              <div class="ds-skin-section">
                <span class="ds-skin-title">${AZ.ranks.skinSelect}</span>
                <div class="ds-skin-picker"></div>
              </div>
            </section>

            <section class="ds-armory-panel hidden" data-hpane="armory">
              <div class="ds-armory-weapons">
                <button type="button" class="ds-armory-chip active" data-armory-wpn="qargi"><kbd>1</kbd> ${AZ.weapons.qargi.name}</button>
                <button type="button" class="ds-armory-chip" data-armory-wpn="leylek"><kbd>2</kbd> ${AZ.weapons.leylek.name}</button>
                <button type="button" class="ds-armory-chip" data-armory-wpn="burulgan"><kbd>3</kbd> ${AZ.weapons.burulgan.name}</button>
                <button type="button" class="ds-armory-chip" data-armory-wpn="caxmaq"><kbd>4</kbd> ${AZ.weapons.caxmaq.name}</button>
                <button type="button" class="ds-armory-chip" data-armory-wpn="qarmaq"><kbd>5</kbd> ${AZ.weapons.qarmaq.name}</button>
                <button type="button" class="ds-armory-chip" data-armory-wpn="qumbara"><kbd>6</kbd> ${AZ.weapons.qumbara.name}</button>
                <button type="button" class="ds-armory-chip" data-armory-wpn="awm"><kbd>8</kbd> ${AZ.weapons.awm.name}</button>
              </div>
              <div class="ds-armory-stage">
                <span class="ds-armory-hint">${AZ.armory.dragHint}</span>
              </div>
              <div class="ds-panel-box ds-armory-controls">
                <div class="ds-armory-mode-row">
                  <span class="ds-armory-op-tag">${AZ.headgear.operatorName}</span>
                  <div class="ds-armory-mode-toggle" role="group" aria-label="${AZ.characters.title}">
                    <button type="button" class="ds-btn-mini ds-armory-mode-btn active" data-showcase-mode="character" aria-pressed="true">${AZ.headgear.previewCharacter}</button>
                    <button type="button" class="ds-btn-mini ds-armory-mode-btn" data-showcase-mode="weapon" aria-pressed="false">${AZ.headgear.previewWeaponOnly}</button>
                  </div>
                </div>
                <div class="ds-armory-headgear">
                  <div class="ds-armory-hg-head">
                    <span>${AZ.characters.title}</span>
                  </div>
                  <div class="ds-armory-char-list ds-char-strip"></div>
                </div>
                <div class="ds-armory-headgear">
                  <div class="ds-armory-hg-head">
                    <span>${AZ.headgear.title}</span>
                  </div>
                  <div class="ds-armory-headgear-list ds-hg-strip"></div>
                </div>
                <div class="ds-armory-colors">
                  <span>${AZ.armory.colorsTitle}:</span>
                  ${WEAPON_SKINS.slice(0, 5)
                    .map(
                      (sk) =>
                        `<button type="button" class="ds-armory-swatch ${sk.id === this.profile.selectedSkinId ? 'active' : ''}" data-armory-color="${sk.id}" title="${sk.nameAz}"><i style="background:${sk.swatchCss}"></i>${sk.nameAz}</button>`,
                    )
                    .join('')}
                </div>
                <div class="ds-armory-dual-row hidden">
                  <span>${AZ.armory.dualModeLabel}:</span>
                  <div class="ds-armory-dual-btns">
                    <button type="button" class="ds-btn-mini ds-armory-dual-btn active" data-armory-dual="single">${AZ.armory.dualModeSingle}</button>
                    <button type="button" class="ds-btn-mini ds-armory-dual-btn" data-armory-dual="dual">${AZ.armory.dualModeDual}</button>
                  </div>
                </div>
                <div class="ds-armory-grenade-row hidden">
                  <span>${AZ.armory.grenadeTypeLabel}:</span>
                  <div class="ds-armory-grenade-btns"></div>
                </div>
                <div class="ds-armory-actions">
                  <button type="button" class="ds-btn-mini" data-armory-anim="fire">${AZ.armory.testFire}</button>
                  <button type="button" class="ds-btn-mini" data-armory-anim="reload">${AZ.armory.testReload}</button>
                  <button type="button" class="ds-btn-mini" data-armory-anim="inspect">${AZ.armory.testInspect}</button>
                </div>
                <div class="ds-armory-stats ds-wpn-stats"></div>
              </div>
            </section>

            <section class="ds-panel-box ds-hub-ranks-panel hidden" data-hpane="ranks">
              <div class="ds-setup-head">
                <h2>${AZ.ranks.title}</h2>
                <button type="button" class="ds-btn-mini ds-btn-preview-rankup">${AZ.ranks.previewRankUp}</button>
              </div>
              <div class="ds-ranks-grid ds-hub-ranks-grid"></div>
            </section>

            <section class="ds-panel-box ds-settings-panel hidden" data-hpane="settings">
            <div class="ds-tabs">
              <button type="button" class="ds-tab active" data-stab="game">${AZ.settings.tabs.game}</button>
              <button type="button" class="ds-tab" data-stab="audio">${AZ.settings.tabs.audio}</button>
              <button type="button" class="ds-tab" data-stab="graphics">${AZ.settings.tabs.graphics}</button>
              <button type="button" class="ds-tab" data-stab="crosshair">${AZ.settings.tabs.crosshair}</button>
              <button type="button" class="ds-tab" data-stab="keys">${AZ.settings.tabs.keys}</button>
            </div>

            <div class="ds-tab-pane" data-spane="game">
              <div class="ds-setup-grid">
                <label class="ds-field">
                  <span>${AZ.settings.sensitivity}: <strong id="ds-opt-sens-val">${s.sensitivity.toFixed(2)}</strong></span>
                  <input id="ds-opt-sens" type="range" min="0.2" max="3.0" step="0.05" value="${s.sensitivity}" />
                </label>
                <label class="ds-field">
                  <span>${AZ.settings.sniperSensitivity}: <strong id="ds-opt-sniper-val">${s.sniperSensitivity.toFixed(2)}</strong></span>
                  <input id="ds-opt-sniper" type="range" min="0.1" max="2.0" step="0.05" value="${s.sniperSensitivity}" />
                </label>
                <label class="ds-field">
                  <span>${AZ.settings.fov}: <strong id="ds-opt-fov-val">${s.fov}°</strong></span>
                  <input id="ds-opt-fov" type="range" min="70" max="110" step="1" value="${s.fov}" />
                </label>
              </div>
            </div>

            <div class="ds-tab-pane hidden" data-spane="audio">
              <div class="ds-setup-grid">
                <label class="ds-field">
                  <span>${AZ.settings.masterVolume}: <strong id="ds-opt-master-val">${Math.round(s.masterVolume * 100)}%</strong></span>
                  <input id="ds-opt-master" type="range" min="0" max="1" step="0.05" value="${s.masterVolume}" />
                </label>
                <label class="ds-field">
                  <span>${AZ.settings.weaponsVolume}: <strong id="ds-opt-wpnvol-val">${Math.round(s.weaponsVolume * 100)}%</strong></span>
                  <input id="ds-opt-wpnvol" type="range" min="0" max="1" step="0.05" value="${s.weaponsVolume}" />
                </label>
                <label class="ds-field">
                  <span>${AZ.settings.announcerVolume}: <strong id="ds-opt-ann-val">${Math.round(s.announcerVolume * 100)}%</strong></span>
                  <input id="ds-opt-ann" type="range" min="0" max="1" step="0.05" value="${s.announcerVolume}" />
                </label>
                <label class="ds-field">
                  <span>${AZ.settings.ambientVolume}: <strong id="ds-opt-amb-val">${Math.round(s.ambientVolume * 100)}%</strong></span>
                  <input id="ds-opt-amb" type="range" min="0" max="1" step="0.05" value="${s.ambientVolume}" />
                </label>
                <label class="ds-field">
                  <span>${AZ.settings.musicVolume}: <strong id="ds-opt-mus-val">${Math.round(s.musicVolume * 100)}%</strong></span>
                  <input id="ds-opt-mus" type="range" min="0" max="1" step="0.05" value="${s.musicVolume}" />
                </label>
              </div>
            </div>

            <div class="ds-tab-pane hidden" data-spane="graphics">
              <div class="ds-setup-grid">
                <label class="ds-field">
                  <span>${AZ.settings.graphicsQuality}</span>
                  <select id="ds-opt-gfx">
                    <option value="low" ${s.graphicsQuality === 'low' ? 'selected' : ''}>${AZ.settings.graphics.low}</option>
                    <option value="medium" ${s.graphicsQuality === 'medium' ? 'selected' : ''}>${AZ.settings.graphics.medium}</option>
                    <option value="high" ${s.graphicsQuality === 'high' ? 'selected' : ''}>${AZ.settings.graphics.high}</option>
                  </select>
                </label>
                <div>
                  <label class="ds-check"><input id="ds-opt-shake" type="checkbox" ${s.reduceShake ? 'checked' : ''} /><span>${AZ.settings.reduceShake}</span></label>
                  <label class="ds-check"><input id="ds-opt-flash" type="checkbox" ${s.reduceFlash ? 'checked' : ''} /><span>${AZ.settings.reduceFlash}</span></label>
                </div>
              </div>
            </div>

            <div class="ds-tab-pane hidden" data-spane="crosshair">
              <div class="ds-setup-grid">
                <div class="ds-field ds-ch-style-field">
                  <span>${AZ.settings.crosshairStyle}</span>
                  <div class="ds-ch-style-group">${chStyleBtns}</div>
                </div>
                <div class="ds-field">
                  <span>${AZ.settings.crosshairColor}</span>
                  <div class="ds-ch-swatches">${chSwatches}</div>
                </div>
                <label class="ds-check"><input id="ds-ch-dot" type="checkbox" ${s.crosshair.showDot ? 'checked' : ''} /><span>${AZ.settings.crosshairDot}</span></label>
                <label class="ds-field">
                  <span>${AZ.settings.crosshairSize}: <strong id="ds-ch-size-val">${s.crosshair.size}px</strong></span>
                  <input id="ds-ch-size" type="range" min="4" max="18" step="1" value="${s.crosshair.size}" />
                </label>
                <label class="ds-field">
                  <span>${AZ.settings.crosshairThickness}: <strong id="ds-ch-thick-val">${s.crosshair.thickness}px</strong></span>
                  <input id="ds-ch-thick" type="range" min="1" max="5" step="1" value="${s.crosshair.thickness}" />
                </label>
              </div>
            </div>

            <div class="ds-tab-pane hidden" data-spane="keys">
              <div class="ds-kb-list"></div>
              <div class="ds-kb-foot">
                <span class="ds-kb-notice"></span>
                <button type="button" class="ds-btn-mini ds-kb-reset">${AZ.settings.resetKeys}</button>
              </div>
            </div>
          </section>

          <div class="ds-room-actions">
            <button class="ds-btn-secondary ds-btn-poliqon" type="button">${AZ.poliqon.enterBtn}</button>
            <button class="ds-btn-secondary ds-btn-pause-exit hidden" type="button">${AZ.poliqon.exitBtn}</button>
            <button class="ds-btn-primary ds-btn-start" type="button" disabled>${AZ.startButton}</button>
          </div>
          </div>
        </div>
      </div>
    `;
  }
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}
