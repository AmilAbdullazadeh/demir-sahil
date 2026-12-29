export type CharacterId = 'ayla' | 'tural' | 'nergiz';

export interface CharacterSpec {
  readonly id: CharacterId;
  readonly nameAz: string;
  readonly roleAz: string;
  readonly titleAz: string;
  readonly modelUrl: string;
  readonly headgearAnchorPos: readonly [number, number, number];
  readonly headgearAnchorScale: readonly [number, number, number];
  readonly hasNativeBeret: boolean;
  readonly backpackPatchPos: readonly [number, number, number] | null;
  readonly weaponHeightOffset: number;
}

export const CHARACTER_ORDER: readonly CharacterId[] = ['ayla', 'tural', 'nergiz'];

export const CHARACTERS: Record<CharacterId, CharacterSpec> = {
  ayla: {
    id: 'ayla',
    nameAz: 'AYLA',
    roleAz: 'Kəşfiyyatçı',
    titleAz: 'AYLA · Kəşfiyyatçı',
    modelUrl: './models/ayla.glb',
    headgearAnchorPos: [0, 1.592, 0.048],
    headgearAnchorScale: [1.04, 1.02, 1.04],
    hasNativeBeret: true,
    backpackPatchPos: [0, 1.35, -0.209],
    weaponHeightOffset: 0,
  },
  tural: {
    id: 'tural',
    nameAz: 'TURAL',
    roleAz: 'Hücumçu',
    titleAz: 'TURAL · Hücumçu',
    modelUrl: './models/tural.glb',
    headgearAnchorPos: [0, 1.725, 0.012],
    headgearAnchorScale: [1.02, 1.04, 1.06],
    hasNativeBeret: false,
    backpackPatchPos: [0, 1.36, -0.402],
    weaponHeightOffset: 0.06,
  },
  nergiz: {
    id: 'nergiz',
    nameAz: 'NƏRGİZ',
    roleAz: 'Xüsusi Təyinatlı',
    titleAz: 'NƏRGİZ · Xüsusi Təyinatlı',
    modelUrl: './models/nergiz.glb',
    headgearAnchorPos: [0, 1.622, -0.002],
    headgearAnchorScale: [0.88, 0.9, 0.88],
    hasNativeBeret: false,
    backpackPatchPos: null,
    weaponHeightOffset: -0.01,
  },
};

export const CHARACTER_LIST: readonly CharacterSpec[] = CHARACTER_ORDER.map((id) => CHARACTERS[id]);

export function isCharacterId(value: unknown): value is CharacterId {
  return value === 'ayla' || value === 'tural' || value === 'nergiz';
}

export function getCharacterById(id: CharacterId): CharacterSpec {
  return CHARACTERS[id] ?? CHARACTERS.ayla;
}
