import { isCharacterId, type CharacterId } from './characters';
import { isGrenadeVariantId, type GrenadeVariantId } from './grenades';
import { getHeadgearById, isHeadgearId, type HeadgearId } from './headgear';
import { DEFAULT_STARTING_XP } from './ranks';

export const SETTINGS_STORAGE_KEY = 'demir_sahil_settings';
export const PROFILE_STORAGE_KEY = 'demir_sahil_profile';
export const STORAGE_VERSION = 1;
export const PROFILE_STORAGE_VERSION = 2;

export type GraphicsQuality = 'low' | 'medium' | 'high';
export type CrosshairStyle = 'dot' | 'four_corner' | 'classic';

export interface CrosshairSettings {
  style: CrosshairStyle;
  color: string;
  size: number;
  thickness: number;
  showDot: boolean;
}

export type KeybindAction =
  | 'forward'
  | 'backward'
  | 'left'
  | 'right'
  | 'jump'
  | 'crouch'
  | 'silent'
  | 'reload'
  | 'lastWeapon'
  | 'grenade'
  | 'inspect'
  | 'scoreboard';

export type KeybindMap = Record<KeybindAction, string>;

export interface UserSettings {
  sensitivity: number;
  sniperSensitivity: number;
  fov: number;
  reduceShake: boolean;
  reduceFlash: boolean;
  graphicsQuality: GraphicsQuality;
  masterVolume: number;
  weaponsVolume: number;
  announcerVolume: number;
  ambientVolume: number;
  musicVolume: number;
  crosshair: CrosshairSettings;
  keybinds: KeybindMap;
}

export interface PlayerProfile {
  totalXp: number;
  totalKills: number;
  totalHeadshots: number;
  totalStars: number;
  matchesPlayed: number;
  matchesWon: number;
  selectedSkinId: string;
  selectedHeadgearId: HeadgearId;
  selectedCharacterId?: CharacterId;
  selectedGrenadeId?: GrenadeVariantId;
  callsign?: string;
  squadTag?: string;
}

interface StoredEnvelope<T> {
  version: number;
  data: Partial<T>;
}

export const CROSSHAIR_COLORS: readonly string[] = [
  '#ff3b30',
  '#ede8dc',
  '#4de3ce',
  '#f2b632',
  '#ff5e47',
  '#7cff6b',
];

export const DEFAULT_CROSSHAIR: Readonly<CrosshairSettings> = {
  style: 'four_corner',
  color: '#ff3b30',
  size: 9,
  thickness: 2,
  showDot: true,
};

export const DEFAULT_KEYBINDS: Readonly<KeybindMap> = {
  forward: 'KeyW',
  backward: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  jump: 'Space',
  crouch: 'KeyC',
  silent: 'ShiftLeft',
  reload: 'KeyR',
  lastWeapon: 'KeyQ',
  grenade: 'KeyG',
  inspect: 'KeyF',
  scoreboard: 'Tab',
};

export const DEFAULT_SETTINGS: Readonly<UserSettings> = {
  sensitivity: 1.0,
  sniperSensitivity: 0.65,
  fov: 90,
  reduceShake: false,
  reduceFlash: false,
  graphicsQuality: 'high',
  masterVolume: 0.85,
  weaponsVolume: 0.85,
  announcerVolume: 0.85,
  ambientVolume: 0.55,
  musicVolume: 0.45,
  crosshair: { ...DEFAULT_CROSSHAIR },
  keybinds: { ...DEFAULT_KEYBINDS },
};

export const DEFAULT_PROFILE: Readonly<PlayerProfile> = {
  totalXp: DEFAULT_STARTING_XP,
  totalKills: 0,
  totalHeadshots: 0,
  totalStars: 0,
  matchesPlayed: 0,
  matchesWon: 0,
  selectedSkinId: 'duz_standart',
  selectedHeadgearId: 'helmet',
  selectedCharacterId: 'ayla',
  selectedGrenadeId: 'f1',
  callsign: 'SƏN',
  squadTag: 'SAHİL',
};

export function computeChannelGain(master: number, channel: number): number {
  const m = Number.isFinite(master) ? Math.min(1, Math.max(0, master)) : 0;
  const c = Number.isFinite(channel) ? Math.min(1, Math.max(0, channel)) : 0;
  return m * c;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function nonNegInt(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return Math.floor(value);
}

function sanitizeKeybinds(raw: Partial<KeybindMap> | undefined): KeybindMap {
  const out: KeybindMap = { ...DEFAULT_KEYBINDS };
  if (!raw || typeof raw !== 'object') return out;

  const actions = Object.keys(DEFAULT_KEYBINDS) as KeybindAction[];
  for (const action of actions) {
    const val = raw[action];
    if (typeof val !== 'string' || val.length === 0) continue;
    // Prevent Ctrl+W browser tab closure hazard: never allow Ctrl for crouch.
    if (action === 'crouch' && (val === 'ControlLeft' || val === 'ControlRight')) {
      out[action] = DEFAULT_KEYBINDS.crouch;
      continue;
    }
    out[action] = val;
  }
  return out;
}

function isCrosshairStyle(value: unknown): value is CrosshairStyle {
  return value === 'dot' || value === 'four_corner' || value === 'classic';
}

function sanitizeCrosshair(raw: Partial<CrosshairSettings> | undefined): CrosshairSettings {
  const style = isCrosshairStyle(raw?.style) ? raw.style : DEFAULT_CROSSHAIR.style;
  const color =
    typeof raw?.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color)
      ? raw.color
      : DEFAULT_CROSSHAIR.color;
  return {
    style,
    color,
    size: Math.round(clampNumber(raw?.size, 4, 18, DEFAULT_CROSSHAIR.size)),
    thickness: Math.round(clampNumber(raw?.thickness, 1, 5, DEFAULT_CROSSHAIR.thickness)),
    showDot: typeof raw?.showDot === 'boolean' ? raw.showDot : DEFAULT_CROSSHAIR.showDot,
  };
}

export function sanitizeSettings(raw: Partial<UserSettings> | null | undefined): UserSettings {
  const quality: GraphicsQuality =
    raw?.graphicsQuality === 'low' ||
    raw?.graphicsQuality === 'medium' ||
    raw?.graphicsQuality === 'high'
      ? raw.graphicsQuality
      : DEFAULT_SETTINGS.graphicsQuality;

  return {
    sensitivity: clampNumber(raw?.sensitivity, 0.2, 3.0, DEFAULT_SETTINGS.sensitivity),
    sniperSensitivity: clampNumber(
      raw?.sniperSensitivity,
      0.1,
      2.0,
      DEFAULT_SETTINGS.sniperSensitivity,
    ),
    fov: Math.round(clampNumber(raw?.fov, 70, 110, DEFAULT_SETTINGS.fov)),
    reduceShake:
      typeof raw?.reduceShake === 'boolean' ? raw.reduceShake : DEFAULT_SETTINGS.reduceShake,
    reduceFlash:
      typeof raw?.reduceFlash === 'boolean' ? raw.reduceFlash : DEFAULT_SETTINGS.reduceFlash,
    graphicsQuality: quality,
    masterVolume: clampNumber(raw?.masterVolume, 0, 1, DEFAULT_SETTINGS.masterVolume),
    weaponsVolume: clampNumber(raw?.weaponsVolume, 0, 1, DEFAULT_SETTINGS.weaponsVolume),
    announcerVolume: clampNumber(raw?.announcerVolume, 0, 1, DEFAULT_SETTINGS.announcerVolume),
    ambientVolume: clampNumber(raw?.ambientVolume, 0, 1, DEFAULT_SETTINGS.ambientVolume),
    musicVolume: clampNumber(raw?.musicVolume, 0, 1, DEFAULT_SETTINGS.musicVolume),
    crosshair: sanitizeCrosshair(raw?.crosshair),
    keybinds: sanitizeKeybinds(raw?.keybinds),
  };
}

export function sanitizeProfile(raw: Partial<PlayerProfile> | null | undefined): PlayerProfile {
  const cleanCallsign =
    typeof raw?.callsign === 'string' && raw.callsign.trim().length > 0
      ? raw.callsign.trim().slice(0, 14)
      : (DEFAULT_PROFILE.callsign ?? 'SƏN');
  const cleanSquadTag =
    typeof raw?.squadTag === 'string'
      ? raw.squadTag.trim().toUpperCase().slice(0, 6)
      : (DEFAULT_PROFILE.squadTag ?? 'SAHİL');

  return {
    totalXp: nonNegInt(raw?.totalXp, DEFAULT_PROFILE.totalXp),
    totalKills: nonNegInt(raw?.totalKills, DEFAULT_PROFILE.totalKills),
    totalHeadshots: nonNegInt(raw?.totalHeadshots, DEFAULT_PROFILE.totalHeadshots),
    totalStars: nonNegInt(raw?.totalStars, DEFAULT_PROFILE.totalStars),
    matchesPlayed: nonNegInt(raw?.matchesPlayed, DEFAULT_PROFILE.matchesPlayed),
    matchesWon: nonNegInt(raw?.matchesWon, DEFAULT_PROFILE.matchesWon),
    selectedSkinId:
      typeof raw?.selectedSkinId === 'string' && raw.selectedSkinId.length > 0
        ? raw.selectedSkinId
        : DEFAULT_PROFILE.selectedSkinId,
    selectedHeadgearId: isHeadgearId(raw?.selectedHeadgearId)
      ? getHeadgearById(raw.selectedHeadgearId).id
      : DEFAULT_PROFILE.selectedHeadgearId,
    selectedCharacterId: isCharacterId(raw?.selectedCharacterId)
      ? raw.selectedCharacterId
      : (DEFAULT_PROFILE.selectedCharacterId ?? 'ayla'),
    selectedGrenadeId: isGrenadeVariantId(raw?.selectedGrenadeId)
      ? raw.selectedGrenadeId
      : (DEFAULT_PROFILE.selectedGrenadeId ?? 'f1'),
    callsign: cleanCallsign,
    squadTag: cleanSquadTag,
  };
}

export function loadSettings(): UserSettings {
  try {
    const raw = globalThis.localStorage?.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return sanitizeSettings(null);
    const parsed = JSON.parse(raw) as Partial<StoredEnvelope<UserSettings>>;
    if (!parsed || parsed.version !== STORAGE_VERSION || typeof parsed.data !== 'object') {
      return sanitizeSettings(null);
    }
    return sanitizeSettings(parsed.data);
  } catch {
    return sanitizeSettings(null);
  }
}

export function saveSettings(settings: UserSettings): boolean {
  try {
    const envelope: StoredEnvelope<UserSettings> = {
      version: STORAGE_VERSION,
      data: sanitizeSettings(settings),
    };
    globalThis.localStorage?.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

export function loadProfile(): PlayerProfile {
  try {
    const raw = globalThis.localStorage?.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROFILE };
    const parsed = JSON.parse(raw) as Partial<StoredEnvelope<PlayerProfile>>;
    if (!parsed || typeof parsed.data !== 'object') {
      return { ...DEFAULT_PROFILE };
    }
    if (parsed.version === PROFILE_STORAGE_VERSION) {
      return sanitizeProfile(parsed.data);
    }
    if (parsed.version === 1) {
      // Seamless migration from v1 (20-rank) to v2 (51-rank, starting at Mayor III).
      const migrated = sanitizeProfile(parsed.data);
      migrated.totalXp = Math.max(migrated.totalXp, DEFAULT_STARTING_XP);
      saveProfile(migrated);
      return migrated;
    }
    return { ...DEFAULT_PROFILE };
  } catch {
    return { ...DEFAULT_PROFILE };
  }
}

export function saveProfile(profile: PlayerProfile): boolean {
  try {
    const envelope: StoredEnvelope<PlayerProfile> = {
      version: PROFILE_STORAGE_VERSION,
      data: sanitizeProfile(profile),
    };
    globalThis.localStorage?.setItem(PROFILE_STORAGE_KEY, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}
