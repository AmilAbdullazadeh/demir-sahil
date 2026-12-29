import { describe, expect, it } from 'vitest';
import { FINAL_KILL_SLOWMO, GRAPHICS_PRESETS } from '../config/effects';
import type { StarVariant } from '../config/killSystem';
import { getSurfaceUnderPosition } from '../config/map';
import { computeChannelGain } from '../config/storage';
import { renderKillMedalSvg } from '../ui/RankBadges';

describe('Phase 4 systems config & surface resolution', () => {
  it('detects salt, concrete, and metal surfaces accurately for footsteps', () => {
    // North open salt yard
    expect(getSurfaceUnderPosition(0, 0, -18)).toBe('salt');
    // Center hall ground floor
    expect(getSurfaceUnderPosition(0, 0, 6.5)).toBe('concrete');
    // South warehouse floor
    expect(getSurfaceUnderPosition(-10, 0, 18)).toBe('concrete');
    // Center conveyor belt
    expect(getSurfaceUnderPosition(0, 1.1, 0)).toBe('metal');
    // Mezzanine upper deck
    expect(getSurfaceUnderPosition(0, 3.4, -3.8)).toBe('metal');
    // West sniper perch deck
    expect(getSurfaceUnderPosition(-29, 3.0, -18.5)).toBe('metal');
  });

  it('clamps 5-channel audio gains properly', () => {
    expect(computeChannelGain(0.8, 0.5)).toBeCloseTo(0.4, 5);
    expect(computeChannelGain(2.0, 1.5)).toBe(1);
    expect(computeChannelGain(-1, 0.8)).toBe(0);
    expect(computeChannelGain(Number.NaN, 0.8)).toBe(0);
  });

  it('matches final-kill slow-mo spec (0.8 s at 0.35x) and graphics presets', () => {
    expect(FINAL_KILL_SLOWMO.durationRealSec).toBe(0.8);
    expect(FINAL_KILL_SLOWMO.timeScale).toBe(0.35);
    expect(GRAPHICS_PRESETS.low.shadows).toBe(false);
    expect(GRAPHICS_PRESETS.medium.shadows).toBe(true);
    expect(GRAPHICS_PRESETS.high.maxDpr).toBeGreaterThanOrEqual(2);
  });

  it('renders valid beveled diamond kill medallion SVGs for all star variants', () => {
    const variants: StarVariant[] = [
      'white',
      'gold',
      'turquoise',
      'red',
      'duotone',
      'twin',
      'grand',
    ];
    for (const v of variants) {
      const svg = renderKillMedalSvg(v, 38, v === 'grand' ? 'grand_star' : 'sparkle');
      expect(svg).toContain('<svg');
      expect(svg).toContain(`ds-medal-${v}`);
      expect(svg).toContain('</svg>');
    }
  });
});
