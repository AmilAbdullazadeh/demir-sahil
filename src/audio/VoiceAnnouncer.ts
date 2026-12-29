import { AnnouncerQueue, type QueuedAnnouncement } from './AnnouncerQueue';

export interface VoiceAnnouncerCallbacks {
  onCallout?: (text: string, eventId: string, xpDelta?: number) => void;
  onCalloutEnd?: () => void;
}

/**
 * Browser playback adapter for the announcer queue.
 * Attempts pre-recorded audio from `./voice/<key>.mp3` and falls back seamlessly
 * to `window.speechSynthesis` when no recording exists.
 * Audio unlocks cleanly after the first user interaction.
 */
const DEEP_PITCH_EVENT_IDS = new Set([
  'headshot',
  'marksman',
  'streak5',
  'streak10',
  'ready_for_war',
  'match_win',
  'match_loss',
  'match_draw',
]);

const SPOKEN_CALLOUT_OVERRIDES: Record<string, string> = {
  marksman: 'Head Hunter!',
  headshot: 'Headshot!',
  double: 'Double Kill! İkiqat!',
  triple: 'Triple Kill! Üçqat!',
  storm: 'Unstoppable! Fırtına!',
  ready_for_war: 'Ready for war! Döyüşə hazır!',
  match_win: 'Winners! Qaliblər!',
  match_loss: 'Məğlubiyyət!',
  match_draw: 'Bərabər! Heç-heçə!',
};

const MALE_VOICE_HINTS = [
  'male',
  'deep',
  'daniel',
  'david',
  'alex',
  'george',
  'ryan',
  'guy',
  'christopher',
  'andrew',
  'eric',
  'mark',
  'thomas',
  'arthur',
  'oliver',
  'tolga',
  'ahmet',
  'emin',
  'tahir',
];

const FEMALE_VOICE_HINTS = [
  'female',
  'woman',
  'zira',
  'samantha',
  'victoria',
  'karen',
  'serena',
  'helena',
  'emel',
  'yeliz',
  'seda',
  'aria',
  'jenny',
  'libby',
  'sonia',
];

function isDeepMaleVoice(voice: SpeechSynthesisVoice): boolean {
  const name = voice.name.toLowerCase();
  if (FEMALE_VOICE_HINTS.some((hint) => name.includes(hint))) return false;
  return MALE_VOICE_HINTS.some((hint) => name.includes(hint));
}

export class VoiceAnnouncer {
  private readonly queue: AnnouncerQueue;
  private readonly missingClipKeys = new Set<string>();
  private unlocked = false;
  private volume = 0.85;
  private activeAudio: HTMLAudioElement | null = null;
  private cachedVoice: SpeechSynthesisVoice | null = null;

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
    if (this.unlocked) return;
    this.unlocked = true;
    this.pickVoice();
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.activeAudio) {
      this.activeAudio.volume = this.volume;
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
    if (this.activeAudio) {
      this.activeAudio.pause();
      this.activeAudio = null;
    }
    try {
      globalThis.speechSynthesis?.cancel();
    } catch {
      // Ignore unavailable speechSynthesis errors.
    }
  }

  private playVoice(item: QueuedAnnouncement): void {
    if (!this.unlocked || this.volume <= 0.01) return;

    if (this.missingClipKeys.has(item.voiceKey)) {
      this.speakFallback(item.text, item.id);
      return;
    }

    const url = `./voice/${item.voiceKey}.mp3`;
    const audio = new Audio(url);
    audio.volume = this.volume;
    this.activeAudio = audio;

    audio.addEventListener(
      'error',
      () => {
        this.missingClipKeys.add(item.voiceKey);
        if (this.activeAudio === audio) {
          this.activeAudio = null;
          this.speakFallback(item.text, item.id);
        }
      },
      { once: true },
    );

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        this.missingClipKeys.add(item.voiceKey);
        if (this.activeAudio === audio) {
          this.activeAudio = null;
          this.speakFallback(item.text, item.id);
        }
      });
    }
  }

  private speakFallback(text: string, eventId = 'kill'): void {
    try {
      const synth = globalThis.speechSynthesis;
      if (!synth) return;
      if (!this.cachedVoice) this.pickVoice();

      synth.cancel();
      const spokenText = SPOKEN_CALLOUT_OVERRIDES[eventId] ?? text;
      const utter = new SpeechSynthesisUtterance(spokenText);
      utter.volume = this.volume;
      utter.rate = 1.02;
      utter.pitch = DEEP_PITCH_EVENT_IDS.has(eventId) ? 0.72 : 0.78;
      if (this.cachedVoice) {
        utter.voice = this.cachedVoice;
        utter.lang = this.cachedVoice.lang;
      } else {
        utter.lang = 'az-AZ';
      }
      synth.speak(utter);
    } catch {
      // Gracefully skip speech synthesis if blocked by browser policy.
    }
  }

  private pickVoice(): void {
    try {
      const voices = globalThis.speechSynthesis?.getVoices?.() ?? [];
      const azVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('az'));
      const trVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('tr'));
      const enVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));

      this.cachedVoice =
        azVoices.find(isDeepMaleVoice) ??
        azVoices[0] ??
        trVoices.find(isDeepMaleVoice) ??
        trVoices[0] ??
        enVoices.find(isDeepMaleVoice) ??
        voices.find(isDeepMaleVoice) ??
        voices[0] ??
        null;
    } catch {
      this.cachedVoice = null;
    }
  }
}
