import type * as THREE from 'three';
import type { SurfaceType } from '../config/palette';
import { computeChannelGain, type UserSettings } from '../config/storage';
import type { WeaponId } from '../config/weapons';

export type AnnouncerStingTier =
  | 'ready'
  | 'kill'
  | 'headshot'
  | 'multi'
  | 'legendary'
  | 'victory'
  | 'defeat';

/**
 * Pure Web Audio API sound engine for DƏMİR SAHİL.
 * Synthesizes all weapon SFX, 3D positional footsteps/gunfire/explosions,
 * headshot metallic visor chime, low-HP heartbeat, coastal factory ambience
 * (wind, conveyor hum, distant metal creaks), and original menu/victory music.
 * Zero external audio files required; unlocks strictly on first user gesture.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private masterGain: GainNode | null = null;
  private weaponsBusInput: GainNode | null = null;
  private weaponsSaturator: WaveShaperNode | null = null;
  private weaponsCompressor: DynamicsCompressorNode | null = null;
  private weaponsGain: GainNode | null = null;
  private announcerCompressor: DynamicsCompressorNode | null = null;
  private announcerGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;
  private musicGain: GainNode | null = null;

  private ambientRunning = false;
  private windNode: AudioBufferSourceNode | null = null;
  private humOsc: OscillatorNode | null = null;
  private creakTimer: number | null = null;
  private menuMusicTimer: number | null = null;
  private menuMusicActive = false;
  private lastShellClinkMs = 0;
  private hasListenerPos = false;
  private readonly listenerPos = { x: 0, y: 0, z: 0 };
  private lastStingTier: AnnouncerStingTier | null = null;
  private lastStingMs = 0;

  private volumes = {
    master: 0.85,
    weapons: 0.85,
    announcer: 0.85,
    ambient: 0.55,
    music: 0.45,
  };

  public unlock(settings: UserSettings): void {
    this.applySettings(settings);
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.weaponsBusInput = this.ctx.createGain();
      this.weaponsSaturator = this.ctx.createWaveShaper();
      this.weaponsCompressor = this.ctx.createDynamicsCompressor();
      this.weaponsGain = this.ctx.createGain();
      this.announcerCompressor = this.ctx.createDynamicsCompressor();
      this.announcerGain = this.ctx.createGain();
      this.ambientGain = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();

      this.weaponsBusInput.gain.value = 1.0;
      this.weaponsSaturator.curve = this.createSaturationCurve(1.85);
      this.weaponsSaturator.oversample = '2x';

      this.weaponsCompressor.threshold.value = -10;
      this.weaponsCompressor.knee.value = 12;
      this.weaponsCompressor.ratio.value = 6;
      this.weaponsCompressor.attack.value = 0.002;
      this.weaponsCompressor.release.value = 0.12;

      this.announcerCompressor.threshold.value = -14;
      this.announcerCompressor.knee.value = 10;
      this.announcerCompressor.ratio.value = 6;
      this.announcerCompressor.attack.value = 0.002;
      this.announcerCompressor.release.value = 0.11;

      this.weaponsBusInput.connect(this.weaponsSaturator);
      this.weaponsSaturator.connect(this.weaponsCompressor);
      this.weaponsCompressor.connect(this.weaponsGain);
      this.weaponsGain.connect(this.masterGain);
      this.announcerGain.connect(this.announcerCompressor);
      this.announcerCompressor.connect(this.masterGain);
      this.ambientGain.connect(this.masterGain);
      this.musicGain.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createWhiteNoiseBuffer(this.ctx);
      this.syncGains();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // Ignore browser resume rejection gracefully.
      });
    }

    this.startAmbience();
  }

  public applySettings(settings: UserSettings): void {
    this.volumes.master = settings.masterVolume;
    this.volumes.weapons = settings.weaponsVolume;
    this.volumes.announcer = settings.announcerVolume;
    this.volumes.ambient = settings.ambientVolume;
    this.volumes.music = settings.musicVolume;
    this.syncGains();
  }

  public setMenuMusicActive(active: boolean): void {
    this.menuMusicActive = active;
    if (!this.ctx || !this.musicGain) return;

    if (active && this.menuMusicTimer === null) {
      this.playMenuChord();
      this.menuMusicTimer = window.setInterval(() => {
        if (this.menuMusicActive) this.playMenuChord();
      }, 3600);
    } else if (!active && this.menuMusicTimer !== null) {
      window.clearInterval(this.menuMusicTimer);
      this.menuMusicTimer = null;
    }
  }

  public updateListener(
    pos: THREE.Vector3,
    forward: THREE.Vector3,
    up: THREE.Vector3,
  ): void {
    this.listenerPos.x = pos.x;
    this.listenerPos.y = pos.y;
    this.listenerPos.z = pos.z;
    this.hasListenerPos = true;
    if (!this.ctx) return;
    const listener = this.ctx.listener;
    if (listener.positionX) {
      listener.positionX.value = pos.x;
      listener.positionY.value = pos.y;
      listener.positionZ.value = pos.z;
      listener.forwardX.value = forward.x;
      listener.forwardY.value = forward.y;
      listener.forwardZ.value = forward.z;
      listener.upX.value = up.x;
      listener.upY.value = up.y;
      listener.upZ.value = up.z;
    }
  }

  public playWeaponFire(weaponId: WeaponId, worldPos: THREE.Vector3 | null = null): void {
    if (!this.ctx || !this.weaponsGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dest = this.createOutputNode(worldPos, 1.0);
    if (!dest) return;

    if (weaponId === 'qumbara') {
      // Metallic safety pin clink + swift throw whoosh
      this.scheduleClick(now, 2450, 0.2, 0.04);
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(520, now + 0.05);
      bp.frequency.exponentialRampToValueAtTime(220, now + 0.24);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.01, now + 0.05);
      g.gain.linearRampToValueAtTime(0.24, now + 0.1);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      noise.connect(bp).connect(g).connect(dest);
      noise.start(now + 0.05);
      noise.stop(now + 0.26);
      return;
    }

    if (weaponId === 'qarmaq') {
      // Crisp air whoosh swing
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(620, now);
      filter.frequency.exponentialRampToValueAtTime(190, now + 0.16);
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.01, now);
      gain.gain.linearRampToValueAtTime(0.28, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      noise.connect(filter).connect(gain).connect(dest);
      noise.start(now);
      noise.stop(now + 0.2);
      return;
    }

    const isPlayerShot = worldPos === null;
    const isSniper = weaponId === 'leylek' || weaponId === 'awm';
    const isSmg = weaponId === 'burulgan';
    const isPistol = weaponId === 'caxmaq';
    const baseGain = isPlayerShot
      ? isSniper ? 0.84 : isSmg ? 0.50 : isPistol ? 0.56 : 0.62
      : isSniper ? 0.36 : isSmg ? 0.21 : isPistol ? 0.23 : 0.26;
    const echoScale = isPlayerShot ? 1.0 : 0.4;

    if (isSmg) {
      // ARI: ferocious rapid crisp mechanical SMG bark + deep chest thump + tight warehouse slapback
      this.scheduleToneSweep(dest, 'sine', 75, 32, now, 0.068, baseGain * 0.78, 0.082);
      this.scheduleToneSweep(dest, 'triangle', 172, 48, now, 0.055, baseGain * 0.86, 0.068);
      this.scheduleNoiseBurst(dest, 'bandpass', 3200, 1750, 1.3, now, baseGain * 0.9, 0.042);
      this.scheduleNoiseBurst(dest, 'bandpass', 1050, 460, 0.95, now, baseGain * 0.78, 0.072);
      this.scheduleClick(now + 0.004, 4450, baseGain * (isPlayerShot ? 0.3 : 0.13), 0.013, dest);
      this.scheduleClick(now + 0.012, 2850, baseGain * (isPlayerShot ? 0.2 : 0.09), 0.015, dest);
      this.scheduleNoiseBurst(
        dest,
        'bandpass',
        1420,
        740,
        1.1,
        now + 0.044,
        baseGain * 0.24 * echoScale,
        0.095,
        0.005,
      );
      return;
    }

    if (isSniper) {
      // LEYLƏK: earth-shaking .408 sniper cannon boom + supersonic whip crack + long canyon/warehouse tail
      this.scheduleToneSweep(dest, 'sine', 75, 22, now, 0.36, baseGain * 0.96, 0.48);
      this.scheduleToneSweep(dest, 'sawtooth', 142, 26, now, 0.25, baseGain * 0.88, 0.34);
      this.scheduleNoiseBurst(dest, 'bandpass', 3500, 1450, 1.1, now, baseGain * 0.92, 0.075);
      this.scheduleNoiseBurst(dest, 'bandpass', 1550, 360, 0.65, now, baseGain * 0.9, 0.26);
      this.scheduleClick(now + 0.004, 4950, baseGain * (isPlayerShot ? 0.34 : 0.16), 0.016, dest);
      this.scheduleNoiseBurst(
        dest,
        'lowpass',
        960,
        140,
        0.7,
        now + 0.016,
        baseGain * 0.72,
        0.72,
        0.014,
      );
      this.scheduleNoiseBurst(
        dest,
        'bandpass',
        1040,
        440,
        0.8,
        now + 0.09,
        baseGain * 0.36 * echoScale,
        0.32,
        0.008,
      );
      this.scheduleNoiseBurst(
        dest,
        'bandpass',
        620,
        240,
        0.75,
        now + 0.23,
        baseGain * 0.24 * echoScale,
        0.46,
        0.012,
      );
      this.scheduleNoiseBurst(
        dest,
        'lowpass',
        420,
        150,
        0.65,
        now + 0.42,
        baseGain * 0.15 * echoScale,
        0.54,
        0.02,
      );

      if (isPlayerShot) {
        this.playBoltCycle(0.32);
      }
      return;
    }

    if (isPistol) {
      // ÇAXMAQ: sharp weighty tactical handgun snap + supersonic crack + warehouse tail
      this.scheduleToneSweep(dest, 'sine', 75, 34, now, 0.088, baseGain * 0.78, 0.105);
      this.scheduleToneSweep(dest, 'triangle', 228, 46, now, 0.078, baseGain * 0.88, 0.095);
      this.scheduleNoiseBurst(dest, 'bandpass', 3300, 1800, 1.15, now, baseGain * 0.9, 0.052);
      this.scheduleNoiseBurst(dest, 'bandpass', 1180, 480, 0.85, now, baseGain * 0.8, 0.092);
      this.scheduleClick(now + 0.005, 4700, baseGain * (isPlayerShot ? 0.3 : 0.13), 0.014, dest);
      this.scheduleNoiseBurst(
        dest,
        'bandpass',
        1340,
        680,
        0.95,
        now + 0.05,
        baseGain * 0.26 * echoScale,
        0.12,
        0.006,
      );
      this.scheduleNoiseBurst(
        dest,
        'bandpass',
        740,
        330,
        0.8,
        now + 0.115,
        baseGain * 0.13 * echoScale,
        0.18,
        0.008,
      );
      return;
    }

    // QARĞI: punchy authoritative bullpup rifle bark + chest thump + supersonic whip + tight metallic echo
    this.scheduleToneSweep(dest, 'sine', 75, 30, now, 0.125, baseGain * 0.86, 0.145);
    this.scheduleToneSweep(dest, 'triangle', 178, 36, now, 0.1, baseGain * 0.9, 0.122);
    this.scheduleNoiseBurst(dest, 'bandpass', 3450, 1900, 1.25, now, baseGain * 0.92, 0.048);
    this.scheduleNoiseBurst(dest, 'bandpass', 940, 360, 0.78, now, baseGain * 0.86, 0.145);
    this.scheduleClick(now + 0.005, 5050, baseGain * (isPlayerShot ? 0.34 : 0.15), 0.016, dest);
    this.scheduleNoiseBurst(
      dest,
      'bandpass',
      1480,
      740,
      1.35,
      now + 0.052,
      baseGain * 0.3 * echoScale,
      0.135,
      0.005,
    );
    this.scheduleNoiseBurst(
      dest,
      'bandpass',
      720,
      310,
      0.85,
      now + 0.125,
      baseGain * 0.16 * echoScale,
      0.22,
      0.008,
    );
  }

  public playBoltCycle(delaySec = 0): void {
    if (!this.ctx || !this.weaponsGain) return;
    const t = this.ctx.currentTime + delaySec;
    this.scheduleClick(t, 1250, 0.14, 0.045);
    this.scheduleClick(t + 0.18, 920, 0.18, 0.055);
    this.scheduleClick(t + 0.48, 1180, 0.16, 0.045);
  }

  public playReload(weaponId: WeaponId, isEmpty = true): void {
    if (!this.ctx || !this.weaponsGain) return;
    const bus = this.weaponsBusInput ?? this.weaponsGain;
    const t = this.ctx.currentTime;
    if (weaponId === 'qargi') {
      // Bullpup reload: mag strip -> firm mag seat CLACK (-> charging-handle rack only when empty)
      this.scheduleClick(t + 0.22, 1320, 0.18, 0.055);
      if (this.noiseBuffer) {
        this.scheduleNoiseBurst(bus, 'bandpass', 1650, 720, 1.4, t + 0.24, 0.09, 0.08, 0.01);
      }
      this.scheduleToneSweep(bus, 'triangle', 190, 85, t + 1.18, 0.08, 0.18, 0.012);
      this.scheduleClick(t + 1.18, 920, 0.24, 0.068);
      if (isEmpty) {
        if (this.noiseBuffer) {
          this.scheduleNoiseBurst(bus, 'bandpass', 2400, 1180, 1.6, t + 2.02, 0.11, 0.14, 0.008);
        }
        this.scheduleClick(t + 2.05, 1680, 0.25, 0.05);
        this.scheduleClick(t + 2.22, 2240, 0.22, 0.042);
      }
      return;
    }
    if (weaponId === 'burulgan') {
      // Crisp SMG stick-mag reload cadence (-> snappy left-side bolt-catch slap when empty)
      this.scheduleClick(t + 0.14, 1520, 0.18, 0.048);
      if (this.noiseBuffer) {
        this.scheduleNoiseBurst(bus, 'bandpass', 2100, 920, 1.4, t + 0.16, 0.07, 0.065, 0.01);
      }
      this.scheduleToneSweep(bus, 'triangle', 220, 105, t + 0.92, 0.065, 0.15, 0.01);
      this.scheduleClick(t + 0.92, 1060, 0.22, 0.06);
      if (isEmpty) {
        this.scheduleClick(t + 1.65, 1880, 0.25, 0.048);
        this.scheduleClick(t + 1.76, 2420, 0.22, 0.036);
      }
      return;
    }
    if (weaponId === 'leylek' || weaponId === 'awm') {
      if (isEmpty) {
        // Real bolt-action empty reload: bolt open -> mag out -> heavy mag seat -> bolt close & lock
        this.scheduleClick(t + 0.18, 1180, 0.22, 0.052);
        this.scheduleClick(t + 0.34, 920, 0.19, 0.058);
        this.scheduleClick(t + 0.95, 1080, 0.2, 0.055);
        this.scheduleToneSweep(bus, 'triangle', 145, 58, t + 2.15, 0.1, 0.18, 0.014);
        this.scheduleClick(t + 2.15, 840, 0.26, 0.07);
        this.scheduleClick(t + 3.15, 1280, 0.24, 0.055);
        this.scheduleClick(t + 3.38, 1840, 0.24, 0.045);
      } else {
        // Tactical bolt-closed mag swap
        this.scheduleClick(t + 0.22, 1080, 0.2, 0.055);
        this.scheduleToneSweep(bus, 'triangle', 145, 58, t + 1.65, 0.1, 0.18, 0.014);
        this.scheduleClick(t + 1.65, 840, 0.26, 0.07);
      }
      return;
    }
    // ÇAXMAQ (Glock-18): mag drop -> mag seat (-> slide release slam only when empty)
    this.scheduleClick(t + 0.15, 1640, 0.2, 0.05);
    this.scheduleToneSweep(bus, 'triangle', 250, 95, t + 0.78, 0.08, 0.16, 0.012);
    this.scheduleClick(t + 0.78, 920, 0.24, 0.06);
    if (isEmpty) {
      this.scheduleClick(t + 1.38, 1680, 0.26, 0.05);
      this.scheduleClick(t + 1.48, 2240, 0.22, 0.04);
    }
  }

  public playWeaponDraw(weaponId: WeaponId): void {
    if (!this.ctx || !this.weaponsGain) return;
    const bus = this.weaponsBusInput ?? this.weaponsGain;
    const t = this.ctx.currentTime;
    if (weaponId === 'qarmaq') {
      // Crisp steel blade sheath draw scrape
      if (this.noiseBuffer) {
        this.scheduleNoiseBurst(bus, 'bandpass', 4200, 1850, 2.2, t, 0.14, 0.11, 0.014);
      }
      this.scheduleToneSweep(bus, 'triangle', 2680, 1940, t + 0.02, 0.11, 0.045, 0.01);
      return;
    }
    if (weaponId === 'qumbara') {
      // Subtle metallic safety-pin clink
      this.scheduleClick(t + 0.02, 2650, 0.16, 0.032);
      this.scheduleClick(t + 0.09, 3220, 0.14, 0.028);
      return;
    }
    // Tactical sling/cloth snap + faint charging-latch tick
    if (this.noiseBuffer) {
      this.scheduleNoiseBurst(bus, 'bandpass', 980, 420, 1.1, t, 0.085, 0.065, 0.012);
    }
    this.scheduleClick(t + 0.06, weaponId === 'leylek' || weaponId === 'awm' ? 980 : 1580, 0.17, 0.042);
    this.scheduleClick(t + 0.14, weaponId === 'leylek' || weaponId === 'awm' ? 1240 : 1960, 0.15, 0.034);
  }

  public playPlayerWound(heavy: boolean): void {
    if (!this.ctx || !this.weaponsGain) return;
    const bus = this.weaponsBusInput ?? this.weaponsGain;
    const t = this.ctx.currentTime;
    this.scheduleToneSweep(
      bus,
      'sine',
      heavy ? 155 : 138,
      heavy ? 42 : 48,
      t,
      heavy ? 0.19 : 0.14,
      heavy ? 0.34 : 0.24,
      0.008,
    );
    if (this.noiseBuffer) {
      this.scheduleNoiseBurst(
        bus,
        'bandpass',
        heavy ? 1850 : 1520,
        650,
        1.25,
        t,
        heavy ? 0.11 : 0.075,
        heavy ? 0.24 : 0.16,
        0.006,
      );
    }
  }

  public playBulletWhiz(pos: THREE.Vector3): void {
    if (!this.ctx || !this.weaponsGain || !this.noiseBuffer) return;
    const bus = this.weaponsBusInput ?? this.weaponsGain;
    const t = this.ctx.currentTime;
    const out = this.createOutputNode(pos, 0.48);
    if (out && out !== this.weaponsGain) {
      this.scheduleNoiseBurst(out, 'bandpass', 2800, 740, 2.8, t, 0.13, 0.22, 0.016);
      return;
    }
    this.scheduleNoiseBurst(bus, 'bandpass', 2800, 740, 2.8, t, 0.13, 0.18, 0.016);
  }

  public playEmptyClick(): void {
    if (!this.ctx || !this.weaponsGain) return;
    this.scheduleClick(this.ctx.currentTime, 2200, 0.16, 0.028);
  }

  public playKukriSlash(heavy: boolean): void {
    if (!this.ctx || !this.weaponsGain || !this.noiseBuffer) return;
    const bus = this.weaponsBusInput ?? this.weaponsGain;
    const now = this.ctx.currentTime;

    if (heavy) {
      // Heavy RMB cleave: deep resonant blade whoosh + sub thump + bright steel ring
      this.scheduleNoiseBurst(bus, 'bandpass', 1800, 260, 1.35, now, 0.48, 0.28, 0.022);
      this.scheduleNoiseBurst(bus, 'lowpass', 640, 140, 0.85, now + 0.02, 0.28, 0.26, 0.018);
      this.scheduleToneSweep(bus, 'sine', 124, 42, now + 0.01, 0.16, 0.3, 0.2);

      const ring = this.ctx.createOscillator();
      ring.type = 'triangle';
      ring.frequency.setValueAtTime(1640, now + 0.012);
      ring.frequency.exponentialRampToValueAtTime(1210, now + 0.22);
      const rGain = this.ctx.createGain();
      rGain.gain.setValueAtTime(0.001, now + 0.012);
      rGain.gain.linearRampToValueAtTime(0.095, now + 0.028);
      rGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      ring.connect(rGain).connect(bus);
      ring.start(now + 0.012);
      ring.stop(now + 0.26);
      return;
    }

    // Light LMB slash: fast high-velocity steel air-slice + crisp faint metallic sheen
    this.scheduleNoiseBurst(bus, 'bandpass', 3200, 900, 1.5, now, 0.34, 0.145, 0.012);
    const sheen = this.ctx.createOscillator();
    sheen.type = 'sine';
    sheen.frequency.setValueAtTime(2480, now + 0.008);
    sheen.frequency.exponentialRampToValueAtTime(1780, now + 0.095);
    const sGain = this.ctx.createGain();
    sGain.gain.setValueAtTime(0.001, now + 0.008);
    sGain.gain.linearRampToValueAtTime(0.055, now + 0.02);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    sheen.connect(sGain).connect(bus);
    sheen.start(now + 0.008);
    sheen.stop(now + 0.12);
  }

  public playQuickSwitchClick(): void {
    if (!this.ctx || !this.weaponsGain || !this.noiseBuffer) return;
    const bus = this.weaponsBusInput ?? this.weaponsGain;
    const now = this.ctx.currentTime;

    // Short ~35 ms crisp metallic detent transient + harmonic tick
    this.scheduleNoiseBurst(bus, 'bandpass', 3600, 1950, 2.6, now, 0.18, 0.032, 0.002);
    this.scheduleClick(now + 0.003, 2850, 0.13, 0.018, bus);
    this.scheduleToneSweep(bus, 'triangle', 1920, 1380, now, 0.028, 0.065, 0.034);
  }

  public playHelmetDeflect(): void {
    if (!this.ctx || !this.weaponsGain) return;
    const bus = this.weaponsBusInput ?? this.weaponsGain;
    const now = this.ctx.currentTime;

    // Crisp metallic-ceramic armor ricochet ping (1180 -> 2650 -> 1920 Hz)
    const ping = this.ctx.createOscillator();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(1180, now);
    ping.frequency.exponentialRampToValueAtTime(2650, now + 0.032);
    ping.frequency.exponentialRampToValueAtTime(1920, now + 0.135);
    const pGain = this.ctx.createGain();
    pGain.gain.setValueAtTime(0.001, now);
    pGain.gain.linearRampToValueAtTime(0.28, now + 0.005);
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.145);
    ping.connect(pGain).connect(bus);
    ping.start(now);
    ping.stop(now + 0.155);

    // Subtle resonant harmonic overtone
    const harmonic = this.ctx.createOscillator();
    harmonic.type = 'triangle';
    harmonic.frequency.setValueAtTime(2360, now + 0.004);
    harmonic.frequency.exponentialRampToValueAtTime(3420, now + 0.048);
    harmonic.frequency.exponentialRampToValueAtTime(2640, now + 0.125);
    const hGain = this.ctx.createGain();
    hGain.gain.setValueAtTime(0.001, now + 0.004);
    hGain.gain.linearRampToValueAtTime(0.11, now + 0.01);
    hGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    harmonic.connect(hGain).connect(bus);
    harmonic.start(now + 0.004);
    harmonic.stop(now + 0.14);

    // Damped ceramic impact noise tick + subtle low thud
    this.scheduleNoiseBurst(bus, 'bandpass', 3200, 1400, 2.2, now, 0.2, 0.042, 0.002);
    this.scheduleToneSweep(bus, 'sine', 165, 62, now, 0.065, 0.22, 0.085);
  }

  public playHitTick(headshot: boolean, kill: boolean): void {
    if (!this.ctx || !this.weaponsGain) return;
    const now = this.ctx.currentTime;
    const bus = this.announcerGain ?? this.weaponsBusInput ?? this.weaponsGain;

    if (headshot) {
      // Loud ballistic helmet-crack crunch + resonant titanium-crystal "DING!" overtone
      const bell = this.ctx.createOscillator();
      bell.type = 'sine';
      bell.frequency.setValueAtTime(2160, now);
      bell.frequency.exponentialRampToValueAtTime(2680, now + 0.045);
      const bGain = this.ctx.createGain();
      bGain.gain.setValueAtTime(0.52, now);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      bell.connect(bGain).connect(bus);
      bell.start(now);
      bell.stop(now + 0.36);

      const overtone = this.ctx.createOscillator();
      overtone.type = 'triangle';
      overtone.frequency.setValueAtTime(4320, now + 0.003);
      overtone.frequency.exponentialRampToValueAtTime(4680, now + 0.08);
      const oGain = this.ctx.createGain();
      oGain.gain.setValueAtTime(0.32, now + 0.003);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      overtone.connect(oGain).connect(bus);
      overtone.start(now + 0.003);
      overtone.stop(now + 0.3);

      const shimmer = this.ctx.createOscillator();
      shimmer.type = 'sine';
      shimmer.frequency.setValueAtTime(3240, now + 0.006);
      const shGain = this.ctx.createGain();
      shGain.gain.setValueAtTime(0.18, now + 0.006);
      shGain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      shimmer.connect(shGain).connect(bus);
      shimmer.start(now + 0.006);
      shimmer.stop(now + 0.28);

      // Sharp ballistic helmet-crack crunch transient
      this.scheduleNoiseBurst(bus, 'bandpass', 4400, 1350, 1.5, now, 0.48, 0.056, 0.001);
      this.scheduleNoiseBurst(bus, 'bandpass', 2150, 820, 1.4, now, 0.38, 0.072, 0.002);
      this.scheduleClick(now + 0.004, 5100, 0.36, 0.028, bus);

      if (kill) {
        // Massive headshot-kill sub-bass slam + low brass punch
        this.scheduleToneSweep(bus, 'sine', 160, 30, now, 0.24, 0.70, 0.28);
        this.scheduleFilteredHorn(bus, 'sawtooth', 110, 82, 1200, 260, now, 0.22, 0.24, 0.01, 0.26);
      }
      return;
    }

    if (kill) {
      // Thunderous kill-confirm slam: deep sub-bass drop + mid-chest thud + dual metallic chime + crunch
      this.scheduleToneSweep(bus, 'sine', 135, 32, now, 0.21, 0.62, 0.24);
      this.scheduleToneSweep(bus, 'triangle', 260, 68, now, 0.14, 0.48, 0.16);
      this.scheduleNoiseBurst(bus, 'bandpass', 2600, 950, 1.35, now, 0.38, 0.07, 0.001);

      const chime1 = this.ctx.createOscillator();
      chime1.type = 'sine';
      chime1.frequency.setValueAtTime(1320, now);
      const c1Gain = this.ctx.createGain();
      c1Gain.gain.setValueAtTime(0.34, now);
      c1Gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      chime1.connect(c1Gain).connect(bus);
      chime1.start(now);
      chime1.stop(now + 0.24);

      const chime2 = this.ctx.createOscillator();
      chime2.type = 'triangle';
      chime2.frequency.setValueAtTime(1980, now + 0.008);
      const c2Gain = this.ctx.createGain();
      c2Gain.gain.setValueAtTime(0.26, now + 0.008);
      c2Gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      chime2.connect(c2Gain).connect(bus);
      chime2.start(now + 0.008);
      chime2.stop(now + 0.24);
      return;
    }

    // Crisp non-kill hit tick + subtle body impact pop
    this.scheduleClick(now, 1150, 0.26, 0.036, bus);
    this.scheduleToneSweep(bus, 'sine', 180, 75, now, 0.055, 0.18, 0.068);
  }

  public playFootstep(
    surface: SurfaceType,
    worldPos: THREE.Vector3 | null = null,
    gainScale = 1.0,
  ): void {
    if (!this.ctx || !this.weaponsGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const dest = this.createOutputNode(worldPos, 1.0);
    if (!dest) return;

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    if (surface === 'salt') {
      filter.type = 'bandpass';
      filter.frequency.value = 1850 + Math.random() * 400;
      filter.Q.value = 1.1;
      gain.gain.setValueAtTime(0.11 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    } else if (surface === 'metal') {
      filter.type = 'bandpass';
      filter.frequency.value = 980 + Math.random() * 180;
      filter.Q.value = 4.2;
      gain.gain.setValueAtTime(0.14 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    } else if (surface === 'wood') {
      filter.type = 'lowpass';
      filter.frequency.value = 540;
      gain.gain.setValueAtTime(0.13 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    } else {
      filter.type = 'bandpass';
      filter.frequency.value = 680 + Math.random() * 150;
      filter.Q.value = 1.0;
      gain.gain.setValueAtTime(0.12 * gainScale, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    }

    noise.connect(filter).connect(gain).connect(dest);
    noise.start(now);
    noise.stop(now + 0.14);
  }

  public playGrenadeBounce(worldPos: THREE.Vector3): void {
    if (!this.ctx || !this.weaponsGain) return;
    const dest = this.createOutputNode(worldPos, 1.0);
    if (!dest) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1120 + Math.random() * 240, now);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(g).connect(dest);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playShellClink(pos?: THREE.Vector3): void {
    if (!this.ctx || !this.weaponsGain) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - this.lastShellClinkMs < 75) return;
    this.lastShellClinkMs = nowMs;

    const dest = this.createOutputNode(pos ?? null, 0.85);
    if (!dest) return;
    const now = this.ctx.currentTime;
    const pitchVar = 0.94 + Math.random() * 0.14;
    const overtoneDetune = 0.985 + Math.random() * 0.03;

    // Two detuned high-metallic partials emulate a crisp brass casing bounce ping
    const primary = this.ctx.createOscillator();
    primary.type = 'sine';
    primary.frequency.setValueAtTime(4250 * pitchVar, now);
    primary.frequency.exponentialRampToValueAtTime(4120 * pitchVar, now + 0.038);
    const pGain = this.ctx.createGain();
    pGain.gain.setValueAtTime(0.068, now);
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    primary.connect(pGain).connect(dest);
    primary.start(now);
    primary.stop(now + 0.045);

    const overtone = this.ctx.createOscillator();
    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(6820 * pitchVar * overtoneDetune, now);
    overtone.frequency.exponentialRampToValueAtTime(6580 * pitchVar * overtoneDetune, now + 0.032);
    const oGain = this.ctx.createGain();
    oGain.gain.setValueAtTime(0.042, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    overtone.connect(oGain).connect(dest);
    overtone.start(now);
    overtone.stop(now + 0.045);
  }

  public playExplosion(worldPos: THREE.Vector3): void {
    if (!this.ctx || !this.weaponsGain || !this.noiseBuffer) return;
    const dest = this.createOutputNode(worldPos, 2.2);
    if (!dest) return;
    const now = this.ctx.currentTime;

    // 1. Earth-shaking 44 -> 18 Hz sub-bass detonation roar (1.45 s) + initial shock punch
    this.scheduleToneSweep(dest, 'sine', 44, 18, now, 1.35, 0.88, 1.45);
    this.scheduleToneSweep(dest, 'triangle', 115, 24, now, 0.42, 0.58, 0.56);

    // 2. Thunderous lowpass pressure blast wave + sharp initial transient crack
    this.scheduleNoiseBurst(dest, 'lowpass', 1650, 130, 0.75, now, 0.78, 1.15, 0.008);
    this.scheduleNoiseBurst(dest, 'bandpass', 2650, 520, 0.9, now, 0.55, 0.18, 0.002);

    // 3. Six staggered metallic debris clatter ticks over 0.25..0.95 s
    const debrisOffsets = [0.25, 0.37, 0.5, 0.64, 0.79, 0.94];
    for (let i = 0; i < debrisOffsets.length; i++) {
      const t = now + debrisOffsets[i];
      const freq = 1480 + ((i * 537) % 1900) + Math.random() * 260;
      const peak = 0.14 - i * 0.014;
      const ping = this.ctx.createOscillator();
      ping.type = i % 2 === 0 ? 'triangle' : 'sine';
      ping.frequency.setValueAtTime(freq, t);
      ping.frequency.exponentialRampToValueAtTime(freq * 0.72, t + 0.075);
      const pGain = this.ctx.createGain();
      pGain.gain.setValueAtTime(0.001, t);
      pGain.gain.linearRampToValueAtTime(peak, t + 0.004);
      pGain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      ping.connect(pGain).connect(dest);
      ping.start(t);
      ping.stop(t + 0.095);

      this.scheduleNoiseBurst(dest, 'bandpass', freq * 1.1, freq * 0.65, 2.2, t, peak * 0.75, 0.055);
    }

    // 4. Subtle proximity shock-ring tone when listener is close (< 9 m)
    const shockRingDest = this.weaponsGain ?? this.masterGain;
    if (this.hasListenerPos && shockRingDest) {
      const dist = Math.hypot(
        worldPos.x - this.listenerPos.x,
        worldPos.y - this.listenerPos.y,
        worldPos.z - this.listenerPos.z,
      );
      if (dist < 9) {
        const proximity = 1 - dist / 9;
        const ring = this.ctx.createOscillator();
        ring.type = 'sine';
        ring.frequency.setValueAtTime(3180, now + 0.04);
        ring.frequency.exponentialRampToValueAtTime(2980, now + 1.15);
        const rGain = this.ctx.createGain();
        rGain.gain.setValueAtTime(0.001, now + 0.04);
        rGain.gain.linearRampToValueAtTime(0.042 * proximity, now + 0.14);
        rGain.gain.exponentialRampToValueAtTime(0.001, now + 1.18);
        ring.connect(rGain).connect(shockRingDest);
        ring.start(now + 0.04);
        ring.stop(now + 1.22);
      }
    }
  }

  public playAnnouncerSting(tier: AnnouncerStingTier): void {
    if (!this.ctx || !this.masterGain) return;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.lastStingTier === tier && nowMs - this.lastStingMs < 110) return;
    this.lastStingTier = tier;
    this.lastStingMs = nowMs;

    const dest = this.announcerGain ?? this.masterGain;
    const now = this.ctx.currentTime;

    switch (tier) {
      case 'ready': {
        // Bold rising war-horn swell + sharp bolt-rack metallic snap (~0.55 s)
        this.scheduleFilteredHorn(dest, 'sawtooth', 92, 138, 360, 920, now, 0.46, 0.34, 0.14, 0.54);
        this.scheduleFilteredHorn(dest, 'triangle', 138, 207, 480, 1100, now + 0.04, 0.42, 0.24, 0.12, 0.5);
        this.scheduleClick(now + 0.36, 2450, 0.28, 0.032, dest);
        this.scheduleClick(now + 0.43, 3650, 0.34, 0.036, dest);
        this.scheduleNoiseBurst(dest, 'bandpass', 2900, 1400, 1.8, now + 0.36, 0.18, 0.08, 0.003);
        break;
      }
      case 'kill': {
        // Loud low sub punch (92 -> 34 Hz) + crisp steel tick (~0.19 s)
        this.scheduleToneSweep(dest, 'sine', 92, 34, now, 0.16, 0.40, 0.19);
        this.scheduleClick(now + 0.004, 2850, 0.15, 0.032, dest);
        break;
      }
      case 'headshot': {
        // Commanding metallic steel-anvil resonance + deep sub punch (~0.28 s)
        this.scheduleToneSweep(dest, 'sine', 96, 32, now, 0.20, 0.46, 0.25);
        const anvilPartials = [1180, 1840, 2920];
        for (let i = 0; i < anvilPartials.length; i++) {
          const osc = this.ctx.createOscillator();
          osc.type = i === 0 ? 'triangle' : 'sine';
          osc.frequency.setValueAtTime(anvilPartials[i], now);
          osc.frequency.exponentialRampToValueAtTime(anvilPartials[i] * 0.96, now + 0.24);
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(0.22 - i * 0.045, now);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
          osc.connect(g).connect(dest);
          osc.start(now);
          osc.stop(now + 0.28);
        }
        break;
      }
      case 'multi': {
        // Dramatic loud deep brass-sub power hit (~0.40 s)
        this.scheduleToneSweep(dest, 'sine', 110, 30, now, 0.32, 0.48, 0.38);
        this.scheduleFilteredHorn(dest, 'sawtooth', 110, 108, 1400, 340, now, 0.36, 0.30, 0.015, 0.40);
        this.scheduleFilteredHorn(dest, 'sawtooth', 165, 162, 1600, 380, now, 0.36, 0.23, 0.015, 0.40);
        break;
      }
      case 'legendary': {
        // Massive booming low horn chord + sub drop (~0.64 s)
        this.scheduleToneSweep(dest, 'sine', 98, 26, now, 0.54, 0.54, 0.62);
        this.scheduleFilteredHorn(dest, 'sawtooth', 73.42, 72.5, 1100, 240, now, 0.58, 0.34, 0.03, 0.63);
        this.scheduleFilteredHorn(dest, 'sawtooth', 110, 109, 1250, 280, now, 0.58, 0.27, 0.03, 0.63);
        this.scheduleFilteredHorn(dest, 'triangle', 146.83, 146, 1400, 320, now, 0.56, 0.24, 0.03, 0.62);
        this.scheduleClick(now + 0.008, 3400, 0.24, 0.04, dest);
        break;
      }
      case 'victory': {
        // Triumphant bold brass fanfare chord (~0.92 s)
        this.scheduleToneSweep(dest, 'sine', 73.42, 73.42, now, 0.82, 0.40, 0.88);
        const chord = [146.83, 220.0, 293.66, 369.99];
        for (let i = 0; i < chord.length; i++) {
          const offset = i * 0.045;
          const dur = 0.90 - offset;
          this.scheduleFilteredHorn(
            dest,
            i < 2 ? 'sawtooth' : 'triangle',
            chord[i],
            chord[i] * 1.005,
            1800,
            620,
            now + offset,
            dur * 0.85,
            0.24,
            0.035,
            dur,
          );
        }
        break;
      }
      case 'defeat': {
        // Dark somber falling low brass/sub drop (~0.85 s)
        this.scheduleToneSweep(dest, 'sine', 76, 28, now, 0.72, 0.44, 0.84);
        this.scheduleFilteredHorn(dest, 'sawtooth', 146.83, 116.54, 780, 190, now, 0.74, 0.27, 0.04, 0.86);
        this.scheduleFilteredHorn(dest, 'sawtooth', 110.0, 82.41, 640, 150, now + 0.06, 0.7, 0.24, 0.04, 0.80);
        break;
      }
    }
  }

  public playHeartbeat(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const thump = (offset: number, peak: number) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(76, now + offset);
      osc.frequency.exponentialRampToValueAtTime(38, now + offset + 0.14);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.linearRampToValueAtTime(peak, now + offset + 0.025);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.17);
      osc.connect(g).connect(this.masterGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.2);
    };
    thump(0, 0.24);
    thump(0.22, 0.15);
  }

  public playMatchResultMusic(won: boolean): void {
    if (!this.ctx || !this.musicGain) return;
    const now = this.ctx.currentTime;
    const notes = won
      ? [293.66, 369.99, 440.0, 587.33] // D major maritime victory cadence
      : [293.66, 261.63, 220.0]; // Somber resolve

    notes.forEach((freq, i) => {
      if (!this.ctx || !this.musicGain) return;
      const t = now + i * (won ? 0.16 : 0.26);
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.24, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, t + (won ? 0.85 : 0.72));
      osc.connect(g).connect(this.musicGain);
      osc.start(t);
      osc.stop(t + 0.9);
    });
  }

  public dispose(): void {
    if (this.creakTimer !== null) {
      window.clearInterval(this.creakTimer);
      this.creakTimer = null;
    }
    if (this.menuMusicTimer !== null) {
      window.clearInterval(this.menuMusicTimer);
      this.menuMusicTimer = null;
    }
    this.ambientRunning = false;
    this.menuMusicActive = false;

    const nodes: Array<AudioNode | null> = [
      this.windNode,
      this.humOsc,
      this.weaponsBusInput,
      this.weaponsSaturator,
      this.weaponsCompressor,
      this.weaponsGain,
      this.announcerCompressor,
      this.announcerGain,
      this.ambientGain,
      this.musicGain,
      this.masterGain,
    ];
    try {
      this.windNode?.stop();
      this.humOsc?.stop();
    } catch {
      // Ignore already-stopped source nodes.
    }
    for (const node of nodes) {
      try {
        node?.disconnect();
      } catch {
        // Ignore already-disconnected audio nodes.
      }
    }
    try {
      this.ctx?.close();
    } catch {
      // Ignore already-closed audio context errors.
    }

    this.windNode = null;
    this.humOsc = null;
    this.weaponsBusInput = null;
    this.weaponsSaturator = null;
    this.weaponsCompressor = null;
    this.weaponsGain = null;
    this.announcerGain = null;
    this.ambientGain = null;
    this.musicGain = null;
    this.masterGain = null;
    this.noiseBuffer = null;
    this.ctx = null;
  }

  private syncGains(): void {
    if (!this.masterGain || !this.weaponsGain || !this.ambientGain || !this.musicGain) return;
    this.masterGain.gain.value = Math.min(1, Math.max(0, this.volumes.master));
    this.weaponsGain.gain.value = Math.min(1, Math.max(0, this.volumes.weapons));
    if (this.announcerGain) {
      this.announcerGain.gain.value = 1.35 * Math.min(1, Math.max(0, this.volumes.announcer));
    }
    this.ambientGain.gain.value = Math.min(1, Math.max(0, this.volumes.ambient));
    this.musicGain.gain.value = computeChannelGain(1, this.volumes.music);
  }

  private createOutputNode(worldPos: THREE.Vector3 | null, refDist: number): AudioNode | null {
    const bus = this.weaponsBusInput ?? this.weaponsGain;
    if (!this.ctx || !bus) return null;
    if (!worldPos) return bus;

    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDist * 3.5;
    panner.maxDistance = 85;
    panner.rolloffFactor = 1.1;
    panner.positionX.value = worldPos.x;
    panner.positionY.value = worldPos.y;
    panner.positionZ.value = worldPos.z;
    panner.connect(bus);
    return panner;
  }

  private createSaturationCurve(drive: number): Float32Array<ArrayBuffer> {
    const samples = 1024;
    const curve = new Float32Array(samples);
    const norm = Math.tanh(drive);
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / (samples - 1) - 1;
      curve[i] = Math.tanh(x * drive) / norm;
    }
    return curve;
  }

  private scheduleToneSweep(
    dest: AudioNode,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    startTime: number,
    sweepDur: number,
    peakGain: number,
    decayDur: number,
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(12, endFreq), startTime + sweepDur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(peakGain, startTime);
    g.gain.exponentialRampToValueAtTime(0.001, startTime + decayDur);
    osc.connect(g).connect(dest);
    osc.start(startTime);
    osc.stop(startTime + decayDur + 0.02);
  }

  private scheduleNoiseBurst(
    dest: AudioNode,
    filterType: BiquadFilterType,
    startFreq: number,
    endFreq: number,
    q: number,
    startTime: number,
    peakGain: number,
    dur: number,
    attackSec = 0,
  ): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), startTime + dur);
    }
    filter.Q.value = q;
    const g = this.ctx.createGain();
    if (attackSec > 0) {
      g.gain.setValueAtTime(0.001, startTime);
      g.gain.linearRampToValueAtTime(peakGain, startTime + attackSec);
    } else {
      g.gain.setValueAtTime(peakGain, startTime);
    }
    g.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
    noise.connect(filter).connect(g).connect(dest);
    noise.start(startTime);
    noise.stop(startTime + dur + 0.02);
  }

  private scheduleClick(
    time: number,
    freq: number,
    peak: number,
    dur: number,
    destOverride?: AudioNode,
  ): void {
    const dest = destOverride ?? this.weaponsGain;
    if (!this.ctx || !dest) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, time);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.45, time + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(peak, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + dur);
    osc.connect(g).connect(dest);
    osc.start(time);
    osc.stop(time + dur + 0.01);
  }

  private scheduleFilteredHorn(
    dest: AudioNode,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    filterStartFreq: number,
    filterEndFreq: number,
    startTime: number,
    sweepDur: number,
    peakGain: number,
    attackSec: number,
    decayDur: number,
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(16, endFreq), startTime + sweepDur);
    }
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(filterStartFreq, startTime);
    lp.frequency.exponentialRampToValueAtTime(Math.max(40, filterEndFreq), startTime + decayDur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, startTime);
    g.gain.linearRampToValueAtTime(peakGain, startTime + Math.max(0.005, attackSec));
    g.gain.exponentialRampToValueAtTime(0.001, startTime + decayDur);
    osc.connect(lp).connect(g).connect(dest);
    osc.start(startTime);
    osc.stop(startTime + decayDur + 0.025);
  }

  private startAmbience(): void {
    if (this.ambientRunning || !this.ctx || !this.ambientGain || !this.noiseBuffer) return;
    this.ambientRunning = true;

    // Coastal wind bed (looped bandpass noise)
    const wind = this.ctx.createBufferSource();
    wind.buffer = this.noiseBuffer;
    wind.loop = true;
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 0.7;
    const windGain = this.ctx.createGain();
    windGain.gain.value = 0.14;
    wind.connect(windFilter).connect(windGain).connect(this.ambientGain);
    wind.start();
    this.windNode = wind;

    // Subtle conveyor hall low mechanical hum
    const hum = this.ctx.createOscillator();
    hum.type = 'triangle';
    hum.frequency.value = 54;
    const humGain = this.ctx.createGain();
    humGain.gain.value = 0.045;
    hum.connect(humGain).connect(this.ambientGain);
    hum.start();
    this.humOsc = hum;

    // Occasional distant metallic creak
    this.creakTimer = window.setInterval(() => {
      if (!this.ctx || !this.ambientGain || this.ctx.state !== 'running') return;
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(140 + Math.random() * 55, t);
      osc.frequency.linearRampToValueAtTime(98, t + 0.9);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 420;
      filter.Q.value = 6.0;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.04, t + 0.25);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
      osc.connect(filter).connect(g).connect(this.ambientGain);
      osc.start(t);
      osc.stop(t + 1.05);
    }, 11500);
  }

  private playMenuChord(): void {
    if (!this.ctx || !this.musicGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    // Original calm D-minor coastal industrial synth pad
    const freqs = [146.83, 220.0, 261.63, 329.63];
    for (const freq of freqs) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.06, now + 0.9);
      g.gain.exponentialRampToValueAtTime(0.001, now + 3.4);
      osc.connect(g).connect(this.musicGain);
      osc.start(now);
      osc.stop(now + 3.5);
    }
  }

  private createWhiteNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }
}
