import { AnnouncerQueue, type QueuedAnnouncement } from './AnnouncerQueue';

export interface VoiceAnnouncerCallbacks {
  onCallout?: (text: string, eventId: string, xpDelta?: number) => void;
  onCalloutEnd?: () => void;
}

const ALL_VOICE_KEYS = [
  'kill_1',
  'kill_2',
  'kill_3',
  'headshot',
  'double_kill',
  'triple_kill',
  'mega_kill',
  'piercing_shot',
  'head_hunter',
  'silent_kill',
  'boom',
  'revenge',
  'unstoppable',
  'godlike',
  'rank_up',
  'ready_for_war',
  'victory',
  'defeat',
  'draw',
] as const;

const SPOKEN_CALLOUT_OVERRIDES: Record<string, string> = {
  kill: 'Eliminated!',
  headshot: 'Headshot!',
  double: 'Double Kill!',
  triple: 'Triple Kill!',
  storm: 'Mega Kill!',
  collateral: 'Piercing Shot! Two for One!',
  marksman: 'Head Hunter!',
  silent: 'Silent Kill!',
  explosion: 'Boom! Explosive Kill!',
  revenge: 'Revenge!',
  streak5: 'Unstoppable!',
  streak10: 'Godlike! King of the Coast!',
  rank_up: 'Rank Up! Promoted!',
  ready_for_war: 'Ready for War! Fight!',
  match_win: 'Victory! Mission Accomplished!',
  match_loss: 'Defeat! Mission Failed!',
  match_draw: 'Match Draw!',
};

function createExciterCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 256;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const k = Math.max(0.5, amount);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
  }
  return curve;
}

/**
 * Broadcast PA announcer engine backed by preloaded neural English `.mp3` clips
 * played through a Web Audio API stadium mastering chain (low-shelf warmth,
 * vocal presence peak, gentle exciter saturation, dynamics compressor, loud
 * makeup gain) for instant 0 ms latency and zero robotic sound.
 */
export class VoiceAnnouncer {
  private readonly queue: AnnouncerQueue;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loadingKeys = new Set<string>();
  private readonly failedClipKeys = new Set<string>();
  private ctx: AudioContext | null = null;
  private inputNode: AudioNode | null = null;
  private outputGain: GainNode | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private activeAudioEl: HTMLAudioElement | null = null;
  private unlocked = false;
  private preloadStarted = false;
  private volume = 0.95;

  constructor(callbacks: VoiceAnnouncerCallbacks = {}) {
    this.queue = new AnnouncerQueue({
      onPlay: (item) => {
        callbacks.onCallout?.(item.text, item.id, item.xpDelta);
        this.playVoice(item);
      },
      onFinish: () => {
        callbacks.onCalloutEnd?.();
      },
    });
  }

  public unlock(): void {
    this.unlocked = true;
    this.ensureAudioGraph();
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // Ignore resume rejection if triggered outside a direct user gesture.
      });
    }
    if (!this.preloadStarted) {
      this.preloadStarted = true;
      for (const key of ALL_VOICE_KEYS) {
        void this.loadClipBuffer(key);
      }
    }
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.outputGain && this.ctx) {
      this.outputGain.gain.setTargetAtTime(this.volume * 1.75, this.ctx.currentTime, 0.015);
    }
    if (this.activeAudioEl) {
      this.activeAudioEl.volume = Math.min(1, this.volume);
    }
  }

  public announceBatch(
    items: readonly {
      id: string;
      text: string;
      voiceKey: string;
      priority: number;
      xpDelta?: number;
    }[],
  ): void {
    this.queue.enqueueBatch(items, performance.now());
  }

  public announceOne(item: {
    id: string;
    text: string;
    voiceKey: string;
    priority: number;
    xpDelta?: number;
  }): void {
    this.queue.enqueue(item, performance.now());
  }

  public update(): void {
    this.queue.update(performance.now());
  }

  public clear(): void {
    this.queue.clear();
    this.stopActivePlayback();
    try {
      globalThis.speechSynthesis?.cancel();
    } catch {
      // Ignore unavailable speechSynthesis errors.
    }
  }

  private ensureAudioGraph(): void {
    if (this.ctx || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const lowShelf = ctx.createBiquadFilter();
    lowShelf.type = 'lowshelf';
    lowShelf.frequency.value = 140;
    lowShelf.gain.value = 4.5;

    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 2800;
    presence.Q.value = 1.2;
    presence.gain.value = 5.0;

    const exciter = ctx.createWaveShaper();
    exciter.curve = createExciterCurve(1.45);
    exciter.oversample = '2x';

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 8;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.09;

    const makeupGain = ctx.createGain();
    makeupGain.gain.value = this.volume * 1.75;

    lowShelf.connect(presence);
    presence.connect(exciter);
    exciter.connect(compressor);
    compressor.connect(makeupGain);
    makeupGain.connect(ctx.destination);

    this.ctx = ctx;
    this.inputNode = lowShelf;
    this.outputGain = makeupGain;
  }

  private async loadClipBuffer(key: string): Promise<AudioBuffer | null> {
    const existing = this.buffers.get(key);
    if (existing) return existing;
    if (this.loadingKeys.has(key) || this.failedClipKeys.has(key)) return null;
    if (!this.ctx || typeof fetch !== 'function') return null;

    this.loadingKeys.add(key);
    try {
      const res = await fetch(`./voice/${key}.mp3`);
      if (!res.ok) {
        this.failedClipKeys.add(key);
        return null;
      }
      const arr = await res.arrayBuffer();
      const decoded = await this.ctx.decodeAudioData(arr.slice(0));
      this.buffers.set(key, decoded);
      return decoded;
    } catch {
      this.failedClipKeys.add(key);
      return null;
    } finally {
      this.loadingKeys.delete(key);
    }
  }

  private stopActivePlayback(): void {
    if (this.activeSource) {
      try {
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch {
        // Already ended
      }
      this.activeSource = null;
    }
    if (this.activeAudioEl) {
      try {
        this.activeAudioEl.pause();
        this.activeAudioEl.currentTime = 0;
      } catch {
        // Ignore pause error
      }
      this.activeAudioEl = null;
    }
  }

  private playBuffer(buffer: AudioBuffer): boolean {
    if (!this.ctx || !this.inputNode) return false;
    try {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      this.stopActivePlayback();
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(this.inputNode);
      src.onended = () => {
        if (this.activeSource === src) {
          this.activeSource = null;
        }
      };
      this.activeSource = src;
      src.start(0);
      return true;
    } catch {
      return false;
    }
  }

  private playVoice(item: QueuedAnnouncement): void {
    if (!this.unlocked || this.volume <= 0.01) return;

    const cached = this.buffers.get(item.voiceKey);
    if (cached && this.playBuffer(cached)) {
      return;
    }

    if (this.failedClipKeys.has(item.voiceKey)) {
      this.speakFallback(item.text, item.id);
      return;
    }

    // Play immediately via HTMLAudioElement while caching Web Audio buffer for next time
    void this.loadClipBuffer(item.voiceKey);
    try {
      this.stopActivePlayback();
      const audio = new Audio(`./voice/${item.voiceKey}.mp3`);
      audio.volume = Math.min(1, this.volume);
      this.activeAudioEl = audio;
      audio.addEventListener(
        'error',
        () => {
          this.failedClipKeys.add(item.voiceKey);
          if (this.activeAudioEl === audio) {
            this.activeAudioEl = null;
            this.speakFallback(item.text, item.id);
          }
        },
        { once: true },
      );
      const p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          if (this.activeAudioEl === audio) {
            this.activeAudioEl = null;
            this.speakFallback(item.text, item.id);
          }
        });
      }
    } catch {
      this.speakFallback(item.text, item.id);
    }
  }

  private speakFallback(text: string, eventId = 'kill'): void {
    try {
      const synth = globalThis.speechSynthesis;
      if (!synth) return;
      synth.cancel();
      const spokenText = SPOKEN_CALLOUT_OVERRIDES[eventId] ?? text;
      const utter = new SpeechSynthesisUtterance(spokenText);
      utter.volume = Math.min(1, this.volume);
      utter.rate = 1.08;
      utter.pitch = 1.05;
      utter.lang = 'en-US';
      const voices = synth.getVoices?.() ?? [];
      const enVoice = voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ??
        voices.find((v) => v.lang.toLowerCase().startsWith('en'));
      if (enVoice) utter.voice = enVoice;
      synth.speak(utter);
    } catch {
      // Gracefully skip speech synthesis if unavailable.
    }
  }
}
