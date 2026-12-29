import { isCharacterId, type CharacterId } from './characters';
import { isGrenadeVariantId, type GrenadeVariantId } from './grenades';
import { getHeadgearById, isHeadgearId, type HeadgearId } from './headgear';
import { TITLES, type AmmoTypeId, type ArmorTierId } from './progression';
import { DEFAULT_STARTING_XP } from './ranks';

export const FOUR_STAR_GENERAL_XP = 11_058_000; // Rank 49: General-Polkovnik (4 gold stars)

export const SETTINGS_STORAGE_KEY = 'demir_sahil_settings';
export const PROFILE_STORAGE_KEY = 'demir_sahil_profile';
export const STORAGE_VERSION = 1;
export const PROFILE_STORAGE_VERSION = 4;
const PROFILE_IDB_NAME = 'demir_sahil_db';
const PROFILE_IDB_STORE = 'kv';
const PROFILE_IDB_KEY = 'profile';
const OLD_DEFAULT_MAYOR_XP = 1_902_000;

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

export type SavedCareerSnapshot = Omit<
  PlayerProfile,
  'generalBoostActive' | 'savedCareerSnapshot'
>;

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
  savedAt?: number;
  careerEpoch?: number;
  points?: number;
  ribbons?: number;
  medals?: number;
  masterMedals?: number;
  unlockedTitles?: string[];
  equippedTitles?: string[];
  activeMissionCardId?: string;
  missionTaskCounts?: Record<string, number>;
  completedCardsCount?: number;
  selectedArmorId?: ArmorTierId;
  selectedAmmoId?: AmmoTypeId;
  quickChangeEnabled?: boolean;
  generalBoostActive?: boolean;
  savedCareerSnapshot?: SavedCareerSnapshot | null;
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
  announcerVolume: 0.95,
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
  callsign: 'YOU',
  squadTag: 'IRON',
  savedAt: 0,
  careerEpoch: 1,
  points: 500,
  ribbons: 0,
  medals: 0,
  masterMedals: 0,
  unlockedTitles: [],
  equippedTitles: [],
  activeMissionCardId: 'card_assault',
  missionTaskCounts: {},
  completedCardsCount: 0,
  selectedArmorId: 'standard',
  selectedAmmoId: 'fmj',
  quickChangeEnabled: false,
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

function sanitizeCoreProfile(
  raw: Partial<PlayerProfile> | null | undefined,
): SavedCareerSnapshot {
  const cleanCallsign =
    typeof raw?.callsign === 'string' && raw.callsign.trim().length > 0
      ? raw.callsign.trim().slice(0, 14)
      : (DEFAULT_PROFILE.callsign ?? 'YOU');
  const cleanSquadTag =
    typeof raw?.squadTag === 'string'
      ? raw.squadTag.trim().toUpperCase().slice(0, 6)
      : (DEFAULT_PROFILE.squadTag ?? 'IRON');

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
    savedAt: nonNegInt(raw?.savedAt, 0),
    careerEpoch: Math.max(1, nonNegInt(raw?.careerEpoch, 1)),
    points: nonNegInt(raw?.points, DEFAULT_PROFILE.points ?? 500),
    ribbons: nonNegInt(raw?.ribbons, 0),
    medals: nonNegInt(raw?.medals, 0),
    masterMedals: nonNegInt(raw?.masterMedals, 0),
    unlockedTitles: Array.isArray(raw?.unlockedTitles)
      ? raw.unlockedTitles.filter((x): x is string => typeof x === 'string')
      : [],
    equippedTitles: Array.isArray(raw?.equippedTitles)
      ? raw.equippedTitles.filter((x): x is string => typeof x === 'string')
      : [],
    activeMissionCardId:
      typeof raw?.activeMissionCardId === 'string' && raw.activeMissionCardId.length > 0
        ? raw.activeMissionCardId
        : 'card_assault',
    missionTaskCounts:
      raw?.missionTaskCounts && typeof raw.missionTaskCounts === 'object'
        ? Object.fromEntries(
            Object.entries(raw.missionTaskCounts).filter(
              ([k, v]) => typeof k === 'string' && typeof v === 'number' && Number.isFinite(v) && v >= 0,
            ),
          )
        : {},
    completedCardsCount: nonNegInt(raw?.completedCardsCount, 0),
    selectedArmorId:
      raw?.selectedArmorId === 'reinforced_120' || raw?.selectedArmorId === 'heavy_vest_132'
        ? raw.selectedArmorId
        : 'standard',
    selectedAmmoId: raw?.selectedAmmoId === 'hollow_point' ? 'hollow_point' : 'fmj',
    quickChangeEnabled: Boolean(raw?.quickChangeEnabled),
  };
}

export function sanitizeProfile(raw: Partial<PlayerProfile> | null | undefined): PlayerProfile {
  const core = sanitizeCoreProfile(raw);
  const boostActive = Boolean(raw?.generalBoostActive);
  const rawSnap = raw?.savedCareerSnapshot;
  const savedCareerSnapshot =
    rawSnap && typeof rawSnap === 'object' ? sanitizeCoreProfile(rawSnap) : null;

  return {
    ...core,
    ...(boostActive ? { generalBoostActive: true } : {}),
    ...(savedCareerSnapshot ? { savedCareerSnapshot } : {}),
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

function openProfileIdb(): Promise<IDBDatabase | null> {
  if (typeof globalThis.indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = globalThis.indexedDB.open(PROFILE_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PROFILE_IDB_STORE)) {
          db.createObjectStore(PROFILE_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readProfileFromIdb(): Promise<PlayerProfile | null> {
  const db = await openProfileIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(PROFILE_IDB_STORE, 'readonly');
      const req = tx.objectStore(PROFILE_IDB_STORE).get(PROFILE_IDB_KEY);
      req.onsuccess = () => {
        const env = req.result as Partial<StoredEnvelope<PlayerProfile>> | undefined;
        if (env && env.version === PROFILE_STORAGE_VERSION && env.data && typeof env.data === 'object') {
          resolve(sanitizeProfile(env.data));
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function mirrorProfileToIdb(envelope: StoredEnvelope<PlayerProfile>): void {
  void openProfileIdb().then((db) => {
    if (!db) return;
    try {
      const tx = db.transaction(PROFILE_IDB_STORE, 'readwrite');
      tx.objectStore(PROFILE_IDB_STORE).put(envelope, PROFILE_IDB_KEY);
    } catch {
      // Ignore IndexedDB quota/privacy failures
    }
  });
}

function canSyncDevDisk(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof fetch === 'function' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
  );
}

async function readProfileFromDevDisk(): Promise<PlayerProfile | null> {
  if (!canSyncDevDisk()) return null;
  try {
    const res = await fetch('/__demir_profile', { cache: 'no-store' });
    if (res.status !== 200) return null;
    const env = (await res.json()) as Partial<StoredEnvelope<PlayerProfile>>;
    if (env && env.version === PROFILE_STORAGE_VERSION && env.data && typeof env.data === 'object') {
      return sanitizeProfile(env.data);
    }
    return null;
  } catch {
    return null;
  }
}

function mirrorProfileToDevDisk(envelope: StoredEnvelope<PlayerProfile>): void {
  if (!canSyncDevDisk()) return;
  try {
    void fetch('/__demir_profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(envelope),
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Ignore offline/production disk mirror errors
  }
}

function pickAuthoritativeProfile(candidates: PlayerProfile[]): PlayerProfile {
  let best = candidates[0];
  for (let i = 1; i < candidates.length; i++) {
    const c = candidates[i];
    const cEpoch = c.careerEpoch ?? 1;
    const bEpoch = best.careerEpoch ?? 1;
    if (cEpoch > bEpoch) {
      best = c;
      continue;
    }
    if (cEpoch === bEpoch) {
      const cTime = c.savedAt ?? 0;
      const bTime = best.savedAt ?? 0;
      if (cTime > bTime) {
        best = c;
      } else if (cTime === bTime && c.totalXp > best.totalXp) {
        best = c;
      }
    }
  }
  return best;
}

export function loadProfile(): PlayerProfile {
  try {
    const raw = globalThis.localStorage?.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PROFILE };
    const parsed = JSON.parse(raw) as Partial<StoredEnvelope<PlayerProfile>>;
    if (!parsed || typeof parsed.data !== 'object') {
      return { ...DEFAULT_PROFILE };
    }
    if (parsed.version === PROFILE_STORAGE_VERSION || parsed.version === 3) {
      return sanitizeProfile(parsed.data);
    }
    if (parsed.version === 1 || parsed.version === 2) {
      // Migrate legacy v1/v2 profiles cleanly to v3 (zero-start rank 0).
      // Reset the old Mayor III dev default while keeping player identity & selections.
      const migrated = sanitizeProfile(parsed.data);
      if (migrated.totalXp >= OLD_DEFAULT_MAYOR_XP) {
        migrated.totalXp = 0;
        migrated.totalKills = 0;
        migrated.totalHeadshots = 0;
        migrated.totalStars = 0;
        migrated.matchesPlayed = 0;
        migrated.matchesWon = 0;
        migrated.selectedSkinId = 'duz_standart';
        migrated.selectedHeadgearId = 'helmet';
      }
      migrated.careerEpoch = 1;
      migrated.savedAt = Date.now();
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
    const sanitized = sanitizeProfile(profile);
    if (!sanitized.savedAt || sanitized.savedAt <= 0) {
      sanitized.savedAt = Date.now();
    } else {
      sanitized.savedAt = Math.max(sanitized.savedAt, Date.now());
    }
    const envelope: StoredEnvelope<PlayerProfile> = {
      version: PROFILE_STORAGE_VERSION,
      data: sanitized,
    };
    globalThis.localStorage?.setItem(PROFILE_STORAGE_KEY, JSON.stringify(envelope));
    mirrorProfileToIdb(envelope);
    mirrorProfileToDevDisk(envelope);
    return true;
  } catch {
    return false;
  }
}

export async function hydratePersistentProfile(): Promise<PlayerProfile | null> {
  const local = loadProfile();
  const [idb, disk] = await Promise.all([readProfileFromIdb(), readProfileFromDevDisk()]);
  const candidates: PlayerProfile[] = [local];
  if (idb) candidates.push(idb);
  if (disk) candidates.push(disk);
  if (candidates.length === 1) return null;

  const winner = pickAuthoritativeProfile(candidates);
  const changed =
    winner.totalXp !== local.totalXp ||
    winner.totalKills !== local.totalKills ||
    winner.totalHeadshots !== local.totalHeadshots ||
    winner.totalStars !== local.totalStars ||
    winner.matchesPlayed !== local.matchesPlayed ||
    winner.matchesWon !== local.matchesWon ||
    (winner.careerEpoch ?? 1) !== (local.careerEpoch ?? 1) ||
    winner.selectedSkinId !== local.selectedSkinId ||
    winner.selectedHeadgearId !== local.selectedHeadgearId ||
    winner.selectedCharacterId !== local.selectedCharacterId ||
    winner.selectedGrenadeId !== local.selectedGrenadeId ||
    winner.callsign !== local.callsign ||
    winner.squadTag !== local.squadTag ||
    Boolean(winner.generalBoostActive) !== Boolean(local.generalBoostActive) ||
    (winner.savedCareerSnapshot?.totalXp ?? null) !== (local.savedCareerSnapshot?.totalXp ?? null) ||
    winner.selectedArmorId !== local.selectedArmorId ||
    winner.selectedAmmoId !== local.selectedAmmoId ||
    Boolean(winner.quickChangeEnabled) !== Boolean(local.quickChangeEnabled);

  const envelope: StoredEnvelope<PlayerProfile> = {
    version: PROFILE_STORAGE_VERSION,
    data: sanitizeProfile(winner),
  };
  try {
    globalThis.localStorage?.setItem(PROFILE_STORAGE_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore storage block
  }
  mirrorProfileToIdb(envelope);
  if (!disk || (winner.savedAt ?? 0) > (disk.savedAt ?? 0) || (winner.careerEpoch ?? 1) > (disk.careerEpoch ?? 1)) {
    mirrorProfileToDevDisk(envelope);
  }
  return changed ? sanitizeProfile(winner) : null;
}

export function activateFourStarGeneral(current: PlayerProfile): PlayerProfile {
  const snapshot: SavedCareerSnapshot = current.generalBoostActive && current.savedCareerSnapshot
    ? sanitizeCoreProfile(current.savedCareerSnapshot)
    : sanitizeCoreProfile(current);

  const allTitleIds = TITLES.map((t) => t.id);
  const next: PlayerProfile = {
    ...snapshot,
    totalXp: FOUR_STAR_GENERAL_XP,
    points: Math.max(snapshot.points ?? 0, 99_500),
    ribbons: Math.max(snapshot.ribbons ?? 0, 50),
    medals: Math.max(snapshot.medals ?? 0, 25),
    masterMedals: Math.max(snapshot.masterMedals ?? 0, 15),
    unlockedTitles: allTitleIds,
    equippedTitles: ['assault_3', 'sniper_3', 'support_3'],
    selectedHeadgearId: 'red_beret',
    selectedArmorId: 'heavy_vest_132',
    selectedAmmoId: 'hollow_point',
    quickChangeEnabled: true,
    selectedCharacterId: current.selectedCharacterId ?? snapshot.selectedCharacterId ?? 'ayla',
    selectedSkinId: current.selectedSkinId ?? snapshot.selectedSkinId,
    selectedGrenadeId: current.selectedGrenadeId ?? snapshot.selectedGrenadeId ?? 'f1',
    callsign: current.callsign ?? snapshot.callsign ?? 'YOU',
    squadTag: current.squadTag ?? snapshot.squadTag ?? 'IRON',
    careerEpoch: (current.careerEpoch ?? 1) + 1,
    savedAt: Date.now(),
    generalBoostActive: true,
    savedCareerSnapshot: snapshot,
  };
  saveProfile(next);
  return next;
}

export function restoreSavedCareer(current: PlayerProfile): PlayerProfile {
  if (!current.savedCareerSnapshot) {
    return current;
  }
  const restored = sanitizeCoreProfile(current.savedCareerSnapshot);
  const next: PlayerProfile = {
    ...restored,
    careerEpoch: (current.careerEpoch ?? 1) + 1,
    savedAt: Date.now(),
    generalBoostActive: false,
    savedCareerSnapshot: null,
  };
  saveProfile(next);
  return next;
}

export function resetCareerProfile(current: PlayerProfile): PlayerProfile {
  const next: PlayerProfile = {
    totalXp: 0,
    totalKills: 0,
    totalHeadshots: 0,
    totalStars: 0,
    matchesPlayed: 0,
    matchesWon: 0,
    selectedSkinId: 'duz_standart',
    selectedHeadgearId: 'helmet',
    selectedCharacterId: current.selectedCharacterId ?? 'ayla',
    selectedGrenadeId: current.selectedGrenadeId ?? 'f1',
    callsign: current.callsign ?? 'YOU',
    squadTag: current.squadTag ?? 'IRON',
    careerEpoch: (current.careerEpoch ?? 1) + 1,
    savedAt: Date.now(),
    points: 500,
    ribbons: 0,
    medals: 0,
    masterMedals: 0,
    unlockedTitles: [],
    equippedTitles: [],
    activeMissionCardId: 'card_assault',
    missionTaskCounts: {},
    completedCardsCount: 0,
    selectedArmorId: 'standard',
    selectedAmmoId: 'fmj',
    quickChangeEnabled: false,
    generalBoostActive: false,
    savedCareerSnapshot: null,
  };
  saveProfile(next);
  return next;
}
