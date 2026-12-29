import type { StarEffect, StarVariant } from '../config/killSystem';
import {
  getRankMeta,
  MAX_RANK,
  MIN_RANK,
  WEAPON_SKINS,
  type RankTierVisual,
} from '../config/ranks';

/**
 * Generates an original inline SVG rank emblem for all 51 DƏMİR SAHİL ranks (0..50).
 * Metallic beveled square plates with subtly distinct geometric motifs:
 *   - recruit (0):  maritime helm & compass-diamond crest (no skull)
 *   - bars (1-4):   1-4 chamfered silver bars
 *   - chevron (5-16): 1-3 V-chevrons + top-right diamond pips (gold on 7, 11, 16)
 *   - diamond (17-30): 1-3 faceted vertical lozenge-diamonds + pips (gold on 20, 25, 30)
 *   - rosette (31-45): 1-3 8-point compass-rosettes + pips (gold on 35, 40, 45)
 *   - star (46-50): 1-5 6-point faceted star-crests with diamond cores
 */
export function renderRankBadgeSvg(rankNumber: number, size = 32): string {
  const meta = getRankMeta(rankNumber);
  const v = meta.visual;

  const frame = `
    <rect x="2" y="2" width="36" height="36" rx="4.5"
      fill="${v.primaryColor}" stroke="${v.borderColor}" stroke-width="2.2"/>
    <rect x="5" y="5" width="30" height="30" rx="2.8"
      fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="1"/>
  `;

  let inner = '';
  switch (v.family) {
    case 'recruit':
      inner = renderRecruitHelm(v.secondaryColor);
      break;
    case 'bars':
      inner = renderBars(v.symbolCount, v.secondaryColor);
      break;
    case 'chevron':
      inner = renderChevrons(v.symbolCount, v.secondaryColor, v.pips > 0);
      break;
    case 'diamond':
      inner = renderDiamonds(v.symbolCount, v.secondaryColor, v.gold);
      break;
    case 'rosette':
      inner = renderRosettes(v.symbolCount, v.secondaryColor, v.gold);
      break;
    case 'star':
      inner = renderGeneralStars(v.symbolCount, v.secondaryColor);
      break;
  }

  const pips = v.pips > 0 ? renderCornerDiamondPips(v.pips, v.gold ? '#ffd85e' : '#ffffff') : '';

  return `<svg class="ds-rank-svg" width="${size}" height="${size}" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg" aria-label="${meta.title}">${frame}${inner}${pips}</svg>`;
}

function renderRecruitHelm(color: string): string {
  // Original maritime compass-diamond & helm ring (no skull)
  return `
    <circle cx="20" cy="20" r="8.5" fill="none" stroke="${color}" stroke-width="2.2"/>
    <line x1="20" y1="8.5" x2="20" y2="31.5" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/>
    <line x1="8.5" y1="20" x2="31.5" y2="20" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/>
    <polygon points="20,14 25,20 20,26 15,20" fill="${color}" stroke="#1f2529" stroke-width="1"/>
  `;
}

function renderBars(count: number, color: string): string {
  const gap = 5.2;
  const barH = 3.2;
  const barW = 20;
  const startY = 20 - ((count - 1) * gap) / 2 - barH / 2;
  const parts: string[] = [];
  for (let i = 0; i < count; i++) {
    const y = startY + i * gap;
    parts.push(
      `<polygon points="10,${y + barH * 0.5} 12,${y} ${10 + barW - 2},${y} ${10 + barW},${y + barH * 0.5} ${10 + barW - 2},${y + barH} 12,${y + barH}" fill="${color}"/>`,
    );
  }
  return parts.join('');
}

function renderChevrons(count: number, color: string, shiftDown: boolean): string {
  const parts: string[] = [];
  const step = 5.2;
  const yOffset = shiftDown ? 2.4 : 0;
  const baseY = 20 + yOffset + ((count - 1) * step) / 2;
  for (let i = 0; i < count; i++) {
    const y = baseY - i * step;
    parts.push(
      `<polyline points="10,${y - 4.2} 20,${y + 2.8} 30,${y - 4.2}" fill="none" stroke="${color}" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/>`,
    );
  }
  return parts.join('');
}

function lozenge(cx: number, cy: number, rx: number, ry: number, fill: string, core: string): string {
  return `
    <polygon points="${cx},${cy - ry} ${cx + rx},${cy} ${cx},${cy + ry} ${cx - rx},${cy}"
      fill="${fill}" stroke="#0b1f33" stroke-width="1"/>
    <polygon points="${cx},${cy - ry * 0.45} ${cx + rx * 0.45},${cy} ${cx},${cy + ry * 0.45} ${cx - rx * 0.45},${cy}"
      fill="${core}" opacity="0.72"/>
  `;
}

function renderDiamonds(count: number, color: string, gold: boolean): string {
  const core = gold ? '#fff6c2' : '#7ec2ff';
  if (count === 1) return lozenge(20, 21, 7.2, 9.2, color, core);
  if (count === 2) {
    return (
      lozenge(13.5, 22, 5.2, 7.4, color, core) +
      lozenge(26.5, 22, 5.2, 7.4, color, core)
    );
  }
  // Pyramid of 3
  return (
    lozenge(20, 14.5, 4.4, 5.8, color, core) +
    lozenge(13.5, 25, 4.4, 5.8, color, core) +
    lozenge(26.5, 25, 4.4, 5.8, color, core)
  );
}

function rosette8(cx: number, cy: number, rOut: number, rIn: number, fill: string, core: string): string {
  const pts: string[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8 - Math.PI / 2;
    const r = i % 2 === 0 ? rOut : rIn;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`);
  }
  return `
    <polygon points="${pts.join(' ')}" fill="${fill}" stroke="#0c262a" stroke-width="0.9" stroke-linejoin="round"/>
    <polygon points="${cx},${cy - rIn * 0.72} ${cx + rIn * 0.72},${cy} ${cx},${cy + rIn * 0.72} ${cx - rIn * 0.72},${cy}"
      fill="${core}" opacity="0.88"/>
  `;
}

function renderRosettes(count: number, color: string, gold: boolean): string {
  const core = gold ? '#fff7c4' : '#4de3ce';
  if (count === 1) return rosette8(20, 21.5, 9.8, 4.0, color, core);
  if (count === 2) {
    return (
      rosette8(12.6, 22.5, 6.6, 2.7, color, core) +
      rosette8(27.4, 22.5, 6.6, 2.7, color, core)
    );
  }
  // Triangle of 3
  return (
    rosette8(20, 14.5, 5.5, 2.3, color, core) +
    rosette8(12.8, 25.5, 5.5, 2.3, color, core) +
    rosette8(27.2, 25.5, 5.5, 2.3, color, core)
  );
}

function star6(cx: number, cy: number, rOut: number, rIn: number, fill: string): string {
  const pts: string[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6 - Math.PI / 2;
    const r = i % 2 === 0 ? rOut : rIn;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`);
  }
  return `
    <polygon points="${pts.join(' ')}" fill="${fill}" stroke="#3d1208" stroke-width="0.9" stroke-linejoin="round"/>
    <polygon points="${cx},${cy - rIn * 0.7} ${cx + rIn * 0.7},${cy} ${cx},${cy + rIn * 0.7} ${cx - rIn * 0.7},${cy}"
      fill="#fff8d6" opacity="0.9"/>
  `;
}

function renderGeneralStars(count: number, color: string): string {
  if (count === 1) return star6(20, 20, 9.8, 4.4, color);
  if (count === 2) return star6(13, 20, 6.8, 3.0, color) + star6(27, 20, 6.8, 3.0, color);
  if (count === 3) {
    return (
      star6(20, 13.5, 5.8, 2.6, color) +
      star6(12.8, 25.5, 5.8, 2.6, color) +
      star6(27.2, 25.5, 5.8, 2.6, color)
    );
  }
  if (count === 4) {
    return (
      star6(13.2, 13.5, 5.4, 2.4, color) +
      star6(26.8, 13.5, 5.4, 2.4, color) +
      star6(13.2, 26.5, 5.4, 2.4, color) +
      star6(26.8, 26.5, 5.4, 2.4, color)
    );
  }
  // 5-star marshal cluster
  return (
    star6(20, 11.8, 4.6, 2.0, color) +
    star6(11.4, 18.8, 4.5, 2.0, color) +
    star6(28.6, 18.8, 4.5, 2.0, color) +
    star6(14.6, 28.4, 4.5, 2.0, color) +
    star6(25.4, 28.4, 4.5, 2.0, color)
  );
}

function renderCornerDiamondPips(count: number, color: string): string {
  const parts: string[] = [];
  const spacing = 4.6;
  const rightX = 32.8;
  const cy = 9.0;
  for (let i = 0; i < count; i++) {
    const cx = rightX - i * spacing;
    parts.push(
      `<polygon points="${cx},${cy - 2.2} ${cx + 2.0},${cy} ${cx},${cy + 2.2} ${cx - 2.0},${cy}" fill="${color}" stroke="rgba(0,0,0,0.65)" stroke-width="0.6"/>`,
    );
  }
  return parts.join('');
}

let medalUidCounter = 0;

interface FacetedStarPalette {
  readonly litBright: string;
  readonly litMid: string;
  readonly shadeMid: string;
  readonly shadeDeep: string;
  readonly stroke: string;
  readonly ridge: string;
  readonly shadow: string;
}

const KILL_STAR_PALETTES: Record<StarVariant, FacetedStarPalette> = {
  white: {
    litBright: '#ffffff',
    litMid: '#dde3e8',
    shadeMid: '#8e9aa4',
    shadeDeep: '#4e5862',
    stroke: '#1b2228',
    ridge: '#ffffff',
    shadow: 'rgba(0,0,0,0.68)',
  },
  gold: {
    litBright: '#fff6b8',
    litMid: '#ffd043',
    shadeMid: '#c87e0e',
    shadeDeep: '#744102',
    stroke: '#361c00',
    ridge: '#fffbe6',
    shadow: 'rgba(0,0,0,0.72)',
  },
  turquoise: {
    litBright: '#c2fff7',
    litMid: '#3ee8d2',
    shadeMid: '#187c82',
    shadeDeep: '#0a3e46',
    stroke: '#061c20',
    ridge: '#e6fffb',
    shadow: 'rgba(0,0,0,0.68)',
  },
  red: {
    litBright: '#ffd1a8',
    litMid: '#ff6642',
    shadeMid: '#b5391a',
    shadeDeep: '#681a08',
    stroke: '#2e0a04',
    ridge: '#ffe8d1',
    shadow: 'rgba(0,0,0,0.68)',
  },
  duotone: {
    litBright: '#fff4b0',
    litMid: '#ffcf45',
    shadeMid: '#c47e10',
    shadeDeep: '#734003',
    stroke: '#121c20',
    ridge: '#fff9db',
    shadow: 'rgba(0,0,0,0.68)',
  },
  twin: {
    litBright: '#ffffff',
    litMid: '#e4e8ec',
    shadeMid: '#94a0aa',
    shadeDeep: '#525d66',
    stroke: '#1a2024',
    ridge: '#ffffff',
    shadow: 'rgba(0,0,0,0.7)',
  },
  grand: {
    litBright: '#fffbd0',
    litMid: '#ffde54',
    shadeMid: '#d6860c',
    shadeDeep: '#7e4002',
    stroke: '#381900',
    ridge: '#ffffff',
    shadow: 'rgba(0,0,0,0.76)',
  },
};

function buildStar5GradientDefs(prefix: string, p: FacetedStarPalette): string {
  return `
    <linearGradient id="${prefix}-lit" x1="15%" y1="5%" x2="85%" y2="95%">
      <stop offset="0%" stop-color="${p.litBright}"/>
      <stop offset="52%" stop-color="${p.litMid}"/>
      <stop offset="100%" stop-color="${p.shadeMid}"/>
    </linearGradient>
    <linearGradient id="${prefix}-shd" x1="10%" y1="10%" x2="90%" y2="90%">
      <stop offset="0%" stop-color="${p.shadeMid}"/>
      <stop offset="58%" stop-color="${p.shadeDeep}"/>
      <stop offset="100%" stop-color="${p.stroke}"/>
    </linearGradient>
  `;
}

/**
 * Generates an iconic 80s-90s raised-ridge 10-facet 3D 5-pointed star SVG
 * with bright specular left facets, deep shadowed right facets, and crisp bevel edges.
 */
function renderFacetedStar5(
  cx: number,
  cy: number,
  rOut: number,
  rIn: number,
  palette: FacetedStarPalette,
  gradPrefix: string,
  angleOffset = -Math.PI / 2,
  splitDuotoneRight?: FacetedStarPalette,
  splitGradPrefix?: string,
): string {
  const facets: string[] = [];
  const outlinePts: string[] = [];
  const ridges: string[] = [];
  const valleys: string[] = [];

  for (let i = 0; i < 5; i++) {
    const aTip = angleOffset + (i * Math.PI * 2) / 5;
    const aLeft = aTip - Math.PI / 5;
    const aRight = aTip + Math.PI / 5;

    const tx = cx + Math.cos(aTip) * rOut;
    const ty = cy + Math.sin(aTip) * rOut;
    const lx = cx + Math.cos(aLeft) * rIn;
    const ly = cy + Math.sin(aLeft) * rIn;
    const rx = cx + Math.cos(aRight) * rIn;
    const ry = cy + Math.sin(aRight) * rIn;

    outlinePts.push(`${lx.toFixed(2)},${ly.toFixed(2)}`);
    outlinePts.push(`${tx.toFixed(2)},${ty.toFixed(2)}`);

    const useRight =
      splitDuotoneRight && splitGradPrefix && Math.cos(aTip) > 0.08;
    const activeGrad = useRight ? splitGradPrefix! : gradPrefix;
    const activePal = useRight ? splitDuotoneRight! : palette;

    // Every single arm splits straight down its center ridge into a bright lit
    // specular half-facet and a deep shadowed half-facet.
    const leftFill = i === 1 || i === 2 ? `url(#${activeGrad}-shd)` : `url(#${activeGrad}-lit)`;
    const rightFill = i === 1 || i === 2 ? `url(#${activeGrad}-lit)` : `url(#${activeGrad}-shd)`;

    // Top-left lighting makes top/upper-left ridges pop brightly.
    facets.push(
      `<polygon points="${cx.toFixed(2)},${cy.toFixed(2)} ${lx.toFixed(2)},${ly.toFixed(2)} ${tx.toFixed(2)},${ty.toFixed(2)}" fill="${i === 2 ? activePal.shadeMid : leftFill}"/>`,
    );
    facets.push(
      `<polygon points="${cx.toFixed(2)},${cy.toFixed(2)} ${tx.toFixed(2)},${ty.toFixed(2)} ${rx.toFixed(2)},${ry.toFixed(2)}" fill="${i === 2 ? activePal.litBright : rightFill}"/>`,
    );

    ridges.push(
      `<line x1="${cx.toFixed(2)}" y1="${cy.toFixed(2)}" x2="${tx.toFixed(2)}" y2="${ty.toFixed(2)}" stroke="${activePal.ridge}" stroke-width="0.72" stroke-opacity="0.82" stroke-linecap="round"/>`,
    );
    valleys.push(
      `<line x1="${cx.toFixed(2)}" y1="${cy.toFixed(2)}" x2="${lx.toFixed(2)}" y2="${ly.toFixed(2)}" stroke="${activePal.stroke}" stroke-width="0.55" stroke-opacity="0.58" stroke-linecap="round"/>`,
    );
  }

  return `
    ${facets.join('')}
    ${valleys.join('')}
    ${ridges.join('')}
    <polygon points="${outlinePts.join(' ')}" fill="none" stroke="${palette.stroke}" stroke-width="1.35" stroke-linejoin="round"/>
  `;
}

function buildRaggedHolePath(cx: number, cy: number, baseR: number, segments = 10): string {
  const offsets = [0.68, -0.58, 0.78, -0.5, 0.46, -0.74, 0.62, -0.38, 0.72, -0.64];
  const cmds: string[] = [];
  for (let i = 0; i < segments; i++) {
    const a = -Math.PI / 2 + (i / segments) * Math.PI * 2;
    const variance = offsets[i % offsets.length];
    const r = Math.max(baseR * 0.74, baseR + variance);
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    cmds.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`);
  }
  cmds.push('Z');
  return cmds.join(' ');
}

function renderHeadshotPiercedDetails(cx: number, cy: number, holePath: string): string {
  // 5 crisp radial fracture cracks radiating down the 5 star ridges.
  const cracks: string[] = [];
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
    const r0 = 5.4;
    const rMid = 9.0 + (i % 2) * 1.4;
    const rEnd = 13.8 + (i % 3) * 1.6;
    const kink = (i % 2 === 0 ? 1 : -1) * 0.11;
    const x0 = cx + Math.cos(a) * r0;
    const y0 = cy + Math.sin(a) * r0;
    const x1 = cx + Math.cos(a + kink) * rMid;
    const y1 = cy + Math.sin(a + kink) * rMid;
    const x2 = cx + Math.cos(a - kink * 0.5) * rEnd;
    const y2 = cy + Math.sin(a - kink * 0.5) * rEnd;
    cracks.push(
      `<polyline points="${x0.toFixed(2)},${y0.toFixed(2)} ${x1.toFixed(2)},${y1.toFixed(2)} ${x2.toFixed(2)},${y2.toFixed(2)}" fill="none" stroke="#15171a" stroke-width="1.05" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>
       <polyline points="${x0.toFixed(2)},${y0.toFixed(2)} ${x1.toFixed(2)},${y1.toFixed(2)} ${x2.toFixed(2)},${y2.toFixed(2)}" fill="none" stroke="#fff3a8" stroke-width="0.38" stroke-linecap="round" stroke-linejoin="round" opacity="0.72"/>`,
    );
  }

  // 5 jagged torn-metal exit petals flared outward around the pierced center rim.
  const petals: string[] = [];
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 5 + 0.14;
    const aL = a - 0.36;
    const aR = a + 0.36;
    const rBase = 5.0;
    const rTip = 8.4 + (i % 2) * 1.05;
    const xL = cx + Math.cos(aL) * rBase;
    const yL = cy + Math.sin(aL) * rBase;
    const xR = cx + Math.cos(aR) * rBase;
    const yR = cy + Math.sin(aR) * rBase;
    const xT = cx + Math.cos(a + (i % 2 === 0 ? 0.08 : -0.08)) * rTip;
    const yT = cy + Math.sin(a + (i % 2 === 0 ? 0.08 : -0.08)) * rTip;
    const fill = i % 2 === 0 ? '#ffe985' : '#cf8310';
    petals.push(
      `<polygon points="${xL.toFixed(2)},${yL.toFixed(2)} ${xT.toFixed(2)},${yT.toFixed(2)} ${xR.toFixed(2)},${yR.toFixed(2)}" fill="${fill}" stroke="#2f1800" stroke-width="0.7" stroke-linejoin="round"/>`,
    );
  }

  return `
    ${cracks.join('')}
    <path d="${holePath}" fill="none" stroke="#15171a" stroke-width="3.0" stroke-linejoin="round" opacity="0.94"/>
    ${petals.join('')}
    <path d="${holePath}" fill="none" stroke="#ffd85e" stroke-width="1.35" stroke-linejoin="round"/>
    <path d="${holePath}" fill="none" stroke="#fff7cf" stroke-width="0.58" stroke-linejoin="round" opacity="0.96"/>
  `;
}

/**
 * Generates an iconic 80s-90s raised-ridge 10-facet 3D 5-pointed star SVG
 * used for compact reward counters and end-screen totals.
 */
export function renderStarSvg(variant: StarVariant, size = 28): string {
  medalUidCounter += 1;
  const uid = `st-${variant}-${medalUidCounter}`;
  const p = KILL_STAR_PALETTES[variant];
  const gradDefs = buildStar5GradientDefs(uid, p);
  const splitDefs =
    variant === 'duotone'
      ? buildStar5GradientDefs(`${uid}-t`, KILL_STAR_PALETTES.turquoise)
      : '';

  let body = '';
  let maskDef = '';
  if (variant === 'gold') {
    const maskId = `ds-star-hole-${uid}`;
    const holePath = buildRaggedHolePath(20, 21, 4.4, 10);
    maskDef = `<mask id="${maskId}"><rect width="40" height="40" fill="white"/><path d="${holePath}" fill="black"/></mask>`;
    body = `
      <g mask="url(#${maskId})">
        ${renderFacetedStar5(20, 21, 18.2, 7.0, p, uid)}
      </g>
      <path d="${holePath}" fill="none" stroke="#15171a" stroke-width="2.1" stroke-linejoin="round"/>
      <path d="${holePath}" fill="none" stroke="#ffd85e" stroke-width="1.0" stroke-linejoin="round"/>
    `;
  } else if (variant === 'duotone') {
    body = renderFacetedStar5(
      20,
      21,
      18.2,
      7.0,
      p,
      uid,
      -Math.PI / 2,
      KILL_STAR_PALETTES.turquoise,
      `${uid}-t`,
    );
  } else {
    body = renderFacetedStar5(20, 21, 18.2, 7.0, p, uid);
  }

  return `
    <svg class="ds-star-svg ds-star-${variant}" width="${size}" height="${size}" viewBox="0 0 40 40" xmlns="http://www.w3.org/2000/svg">
      <defs>
        ${gradDefs}
        ${splitDefs}
        ${maskDef}
      </defs>
      ${body}
    </svg>
  `.trim();
}

function renderEffectAccents(effect: StarEffect): string {
  if (effect === 'sparkle' || effect === 'marksman_merge') {
    const spark = (x: number, y: number, r: number, col: string) =>
      `<polygon points="${x},${y - r} ${x + r * 0.28},${y - r * 0.28} ${x + r},${y} ${x + r * 0.28},${y + r * 0.28} ${x},${y + r} ${x - r * 0.28},${y + r * 0.28} ${x - r},${y} ${x - r * 0.28},${y - r * 0.28}" fill="${col}"/>`;
    return `${spark(7.5, 8, 3.2, '#fff9d6')}${spark(40.5, 9, 2.8, '#ffd85e')}${spark(40.5, 39, 3.0, '#fff9d6')}${spark(8, 39, 2.4, '#ffd85e')}`;
  }
  if (effect === 'flame' || effect === 'row_ignite') {
    return `
      <path d="M12,6 Q14,1.5 16.5,5.5" fill="none" stroke="#ff6b35" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M31.5,5.5 Q34,1.5 36,6" fill="none" stroke="#ff6b35" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M12,42 Q14,46.5 16.5,42.5" fill="none" stroke="#ffb347" stroke-width="1.5" stroke-linecap="round"/>
      <path d="M31.5,42.5 Q34,46.5 36,42" fill="none" stroke="#ffb347" stroke-width="1.5" stroke-linecap="round"/>
    `;
  }
  if (effect === 'lightning') {
    return `
      <polyline points="6,11 9.5,14 7,17 10.5,20" fill="none" stroke="#62f2df" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/>
      <polyline points="42,28 38.5,31 41,34 37.5,37" fill="none" stroke="#62f2df" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"/>
    `;
  }
  if (effect === 'grand_star') {
    return `
      <circle cx="24" cy="24" r="22.2" fill="none" stroke="#ffe57f" stroke-width="0.9" stroke-dasharray="2.5 3.5" opacity="0.8"/>
    `;
  }
  return '';
}

/**
 * Generates an iconic 80s-90s raised-ridge 10-facet 3D metallic 5-pointed star SVG
 * for both the bottom-right kill streak row and animated kill-confirm emblem.
 * Preserves class `ds-medal-svg ds-medal-${variant}`.
 * When `variant === 'gold'` (headshot), a real transparent jagged bullet hole
 * is punched straight through the center peak via unique SVG `<mask>` (`ds-km-hole-gold-N`).
 */
export function renderKillMedalSvg(
  variant: StarVariant,
  size = 38,
  effect: StarEffect = 'none',
): string {
  medalUidCounter += 1;
  const uid = `${variant}-${medalUidCounter}`;
  const shadowId = `ds-km-sh-${uid}`;
  const gradPrefix = `ds-km-g-${uid}`;

  const p = KILL_STAR_PALETTES[variant];
  let defsExtra = buildStar5GradientDefs(gradPrefix, p);
  let body = '';

  if (variant === 'gold') {
    const maskId = `ds-km-hole-${uid}`;
    const holePath = buildRaggedHolePath(24, 25, 5.2, 10);
    defsExtra += `
      <mask id="${maskId}">
        <rect width="48" height="48" fill="white" />
        <path d="${holePath}" fill="black" />
      </mask>
    `;
    body = `
      <g filter="url(#${shadowId})">
        <g mask="url(#${maskId})">
          ${renderFacetedStar5(24, 25, 22.0, 8.4, p, gradPrefix)}
        </g>
        ${renderHeadshotPiercedDetails(24, 25, holePath)}
      </g>
    `;
  } else if (variant === 'twin') {
    const goldPrefix = `${gradPrefix}-gold`;
    defsExtra += buildStar5GradientDefs(goldPrefix, KILL_STAR_PALETTES.gold);
    body = `
      <g filter="url(#${shadowId})">
        ${renderFacetedStar5(17.5, 21.0, 15.0, 5.8, p, gradPrefix, -Math.PI / 2 - 0.14)}
        ${renderFacetedStar5(30.2, 28.0, 14.2, 5.5, KILL_STAR_PALETTES.gold, goldPrefix, -Math.PI / 2 + 0.16)}
        <line x1="14.5" y1="32.5" x2="33.5" y2="17.5" stroke="#fff9d6" stroke-width="1.2" stroke-linecap="round" opacity="0.82"/>
      </g>
    `;
  } else if (variant === 'grand') {
    const backCrownPal: FacetedStarPalette = {
      litBright: '#ffe98c',
      litMid: '#e69a12',
      shadeMid: '#ad6505',
      shadeDeep: '#6b3702',
      stroke: '#381900',
      ridge: '#fff4bd',
      shadow: 'rgba(0,0,0,0.72)',
    };
    const backPrefix = `${gradPrefix}-bk`;
    defsExtra += buildStar5GradientDefs(backPrefix, backCrownPal);
    body = `
      <g filter="url(#${shadowId})">
        ${renderFacetedStar5(24, 24.5, 22.6, 10.6, backCrownPal, backPrefix, -Math.PI / 2 + Math.PI / 5)}
        ${renderFacetedStar5(24, 25, 20.0, 7.7, p, gradPrefix)}
        <circle cx="24" cy="25" r="2.6" fill="#fffdf0" stroke="#7d4300" stroke-width="0.7" opacity="0.95"/>
      </g>
    `;
  } else if (variant === 'duotone') {
    const tealPrefix = `${gradPrefix}-teal`;
    defsExtra += buildStar5GradientDefs(tealPrefix, KILL_STAR_PALETTES.turquoise);
    body = `
      <g filter="url(#${shadowId})">
        ${renderFacetedStar5(24, 25, 22.0, 8.4, p, gradPrefix, -Math.PI / 2, KILL_STAR_PALETTES.turquoise, tealPrefix)}
      </g>
    `;
  } else if (variant === 'red') {
    body = `
      <g filter="url(#${shadowId})">
        ${renderFacetedStar5(24, 25, 22.0, 8.4, p, gradPrefix)}
        <circle cx="24" cy="25" r="2.3" fill="#ffd85e" stroke="#4a1606" stroke-width="0.65" opacity="0.95"/>
      </g>
    `;
  } else if (variant === 'turquoise') {
    body = `
      <g filter="url(#${shadowId})">
        ${renderFacetedStar5(24, 25, 22.0, 8.4, p, gradPrefix)}
      </g>
    `;
  } else {
    // Classic bright chrome/silver 5-pointed star.
    body = `
      <g filter="url(#${shadowId})">
        ${renderFacetedStar5(24, 25, 22.0, 8.4, p, gradPrefix)}
      </g>
    `;
  }

  return `<svg class="ds-medal-svg ds-medal-${variant}" width="${size}" height="${size}" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <filter id="${shadowId}" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="1.6" stdDeviation="1.3" flood-color="${p.shadow}"/>
      </filter>
      ${defsExtra}
    </defs>
    ${renderEffectAccents(effect)}
    ${body}
  </svg>`.trim();
}

/**
 * Renders the full 51-rank progression table (0..50) with badges, total XP,
 * next-rank XP delta, and unlocked weapon finishes.
 */
export function renderAllRanksTableHtml(currentRankNumber: number): string {
  const rows: string[] = [];
  for (let r = MIN_RANK; r <= MAX_RANK; r++) {
    const meta = getRankMeta(r);
    const skin = WEAPON_SKINS.find((s) => s.unlockRank === r);
    const isCurrent = r === currentRankNumber;
    const isUnlocked = r <= currentRankNumber;
    const nextLabel = meta.xpToNext > 0 ? `+${meta.xpToNext.toLocaleString()} XP` : 'MAX';

    rows.push(`
      <div class="ds-rank-cell ${isCurrent ? 'current' : ''} ${isUnlocked ? 'unlocked' : 'locked'}">
        <div class="ds-rank-cell-badge">${renderRankBadgeSvg(r, 32)}</div>
        <div class="ds-rank-cell-info">
          <div class="ds-rank-cell-name">${r}. ${meta.title}</div>
          <div class="ds-rank-cell-xp">${meta.cumulativeXp.toLocaleString()} XP · <em>${nextLabel}</em></div>
          ${skin ? `<div class="ds-rank-skin-pill"><span style="background:${skin.swatchCss}"></span>${skin.nameAz}</div>` : ''}
        </div>
      </div>
    `);
  }
  return rows.join('');
}

export type KillCrestKind =
  | 'star_shield'
  | 'visor_pierce'
  | 'sniper_scope'
  | 'knife_blade'
  | 'blast_star'
  | 'winged_crest';

export function resolveKillCrestKind(
  variant: StarVariant,
  effect: StarEffect = 'none',
): KillCrestKind {
  if (variant === 'gold') return 'visor_pierce';
  if (variant === 'turquoise') return 'knife_blade';
  if (variant === 'red') return 'blast_star';
  if (effect === 'marksman_merge') return 'sniper_scope';
  if (
    variant === 'grand' ||
    effect === 'lightning' ||
    effect === 'flame' ||
    effect === 'grand_star'
  ) {
    return 'winged_crest';
  }
  return 'star_shield';
}

export function resolveTrayCrestKind(
  variant: StarVariant,
  effect: StarEffect = 'none',
): 'star_shield' | 'visor_pierce' | 'winged_crest' {
  if (variant === 'gold') return 'visor_pierce';
  if (
    variant === 'grand' ||
    variant === 'turquoise' ||
    effect === 'marksman_merge' ||
    effect === 'lightning' ||
    effect === 'flame' ||
    effect === 'grand_star'
  ) {
    return 'winged_crest';
  }
  return 'star_shield';
}

/**
 * Renders a metallic silver tactical kill emblem over a vivid Point Blank crimson
 * blood-splatter burst for center kill confirmations and compact streak tray slots.
 */
export function renderTacticalKillCrestSvg(
  kind: KillCrestKind,
  size: number,
  mode: 'center_impact' | 'tray_silver',
): string {
  const uid = ++medalUidCounter;
  const silverId = `ds-kc-sil-${uid}`;
  const shadeId = `ds-kc-shd-${uid}`;
  const auraId = `ds-kc-aura-${uid}`;
  const shadowId = `ds-kc-drop-${uid}`;
  const isImpact = mode === 'center_impact';
  const strokeCol = isImpact ? '#1c0406' : '#181e24';
  const accentCore = isImpact ? '#e0101c' : '#4a5562';

  let silhouette = '';
  if (kind === 'visor_pierce') {
    // Pierced helmet-visor pentagon star shield (Head Shot)
    silhouette = `
      <path d="M24,4 L39,10 L41,25 C41,34 33.5,41 24,44 C14.5,41 7,34 7,25 L9,10 Z"
        fill="url(#${silverId})" stroke="${strokeCol}" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M24,7.5 L35.8,12.2 L37.2,24.6 C37.2,31.6 31.4,37.4 24,40.1 L24,7.5 Z"
        fill="url(#${shadeId})" opacity="0.58"/>
      <path d="M12.5,19.5 L24,16.5 L35.5,19.5 L34,27.5 C30,30.2 26.8,29.5 24,28.2 C21.2,29.5 18,30.2 14,27.5 Z"
        fill="${isImpact ? '#3a060b' : '#212830'}" stroke="#eef4fa" stroke-width="0.9"/>
      <polyline points="24,14 27,20 33,17" fill="none" stroke="${isImpact ? '#ff8b80' : '#dce4ec'}" stroke-width="1.2" stroke-linecap="round"/>
      <polyline points="22,22 16,26 14,32" fill="none" stroke="${isImpact ? '#ff8b80' : '#dce4ec'}" stroke-width="1.1" stroke-linecap="round"/>
      <circle cx="24" cy="22.8" r="3.6" fill="#0d0405" stroke="${isImpact ? '#ff2430' : '#e6edf4'}" stroke-width="1.2"/>
      <circle cx="24" cy="22.8" r="1.4" fill="${isImpact ? '#ff9d70' : '#cfd8e2'}" opacity="0.9"/>
      <path d="M15,34.5 L24,31.8 L33,34.5 L30.5,37.2 L24,35.6 L17.5,37.2 Z" fill="url(#${silverId})" stroke="${strokeCol}" stroke-width="0.9"/>
    `;
  } else if (kind === 'sniper_scope') {
    // Precision sniper crosshair crest
    silhouette = `
      <circle cx="24" cy="24" r="17" fill="${isImpact ? 'rgba(60,4,8,0.55)' : 'rgba(28,34,40,0.65)'}" stroke="url(#${silverId})" stroke-width="3.2"/>
      <circle cx="24" cy="24" r="10.5" fill="none" stroke="url(#${silverId})" stroke-width="1.4" stroke-dasharray="4 3"/>
      <line x1="24" y1="2" x2="24" y2="17" stroke="url(#${silverId})" stroke-width="2.6" stroke-linecap="round"/>
      <line x1="24" y1="31" x2="24" y2="46" stroke="url(#${silverId})" stroke-width="2.6" stroke-linecap="round"/>
      <line x1="2" y1="24" x2="17" y2="24" stroke="url(#${silverId})" stroke-width="2.6" stroke-linecap="round"/>
      <line x1="31" y1="24" x2="46" y2="24" stroke="url(#${silverId})" stroke-width="2.6" stroke-linecap="round"/>
      <circle cx="24" cy="24" r="2.8" fill="${isImpact ? '#ff2430' : '#ffd24d'}" stroke="#ffffff" stroke-width="0.9"/>
    `;
  } else if (kind === 'knife_blade') {
    // Swept Kukri melee slash crest
    silhouette = `
      <path d="M8,38 L15,31 L18,34 L11,41 Z" fill="#2c333b" stroke="${strokeCol}" stroke-width="1.3"/>
      <path d="M16,30 C21,23 26,15 39,7 C41,14 37,22 28,28 C23,31 20,33 18,33 Z"
        fill="url(#${silverId})" stroke="${strokeCol}" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M19,29 C25,22 30,15 37,10" fill="none" stroke="#ffffff" stroke-width="1.1" stroke-linecap="round" opacity="0.85"/>
      <path d="M6,26 Q20,10 42,14" fill="none" stroke="${isImpact ? '#ff3a44' : '#5eead4'}" stroke-width="2.1" stroke-linecap="round" opacity="0.85"/>
    `;
  } else if (kind === 'blast_star') {
    // Explosive jagged starburst crest
    silhouette = `
      <polygon points="24,2 29,14 42,10 34,21 46,27 33,31 38,44 26,35 20,46 18,33 5,36 14,25 3,16 17,17 16,4"
        fill="url(#${silverId})" stroke="${strokeCol}" stroke-width="1.5" stroke-linejoin="round"/>
      <polygon points="24,11 28,20 37,21 30,27 32,36 24,31 16,36 18,27 11,21 20,20"
        fill="${accentCore}" stroke="#fff4d4" stroke-width="0.9"/>
    `;
  } else if (kind === 'winged_crest') {
    // Swept-wing tactical chevron emblem
    silhouette = `
      <path d="M2,14 L14,16 L18,22 L10,20 L5,23 L13,26 L18,29 L11,30 L17,33 L24,38 L31,33 L37,30 L30,29 L35,26 L43,23 L38,20 L30,22 L34,16 L46,14 L36,24 L39,31 L24,42 L9,31 L12,24 Z"
        fill="url(#${silverId})" stroke="${strokeCol}" stroke-width="1.5" stroke-linejoin="round"/>
      <polygon points="24,6 30,17 24,20 18,17" fill="url(#${silverId})" stroke="${strokeCol}" stroke-width="1.4" stroke-linejoin="round"/>
      <polygon points="24,10 27.6,17 24,25.5 20.4,17" fill="${accentCore}" opacity="0.88"/>
      <polygon points="24,17.5 26.2,23 32,23.2 27.4,26.8 29,32.5 24,29 19,32.5 20.6,26.8 16,23.2 21.8,23"
        fill="url(#${silverId})" stroke="${strokeCol}" stroke-width="1.15" stroke-linejoin="round"/>
      <polygon points="24,17.5 24,29 19,32.5 20.6,26.8 16,23.2 21.8,23" fill="url(#${shadeId})" opacity="0.34"/>
    `;
  } else {
    // Point Blank iconic faceted 5-point star seated inside a pentagon tactical shield
    silhouette = `
      <path d="M24,4 L40,10.5 L37.5,31 L24,43.5 L10.5,31 L8,10.5 Z"
        fill="url(#${silverId})" stroke="${strokeCol}" stroke-width="1.75" stroke-linejoin="round"/>
      <path d="M24,7.8 L36.6,12.8 L34.6,29.2 L24,39.6 L13.4,29.2 L11.4,12.8 Z"
        fill="${isImpact ? '#44060b' : '#252c34'}" stroke="#dce4ee" stroke-width="0.9"/>
      <polygon points="24,11.5 27.6,20.2 37,20.8 29.8,26.8 32.1,36 24,30.9 15.9,36 18.2,26.8 11,20.8 20.4,20.2"
        fill="url(#${silverId})" stroke="${strokeCol}" stroke-width="1.2" stroke-linejoin="round"/>
      <polygon points="24,11.5 24,30.9 15.9,36 18.2,26.8 11,20.8 20.4,20.2"
        fill="url(#${shadeId})" opacity="0.38"/>
      <circle cx="24" cy="24.2" r="2.2" fill="${isImpact ? '#ffd9d2' : '#ffffff'}" opacity="0.92"/>
    `;
  }

  const auraLayer = isImpact
    ? `<ellipse cx="24" cy="24" rx="23" ry="22" fill="url(#${auraId})"/>
       <path d="M3,25 C1,16 11,9 19,12 C23,4 33,3 35,12 C44,11 47,21 41,28 C46,35 37,43 29,39 C24,46 15,44 13,37 C5,40 1,32 7,28 Z"
         fill="#b8060e" opacity="0.82"/>
       <path d="M7,21 C11,11 24,7 34,13 C41,19 42,30 33,36 C24,42 12,38 7,29 Z"
         fill="#e81520" opacity="0.52"/>
       <circle cx="7" cy="10" r="2.8" fill="#c80a12" opacity="0.9"/>
       <circle cx="42" cy="11" r="2.3" fill="#e81520" opacity="0.85"/>
       <circle cx="44" cy="34" r="2.0" fill="#a8060c" opacity="0.82"/>
       <circle cx="9" cy="40" r="2.4" fill="#c80a12" opacity="0.85"/>
       <circle cx="22" cy="2" r="1.7" fill="#e81520" opacity="0.8"/>
       <circle cx="32" cy="45" r="1.5" fill="#9c050a" opacity="0.78"/>
       <circle cx="3" cy="31" r="1.3" fill="#e81520" opacity="0.75"/>`
    : '';

  return `<svg class="ds-crest-svg mode-${mode} kind-${kind}" width="${size}" height="${size}" viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="${silverId}" x1="12%" y1="6%" x2="88%" y2="94%">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="32%" stop-color="#d4dce5"/>
        <stop offset="68%" stop-color="#7c8794"/>
        <stop offset="100%" stop-color="#2e363f"/>
      </linearGradient>
      <linearGradient id="${shadeId}" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#14191f" stop-opacity="0.7"/>
        <stop offset="100%" stop-color="#4e5864" stop-opacity="0.25"/>
      </linearGradient>
      ${
        isImpact
          ? `<radialGradient id="${auraId}" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#ff2935" stop-opacity="0.92"/>
              <stop offset="55%" stop-color="#a80c14" stop-opacity="0.58"/>
              <stop offset="100%" stop-color="#70060c" stop-opacity="0"/>
            </radialGradient>`
          : ''
      }
      <filter id="${shadowId}" x="-24%" y="-24%" width="148%" height="148%">
        <feDropShadow dx="0" dy="1.8" stdDeviation="1.4" flood-color="${isImpact ? 'rgba(120,0,10,0.88)' : 'rgba(0,0,0,0.82)'}"/>
      </filter>
    </defs>
    ${auraLayer}
    <g filter="url(#${shadowId})">${silhouette}</g>
  </svg>`.trim();
}

export type { RankTierVisual };
