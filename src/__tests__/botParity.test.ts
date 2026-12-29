import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BotEntity, createSharedBotAssets } from '../ai/BotEntity';
import { getHeadgearById } from '../config/headgear';
import { WEAPONS } from '../config/weapons';

describe('BotEntity player-parity mechanics', () => {
  it('supports jumping arc, landing squash, crouching eye drop, and headgear HP', () => {
    const assets = createSharedBotAssets();
    const bot = new BotEntity('bot-test-1', 'TestBot', 'bravo', 'assault', assets, 'tural', 'burulgan', 'red_beret');
    const gear = getHeadgearById('red_beret');
    expect(bot.maxHp).toBe(100 + gear.bonusHp);
    expect(bot.hp).toBe(bot.maxHp);
    expect(bot.headgearCharges).toBe(gear.headshotBlockCharges);
    expect(bot.primaryWeaponId).toBe('burulgan');
    expect(bot.weaponId).toBe('burulgan');

    // Jump arc rises above 0 then lands cleanly with squash
    bot.jumpCooldown = 0;
    expect(bot.triggerJump()).toBe(true);
    expect(bot.triggerJump()).toBe(false); // blocked mid-air
    bot.updateVisuals(0.15, 3.0);
    expect(bot.jumpY).toBeGreaterThan(0.5);
    for (let i = 0; i < 40; i++) {
      bot.updateVisuals(0.05, 3.0);
    }
    expect(bot.jumpY).toBe(0);

    // Crouch lowers bot eye position dynamically
    const eyeStand = bot.getEyePosition(new THREE.Vector3()).y;
    bot.isCrouching = true;
    for (let i = 0; i < 30; i++) {
      bot.updateVisuals(0.05, 0);
    }
    const eyeCrouch = bot.getEyePosition(new THREE.Vector3()).y;
    expect(eyeCrouch).toBeLessThan(eyeStand - 0.35);

    bot.dispose();
    assets.dispose();
  });

  it('switches weapons cleanly preserving primary & pistol magazine ammo', () => {
    const assets = createSharedBotAssets();
    const bot = new BotEntity('bot-test-2', 'TestBot2', 'alpha', 'assault', assets, 'nergiz', 'qargi', 'helmet');
    expect(bot.weaponId).toBe('qargi');
    bot.magAmmo = 12;

    bot.setActiveWeapon('caxmaq');
    expect(bot.weaponId).toBe('caxmaq');
    expect(bot.primaryMagAmmo).toBe(12);
    expect(bot.magAmmo).toBe(WEAPONS.caxmaq.magSize);
    bot.magAmmo = 7;

    bot.setActiveWeapon('qarmaq');
    expect(bot.weaponId).toBe('qarmaq');
    expect(bot.pistolMagAmmo).toBe(7);

    bot.setActiveWeapon('qargi');
    expect(bot.weaponId).toBe('qargi');
    expect(bot.magAmmo).toBe(12);

    bot.resetAtSpawn([0, 0, 0], [0, 0, 1]);
    expect(bot.hp).toBe(bot.maxHp);
    expect(bot.grenadesRemaining).toBe(1);
    expect(bot.primaryMagAmmo).toBe(WEAPONS.qargi.magSize);
    expect(bot.pistolMagAmmo).toBe(WEAPONS.caxmaq.magSize);

    bot.dispose();
    assets.dispose();
  });
});
