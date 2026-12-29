import {
  GRENADE_CONFIG,
  WEAPONS,
  type PrimaryWeaponId,
  type WeaponConfig,
  type WeaponId,
} from '../config/weapons';

export type WeaponAnimState = 'draw' | 'idle' | 'reload' | 'inspect' | 'bolt' | 'melee' | 'throw';
export type MeleeVariant = 'light_left' | 'light_right' | 'heavy';

export interface WeaponRuntimeState {
  id: WeaponId;
  magAmmo: number;
  reserveAmmo: number;
  fireCooldown: number;
  reloadTimer: number;
  reloadWasEmpty: boolean;
  reloadDuration: number;
  drawTimer: number;
  inspectTimer: number;
  boltTimer: number;
  meleeTimer: number;
  throwTimer: number;
  recoilShotIndex: number;
  recoilResetTimer: number;
  zoomIndex: number; // 0 = hipfire, 1 = zoomLevels[0], 2 = zoomLevels[1]
}

export interface ShotEvent {
  weaponId: WeaponId;
  isMelee: boolean;
  meleeVariant?: MeleeVariant;
  isHeavyMelee?: boolean;
  isThrow?: boolean;
  dualHand?: 'left' | 'right';
  spreadDeg: number;
  recoilPitchDeg: number;
  recoilYawDeg: number;
  cameraKickPitchDeg: number;
  cameraKickYawDeg: number;
  shotIndex: number;
}

export interface WeaponUpdateInput {
  dt: number;
  fireHeld: boolean;
  firePressed: boolean;
  reloadPressed: boolean;
  inspectPressed: boolean;
  adsPressed: boolean;
  wheelDelta: number;
  shiftHeld: boolean;
  moveSpeed: number;
  grounded: boolean;
}

const DUAL_BURULGAN_RPM_MULT = 1.25;
const DUAL_BURULGAN_SPREAD_MULT = 1.45;
const DUAL_BURULGAN_RELOAD_MULT = 1.18;

/**
 * Pure, engine-independent weapon state machine for QARGI, LEYLEK, BURULGAN
 * (single or dual-wield akimbo), CAXMAQ, QARMAQ melee kukri, and per-life
 * Qumbara grenade inventory.
 */
export class WeaponSystem {
  private readonly states: Record<WeaponId, WeaponRuntimeState>;
  private activeId: WeaponId = 'qargi';
  private lastId: WeaponId = 'caxmaq';
  private burulganDual = false;
  private burulganNextHand: 'right' | 'left' = 'right';
  private qarmaqComboStep: 0 | 1 = 0;
  private activeMeleeVariant: MeleeVariant = 'light_left';
  private activeMeleeDuration = 60 / WEAPONS.qarmaq.rpm;
  private breathRemaining: number;
  private holdingBreath = false;
  private swayPhase = 0;
  private grenadesRemaining: number = GRENADE_CONFIG.countPerLife;
  private grenadeCooldown = 0;
  private fireRateMult = 1.0;
  private recoilMult = 1.0;
  private firstShotSpreadMult = 1.0;
  private ammoSpreadMult = 1.0;
  private reloadSpeedMult = 1.0;
  private weaponSwitchSpeedMult = 1.0;

  constructor() {
    this.states = {
      qargi: this.createInitialState('qargi'),
      leylek: this.createInitialState('leylek'),
      awm: this.createInitialState('awm'),
      caxmaq: this.createInitialState('caxmaq'),
      qarmaq: this.createInitialState('qarmaq'),
      burulgan: this.createInitialState('burulgan'),
      qumbara: this.createInitialState('qumbara'),
    };
    this.breathRemaining = WEAPONS.leylek.holdBreath?.maxDuration ?? 6.0;
    this.states.qargi.drawTimer = WEAPONS.qargi.drawTime;
  }

  public setCombatModifiers(mods: {
    fireRateMult?: number;
    recoilMult?: number;
    firstShotSpreadMult?: number;
    ammoSpreadMult?: number;
    reloadSpeedMult?: number;
    weaponSwitchSpeedMult?: number;
  }): void {
    this.fireRateMult = Math.max(0.8, Math.min(1.3, mods.fireRateMult ?? 1.0));
    this.recoilMult = Math.max(0.7, Math.min(1.25, mods.recoilMult ?? 1.0));
    this.firstShotSpreadMult = Math.max(0.65, Math.min(1.3, mods.firstShotSpreadMult ?? 1.0));
    this.ammoSpreadMult = Math.max(0.8, Math.min(1.4, mods.ammoSpreadMult ?? 1.0));
    this.reloadSpeedMult = Math.max(0.85, Math.min(1.5, mods.reloadSpeedMult ?? 1.0));
    this.weaponSwitchSpeedMult = Math.max(0.85, Math.min(1.75, mods.weaponSwitchSpeedMult ?? 1.0));
  }

  public getActiveId(): WeaponId {
    return this.activeId;
  }

  public getActiveConfig(): WeaponConfig {
    return WEAPONS[this.activeId];
  }

  public getActiveState(): WeaponRuntimeState {
    return this.states[this.activeId];
  }

  public isBurulganDual(): boolean {
    return this.burulganDual;
  }

  public getMeleeVariant(): MeleeVariant {
    return this.activeMeleeVariant;
  }

  public getEffectiveMagSize(id: WeaponId = this.activeId): number {
    const base = WEAPONS[id].magSize;
    return id === 'burulgan' && this.burulganDual ? base * 2 : base;
  }

  public getEffectiveReloadTime(id: WeaponId = this.activeId): number {
    const base = WEAPONS[id].reloadTime;
    const dualScaled = id === 'burulgan' && this.burulganDual ? base * DUAL_BURULGAN_RELOAD_MULT : base;
    return dualScaled / this.reloadSpeedMult;
  }

  public isReloadEmpty(): boolean {
    return this.getActiveState().reloadWasEmpty;
  }

  public getActiveReloadDuration(): number {
    const st = this.getActiveState();
    return st.reloadDuration > 0 ? st.reloadDuration : this.getEffectiveReloadTime(this.activeId);
  }

  public isSlideLockedBack(id: WeaponId = this.activeId): boolean {
    if (id !== 'caxmaq' && id !== 'burulgan') return false;
    const st = this.states[id];
    if (st.magAmmo === 0 && st.reloadTimer <= 0) return true;
    if (st.reloadTimer > 0 && st.reloadWasEmpty) {
      const dur = st.reloadDuration > 0 ? st.reloadDuration : this.getEffectiveReloadTime(id);
      const progress = dur > 0 ? 1 - st.reloadTimer / dur : 1;
      return progress < 0.78;
    }
    return false;
  }

  /**
   * Switches BURULGAN between single (`33`) and dual-wield (`66`) mode while
   * strictly conserving total ammunition (`magAmmo + reserveAmmo`).
   */
  public setBurulganDual(dual: boolean, instant = false): boolean {
    if (dual === this.burulganDual) return false;

    const st = this.states.burulgan;
    const singleCap = WEAPONS.burulgan.magSize;
    const dualCap = singleCap * 2;

    if (dual) {
      // Single -> Dual: pull up to one extra magazine from reserve without inventing ammo.
      const extraNeeded = Math.min(singleCap, dualCap - st.magAmmo);
      const pulled = Math.min(extraNeeded, st.reserveAmmo);
      st.magAmmo += pulled;
      st.reserveAmmo -= pulled;
      st.zoomIndex = 0;
      this.holdingBreath = false;
    } else if (st.magAmmo > singleCap) {
      // Dual -> Single: return overflow rounds cleanly to reserve.
      const overflow = st.magAmmo - singleCap;
      st.magAmmo = singleCap;
      st.reserveAmmo += overflow;
    }

    st.reloadTimer = 0;
    st.reloadWasEmpty = false;
    st.reloadDuration = 0;
    st.inspectTimer = 0;
    this.burulganDual = dual;
    this.burulganNextHand = 'right';
    if (!instant && this.activeId === 'burulgan') {
      st.drawTimer = WEAPONS.burulgan.drawTime;
    }
    return true;
  }

  public toggleBurulganDual(instant = false): boolean {
    return this.setBurulganDual(!this.burulganDual, instant);
  }

  private isDualBurulganActive(id: WeaponId = this.activeId): boolean {
    return id === 'burulgan' && this.burulganDual;
  }

  private getEffectiveRpm(cfg: WeaponConfig): number {
    const base = this.isDualBurulganActive(cfg.id) ? cfg.rpm * DUAL_BURULGAN_RPM_MULT : cfg.rpm;
    return base * this.fireRateMult;
  }

  public getGrenadesRemaining(): number {
    return this.grenadesRemaining;
  }

  public canThrowGrenade(): boolean {
    return this.grenadesRemaining > 0 && this.grenadeCooldown <= 0;
  }

  public tryThrowGrenade(): boolean {
    if (!this.canThrowGrenade()) return false;
    this.grenadesRemaining -= 1;
    this.grenadeCooldown = GRENADE_CONFIG.cooldown;
    this.states.qumbara.magAmmo = this.grenadesRemaining;
    return true;
  }

  public refillPoliqonAmmo(): void {
    for (const id of ['qargi', 'leylek', 'awm', 'burulgan', 'caxmaq'] as const) {
      this.states[id].reserveAmmo = WEAPONS[id].reserveAmmo;
    }
    this.grenadesRemaining = GRENADE_CONFIG.countPerLife;
    this.grenadeCooldown = 0;
    this.states.qumbara.magAmmo = this.grenadesRemaining;
  }

  public resetForRespawn(primaryId: PrimaryWeaponId, instantReady = false): void {
    this.states.qargi = this.createInitialState('qargi');
    this.states.leylek = this.createInitialState('leylek');
    this.states.awm = this.createInitialState('awm');
    this.states.caxmaq = this.createInitialState('caxmaq');
    this.states.qarmaq = this.createInitialState('qarmaq');
    this.states.burulgan = this.createInitialState('burulgan');
    this.states.qumbara = this.createInitialState('qumbara');
    this.breathRemaining = WEAPONS.leylek.holdBreath?.maxDuration ?? 6.0;
    this.holdingBreath = false;
    this.burulganDual = false;
    this.burulganNextHand = 'right';
    this.qarmaqComboStep = 0;
    this.activeMeleeVariant = 'light_left';
    this.activeMeleeDuration = 60 / WEAPONS.qarmaq.rpm;
    this.grenadesRemaining = GRENADE_CONFIG.countPerLife;
    this.grenadeCooldown = 0;

    this.activeId = primaryId;
    this.lastId = 'caxmaq';
    this.states[primaryId].drawTimer = instantReady ? 0 : WEAPONS[primaryId].drawTime;
  }

  public getActiveZoom(): number {
    const cfg = this.getActiveConfig();
    const st = this.getActiveState();
    if (st.zoomIndex <= 0) return 1.0;
    return cfg.zoomLevels[st.zoomIndex - 1] ?? 1.0;
  }

  public isAds(): boolean {
    return this.getActiveState().zoomIndex > 0;
  }

  public isSniperScoped(): boolean {
    return (
      (this.activeId === 'leylek' || this.activeId === 'awm') &&
      this.getActiveState().zoomIndex > 0
    );
  }

  public isHoldingBreath(): boolean {
    return this.holdingBreath;
  }

  public getBreathRatio(): number {
    const activeBreathCfg = this.getActiveConfig().holdBreath ?? WEAPONS.leylek.holdBreath;
    const max = activeBreathCfg?.maxDuration ?? 6.0;
    return max > 0 ? this.breathRemaining / max : 1;
  }

  public getBreathSeconds(): number {
    return this.breathRemaining;
  }

  public getAnimState(): WeaponAnimState {
    const st = this.getActiveState();
    if (st.drawTimer > 0) return 'draw';
    if (st.reloadTimer > 0) return 'reload';
    if (st.throwTimer > 0) return 'throw';
    if (st.meleeTimer > 0) return 'melee';
    if (st.boltTimer > 0) return 'bolt';
    if (st.inspectTimer > 0) return 'inspect';
    return 'idle';
  }

  public getAnimProgress(): number {
    const cfg = this.getActiveConfig();
    const st = this.getActiveState();
    const reloadTime =
      st.reloadDuration > 0 ? st.reloadDuration : this.getEffectiveReloadTime(cfg.id);
    if (st.drawTimer > 0) {
      return 1 - st.drawTimer / Math.max(0.01, cfg.drawTime / this.weaponSwitchSpeedMult);
    }
    if (st.reloadTimer > 0 && reloadTime > 0) return 1 - st.reloadTimer / Math.max(0.01, reloadTime);
    if (st.throwTimer > 0) return 1 - st.throwTimer / 0.46;
    if (st.meleeTimer > 0) {
      return 1 - st.meleeTimer / Math.max(0.01, this.activeMeleeDuration);
    }
    if (st.boltTimer > 0) {
      const boltDur = 60 / cfg.rpm;
      return 1 - st.boltTimer / boltDur;
    }
    if (st.inspectTimer > 0) return 1 - st.inspectTimer / cfg.inspectTime;
    return 0;
  }

  public getCurrentSpreadDeg(moveSpeed: number, grounded: boolean): number {
    const cfg = this.getActiveConfig();
    if (cfg.fireMode === 'melee' || cfg.fireMode === 'throwable') return 0;

    const st = this.getActiveState();
    const dualBurulgan = this.isDualBurulganActive(cfg.id);
    let spread = st.zoomIndex > 0 ? cfg.adsSpreadDeg : cfg.hipSpreadDeg;
    if (dualBurulgan) {
      spread = cfg.hipSpreadDeg * DUAL_BURULGAN_SPREAD_MULT;
    }
    if (moveSpeed > 0.6) {
      const ratio = Math.min(1, moveSpeed / 6.2);
      const adsMoveScale =
        st.zoomIndex > 0 && cfg.id === 'qargi'
          ? 0.5
          : st.zoomIndex > 0 && cfg.id === 'burulgan'
            ? 0.45
            : 1;
      spread += cfg.moveSpreadPenaltyDeg * ratio * adsMoveScale;
    }
    if (!grounded) {
      spread += cfg.airSpreadPenaltyDeg;
    }
    if (st.recoilShotIndex >= cfg.accurateShotCount) {
      spread += Math.min(0.9, (st.recoilShotIndex - cfg.accurateShotCount + 1) * 0.08);
    }
    if (st.recoilShotIndex < 1) {
      spread *= this.firstShotSpreadMult;
    }
    spread *= this.ammoSpreadMult;
    return spread;
  }

  public getScopeSway(): { yawRad: number; pitchRad: number } {
    if (!this.isSniperScoped() || this.holdingBreath) {
      return { yawRad: 0, pitchRad: 0 };
    }
    const cfg = this.getActiveConfig();
    const amp = cfg.swayAmplitude * (this.getActiveZoom() >= 8 ? 1.25 : 0.9);
    return {
      yawRad: Math.sin(this.swayPhase * 0.72) * amp,
      pitchRad: Math.sin(this.swayPhase * 1.18) * amp * 0.75,
    };
  }

  public switchTo(id: WeaponId): boolean {
    if (id === this.activeId) return false;
    const prev = this.states[this.activeId];
    prev.reloadTimer = 0;
    prev.reloadWasEmpty = false;
    prev.reloadDuration = 0;
    prev.inspectTimer = 0;
    prev.zoomIndex = 0;
    prev.meleeTimer = 0;
    prev.throwTimer = 0;
    prev.boltTimer = 0;
    this.holdingBreath = false;

    this.lastId = this.activeId;
    this.activeId = id;
    this.qarmaqComboStep = 0;
    this.activeMeleeVariant = 'light_left';
    this.activeMeleeDuration = 60 / WEAPONS.qarmaq.rpm;
    const next = this.states[id];
    next.drawTimer = WEAPONS[id].drawTime / this.weaponSwitchSpeedMult;
    if (id === 'leylek' || id === 'awm') {
      // Point Blank Q + Q quick-swap: cancels long bolt animation while keeping fair anti-spam buffer
      next.fireCooldown = Math.min(next.fireCooldown, next.drawTimer + 0.36 / this.weaponSwitchSpeedMult);
    }
    next.inspectTimer = 0;
    next.zoomIndex = 0;
    next.boltTimer = 0;
    next.meleeTimer = 0;
    next.throwTimer = 0;
    if (id === 'qumbara') next.magAmmo = this.grenadesRemaining;
    return true;
  }

  public switchToLast(): boolean {
    return this.switchTo(this.lastId);
  }

  public update(input: WeaponUpdateInput): ShotEvent | null {
    const cfg = this.getActiveConfig();
    const st = this.getActiveState();
    const dt = input.dt;

    this.swayPhase += dt * cfg.swayFrequency * Math.PI;
    if (this.grenadeCooldown > 0) this.grenadeCooldown = Math.max(0, this.grenadeCooldown - dt);

    if (st.fireCooldown > 0) st.fireCooldown = Math.max(0, st.fireCooldown - dt);
    if (st.drawTimer > 0) st.drawTimer = Math.max(0, st.drawTimer - dt);
    if (st.boltTimer > 0) st.boltTimer = Math.max(0, st.boltTimer - dt);
    if (st.meleeTimer > 0) st.meleeTimer = Math.max(0, st.meleeTimer - dt);
    if (st.throwTimer > 0) st.throwTimer = Math.max(0, st.throwTimer - dt);
    if (st.inspectTimer > 0) st.inspectTimer = Math.max(0, st.inspectTimer - dt);
    if (cfg.id === 'qumbara') st.magAmmo = this.grenadesRemaining;

    // Reload completion
    if (st.reloadTimer > 0) {
      st.reloadTimer -= dt;
      if (st.reloadTimer <= 0) {
        st.reloadTimer = 0;
        st.reloadWasEmpty = false;
        st.reloadDuration = 0;
        const needed = this.getEffectiveMagSize(cfg.id) - st.magAmmo;
        const taken = Math.min(needed, st.reserveAmmo);
        st.magAmmo += taken;
        st.reserveAmmo -= taken;
      }
    }

    // Recoil recovery
    if (st.recoilResetTimer > 0) {
      st.recoilResetTimer -= dt;
    } else if (st.recoilShotIndex > 0) {
      st.recoilShotIndex = Math.max(0, st.recoilShotIndex - cfg.recoilRecoveryRate * dt);
    }

    // ADS / zoom cycling (blocked while BURULGAN is in dual-wield mode)
    const dualBurulgan = this.isDualBurulganActive(cfg.id);
    if (dualBurulgan && st.zoomIndex !== 0) {
      st.zoomIndex = 0;
    }
    if (
      !dualBurulgan &&
      input.adsPressed &&
      st.reloadTimer <= 0 &&
      st.drawTimer <= 0 &&
      cfg.zoomLevels.length > 0
    ) {
      st.inspectTimer = 0;
      const maxZoomIdx = cfg.zoomLevels.length;
      if (cfg.fireMode === 'bolt') {
        st.zoomIndex = (st.zoomIndex + 1) % (maxZoomIdx + 1);
      } else {
        st.zoomIndex = st.zoomIndex === 0 ? 1 : 0;
      }
    }

    // Mouse wheel toggles between 4x and 8x when Leylek or AWM is scoped
    if ((cfg.id === 'leylek' || cfg.id === 'awm') && st.zoomIndex > 0 && input.wheelDelta !== 0) {
      st.zoomIndex = st.zoomIndex === 1 ? 2 : 1;
    }

    // Auto-hold breath for sniper scopes (LEYLƏK & AWM) when standing still/slow or holding Shift
    const breathCfg = cfg.holdBreath ?? WEAPONS.leylek.holdBreath;
    if (breathCfg) {
      const canUse = this.isSniperScoped() && (input.shiftHeld || input.moveSpeed < 1.2);
      if (
        canUse &&
        (this.holdingBreath
          ? this.breathRemaining > 0
          : this.breathRemaining >= breathCfg.minToActivate)
      ) {
        this.holdingBreath = true;
        this.breathRemaining = Math.max(0, this.breathRemaining - dt);
        if (this.breathRemaining <= 1e-6) {
          this.breathRemaining = 0;
          this.holdingBreath = false;
        }
      } else {
        this.holdingBreath = false;
        this.breathRemaining = Math.min(
          breathCfg.maxDuration,
          this.breathRemaining + breathCfg.regenRate * dt,
        );
      }
    }

    // Inspect trigger when idle
    if (
      input.inspectPressed &&
      st.drawTimer <= 0 &&
      st.reloadTimer <= 0 &&
      st.boltTimer <= 0 &&
      st.meleeTimer <= 0 &&
      st.throwTimer <= 0 &&
      st.zoomIndex === 0
    ) {
      st.inspectTimer = cfg.inspectTime;
    }

    // Reload trigger (disabled for melee & throwables)
    if (
      cfg.fireMode !== 'melee' &&
      cfg.fireMode !== 'throwable' &&
      input.reloadPressed &&
      st.drawTimer <= 0 &&
      st.reloadTimer <= 0 &&
      st.magAmmo < this.getEffectiveMagSize(cfg.id) &&
      st.reserveAmmo > 0
    ) {
      this.startReload(cfg, st);
      return null;
    }

    // Kukri RMB heavy chop
    if (
      cfg.fireMode === 'melee' &&
      input.adsPressed &&
      st.drawTimer <= 0 &&
      st.fireCooldown <= 0
    ) {
      const heavyRpm = cfg.heavyRpm ?? 68;
      const swingSec = 60 / heavyRpm;
      this.activeMeleeVariant = 'heavy';
      this.activeMeleeDuration = swingSec;
      this.qarmaqComboStep = 0;
      st.inspectTimer = 0;
      st.fireCooldown = swingSec;
      st.meleeTimer = swingSec;
      return {
        weaponId: cfg.id,
        isMelee: true,
        meleeVariant: 'heavy',
        isHeavyMelee: true,
        spreadDeg: 0,
        recoilPitchDeg: 0,
        recoilYawDeg: 0,
        cameraKickPitchDeg: cfg.cameraKickPitch * 1.9,
        cameraKickYawDeg: cfg.cameraKickYaw * 1.4,
        shotIndex: 0,
      };
    }

    // Firing / melee swing / grenade throw check
    const wantsFire =
      cfg.fireMode === 'auto'
        ? input.fireHeld
        : cfg.fireMode === 'melee'
          ? input.firePressed || input.fireHeld
          : input.firePressed;
    if (wantsFire && st.drawTimer <= 0 && st.reloadTimer <= 0 && st.fireCooldown <= 0) {
      if (cfg.fireMode === 'throwable') {
        if (!this.tryThrowGrenade()) return null;
        st.inspectTimer = 0;
        st.fireCooldown = 0.65;
        st.throwTimer = 0.46;
        return {
          weaponId: cfg.id,
          isMelee: false,
          isThrow: true,
          spreadDeg: 0,
          recoilPitchDeg: 0,
          recoilYawDeg: 0,
          cameraKickPitchDeg: cfg.cameraKickPitch,
          cameraKickYawDeg: cfg.cameraKickYaw,
          shotIndex: 0,
        };
      }

      if (cfg.fireMode === 'melee') {
        const variant: MeleeVariant = this.qarmaqComboStep === 0 ? 'light_left' : 'light_right';
        this.qarmaqComboStep = (1 - this.qarmaqComboStep) as 0 | 1;
        const swingSec = 60 / cfg.rpm;
        this.activeMeleeVariant = variant;
        this.activeMeleeDuration = swingSec;
        st.inspectTimer = 0;
        st.fireCooldown = swingSec;
        st.meleeTimer = swingSec;
        return {
          weaponId: cfg.id,
          isMelee: true,
          meleeVariant: variant,
          isHeavyMelee: false,
          spreadDeg: 0,
          recoilPitchDeg: 0,
          recoilYawDeg: 0,
          cameraKickPitchDeg: cfg.cameraKickPitch,
          cameraKickYawDeg: cfg.cameraKickYaw,
          shotIndex: 0,
        };
      }

      if (st.magAmmo <= 0) {
        if (st.reserveAmmo > 0) {
          this.startReload(cfg, st);
        }
        return null;
      }

      st.inspectTimer = 0;
      st.magAmmo -= 1;
      const cycleSeconds = 60 / this.getEffectiveRpm(cfg);
      st.fireCooldown = cycleSeconds;

      const idx = Math.min(cfg.recoilPattern.length - 1, Math.floor(st.recoilShotIndex));
      const recoil = cfg.recoilPattern[idx];
      const spreadDeg = this.getCurrentSpreadDeg(input.moveSpeed, input.grounded);

      st.recoilShotIndex = Math.min(cfg.recoilPattern.length, st.recoilShotIndex + 1);
      st.recoilResetTimer = cfg.recoilResetDelay;

      if (cfg.fireMode === 'bolt') {
        st.boltTimer = cycleSeconds;
        if ((cfg.id === 'leylek' || cfg.id === 'awm') && st.zoomIndex > 0) {
          st.zoomIndex = 0;
          this.holdingBreath = false;
        }
      }

      let dualHand: 'left' | 'right' | undefined;
      if (dualBurulgan) {
        dualHand = this.burulganNextHand;
        this.burulganNextHand = dualHand === 'right' ? 'left' : 'right';
      }

      return {
        weaponId: cfg.id,
        isMelee: false,
        ...(dualHand ? { dualHand } : {}),
        spreadDeg,
        recoilPitchDeg: recoil.pitchDeg * this.recoilMult,
        recoilYawDeg: recoil.yawDeg * this.recoilMult,
        cameraKickPitchDeg: cfg.cameraKickPitch * this.recoilMult,
        cameraKickYawDeg: cfg.cameraKickYaw * this.recoilMult * (idx % 2 === 0 ? 1 : -1),
        shotIndex: idx,
      };
    }

    return null;
  }

  private createInitialState(id: WeaponId): WeaponRuntimeState {
    const cfg = WEAPONS[id];
    return {
      id,
      magAmmo: cfg.magSize,
      reserveAmmo: cfg.reserveAmmo,
      fireCooldown: 0,
      reloadTimer: 0,
      reloadWasEmpty: false,
      reloadDuration: 0,
      drawTimer: 0,
      inspectTimer: 0,
      boltTimer: 0,
      meleeTimer: 0,
      throwTimer: 0,
      recoilShotIndex: 0,
      recoilResetTimer: 0,
      zoomIndex: 0,
    };
  }

  private startReload(cfg: WeaponConfig, st: WeaponRuntimeState): void {
    const wasEmpty = st.magAmmo === 0;
    const baseDur = wasEmpty && cfg.emptyReloadTime ? cfg.emptyReloadTime : cfg.reloadTime;
    const dualScaled =
      cfg.id === 'burulgan' && this.burulganDual ? baseDur * DUAL_BURULGAN_RELOAD_MULT : baseDur;
    const dur = dualScaled / this.reloadSpeedMult;
    st.reloadWasEmpty = wasEmpty;
    st.reloadDuration = dur;
    st.reloadTimer = dur;
    st.inspectTimer = 0;
    st.boltTimer = 0;
    st.zoomIndex = 0;
    this.holdingBreath = false;
  }
}
