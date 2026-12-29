import { describe, expect, it } from 'vitest';
import { WEAPONS } from '../config/weapons';
import { WeaponSystem, type WeaponUpdateInput } from '../weapons/WeaponSystem';

function baseInput(overrides: Partial<WeaponUpdateInput> = {}): WeaponUpdateInput {
  return {
    dt: 0.016,
    fireHeld: false,
    firePressed: false,
    reloadPressed: false,
    inspectPressed: false,
    adsPressed: false,
    wheelDelta: 0,
    shiftHeld: false,
    moveSpeed: 0,
    grounded: true,
    ...overrides,
  };
}

function advance(ws: WeaponSystem, seconds: number, input: Partial<WeaponUpdateInput> = {}): number {
  let shots = 0;
  const step = 0.01;
  const count = Math.ceil(seconds / step);
  for (let i = 0; i < count; i++) {
    if (ws.update(baseInput({ dt: step, ...input }))) shots++;
  }
  return shots;
}

describe('WeaponSystem', () => {
  it('fires QARGI at ~680 RPM with accurate first 5 shots then stronger recoil', () => {
    const ws = new WeaponSystem();
    advance(ws, WEAPONS.qargi.drawTime + 0.05);

    const shotPitches: number[] = [];
    for (let i = 0; i < 8; i++) {
      const shot = ws.update(baseInput({ dt: 0.1, fireHeld: true }));
      expect(shot).not.toBeNull();
      shotPitches.push(shot!.recoilPitchDeg);
    }

    // First 5 shots stay low-recoil and accurate; shot 6 jumps meaningfully.
    expect(Math.max(...shotPitches.slice(0, 5))).toBeLessThan(0.3);
    expect(shotPitches[5]).toBeGreaterThan(0.6);

    // Cadence check over 1 second (~11 shots at 680 RPM = 11.33 shots/sec)
    const ws2 = new WeaponSystem();
    advance(ws2, WEAPONS.qargi.drawTime + 0.05);
    const shotsInOneSec = advance(ws2, 1.0, { fireHeld: true });
    expect(shotsInOneSec).toBeGreaterThanOrEqual(11);
    expect(shotsInOneSec).toBeLessThanOrEqual(13);
  });

  it('supports QARGI 1.5x ADS toggle and 2.4 s reload', () => {
    const ws = new WeaponSystem();
    advance(ws, WEAPONS.qargi.drawTime + 0.05);

    ws.update(baseInput({ adsPressed: true }));
    expect(ws.getActiveZoom()).toBe(1.5);
    ws.update(baseInput({ adsPressed: true }));
    expect(ws.getActiveZoom()).toBe(1.0);

    // Fire 5 bullets then reload
    for (let i = 0; i < 5; i++) {
      ws.update(baseInput({ dt: 0.1, fireHeld: true }));
    }
    expect(ws.getActiveState().magAmmo).toBe(25);
    ws.update(baseInput({ reloadPressed: true }));
    expect(ws.getAnimState()).toBe('reload');

    advance(ws, 2.0);
    expect(ws.getActiveState().magAmmo).toBe(25);
    advance(ws, 0.5);
    expect(ws.getActiveState().magAmmo).toBe(30);
    expect(ws.getActiveState().reserveAmmo).toBe(115);
  });

  it('enforces LEYLEK 40 RPM bolt cycle, 4x/8x zoom cycling, and 3.0 s hold-breath', () => {
    const ws = new WeaponSystem();
    ws.switchTo('leylek');
    expect(ws.getActiveId()).toBe('leylek');
    advance(ws, WEAPONS.leylek.drawTime + 0.05);

    // Unscoped spread is large
    const hipSpread = ws.getCurrentSpreadDeg(0, true);
    expect(hipSpread).toBeGreaterThanOrEqual(6.0);

    // Cycle zoom: hip -> 4x -> 8x -> hip
    ws.update(baseInput({ adsPressed: true }));
    expect(ws.getActiveZoom()).toBe(4);
    expect(ws.getCurrentSpreadDeg(0, true)).toBeLessThan(0.1);

    ws.update(baseInput({ wheelDelta: 1 }));
    expect(ws.getActiveZoom()).toBe(8);

    // Hold breath drains to 0 over 3.0 s and zeroes sway while active
    ws.update(baseInput({ dt: 0.2, shiftHeld: true }));
    expect(ws.isHoldingBreath()).toBe(true);
    expect(ws.getScopeSway()).toEqual({ yawRad: 0, pitchRad: 0 });
    advance(ws, 2.8, { shiftHeld: true });
    expect(ws.getBreathSeconds()).toBeCloseTo(0, 2);
    expect(ws.isHoldingBreath()).toBe(false);

    // Release shift regenerates breath
    advance(ws, 1.0, { shiftHeld: false });
    expect(ws.getBreathSeconds()).toBeGreaterThan(0.5);

    // Bolt cycle lock (~1.5 s at 40 RPM)
    const first = ws.update(baseInput({ dt: 0.02, firePressed: true }));
    expect(first).not.toBeNull();
    const blocked = ws.update(baseInput({ dt: 0.5, firePressed: true }));
    expect(blocked).toBeNull();
    advance(ws, 1.1);
    const second = ws.update(baseInput({ dt: 0.02, firePressed: true }));
    expect(second).not.toBeNull();

    // Last-weapon switch Q toggles back to Qargi
    ws.switchToLast();
    expect(ws.getActiveId()).toBe('qargi');
  });

  it('reloads LEYLEK in 3.4 seconds', () => {
    const ws = new WeaponSystem();
    ws.switchTo('leylek');
    advance(ws, WEAPONS.leylek.drawTime + 0.05);

    ws.update(baseInput({ firePressed: true }));
    expect(ws.getActiveState().magAmmo).toBe(4);
    advance(ws, 1.6);

    // Reloads LEYLEK in 3.4 seconds
    ws.update(baseInput({ reloadPressed: true }));
    advance(ws, 3.0);
    expect(ws.getActiveState().magAmmo).toBe(4);
    advance(ws, 0.5);
    expect(ws.getActiveState().magAmmo).toBe(5);
    expect(ws.getActiveState().reserveAmmo).toBe(24);
  });

  it('handles CAXMAQ semi-auto pistol (12 mag, 1.5 s reload), QARMAQ melee, and QUMBARA', () => {
    const ws = new WeaponSystem();
    ws.switchTo('caxmaq');
    advance(ws, WEAPONS.caxmaq.drawTime + 0.05);

    // Semi-auto requires press, not just hold
    expect(ws.update(baseInput({ dt: 0.05, fireHeld: true, firePressed: false }))).toBeNull();
    const shot = ws.update(baseInput({ dt: 0.05, fireHeld: true, firePressed: true }));
    expect(shot?.weaponId).toBe('caxmaq');
    expect(shot?.isMelee).toBe(false);
    expect(ws.getActiveState().magAmmo).toBe(11);

    ws.update(baseInput({ reloadPressed: true }));
    advance(ws, 1.6);
    expect(ws.getActiveState().magAmmo).toBe(12);
    expect(ws.getActiveState().reserveAmmo).toBe(47);

    // Qarmaq melee swing
    ws.switchTo('qarmaq');
    advance(ws, WEAPONS.qarmaq.drawTime + 0.05);
    const swing = ws.update(baseInput({ dt: 0.05, firePressed: true }));
    expect(swing?.isMelee).toBe(true);
    expect(ws.getAnimState()).toBe('melee');

    // Grenade throw and respawn refill
    expect(ws.tryThrowGrenade()).toBe(true);
    expect(ws.getGrenadesRemaining()).toBe(0);
    expect(ws.tryThrowGrenade()).toBe(false);

    ws.resetForRespawn('leylek');
    expect(ws.getActiveId()).toBe('leylek');
    expect(ws.getGrenadesRemaining()).toBe(1);
    expect(ws.getActiveState().magAmmo).toBe(WEAPONS.leylek.magSize);
  });

  it('fires BURULGAN at ~1080 RPM with flat counter-recoil, 33 mag, 1.9 s reload, and 1.25x ADS', () => {
    const ws = new WeaponSystem();
    ws.switchTo('burulgan');
    expect(ws.getActiveId()).toBe('burulgan');
    advance(ws, WEAPONS.burulgan.drawTime + 0.05);

    // 1.25x red-dot ADS toggle
    ws.update(baseInput({ adsPressed: true }));
    expect(ws.getActiveZoom()).toBe(1.25);
    ws.update(baseInput({ adsPressed: true }));
    expect(ws.getActiveZoom()).toBe(1.0);

    // First 7 shots exhibit flat counter-recoil climb (< 0.25 deg)
    const pitches: number[] = [];
    for (let i = 0; i < 7; i++) {
      const shot = ws.update(baseInput({ dt: 0.06, fireHeld: true }));
      expect(shot?.weaponId).toBe('burulgan');
      pitches.push(shot!.recoilPitchDeg);
    }
    expect(Math.max(...pitches)).toBeLessThan(0.25);
    expect(ws.getActiveState().magAmmo).toBe(26);

    // Reload takes 1.9 seconds
    ws.update(baseInput({ reloadPressed: true }));
    expect(ws.getAnimState()).toBe('reload');
    advance(ws, 1.5);
    expect(ws.getActiveState().magAmmo).toBe(26);
    advance(ws, 0.5);
    expect(ws.getActiveState().magAmmo).toBe(33);
    expect(ws.getActiveState().reserveAmmo).toBe(158);

    // High-RPM cadence check (~18 shots/sec at 1080 RPM)
    const ws2 = new WeaponSystem();
    ws2.resetForRespawn('burulgan');
    advance(ws2, WEAPONS.burulgan.drawTime + 0.05);
    const shotsInOneSec = advance(ws2, 1.0, { fireHeld: true });
    expect(shotsInOneSec).toBeGreaterThanOrEqual(17);
    expect(shotsInOneSec).toBeLessThanOrEqual(19);
  });

  it('supports Slot 6 QUMBARA throwable weapon with throw anim and Poliqon refill', () => {
    const ws = new WeaponSystem();
    ws.switchTo('qumbara');
    expect(ws.getActiveId()).toBe('qumbara');
    expect(WEAPONS.qumbara.slot).toBe(6);
    expect(WEAPONS.qumbara.fireMode).toBe('throwable');
    advance(ws, WEAPONS.qumbara.drawTime + 0.05);

    const thrown = ws.update(baseInput({ dt: 0.02, firePressed: true }));
    expect(thrown?.isThrow).toBe(true);
    expect(ws.getAnimState()).toBe('throw');
    expect(ws.getGrenadesRemaining()).toBe(0);

    // Cannot throw again until refilled
    expect(ws.update(baseInput({ dt: 0.8, firePressed: true }))).toBeNull();

    ws.refillPoliqonAmmo();
    expect(ws.getGrenadesRemaining()).toBe(1);
    expect(ws.getActiveState().magAmmo).toBe(1);
  });
});

describe('ARI (burulgan) Single / Dual-Wield mode', () => {
  it('defaults to single mode with 33-round mag capacity', () => {
    const ws = new WeaponSystem();
    ws.switchTo('burulgan');
    expect(ws.isBurulganDual()).toBe(false);
    expect(ws.getEffectiveMagSize('burulgan')).toBe(33);
    expect(ws.getEffectiveMagSize()).toBe(33);
    expect(ws.getActiveState().magAmmo).toBe(33);
  });

  it('conserves ammo strictly when switching Single -> Dual (full and partial reserves)', () => {
    // Full 33 + plenty of reserve -> 66 mag, reserve reduced by exactly 33
    const wsFull = new WeaponSystem();
    wsFull.switchTo('burulgan');
    const stFull = wsFull.getActiveState();
    const initialTotal = stFull.magAmmo + stFull.reserveAmmo;
    expect(wsFull.setBurulganDual(true, true)).toBe(true);
    expect(wsFull.setBurulganDual(true, true)).toBe(false);
    expect(wsFull.isBurulganDual()).toBe(true);
    expect(wsFull.getEffectiveMagSize('burulgan')).toBe(66);
    expect(stFull.magAmmo).toBe(66);
    expect(stFull.reserveAmmo).toBe(WEAPONS.burulgan.reserveAmmo - 33);
    expect(stFull.magAmmo + stFull.reserveAmmo).toBe(initialTotal);

    // Partial 20 + limited reserve 10 -> 30 mag, reserve 0 (no free ammo invented)
    const wsPartial = new WeaponSystem();
    wsPartial.switchTo('burulgan');
    const stPartial = wsPartial.getActiveState();
    stPartial.magAmmo = 20;
    stPartial.reserveAmmo = 10;
    wsPartial.toggleBurulganDual(true);
    expect(wsPartial.isBurulganDual()).toBe(true);
    expect(stPartial.magAmmo).toBe(30);
    expect(stPartial.reserveAmmo).toBe(0);
    expect(stPartial.magAmmo + stPartial.reserveAmmo).toBe(30);
  });

  it('conserves ammo strictly when switching Dual -> Single (overflow returned to reserve)', () => {
    // 66 mag -> 33 mag, overflow 33 returned to reserve
    const wsOverflow = new WeaponSystem();
    wsOverflow.switchTo('burulgan');
    wsOverflow.setBurulganDual(true, true);
    const stOverflow = wsOverflow.getActiveState();
    const total = stOverflow.magAmmo + stOverflow.reserveAmmo;
    expect(wsOverflow.setBurulganDual(false, true)).toBe(true);
    expect(wsOverflow.isBurulganDual()).toBe(false);
    expect(wsOverflow.getEffectiveMagSize('burulgan')).toBe(33);
    expect(stOverflow.magAmmo).toBe(33);
    expect(stOverflow.reserveAmmo).toBe(WEAPONS.burulgan.reserveAmmo);
    expect(stOverflow.magAmmo + stOverflow.reserveAmmo).toBe(total);

    // 25 mag -> 25 mag, reserve unchanged
    const wsUnder = new WeaponSystem();
    wsUnder.switchTo('burulgan');
    wsUnder.setBurulganDual(true, true);
    const stUnder = wsUnder.getActiveState();
    stUnder.magAmmo = 25;
    stUnder.reserveAmmo = 40;
    wsUnder.setBurulganDual(false, true);
    expect(stUnder.magAmmo).toBe(25);
    expect(stUnder.reserveAmmo).toBe(40);
  });

  it('alternates dualHand right -> left -> right -> left on consecutive shots', () => {
    const ws = new WeaponSystem();
    ws.switchTo('burulgan');
    ws.setBurulganDual(true, true);
    advance(ws, WEAPONS.burulgan.drawTime + 0.05);

    const hands: Array<'left' | 'right' | undefined> = [];
    for (let i = 0; i < 4; i++) {
      const shot = ws.update(baseInput({ dt: 0.08, fireHeld: true }));
      expect(shot?.weaponId).toBe('burulgan');
      hands.push(shot?.dualHand);
    }
    expect(hands).toEqual(['right', 'left', 'right', 'left']);
  });

  it('fires ~1.45x faster in dual mode with wider akimbo spread', () => {
    const wsSingle = new WeaponSystem();
    wsSingle.resetForRespawn('burulgan', true);
    const singleSpread = wsSingle.getCurrentSpreadDeg(0, true);
    const singleShots = advance(wsSingle, 1.0, { fireHeld: true });

    const wsDual = new WeaponSystem();
    wsDual.resetForRespawn('burulgan', true);
    wsDual.setBurulganDual(true, true);
    const dualSpread = wsDual.getCurrentSpreadDeg(0, true);
    const dualShots = advance(wsDual, 1.0, { fireHeld: true });

    expect(dualSpread).toBeCloseTo(singleSpread * 1.45, 4);
    expect(singleShots).toBeGreaterThanOrEqual(17);
    expect(singleShots).toBeLessThanOrEqual(19);
    expect(dualShots).toBeGreaterThanOrEqual(25);
    expect(dualShots).toBeLessThanOrEqual(27);
  });

  it('blocks ADS while in dual mode and cancels active ADS/reload on toggle', () => {
    const ws = new WeaponSystem();
    ws.switchTo('burulgan');
    advance(ws, WEAPONS.burulgan.drawTime + 0.05);

    ws.update(baseInput({ adsPressed: true }));
    expect(ws.isAds()).toBe(true);
    expect(ws.getActiveZoom()).toBe(1.25);

    ws.setBurulganDual(true, true);
    expect(ws.isAds()).toBe(false);
    expect(ws.getActiveZoom()).toBe(1.0);

    ws.update(baseInput({ adsPressed: true }));
    expect(ws.isAds()).toBe(false);
    expect(ws.getActiveZoom()).toBe(1.0);

    // Cancel active reload on mode toggle
    ws.update(baseInput({ dt: 0.08, fireHeld: true }));
    ws.update(baseInput({ reloadPressed: true }));
    expect(ws.getAnimState()).toBe('reload');
    ws.setBurulganDual(false, true);
    expect(ws.getAnimState()).toBe('idle');
  });

  it('reloads dual mode to 66 rounds taking ~1.18x longer than single reload', () => {
    const ws = new WeaponSystem();
    ws.resetForRespawn('burulgan', true);
    ws.setBurulganDual(true, true);

    const expectedReload = WEAPONS.burulgan.reloadTime * 1.18;
    expect(ws.getEffectiveReloadTime('burulgan')).toBeCloseTo(expectedReload, 4);

    for (let i = 0; i < 6; i++) {
      ws.update(baseInput({ dt: 0.08, fireHeld: true }));
    }
    expect(ws.getActiveState().magAmmo).toBe(60);

    ws.update(baseInput({ reloadPressed: true }));
    expect(ws.getAnimState()).toBe('reload');

    // Still reloading at single reload duration (1.9 s)
    advance(ws, WEAPONS.burulgan.reloadTime);
    expect(ws.getAnimState()).toBe('reload');
    expect(ws.getActiveState().magAmmo).toBe(60);

    // Finishes by 1.18x reload duration (2.242 s)
    advance(ws, 0.45);
    expect(ws.getAnimState()).toBe('idle');
    expect(ws.getActiveState().magAmmo).toBe(66);
    expect(ws.getActiveState().reserveAmmo).toBe(WEAPONS.burulgan.reserveAmmo - 39);
  });

  it('resets dual mode back to single 33-round mode on respawn', () => {
    const ws = new WeaponSystem();
    ws.switchTo('burulgan');
    ws.setBurulganDual(true, true);
    expect(ws.isBurulganDual()).toBe(true);
    expect(ws.getEffectiveMagSize('burulgan')).toBe(66);

    ws.resetForRespawn('burulgan', true);
    expect(ws.isBurulganDual()).toBe(false);
    expect(ws.getEffectiveMagSize('burulgan')).toBe(33);
    expect(ws.getActiveState().magAmmo).toBe(33);
    expect(ws.getActiveState().reserveAmmo).toBe(WEAPONS.burulgan.reserveAmmo);
  });
});

describe('Kukri LMB/RMB, Leylek Q-Q & Mobility', () => {
  it('alternates Kukri LMB light combo left -> right -> left', () => {
    const ws = new WeaponSystem();
    ws.switchTo('qarmaq');
    advance(ws, WEAPONS.qarmaq.drawTime + 0.05);

    const lightCycle = 60 / WEAPONS.qarmaq.rpm;
    const s1 = ws.update(baseInput({ dt: 0.02, firePressed: true }));
    expect(s1?.isMelee).toBe(true);
    expect(s1?.meleeVariant).toBe('light_left');
    expect(s1?.isHeavyMelee).toBe(false);
    expect(ws.getMeleeVariant()).toBe('light_left');

    advance(ws, lightCycle + 0.02);
    const s2 = ws.update(baseInput({ dt: 0.02, firePressed: true }));
    expect(s2?.meleeVariant).toBe('light_right');
    expect(s2?.isHeavyMelee).toBe(false);
    expect(ws.getMeleeVariant()).toBe('light_right');

    advance(ws, lightCycle + 0.02);
    const s3 = ws.update(baseInput({ dt: 0.02, fireHeld: true }));
    expect(s3?.meleeVariant).toBe('light_left');
    expect(s3?.isHeavyMelee).toBe(false);
    expect(ws.getMeleeVariant()).toBe('light_left');
  });

  it('triggers Kukri RMB heavy chop with slower cycle and normalized anim progress', () => {
    const ws = new WeaponSystem();
    ws.switchTo('qarmaq');
    advance(ws, WEAPONS.qarmaq.drawTime + 0.05);

    const heavy = ws.update(baseInput({ dt: 0.02, adsPressed: true }));
    expect(heavy?.isMelee).toBe(true);
    expect(heavy?.meleeVariant).toBe('heavy');
    expect(heavy?.isHeavyMelee).toBe(true);
    expect(ws.getMeleeVariant()).toBe('heavy');
    expect(ws.getAnimState()).toBe('melee');

    const p0 = ws.getAnimProgress();
    expect(p0).toBeGreaterThanOrEqual(0);
    expect(p0).toBeLessThanOrEqual(1);

    const lightCycle = 60 / WEAPONS.qarmaq.rpm;
    advance(ws, lightCycle + 0.05);
    // Still cooling down from slower heavy chop
    const pMid = ws.getAnimProgress();
    expect(pMid).toBeGreaterThan(0);
    expect(pMid).toBeLessThan(1);
    expect(ws.update(baseInput({ dt: 0.02, firePressed: true }))).toBeNull();

    const heavyCycle = 60 / (WEAPONS.qarmaq.heavyRpm ?? 68);
    advance(ws, heavyCycle);
    const followUp = ws.update(baseInput({ dt: 0.02, firePressed: true }));
    expect(followUp?.meleeVariant).toBe('light_left');
    expect(followUp?.isHeavyMelee).toBe(false);
  });

  it('fires Leylek scoped shot with tight precision then immediately auto-unscopes', () => {
    const ws = new WeaponSystem();
    ws.switchTo('leylek');
    advance(ws, WEAPONS.leylek.drawTime + 0.05);

    ws.update(baseInput({ adsPressed: true }));
    expect(ws.getActiveZoom()).toBe(4);

    const shot = ws.update(baseInput({ dt: 0.02, firePressed: true }));
    expect(shot).not.toBeNull();
    expect(shot!.spreadDeg).toBeLessThan(0.1);
    expect(ws.getActiveZoom()).toBe(1);
    expect(ws.isSniperScoped()).toBe(false);
  });

  it('supports Leylek Q-Q quick-switch faster than full bolt lock without instant spam', () => {
    const ws = new WeaponSystem();
    ws.switchTo('leylek');
    advance(ws, WEAPONS.leylek.drawTime + 0.05);

    const first = ws.update(baseInput({ dt: 0.02, firePressed: true }));
    expect(first).not.toBeNull();
    expect(ws.getAnimState()).toBe('bolt');

    // Q-Q quick-switch cancels bolt animation and caps fireCooldown
    ws.switchTo('caxmaq');
    ws.switchTo('leylek');
    expect(ws.getAnimState()).toBe('draw');

    // Instant spam blocked right after switch
    expect(ws.update(baseInput({ dt: 0.02, firePressed: true }))).toBeNull();

    // Still blocked immediately after drawTime (drawTime + 0.36s buffer)
    advance(ws, WEAPONS.leylek.drawTime);
    expect(ws.update(baseInput({ dt: 0.02, firePressed: true }))).toBeNull();

    // Follow-up fires around ~0.95 s (faster than 1.5 s full bolt cycle)
    advance(ws, 0.41);
    const second = ws.update(baseInput({ dt: 0.02, firePressed: true }));
    expect(second).not.toBeNull();
  });

  it('orders weapon movement speed multipliers from fastest (Kukri) to heaviest (Leylek)', () => {
    expect(WEAPONS.qarmaq.moveSpeedMultiplier).toBeGreaterThan(WEAPONS.burulgan.moveSpeedMultiplier);
    expect(WEAPONS.burulgan.moveSpeedMultiplier).toBeGreaterThan(WEAPONS.qargi.moveSpeedMultiplier);
    expect(WEAPONS.qargi.moveSpeedMultiplier).toBeGreaterThan(WEAPONS.leylek.moveSpeedMultiplier);
  });
});

describe('Tactical vs Empty Reloads & Slide Lock-Back', () => {
  it('uses longer emptyReloadTime when magazine is 0 and tracks isReloadEmpty()', () => {
    const ws = new WeaponSystem();
    ws.resetForRespawn('qargi', true);
    const st = ws.getActiveState();

    // Tactical reload (ammo > 0) uses base reloadTime (2.4s)
    st.magAmmo = 10;
    ws.update(baseInput({ reloadPressed: true }));
    expect(ws.isReloadEmpty()).toBe(false);
    expect(ws.getActiveReloadDuration()).toBeCloseTo(WEAPONS.qargi.reloadTime, 4);
    advance(ws, WEAPONS.qargi.reloadTime + 0.05);
    expect(ws.getAnimState()).toBe('idle');
    expect(ws.isReloadEmpty()).toBe(false);

    // Empty reload (ammo === 0) uses emptyReloadTime (2.75s)
    st.magAmmo = 0;
    ws.update(baseInput({ reloadPressed: true }));
    expect(ws.isReloadEmpty()).toBe(true);
    expect(ws.getActiveReloadDuration()).toBeCloseTo(WEAPONS.qargi.emptyReloadTime!, 4);
    advance(ws, WEAPONS.qargi.reloadTime + 0.05);
    expect(ws.getAnimState()).toBe('reload');
    advance(ws, 0.45);
    expect(ws.getAnimState()).toBe('idle');
    expect(ws.isReloadEmpty()).toBe(false);
    expect(st.magAmmo).toBe(WEAPONS.qargi.magSize);
  });

  it('locks CAXMAQ slide back on empty and releases it late in empty reload', () => {
    const ws = new WeaponSystem();
    ws.switchTo('caxmaq');
    advance(ws, WEAPONS.caxmaq.drawTime + 0.05);
    const st = ws.getActiveState();

    expect(ws.isSlideLockedBack('caxmaq')).toBe(false);
    st.magAmmo = 1;
    ws.update(baseInput({ firePressed: true }));
    expect(st.magAmmo).toBe(0);
    expect(ws.isSlideLockedBack('caxmaq')).toBe(true);

    ws.update(baseInput({ reloadPressed: true }));
    expect(ws.isReloadEmpty()).toBe(true);
    expect(ws.isSlideLockedBack('caxmaq')).toBe(true);

    // Advances past 78% of emptyReloadTime (1.85s * 0.85 = 1.57s) -> slide releases forward
    advance(ws, WEAPONS.caxmaq.emptyReloadTime! * 0.85);
    expect(ws.isSlideLockedBack('caxmaq')).toBe(false);
    expect(ws.getAnimState()).toBe('reload');

    advance(ws, 0.4);
    expect(ws.getAnimState()).toBe('idle');
    expect(st.magAmmo).toBe(WEAPONS.caxmaq.magSize);
    expect(ws.isSlideLockedBack('caxmaq')).toBe(false);
  });

  it('applies distinct empty reload durations for LEYLEK and BURULGAN', () => {
    const ws = new WeaponSystem();
    ws.resetForRespawn('leylek', true);
    ws.getActiveState().magAmmo = 0;
    ws.update(baseInput({ reloadPressed: true }));
    expect(ws.isReloadEmpty()).toBe(true);
    expect(ws.getActiveReloadDuration()).toBeCloseTo(WEAPONS.leylek.emptyReloadTime!, 4);
    advance(ws, WEAPONS.leylek.reloadTime + 0.1);
    expect(ws.getAnimState()).toBe('reload');
    advance(ws, 0.6);
    expect(ws.getAnimState()).toBe('idle');

    ws.switchTo('burulgan');
    advance(ws, WEAPONS.burulgan.drawTime + 0.05);
    ws.getActiveState().magAmmo = 0;
    expect(ws.isSlideLockedBack('burulgan')).toBe(true);
    ws.update(baseInput({ reloadPressed: true }));
    expect(ws.isReloadEmpty()).toBe(true);
    expect(ws.getActiveReloadDuration()).toBeCloseTo(WEAPONS.burulgan.emptyReloadTime!, 4);
    advance(ws, WEAPONS.burulgan.emptyReloadTime! + 0.05);
    expect(ws.isSlideLockedBack('burulgan')).toBe(false);
    expect(ws.getActiveState().magAmmo).toBe(WEAPONS.burulgan.magSize);
  });
});
