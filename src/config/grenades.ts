export type GrenadeVariantId = 'f1' | 'rgd5' | 'm84' | 'm18' | 'm14';
export type GrenadeEffectKind = 'frag' | 'flash' | 'smoke' | 'thermite';

export interface GrenadeSpec {
  readonly id: GrenadeVariantId;
  readonly nodeName: string;
  readonly nameAz: string;
  readonly typeAz: string;
  readonly fullNameAz: string;
  readonly effect: GrenadeEffectKind;
  readonly swatchCss: string;
}

export const GRENADE_ORDER: readonly GrenadeVariantId[] = ['f1', 'rgd5', 'm84', 'm18', 'm14'];

export const GRENADES: Record<GrenadeVariantId, GrenadeSpec> = {
  f1: {
    id: 'f1',
    nodeName: 'Grenade_f1',
    nameAz: 'F1',
    typeAz: 'Qəlpəli',
    fullNameAz: 'F1 · Qəlpəli',
    effect: 'frag',
    swatchCss: 'linear-gradient(135deg, #5e6642, #383e26)',
  },
  rgd5: {
    id: 'rgd5',
    nodeName: 'Grenade_rgd5',
    nameAz: 'RGD-5',
    typeAz: 'Hücum',
    fullNameAz: 'RGD-5 · Hücum',
    effect: 'frag',
    swatchCss: 'linear-gradient(135deg, #8b8248, #504a26)',
  },
  m84: {
    id: 'm84',
    nodeName: 'Grenade_m84',
    nameAz: 'M84',
    typeAz: 'İşıq-Səs',
    fullNameAz: 'M84 · İşıq-Səs',
    effect: 'flash',
    swatchCss: 'linear-gradient(135deg, #e0f4ff, #50606b)',
  },
  m18: {
    id: 'm18',
    nodeName: 'Grenade_m18',
    nameAz: 'M18',
    typeAz: 'Tüstü',
    fullNameAz: 'M18 · Tüstü',
    effect: 'smoke',
    swatchCss: 'linear-gradient(135deg, #adb5b0, #556158)',
  },
  m14: {
    id: 'm14',
    nodeName: 'Grenade_m14',
    nameAz: 'M14',
    typeAz: 'Termit',
    fullNameAz: 'M14 · Termit',
    effect: 'thermite',
    swatchCss: 'linear-gradient(135deg, #c94c38, #632318)',
  },
};

export const GRENADE_LIST: readonly GrenadeSpec[] = GRENADE_ORDER.map((id) => GRENADES[id]);

export function isGrenadeVariantId(value: unknown): value is GrenadeVariantId {
  return (
    value === 'f1' ||
    value === 'rgd5' ||
    value === 'm84' ||
    value === 'm18' ||
    value === 'm14'
  );
}

export function getGrenadeById(id: GrenadeVariantId): GrenadeSpec {
  return GRENADES[id] ?? GRENADES.f1;
}

export function getNextGrenadeVariantId(current: GrenadeVariantId): GrenadeVariantId {
  const idx = GRENADE_ORDER.indexOf(current);
  return GRENADE_ORDER[(idx + 1) % GRENADE_ORDER.length];
}
