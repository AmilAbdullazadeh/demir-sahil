import * as THREE from 'three';
import { PLAYER_CONFIG } from '../config/movement';
import type { UserSettings } from '../config/storage';
import type { PhysicsWorld } from '../core/PhysicsWorld';

export interface MovementInput {
  forward: number;
  right: number;
  jumpPressed: boolean;
  crouchHeld: boolean;
  shiftHeld: boolean;
  isSniperScoped: boolean;
  isAds: boolean;
  activeZoom: number;
  weaponSpeedMultiplier?: number;
}

export interface LookInput {
  deltaX: number;
  deltaY: number;
}

/**
 * First-person kinematic player controller with fixed-timestep velocity integration,
 * coyote time, jump buffering, crouch clearance checks, silent walk, and recoil kick.
 */
export class PlayerController {
  private readonly velocity = new THREE.Vector3();
  private readonly feetPosition = new THREE.Vector3();
  private readonly wishDir = new THREE.Vector3();
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly moveDelta = new THREE.Vector3();

  private yaw = 0;
  private pitch = 0;
  private grounded = true;
  private crouching = false;
  private silentWalking = false;
  private currentEyeHeight: number = PLAYER_CONFIG.standingEyeHeight;

  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private walkBobPhase = 0;
  private walkBobOffsetX = 0;
  private walkBobOffsetY = 0;

  private kickPitchRad = 0;
  private kickYawRad = 0;
  private hitFlinchRollRad = 0;
  private strafeTiltRad = 0;
  private landDipOffset = 0;
  private landDipTarget = 0;
  private jumpTakeoffOffset = 0;
  private justLandedImpactSpeed = 0;

  constructor(
    private readonly physics: PhysicsWorld,
    initialFeetPosition: readonly [number, number, number],
    initialLookAt: readonly [number, number, number],
  ) {
    this.feetPosition.set(initialFeetPosition[0], initialFeetPosition[1], initialFeetPosition[2]);
    const dx = initialLookAt[0] - initialFeetPosition[0];
    const dz = initialLookAt[2] - initialFeetPosition[2];
    this.yaw = Math.atan2(-dx, -dz);
  }

  public applyLook(look: LookInput, settings: UserSettings, isSniperWeapon: boolean, activeZoom: number): void {
    const sensScale = isSniperWeapon && activeZoom > 1.05
      ? settings.sniperSensitivity / Math.sqrt(activeZoom)
      : settings.sensitivity / (activeZoom > 1.05 ? Math.sqrt(activeZoom) : 1);

    const radPerPx = PLAYER_CONFIG.baseMouseSensitivityRad * sensScale;
    this.yaw -= look.deltaX * radPerPx;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - look.deltaY * radPerPx,
      -PLAYER_CONFIG.maxPitchRad,
      PLAYER_CONFIG.maxPitchRad,
    );
  }

  public addCameraKick(pitchDeg: number, yawDeg: number, reduceShake: boolean): void {
    const scale = reduceShake ? 0.35 : 1.0;
    this.kickPitchRad += THREE.MathUtils.degToRad(pitchDeg) * scale;
    this.kickYawRad += THREE.MathUtils.degToRad(yawDeg) * scale;
  }

  public addDamageFlinch(intensity: number, sideSign: number, reduceShake: boolean): void {
    const clamped = THREE.MathUtils.clamp(intensity, 0.2, 1.0);
    const scale = reduceShake ? 0.32 : 1.0;
    const sign = sideSign >= 0 ? 1 : -1;
    this.kickPitchRad = THREE.MathUtils.clamp(
      this.kickPitchRad + (0.018 + 0.02 * clamped) * scale,
      -0.09,
      0.09,
    );
    this.hitFlinchRollRad = THREE.MathUtils.clamp(
      this.hitFlinchRollRad + sign * (0.02 + 0.024 * clamped) * scale,
      -0.075,
      0.075,
    );
  }

  public addCameraRollKick(rollDeg: number, reduceShake: boolean): void {
    const scale = reduceShake ? 0.3 : 1.0;
    this.hitFlinchRollRad = THREE.MathUtils.clamp(
      this.hitFlinchRollRad + THREE.MathUtils.degToRad(rollDeg) * scale,
      -0.09,
      0.09,
    );
  }

  public applyMeleeLunge(forwardDir: THREE.Vector3, impulseSpeed: number): void {
    if (!this.grounded || impulseSpeed <= 0) return;
    const hx = forwardDir.x;
    const hz = forwardDir.z;
    const len = Math.hypot(hx, hz);
    if (len < 1e-5) return;
    this.velocity.x += (hx / len) * impulseSpeed;
    this.velocity.z += (hz / len) * impulseSpeed;
    const maxCap = PLAYER_CONFIG.walkSpeed * 1.45;
    const cur = Math.hypot(this.velocity.x, this.velocity.z);
    if (cur > maxCap) {
      const s = maxCap / cur;
      this.velocity.x *= s;
      this.velocity.z *= s;
    }
  }

  public fixedUpdate(dt: number, input: MovementInput): void {
    // Handle crouch state with ceiling check via Rapier
    this.crouching = this.physics.setPlayerCrouch(input.crouchHeld);

    const targetEyeHeight = this.crouching
      ? PLAYER_CONFIG.crouchEyeHeight
      : PLAYER_CONFIG.standingEyeHeight;
    const eyeLerp = 1 - Math.exp(-PLAYER_CONFIG.crouchLerpSpeed * dt);
    this.currentEyeHeight = THREE.MathUtils.lerp(this.currentEyeHeight, targetEyeHeight, eyeLerp);

    // Build horizontal movement basis from camera yaw
    this.forwardVec.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.rightVec.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.wishDir
      .set(0, 0, 0)
      .addScaledVector(this.forwardVec, input.forward)
      .addScaledVector(this.rightVec, input.right);
    if (this.wishDir.lengthSq() > 1e-6) {
      this.wishDir.normalize();
    }

    // Determine target move speed based on stance & ADS
    this.silentWalking =
      this.grounded && !this.crouching && input.shiftHeld && !input.isSniperScoped;

    let maxSpeed: number = PLAYER_CONFIG.walkSpeed;
    if (this.crouching) {
      maxSpeed = PLAYER_CONFIG.crouchSpeed;
    } else if (this.silentWalking) {
      maxSpeed = PLAYER_CONFIG.silentSpeed;
    }

    if (input.isSniperScoped) {
      maxSpeed *= PLAYER_CONFIG.sniperAdsSpeedMultiplier;
    } else if (input.isAds) {
      maxSpeed *= PLAYER_CONFIG.adsSpeedMultiplier;
    }
    maxSpeed *= input.weaponSpeedMultiplier ?? 1.0;

    // Horizontal acceleration & friction
    if (this.grounded) {
      const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      if (horizSpeed > 0.001) {
        const drop = horizSpeed * PLAYER_CONFIG.groundFriction * dt;
        const newSpeed = Math.max(0, horizSpeed - drop);
        const factor = newSpeed / horizSpeed;
        this.velocity.x *= factor;
        this.velocity.z *= factor;
      }
      this.accelerate(this.wishDir, maxSpeed, PLAYER_CONFIG.groundAcceleration, dt);
    } else {
      this.accelerate(this.wishDir, maxSpeed, PLAYER_CONFIG.airAcceleration, dt);
    }

    // Coyote time & jump buffering
    if (this.grounded) {
      this.coyoteTimer = PLAYER_CONFIG.coyoteTime;
    } else {
      this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
    }

    if (input.jumpPressed) {
      this.jumpBufferTimer = PLAYER_CONFIG.jumpBufferTime;
    } else {
      this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    }

    if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
      this.velocity.y = PLAYER_CONFIG.jumpVelocity;
      this.grounded = false;
      this.coyoteTimer = 0;
      this.jumpBufferTimer = 0;
      this.jumpTakeoffOffset = -0.04;
    }

    // Apply gravity
    this.velocity.y -= PLAYER_CONFIG.gravity * dt;

    // Move through Rapier kinematic character controller
    const wasGrounded = this.grounded;
    const prevVelY = this.velocity.y;
    this.moveDelta.copy(this.velocity).multiplyScalar(dt);
    const result = this.physics.movePlayer(this.moveDelta);
    this.feetPosition.copy(result.feetPosition);
    this.grounded = result.grounded;

    if (!wasGrounded && result.grounded && prevVelY < -0.6) {
      const impactSpeed = Math.abs(prevVelY);
      const impactDip = Math.min(PLAYER_CONFIG.landDipMax, impactSpeed * 0.011);
      this.landDipTarget = Math.max(this.landDipTarget, impactDip);
      if (impactSpeed > 1.8) {
        this.justLandedImpactSpeed = Math.max(this.justLandedImpactSpeed, impactSpeed);
      }
    }

    if (result.grounded && this.velocity.y < 0) {
      this.velocity.y = -0.5;
    } else if (result.hitCeiling && this.velocity.y > 0) {
      this.velocity.y = 0;
    }

    // Smooth landing-impact dip & jump takeoff spring
    const dipAttack = 1 - Math.exp(-26 * dt);
    this.landDipOffset = THREE.MathUtils.lerp(this.landDipOffset, this.landDipTarget, dipAttack);
    this.landDipTarget *= Math.exp(-11 * dt);
    if (this.landDipTarget < 1e-4) this.landDipTarget = 0;
    if (Math.abs(this.landDipOffset) < 1e-4 && this.landDipTarget === 0) this.landDipOffset = 0;
    this.jumpTakeoffOffset *= Math.exp(-18 * dt);
    if (Math.abs(this.jumpTakeoffOffset) < 1e-4) this.jumpTakeoffOffset = 0;

    // Smooth lateral strafe-roll tilt
    const lateralSpeed = this.velocity.x * this.rightVec.x + this.velocity.z * this.rightVec.z;
    const lateralNorm = THREE.MathUtils.clamp(lateralSpeed / PLAYER_CONFIG.walkSpeed, -1, 1);
    const targetTilt = -lateralNorm * PLAYER_CONFIG.strafeTiltMaxRad;
    const tiltLerp = 1 - Math.exp(-12 * dt);
    this.strafeTiltRad = THREE.MathUtils.lerp(this.strafeTiltRad, targetTilt, tiltLerp);
    if (Math.abs(this.strafeTiltRad) < 1e-5 && Math.abs(targetTilt) < 1e-5) this.strafeTiltRad = 0;

    // Walk bob feedback (cadence scales smoothly with weapon speed, e.g. faster with QARMAQ)
    const currentHorizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.grounded && currentHorizSpeed > 0.4 && !input.isSniperScoped) {
      const speedNorm = Math.min(1, currentHorizSpeed / PLAYER_CONFIG.walkSpeed);
      const cadenceMult = THREE.MathUtils.clamp(
        currentHorizSpeed / PLAYER_CONFIG.walkSpeed,
        0.65,
        1.32,
      );
      this.walkBobPhase +=
        dt * PLAYER_CONFIG.walkBobSpeed * (this.silentWalking ? 0.65 : cadenceMult);
      this.walkBobOffsetY = Math.sin(this.walkBobPhase * 2) * PLAYER_CONFIG.walkBobAmountY * speedNorm;
      this.walkBobOffsetX = Math.cos(this.walkBobPhase) * PLAYER_CONFIG.walkBobAmountX * speedNorm;
    } else {
      const decay = 1 - Math.exp(-12 * dt);
      this.walkBobOffsetY *= 1 - decay;
      this.walkBobOffsetX *= 1 - decay;
    }

    // Recover camera recoil kick & damage flinch roll
    const kickDecay = Math.exp(-14 * dt);
    this.kickPitchRad *= kickDecay;
    this.kickYawRad *= kickDecay;
    this.hitFlinchRollRad *= Math.exp(-18 * dt);
    if (Math.abs(this.kickPitchRad) < 1e-5) this.kickPitchRad = 0;
    if (Math.abs(this.kickYawRad) < 1e-5) this.kickYawRad = 0;
    if (Math.abs(this.hitFlinchRollRad) < 1e-5) this.hitFlinchRollRad = 0;
  }

  public syncCamera(
    camera: THREE.PerspectiveCamera,
    scopeSwayX: number,
    scopeSwayY: number,
    reduceShake = false,
  ): void {
    const bobScale = reduceShake ? 0.2 : 1.0;
    const shakeScale = reduceShake ? 0.35 : 1.0;
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    camera.position.set(
      this.feetPosition.x + rightX * this.walkBobOffsetX * bobScale,
      this.feetPosition.y +
        this.currentEyeHeight +
        this.walkBobOffsetY * bobScale -
        this.landDipOffset * shakeScale +
        this.jumpTakeoffOffset * shakeScale,
      this.feetPosition.z + rightZ * this.walkBobOffsetX * bobScale,
    );
    camera.rotation.order = 'YXZ';
    camera.rotation.y = this.yaw + this.kickYawRad + scopeSwayX;
    camera.rotation.x = THREE.MathUtils.clamp(
      this.pitch + this.kickPitchRad + scopeSwayY,
      -PLAYER_CONFIG.maxPitchRad,
      PLAYER_CONFIG.maxPitchRad,
    );
    camera.rotation.z = this.strafeTiltRad * shakeScale + this.hitFlinchRollRad;
  }

  public getFeetPosition(): THREE.Vector3 {
    return this.feetPosition;
  }

  public getHorizontalSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  public getSpeed(): number {
    return this.velocity.length();
  }

  public isGrounded(): boolean {
    return this.grounded;
  }

  public isCrouching(): boolean {
    return this.crouching;
  }

  public isSilentWalking(): boolean {
    return this.silentWalking;
  }

  public getYaw(): number {
    return this.yaw;
  }

  public getPitch(): number {
    return this.pitch;
  }

  public getStrafeTiltRad(): number {
    return this.strafeTiltRad;
  }

  public getLandDipOffset(): number {
    return this.landDipOffset;
  }

  public consumeJustLandedImpact(): number {
    const val = this.justLandedImpactSpeed;
    this.justLandedImpactSpeed = 0;
    return val;
  }

  public respawn(
    feetPos: readonly [number, number, number],
    lookAt: readonly [number, number, number],
  ): void {
    this.physics.teleportPlayer(feetPos);
    this.feetPosition.set(feetPos[0], feetPos[1], feetPos[2]);
    this.velocity.set(0, 0, 0);
    this.grounded = true;
    this.crouching = false;
    this.silentWalking = false;
    this.currentEyeHeight = PLAYER_CONFIG.standingEyeHeight;
    this.coyoteTimer = 0;
    this.jumpBufferTimer = 0;
    this.kickPitchRad = 0;
    this.kickYawRad = 0;
    this.hitFlinchRollRad = 0;
    this.strafeTiltRad = 0;
    this.landDipOffset = 0;
    this.landDipTarget = 0;
    this.jumpTakeoffOffset = 0;
    this.justLandedImpactSpeed = 0;
    this.yaw = Math.atan2(-(lookAt[0] - feetPos[0]), -(lookAt[2] - feetPos[2]));
    this.pitch = 0;
  }

  private accelerate(wishDir: THREE.Vector3, maxSpeed: number, accel: number, dt: number): void {
    if (wishDir.lengthSq() < 1e-6) return;
    const currentDot = this.velocity.x * wishDir.x + this.velocity.z * wishDir.z;
    const addSpeed = maxSpeed - currentDot;
    if (addSpeed <= 0) return;
    const accelSpeed = Math.min(addSpeed, accel * dt * maxSpeed * 0.25);
    this.velocity.x += wishDir.x * accelSpeed;
    this.velocity.z += wishDir.z * accelSpeed;
  }
}
