export const MIN_BASAMAK = 0;
export const MAX_BASAMAK = 12;
export const DEFAULT_BASAMAK = 12;

export interface RealismStageFlags {
  stage: number;
  displacement: boolean;      // >= 1
  detailedModels: boolean;    // >= 2
  instancing: boolean;        // >= 3
  normalMaps: boolean;        // >= 4
  pbrMaps: boolean;           // >= 5
  shadows: boolean;           // >= 6
  ambientOcclusion: boolean;  // >= 7
  hdriIbl: boolean;           // >= 8
  atmosphericFog: boolean;    // >= 9
  particles: boolean;         // >= 10
  bloom: boolean;             // >= 11
  colorGrading: boolean;      // >= 12
}

/**
 * Resolves cumulative realism feature flags for a BASAMAK stage (0..12).
 * Out-of-range or non-finite values are safely clamped to valid bounds.
 */
export function getRealismStageFlags(stage: number): RealismStageFlags {
  const clamped = Number.isFinite(stage)
    ? Math.max(MIN_BASAMAK, Math.min(MAX_BASAMAK, Math.round(stage)))
    : DEFAULT_BASAMAK;

  return {
    stage: clamped,
    displacement: clamped >= 1,
    detailedModels: clamped >= 2,
    instancing: clamped >= 3,
    normalMaps: clamped >= 4,
    pbrMaps: clamped >= 5,
    shadows: clamped >= 6,
    ambientOcclusion: clamped >= 7,
    hdriIbl: clamped >= 8,
    atmosphericFog: clamped >= 9,
    particles: clamped >= 10,
    bloom: clamped >= 11,
    colorGrading: clamped >= 12,
  };
}

/**
 * Reads an optional `?basamak=0..12` query parameter from the current URL.
 * Falls back to DEFAULT_BASAMAK outside browser environments or on invalid values.
 */
export function parseInitialBasamak(): number {
  if (typeof window === 'undefined') {
    return DEFAULT_BASAMAK;
  }
  const raw = new URLSearchParams(window.location.search).get('basamak');
  if (raw === null || raw.trim() === '') {
    return DEFAULT_BASAMAK;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_BASAMAK;
  }
  return Math.max(MIN_BASAMAK, Math.min(MAX_BASAMAK, Math.round(parsed)));
}
