import type { GraphicsQuality } from './storage';

export const FINAL_KILL_SLOWMO = {
  durationRealSec: 0.8,
  timeScale: 0.35,
} as const;

export const FOOTSTEP_CONFIG = {
  stepDistanceWalk: 2.15,
  stepDistanceCrouch: 2.6,
  silentGainScale: 0.28,
  crouchGainScale: 0.45,
} as const;

export const HEARTBEAT_CONFIG = {
  hpThreshold: 35,
  minIntervalSec: 0.52,
  maxIntervalSec: 0.95,
} as const;

export const VFX_POOL_CONFIG = {
  tracers: 32,
  particles: 96,
  decals: 64,
  shells: 28,
  smoke: 32,
  dustRings: 6,
} as const;

export interface GraphicsPresetSpec {
  maxDpr: number;
  shadows: boolean;
  sunbeams: boolean;
  bloom: boolean;
  bloomResolutionScale: number;
  shadowMapSize: number;
}

export const GRAPHICS_PRESETS: Record<GraphicsQuality, GraphicsPresetSpec> = {
  low: {
    maxDpr: 1.0,
    shadows: false,
    sunbeams: false,
    bloom: false,
    bloomResolutionScale: 0,
    shadowMapSize: 0,
  },
  medium: {
    maxDpr: 1.5,
    shadows: true,
    sunbeams: true,
    bloom: true,
    bloomResolutionScale: 0.5,
    shadowMapSize: 1024,
  },
  high: {
    maxDpr: 2.0,
    shadows: true,
    sunbeams: true,
    bloom: true,
    bloomResolutionScale: 0.75,
    shadowMapSize: 2048,
  },
};
