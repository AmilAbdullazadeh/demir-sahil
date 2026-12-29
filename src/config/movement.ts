/**
 * All physics and first-person movement tuning constants.
 */
export const PLAYER_CONFIG = {
  capsuleRadius: 0.35,
  standingHeight: 1.75,
  standingEyeHeight: 1.6,
  crouchHeight: 1.15,
  crouchEyeHeight: 1.0,

  walkSpeed: 6.8,
  silentSpeed: 3.6,
  crouchSpeed: 3.4,
  adsSpeedMultiplier: 0.70,
  sniperAdsSpeedMultiplier: 0.52,

  groundAcceleration: 84.0,
  groundFriction: 16.0,
  airAcceleration: 18.0,

  gravity: 22.0,
  jumpVelocity: 7.9,
  coyoteTime: 0.08,
  jumpBufferTime: 0.08,

  maxSlopeClimbDeg: 45,
  minSlopeSlideDeg: 48,
  autoStepHeight: 0.45,
  autoStepMinWidth: 0.25,
  snapToGroundDistance: 0.35,
  characterControllerOffset: 0.02,

  crouchLerpSpeed: 16.0,
  maxPitchRad: (88 * Math.PI) / 180,
  baseMouseSensitivityRad: 0.0022,

  walkBobSpeed: 9.5,
  walkBobAmountY: 0.032,
  walkBobAmountX: 0.018,
  strafeTiltMaxRad: (2.1 * Math.PI) / 180,
  landDipMax: 0.095,

  fixedTimeStep: 1 / 60,
  maxFrameDelta: 0.05,
} as const;
