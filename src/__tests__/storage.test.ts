import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_STARTING_XP } from '../config/ranks';
import {
  DEFAULT_CROSSHAIR,
  DEFAULT_KEYBINDS,
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  loadProfile,
  loadSettings,
  PROFILE_STORAGE_KEY,
  PROFILE_STORAGE_VERSION,
  resetCareerProfile,
  saveProfile,
  saveSettings,
  SETTINGS_STORAGE_KEY,
  STORAGE_VERSION,
} from '../config/storage';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key: string) => store.get(key) ?? null,
    key: (index: number) => Array.from(store.keys())[index] ?? null,
    removeItem: (key: string) => {
      store.delete(key);
    },
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe('Versioned localStorage settings & player profile', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('round-trips all 5 audio channels, graphics, crosshair, and keybinds while blocking Ctrl crouch', () => {
    const mem = createMemoryStorage();
    vi.stubGlobal('localStorage', mem);

    const saved = saveSettings({
      sensitivity: 9.9,
      sniperSensitivity: 0.01,
      fov: 150,
      reduceShake: true,
      reduceFlash: true,
      graphicsQuality: 'medium',
      masterVolume: 1.5,
      weaponsVolume: 0.7,
      announcerVolume: 2.5,
      ambientVolume: -0.2,
      musicVolume: 0.3,
      crosshair: { style: 'dot', color: '#4de3ce', size: 40, thickness: 0, showDot: false },
      keybinds: { ...DEFAULT_KEYBINDS, crouch: 'ControlLeft', reload: 'KeyE' },
    });
    expect(saved).toBe(true);

    const loaded = loadSettings();
    expect(loaded).toEqual({
      sensitivity: 3.0,
      sniperSensitivity: 0.1,
      fov: 110,
      reduceShake: true,
      reduceFlash: true,
      graphicsQuality: 'medium',
      masterVolume: 1.0,
      weaponsVolume: 0.7,
      announcerVolume: 1.0,
      ambientVolume: 0,
      musicVolume: 0.3,
      crosshair: { style: 'dot', color: '#4de3ce', size: 18, thickness: 1, showDot: false },
      keybinds: { ...DEFAULT_KEYBINDS, crouch: 'KeyC', reload: 'KeyE' },
    });
  });

  it('round-trips player profile XP, stars, selected skin, and selected headgear safely', () => {
    const mem = createMemoryStorage();
    vi.stubGlobal('localStorage', mem);

    expect(DEFAULT_PROFILE.selectedHeadgearId).toBe('helmet');

    saveProfile({
      totalXp: 2450,
      totalKills: 18,
      totalHeadshots: 7,
      totalStars: 19,
      matchesPlayed: 2,
      matchesWon: 1,
      selectedSkinId: 'pas_firtinasi',
      selectedHeadgearId: 'red_beret',
    });
    const loaded = loadProfile();
    expect(loaded.totalXp).toBe(2450);
    expect(loaded.selectedSkinId).toBe('pas_firtinasi');
    expect(loaded.selectedHeadgearId).toBe('red_beret');
  });

  it('sanitizes selectedHeadgearId for missing legacy profiles and invalid values while keeping none', () => {
    const mem = createMemoryStorage();
    vi.stubGlobal('localStorage', mem);

    mem.setItem(
      PROFILE_STORAGE_KEY,
      JSON.stringify({
        version: PROFILE_STORAGE_VERSION,
        data: {
          totalXp: 1_902_000,
          selectedSkinId: 'duz_standart',
        },
      }),
    );
    expect(loadProfile().selectedHeadgearId).toBe('helmet');

    mem.setItem(
      PROFILE_STORAGE_KEY,
      JSON.stringify({
        version: PROFILE_STORAGE_VERSION,
        data: {
          selectedHeadgearId: 'unknown_hat',
        },
      }),
    );
    expect(loadProfile().selectedHeadgearId).toBe('helmet');

    mem.setItem(
      PROFILE_STORAGE_KEY,
      JSON.stringify({
        version: PROFILE_STORAGE_VERSION,
        data: {
          selectedHeadgearId: 'none',
        },
      }),
    );
    expect(loadProfile().selectedHeadgearId).toBe('none');
  });

  it('falls back to defaults on corrupted JSON, invalid crosshair color, or mismatched version', () => {
    const mem = createMemoryStorage();
    vi.stubGlobal('localStorage', mem);

    mem.setItem(SETTINGS_STORAGE_KEY, '{not-valid-json');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);

    mem.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ version: STORAGE_VERSION + 1, data: { fov: 75 } }),
    );
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);

    mem.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({ version: STORAGE_VERSION, data: { crosshair: { color: 'not-hex' } } }),
    );
    expect(loadSettings().crosshair).toEqual(DEFAULT_CROSSHAIR);
  });

  it('migrates v1/v2 profiles cleanly to v3 zero-start while keeping identity and resetting old Mayor III default', () => {
    const mem = createMemoryStorage();
    vi.stubGlobal('localStorage', mem);

    mem.setItem(
      PROFILE_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        data: {
          totalXp: 1_902_000,
          totalKills: 176,
          totalHeadshots: 37,
          totalStars: 180,
          matchesPlayed: 4,
          matchesWon: 2,
          selectedSkinId: 'taktiki_qara',
          callsign: 'Amil',
          squadTag: 'DEV',
          selectedCharacterId: 'nergiz',
          selectedGrenadeId: 'm84',
        },
      }),
    );

    const migrated = loadProfile();
    expect(migrated.totalXp).toBe(DEFAULT_STARTING_XP);
    expect(migrated.totalXp).toBe(0);
    expect(migrated.totalKills).toBe(0);
    expect(migrated.totalHeadshots).toBe(0);
    expect(migrated.totalStars).toBe(0);
    expect(migrated.matchesPlayed).toBe(0);
    expect(migrated.matchesWon).toBe(0);
    expect(migrated.selectedSkinId).toBe('duz_standart');
    expect(migrated.callsign).toBe('Amil');
    expect(migrated.squadTag).toBe('DEV');
    expect(migrated.selectedCharacterId).toBe('nergiz');
    expect(migrated.selectedGrenadeId).toBe('m84');
    expect(migrated.careerEpoch).toBe(1);

    const persisted = JSON.parse(mem.getItem(PROFILE_STORAGE_KEY) || '{}') as { version?: number };
    expect(persisted.version).toBe(PROFILE_STORAGE_VERSION);
  });

  it('preserves earned XP and stats across reloads on v3 and supports explicit career reset with epoch bump', () => {
    const mem = createMemoryStorage();
    vi.stubGlobal('localStorage', mem);

    saveProfile({
      ...DEFAULT_PROFILE,
      totalXp: 4_500,
      totalKills: 22,
      totalHeadshots: 9,
      totalStars: 25,
      matchesPlayed: 3,
      matchesWon: 2,
      callsign: 'Qartal',
      squadTag: 'AZE',
      careerEpoch: 1,
    });

    const reloaded = loadProfile();
    expect(reloaded.totalXp).toBe(4_500);
    expect(reloaded.totalKills).toBe(22);
    expect(reloaded.matchesWon).toBe(2);
    expect(reloaded.callsign).toBe('Qartal');

    const reset = resetCareerProfile(reloaded);
    expect(reset.totalXp).toBe(0);
    expect(reset.totalKills).toBe(0);
    expect(reset.careerEpoch).toBe(2);
    expect(reset.callsign).toBe('Qartal');
    expect(reset.squadTag).toBe('AZE');
    expect(loadProfile().totalXp).toBe(0);
    expect(loadProfile().careerEpoch).toBe(2);
  });

  it('handles throwing localStorage gracefully without crashing', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('Quota/Privacy block');
      },
      setItem: () => {
        throw new Error('Quota/Privacy block');
      },
    });

    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(saveSettings(DEFAULT_SETTINGS)).toBe(false);
    expect(loadProfile()).toEqual(DEFAULT_PROFILE);
    expect(saveProfile(DEFAULT_PROFILE)).toBe(false);
  });
});
