import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { MapBlock } from '../config/map';
import { PLAYER_CONFIG } from '../config/movement';

export interface PlayerMoveResult {
  feetPosition: THREE.Vector3;
  grounded: boolean;
  hitCeiling: boolean;
}

/**
 * Rapier physics wrapper handling static map collision and the player's
 * kinematic capsule character controller.
 */
export class PhysicsWorld {
  private readonly world: RAPIER.World;
  private readonly controller: RAPIER.KinematicCharacterController;
  private readonly playerBody: RAPIER.RigidBody;
  private readonly playerCollider: RAPIER.Collider;
  private playerCrouched = false;
  private currentHalfHeight: number;
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpQuat = new THREE.Quaternion();

  private constructor(
    world: RAPIER.World,
    blocks: readonly MapBlock[],
    spawnFeetPos: readonly [number, number, number],
  ) {
    this.world = world;

    for (const block of blocks) {
      this.createStaticBlock(block);
    }

    const r = PLAYER_CONFIG.capsuleRadius;
    this.currentHalfHeight = Math.max(0.1, (PLAYER_CONFIG.standingHeight - r * 2) * 0.5);
    const centerY = spawnFeetPos[1] + this.currentHalfHeight + r;

    const bodyDesc = RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
      spawnFeetPos[0],
      centerY,
      spawnFeetPos[2],
    );
    this.playerBody = this.world.createRigidBody(bodyDesc);

    const colliderDesc = RAPIER.ColliderDesc.capsule(this.currentHalfHeight, r);
    this.playerCollider = this.world.createCollider(colliderDesc, this.playerBody);

    this.controller = this.world.createCharacterController(
      PLAYER_CONFIG.characterControllerOffset,
    );
    this.controller.setMaxSlopeClimbAngle((PLAYER_CONFIG.maxSlopeClimbDeg * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((PLAYER_CONFIG.minSlopeSlideDeg * Math.PI) / 180);
    this.controller.enableAutostep(
      PLAYER_CONFIG.autoStepHeight,
      PLAYER_CONFIG.autoStepMinWidth,
      false,
    );
    this.controller.enableSnapToGround(PLAYER_CONFIG.snapToGroundDistance);
    this.controller.setApplyImpulsesToDynamicBodies(false);
    this.world.step();
  }

  public static async create(
    blocks: readonly MapBlock[],
    spawnFeetPos: readonly [number, number, number],
  ): Promise<PhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World({ x: 0, y: -PLAYER_CONFIG.gravity, z: 0 });
    return new PhysicsWorld(world, blocks, spawnFeetPos);
  }

  public canStandUp(): boolean {
    if (!this.playerCrouched) return true;
    const r = PLAYER_CONFIG.capsuleRadius;
    const standingHalf = Math.max(0.1, (PLAYER_CONFIG.standingHeight - r * 2) * 0.5);
    const feet = this.getPlayerFeetPosition();
    const clearanceOriginY = feet.y + PLAYER_CONFIG.crouchHeight - 0.1;
    const extraHeight = standingHalf * 2 + r * 2 - (PLAYER_CONFIG.crouchHeight - 0.1) + 0.08;

    // Sample center + 4 edge offsets around the player radius to prevent clipping into beams.
    const offsets: readonly [number, number][] = [
      [0, 0],
      [r * 0.65, 0],
      [-r * 0.65, 0],
      [0, r * 0.65],
      [0, -r * 0.65],
    ];
    for (const [ox, oz] of offsets) {
      const ray = new RAPIER.Ray(
        { x: feet.x + ox, y: clearanceOriginY, z: feet.z + oz },
        { x: 0, y: 1, z: 0 },
      );
      const hit = this.world.castRay(
        ray,
        extraHeight,
        true,
        undefined,
        undefined,
        this.playerCollider,
      );
      if (hit !== null) {
        return false;
      }
    }
    return true;
  }

  public setPlayerCrouch(crouched: boolean): boolean {
    if (crouched === this.playerCrouched) return this.playerCrouched;
    if (!crouched && !this.canStandUp()) {
      return true;
    }

    const r = PLAYER_CONFIG.capsuleRadius;
    const feet = this.getPlayerFeetPosition();
    const targetHeight = crouched ? PLAYER_CONFIG.crouchHeight : PLAYER_CONFIG.standingHeight;
    const newHalfHeight = Math.max(0.1, (targetHeight - r * 2) * 0.5);

    this.playerCollider.setHalfHeight(newHalfHeight);
    this.currentHalfHeight = newHalfHeight;
    this.playerCrouched = crouched;

    const newCenterY = feet.y + newHalfHeight + r;
    this.playerBody.setTranslation({ x: feet.x, y: newCenterY, z: feet.z }, true);
    this.playerBody.setNextKinematicTranslation({ x: feet.x, y: newCenterY, z: feet.z });
    this.world.step();
    return this.playerCrouched;
  }

  public getPlayerFeetPosition(): THREE.Vector3 {
    const t = this.playerBody.translation();
    return new THREE.Vector3(t.x, t.y - this.currentHalfHeight - PLAYER_CONFIG.capsuleRadius, t.z);
  }

  public teleportPlayer(feetPos: readonly [number, number, number]): void {
    const r = PLAYER_CONFIG.capsuleRadius;
    this.currentHalfHeight = Math.max(0.1, (PLAYER_CONFIG.standingHeight - r * 2) * 0.5);
    this.playerCollider.setHalfHeight(this.currentHalfHeight);
    this.playerCrouched = false;
    const centerY = feetPos[1] + this.currentHalfHeight + r;
    this.playerBody.setTranslation({ x: feetPos[0], y: centerY, z: feetPos[2] }, true);
    this.playerBody.setNextKinematicTranslation({ x: feetPos[0], y: centerY, z: feetPos[2] });
    this.world.step();
  }

  public movePlayer(desiredDelta: THREE.Vector3): PlayerMoveResult {
    this.controller.computeColliderMovement(this.playerCollider, {
      x: desiredDelta.x,
      y: desiredDelta.y,
      z: desiredDelta.z,
    });
    const corrected = this.controller.computedMovement();
    const current = this.playerBody.translation();
    const nextPos = {
      x: current.x + corrected.x,
      y: current.y + corrected.y,
      z: current.z + corrected.z,
    };

    this.playerBody.setNextKinematicTranslation(nextPos);
    this.world.step();

    const hitCeiling = desiredDelta.y > 0.001 && corrected.y < desiredDelta.y * 0.5;
    const grounded = this.controller.computedGrounded();
    return {
      feetPosition: new THREE.Vector3(
        nextPos.x,
        nextPos.y - this.currentHalfHeight - PLAYER_CONFIG.capsuleRadius,
        nextPos.z,
      ),
      grounded,
      hitCeiling,
    };
  }

  public dispose(): void {
    this.world.free();
  }

  private createStaticBlock(block: MapBlock): void {
    const [sx, sy, sz] = block.size;
    const bodyDesc = RAPIER.RigidBodyDesc.fixed().setTranslation(
      block.pos[0],
      block.pos[1],
      block.pos[2],
    );

    if (block.rot) {
      this.tmpEuler.set(block.rot[0], block.rot[1], block.rot[2], 'XYZ');
      this.tmpQuat.setFromEuler(this.tmpEuler);
      bodyDesc.setRotation({
        x: this.tmpQuat.x,
        y: this.tmpQuat.y,
        z: this.tmpQuat.z,
        w: this.tmpQuat.w,
      });
    }

    const body = this.world.createRigidBody(bodyDesc);
    const colliderDesc = RAPIER.ColliderDesc.cuboid(sx * 0.5, sy * 0.5, sz * 0.5);
    this.world.createCollider(colliderDesc, body);
  }
}
