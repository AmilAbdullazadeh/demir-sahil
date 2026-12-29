export type SurfaceType = 'salt' | 'metal' | 'concrete' | 'wood';

/**
 * Core visual palette for DEMIR SAHIL (original industrial salt-plant identity).
 */
export const PALETTE = {
  saltWhite: 0xede8dc,
  rust: 0xa8482a,
  sea: 0x1f5c63,
  signalYellow: 0xf2b632,

  // Supporting graybox shades
  concreteLight: 0xc8c3b8,
  concreteMid: 0x9aa09e,
  concreteDark: 0x676d70,
  steelDark: 0x3b4248,
  steelMid: 0x5d676f,
  woodCrate: 0x9b7a52,
  saltShadow: 0xd8d1c1,
  penetrableTint: 0x4b747a,

  // Midday coastal atmosphere
  skyTop: 0x6fa8be,
  skyHorizon: 0xdfe9e6,
  sunColor: 0xfff4d8,
  hemiSky: 0xdceef5,
  hemiGround: 0xa89f8d,
  fogColor: 0xd9e4e2,

  // Targets & feedback
  visorGlass: 0x6fd0e8,
  visorFrame: 0x1d262b,
  tracerQargi: 0xffe484,
  tracerLeylek: 0xe8f6ff,
} as const;

export const SURFACE_COLORS: Record<SurfaceType, number> = {
  salt: PALETTE.saltWhite,
  metal: PALETTE.signalYellow,
  concrete: 0xb7b2a6,
  wood: PALETTE.woodCrate,
};

export interface MaterialSpec {
  color: number;
  roughness: number;
  metalness: number;
}

export const MAP_MATERIALS: Record<string, MaterialSpec> = {
  saltFloor: { color: PALETTE.saltWhite, roughness: 0.94, metalness: 0.02 },
  saltMound: { color: PALETTE.saltShadow, roughness: 0.96, metalness: 0.0 },
  concreteFloor: { color: PALETTE.concreteLight, roughness: 0.88, metalness: 0.04 },
  concreteDarkFloor: { color: PALETTE.concreteDark, roughness: 0.9, metalness: 0.06 },
  concreteWall: { color: PALETTE.concreteMid, roughness: 0.86, metalness: 0.05 },
  perimeterWall: { color: PALETTE.concreteLight, roughness: 0.9, metalness: 0.04 },
  rust: { color: PALETTE.rust, roughness: 0.72, metalness: 0.35 },
  sea: { color: PALETTE.sea, roughness: 0.58, metalness: 0.38 },
  signalYellow: { color: PALETTE.signalYellow, roughness: 0.45, metalness: 0.18 },
  steelDark: { color: PALETTE.steelDark, roughness: 0.48, metalness: 0.65 },
  wood: { color: PALETTE.woodCrate, roughness: 0.85, metalness: 0.04 },
  penetrableMetal: { color: PALETTE.penetrableTint, roughness: 0.52, metalness: 0.42 },
  penetrableWood: { color: 0xb18c5d, roughness: 0.82, metalness: 0.04 },
};
