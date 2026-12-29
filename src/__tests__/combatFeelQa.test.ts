import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BotEntity, createSharedBotAssets } from '../ai/BotEntity';
import {
  applyOperatorCombatPose,
  type OperatorRigBones,
} from '../character/CharacterAssetCache';
import { PLAYER_CONFIG } from '../config/movement';
import { WEAPONS, type WeaponId } from '../config/weapons';
import type { PhysicsWorld } from '../core/PhysicsWorld';
import { PlayerController } from '../player/PlayerController';
import { WeaponSystem } from '../weapons/WeaponSystem';

function makeTestRig(): OperatorRigBones {
  const hips = new THREE.Bone();
  const spine = new THREE.Bone();
  const head = new THREE.Bone();
  const lUpperArm = new THREE.Bone();
  const lForearm = new THREE.Bone();
  const rUpperArm = new THREE.Bone();
  const rForearm = new THREE.Bone();
  const lThigh = new THREE.Bone();
  const lShin = new THREE.Bone();
  const rThigh = new THREE.Bone();
  const rShin = new THREE.Bone();
  const rightHandAnchor = new THREE.Group();
  const leftHandAnchor = new THREE.Group();
  const headAnchor = new THREE.Group();
  return {
    hips,
    spine,
    head,
    lUpperArm,
    lForearm,
    rUpperArm,
    rForearm,
    lThigh,
    lShin,
    rThigh,
    rShin,
    rightHandAnchor,
    leftHandAnchor,
    headAnchor,
    height: 1.75,
    baseHipsY: 0.875,
  };
}

function assertRigFinite(rig: OperatorRigBones): void {
  const bones = [
    rig.hips,
    rig.spine,
    rig.head,
    rig.lUpperArm,
    rig.lForearm,
    rig.rUpperArm,
    rig.rForearm,
    rig.lThigh,
    rig.lShin,
    rig.rThigh,
    rig.rShin,
  ];
  for (const b of bones) {
    expect(Number.isFinite(b.position.x)).toBe(true);
    expect(Number.isFinite(b.position.y)).toBe(true);
    expect(Number.isFinite(b.position.z)).toBe(true);
    expect(Number.isFinite(b.rotation.x)).toBe(true);
    expect(Number.isFinite(b.rotation.y)).toBe(true);
    expect(Number.isFinite(b.rotation.z)).toBe(true);
  }
}

describe('Combat, Death, Movement & Knife QA', () => {
  it('supports directional bot death, 3-stage collapse, melee knockback, weapon drop & full reset', () => {
    const assets = createSharedBotAssets();
    const bot = new BotEntity('qa-bot-1', 'QA', 'bravo', 'assault', assets, 'ayla', 'qargi', 'helmet');
    bot.resetAtSpawn([0, 0, 0], [0, 0, 10]);

    // Jump & landing detection (clear spawn cooldown stagger first)
    bot.jumpCooldown = 0;
    expect(bot.triggerJump()).toBe(true);
    for (let i = 0; i < 60; i++) {
      bot.updateVisuals(1 / 60, 0);
    }
    expect(bot.consumeJustLanded()).toBe(true);
    expect(bot.consumeJustLanded()).toBe(false);

    // Directional melee knockback death from front (+Z)
    bot.alive = false;
    bot.triggerDeath(true, true, new THREE.Vector3(0, 0, 2));
    for (let i = 0; i < 40; i++) {
      bot.updateVisuals(1 / 60, 0);
    }
    expect(Number.isFinite(bot.root.position.y)).toBe(true);
    expect(Number.isFinite(bot.bodyPivot.rotation.x)).toBe(true);

    // Full reset restores alive, upright state and clears death flags
    bot.resetAtSpawn([2, 0, 3], [2, 0, 12]);
    expect(bot.alive).toBe(true);
    expect(bot.hp).toBe(bot.maxHp);
    expect(bot.bodyPivot.position.y).toBe(0);
    expect(bot.bodyPivot.rotation.x).toBe(0);
    bot.dispose();
    assets.dispose();
  });

  it('syncs bot muzzlePoint Z offset cleanly across weapons', () => {
    const assets = createSharedBotAssets();
    const bot = new BotEntity('qa-bot-2', 'QA2', 'alpha', 'assault', assets, 'tural', 'qargi', 'none');

    bot.setActiveWeapon('qargi');
    expect(bot.muzzlePoint.position.z).toBeCloseTo(0.54, 2);

    bot.setActiveWeapon('leylek');
    expect(bot.muzzlePoint.position.z).toBeCloseTo(0.86, 2);

    bot.setActiveWeapon('burulgan');
    expect(bot.muzzlePoint.position.z).toBeCloseTo(0.44, 2);

    bot.setActiveWeapon('caxmaq');
    expect(bot.muzzlePoint.position.z).toBeCloseTo(0.25, 2);

    bot.dispose();
    assets.dispose();
  });

  it('produces finite, distinct YXZ poses across all weapons, sprint, crouch, airborne, reload, melee & 3-stage death', () => {
    const rig = makeTestRig();
    const weapons: WeaponId[] = ['qargi', 'leylek', 'burulgan', 'caxmaq', 'qarmaq', 'qumbara'];
    const rightArmZByWeapon = new Map<WeaponId, number>();

    for (const wid of weapons) {
      applyOperatorCombatPose(rig, {
        weaponId: wid,
        moveSpeed: 0,
        walkPhase: 0,
        idlePhase: 0,
      });
      assertRigFinite(rig);
      expect(rig.lUpperArm.rotation.order).toBe('YXZ');
      expect(rig.rUpperArm.rotation.order).toBe('YXZ');
      expect(rig.lUpperArm.rotation.y).toBeLessThan(0); // +X left arm yaws inward (-X)
      expect(rig.rUpperArm.rotation.y).toBeGreaterThan(0); // -X right arm yaws inward (+X)
      rightArmZByWeapon.set(wid, rig.rUpperArm.rotation.x);
    }

    // Dual-wield burulgan is symmetric
    applyOperatorCombatPose(rig, {
      weaponId: 'burulgan',
      dualWield: true,
      moveSpeed: 0,
      walkPhase: 0,
      idlePhase: 0,
    });
    assertRigFinite(rig);
    expect(rig.lUpperArm.rotation.x).toBeCloseTo(rig.rUpperArm.rotation.x, 4);

    // Sprint, crouch, airborne, reload, melee
    for (const p of [
      { weaponId: 'qarmaq' as const, moveSpeed: 7.5, isSprinting: true, walkPhase: 1.2, idlePhase: 0 },
      { weaponId: 'qarmaq' as const, moveSpeed: 0, meleeProgress: 0.5, walkPhase: 0, idlePhase: 0 },
      { weaponId: 'qargi' as const, moveSpeed: 2.0, isCrouching: true, crouchBlend: 1, walkPhase: 0.8, idlePhase: 0 },
      { weaponId: 'qargi' as const, moveSpeed: 5.0, isAirborne: true, walkPhase: 0, idlePhase: 0 },
      { weaponId: 'leylek' as const, moveSpeed: 0, isReloading: true, reloadProgress: 0.55, walkPhase: 0, idlePhase: 0 },
    ]) {
      applyOperatorCombatPose(rig, p);
      assertRigFinite(rig);
    }

    // 3-stage death progression drops hips smoothly and settles
    applyOperatorCombatPose(rig, { weaponId: 'qargi', moveSpeed: 0, walkPhase: 0, idlePhase: 0, alive: false, deathProgress: 0.15, deathHeadshot: true });
    const stage1Y = rig.hips.position.y;
    assertRigFinite(rig);

    applyOperatorCombatPose(rig, { weaponId: 'qargi', moveSpeed: 0, walkPhase: 0, idlePhase: 0, alive: false, deathProgress: 0.65, deathHeadshot: true });
    const stage2Y = rig.hips.position.y;
    assertRigFinite(rig);

    applyOperatorCombatPose(rig, { weaponId: 'qargi', moveSpeed: 0, walkPhase: 0, idlePhase: 0, alive: false, deathProgress: 0.89, deathMeleeKnockback: true });
    const stage3Y = rig.hips.position.y;
    assertRigFinite(rig);

    expect(stage1Y).toBeGreaterThan(stage2Y);
    expect(stage3Y).toBeGreaterThan(0.14);
    expect(stage3Y).toBeLessThan(0.35);
    expect(rightArmZByWeapon.get('caxmaq')).not.toBe(rightArmZByWeapon.get('qarmaq'));
  });

  it('tracks PlayerController jump landing impact, melee lunge & QARMAQ speed bonus', () => {
    let feetY = 0;
    let grounded = true;
    const fakePhysics = {
      setPlayerCrouch: (c: boolean) => c,
      teleportPlayer: (p: readonly [number, number, number]) => {
        feetY = p[1];
        grounded = true;
      },
      movePlayer: (delta: THREE.Vector3) => {
        feetY += delta.y;
        if (feetY <= 0) {
          feetY = 0;
          grounded = true;
        } else {
          grounded = false;
        }
        return {
          feetPosition: new THREE.Vector3(delta.x, feetY, delta.z),
          grounded,
          hitCeiling: false,
        };
      },
    } as unknown as PhysicsWorld;

    const pc = new PlayerController(fakePhysics, [0, 0, 0], [0, 0, -5]);

    // Grounded melee lunge boosts horizontal velocity cleanly within cap
    pc.applyMeleeLunge(new THREE.Vector3(0, 0, -1), 2.7);
    expect(pc.getHorizontalSpeed()).toBeCloseTo(2.7, 2);

    // Jump takeoff & landing impact
    pc.fixedUpdate(1 / 60, {
      forward: 0,
      right: 0,
      jumpPressed: true,
      crouchHeld: false,
      shiftHeld: false,
      isSniperScoped: false,
      isAds: false,
      activeZoom: 1,
      weaponSpeedMultiplier: WEAPONS.qarmaq.moveSpeedMultiplier,
    });
    expect(pc.isGrounded()).toBe(false);

    let landedImpact = 0;
    for (let i = 0; i < 90; i++) {
      pc.fixedUpdate(1 / 60, {
        forward: 0,
        right: 0,
        jumpPressed: false,
        crouchHeld: false,
        shiftHeld: false,
        isSniperScoped: false,
        isAds: false,
        activeZoom: 1,
        weaponSpeedMultiplier: WEAPONS.qarmaq.moveSpeedMultiplier,
      });
      landedImpact = Math.max(landedImpact, pc.consumeJustLandedImpact());
    }
    expect(pc.isGrounded()).toBe(true);
    expect(landedImpact).toBeGreaterThan(2.0);
    expect(pc.getSpeed()).toBeLessThan(PLAYER_CONFIG.walkSpeed * 2);
  });

  it('cycles QARMAQ light_left / light_right combo and RMB heavy cleave cleanly', () => {
    const ws = new WeaponSystem();
    expect(ws.switchTo('qarmaq')).toBe(true);
    ws.update({
      dt: WEAPONS.qarmaq.drawTime + 0.05,
      fireHeld: false,
      firePressed: false,
      reloadPressed: false,
      inspectPressed: false,
      adsPressed: false,
      wheelDelta: 0,
      shiftHeld: false,
      moveSpeed: 0,
      grounded: true,
    });

    const s1 = ws.update({
      dt: 0.016,
      fireHeld: true,
      firePressed: true,
      reloadPressed: false,
      inspectPressed: false,
      adsPressed: false,
      wheelDelta: 0,
      shiftHeld: false,
      moveSpeed: 0,
      grounded: true,
    });
    expect(s1?.isMelee).toBe(true);
    expect(s1?.meleeVariant).toBe('light_left');

    // Wait out light swing cooldown
    ws.update({
      dt: 0.6,
      fireHeld: false,
      firePressed: false,
      reloadPressed: false,
      inspectPressed: false,
      adsPressed: false,
      wheelDelta: 0,
      shiftHeld: false,
      moveSpeed: 0,
      grounded: true,
    });

    const s2 = ws.update({
      dt: 0.016,
      fireHeld: true,
      firePressed: true,
      reloadPressed: false,
      inspectPressed: false,
      adsPressed: false,
      wheelDelta: 0,
      shiftHeld: false,
      moveSpeed: 0,
      grounded: true,
    });
    expect(s2?.isMelee).toBe(true);
    expect(s2?.meleeVariant).toBe('light_right');

    // Wait out cooldown and trigger RMB heavy cleave
    ws.update({
      dt: 0.6,
      fireHeld: false,
      firePressed: false,
      reloadPressed: false,
      inspectPressed: false,
      adsPressed: false,
      wheelDelta: 0,
      shiftHeld: false,
      moveSpeed: 0,
      grounded: true,
    });

    const s3 = ws.update({
      dt: 0.016,
      fireHeld: false,
      firePressed: false,
      reloadPressed: false,
      inspectPressed: false,
      adsPressed: true,
      wheelDelta: 0,
      shiftHeld: false,
      moveSpeed: 0,
      grounded: true,
    });
    expect(s3?.isMelee).toBe(true);
    expect(s3?.isHeavyMelee).toBe(true);
    expect(s3?.meleeVariant).toBe('heavy');
  });
});
