import { AudioEngine } from './AudioEngine';

const PREFERRED_MALE_VOICES = [
  'aaron', 'daniel', 'alex', 'nathan', 'evan', 'google us english',
  'guy', 'davis', 'tom', 'fred', 'premium', 'enhanced', 'natural',
];

function toTitleCase(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

function scoreMaleVoice(v: SpeechSynthesisVoice): number {
  const name = v.name.toLowerCase();
  const lang = v.lang.toLowerCase();
  if (!lang.startsWith('en')) return -100;
  let score = lang === 'en-us' ? 14 : 6;
  if (name.includes('enhanced') || name.includes('premium') || name.includes('natural')) score += 30;
  if (name.includes('siri') || name.includes('google us english')) score += 16;
  for (let i = 0; i < PREFERRED_MALE_VOICES.length; i++) {
    if (name.includes(PREFERRED_MALE_VOICES[i])) {
      score += 12 - Math.min(10, i);
      break;
    }
  }
  if (name.includes('samantha') || name.includes('victoria') || name.includes('karen') || name.includes('moira')) {
    score -= 10;
  }
  if (name.includes('albert') || name.includes('bad') || name.includes('boing') || name.includes('trinoids') || name.includes('zarvox')) {
    score -= 100;
  }
  return score;
}

/**
 * Phase 9 — Non-Blocking Real Recorded Announcer & Starter Official.
 * Race state machine NEVER waits indefinitely on TTS, audio decoding, or network timeouts!
 * Every /api/tts request uses a strict 1800ms AbortController timeout with graceful fallback.
 */
export class Announcer {
  private nameVoice: SpeechSynthesisVoice | null = null;
  private introToken = 0;
  private activeFetchAbort: AbortController | null = null;

  constructor(private readonly audio: AudioEngine) {
    this.pickVoice();
    if (typeof speechSynthesis !== 'undefined') {
      speechSynthesis.addEventListener?.('voiceschanged', () => this.pickVoice());
    }
  }

  private pickVoice(): void {
    if (typeof speechSynthesis === 'undefined') return;
    const voices = speechSynthesis.getVoices();
    if (!voices.length) return;
    const ranked = [...voices].sort((a, b) => scoreMaleVoice(b) - scoreMaleVoice(a));
    this.nameVoice = ranked[0] ?? null;
  }

  cancel(): void {
    this.introToken++;
    if (this.activeFetchAbort) {
      this.activeFetchAbort.abort();
      this.activeFetchAbort = null;
    }
    this.audio.stopActiveVoice();
    if (typeof speechSynthesis !== 'undefined') {
      try { speechSynthesis.cancel(); } catch { /* ignore */ }
    }
    this.audio.setSpeechDucking(false);
  }

  introFlyover(_eventLabel: string): void {
    const clip = Math.random() < 0.5
      ? '/audio/commentary/male/race_open_01.mp3'
      : '/audio/commentary/male/race_open_02.mp3';
    void this.audio.playVoiceClip(clip, true, 0.96);
  }

  eventCall(eventId: string): void {
    const valid = ['100m', '400m', '800m', '1500m', '5000m'];
    if (!valid.includes(eventId)) return;
    const mapId = eventId === '400m' ? '800m' : eventId;
    void this.audio.playVoiceClip(`/audio/pa/female/event_${mapId}_01.mp3`, false, 0.86, true);
  }

  officialResults(): void {
    window.setTimeout(() => {
      void this.audio.playVoiceClip('/audio/pa/female/Official%20results%20have%20been%20posted.mp3', false, 0.88, true);
    }, 2000);
  }

  /**
   * Fire-and-forget safe intro narration with 1800ms AbortController timeout.
   * Authoritative intro progression is owned by Game.ts's monotonic schedule timer!
   */
  async introAthlete(lane: number, rawName: string, schoolName: string): Promise<void> {
    if (this.audio.isMuted) return;
    const myToken = ++this.introToken;
    const text = `In lane ${lane}, from ${schoolName}, ${toTitleCase(rawName)}!`;

    if (this.activeFetchAbort) this.activeFetchAbort.abort();
    const abortCtrl = new AbortController();
    this.activeFetchAbort = abortCtrl;
    const abortTimer = window.setTimeout(() => abortCtrl.abort(), 1800);

    try {
      const ttsUrl = `/api/tts?text=${encodeURIComponent(text)}`;
      const res = await fetch(ttsUrl, { signal: abortCtrl.signal });
      window.clearTimeout(abortTimer);
      if (this.activeFetchAbort === abortCtrl) this.activeFetchAbort = null;
      if (myToken !== this.introToken) return;
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 256 && myToken === this.introToken) {
          const objUrl = URL.createObjectURL(blob);
          try {
            await this.audio.playVoiceClip(objUrl, true, 1.0);
          } finally {
            URL.revokeObjectURL(objUrl);
          }
          return;
        }
      }
    } catch {
      window.clearTimeout(abortTimer);
      if (this.activeFetchAbort === abortCtrl) this.activeFetchAbort = null;
    }

    if (typeof speechSynthesis === 'undefined' || myToken !== this.introToken) return;
    if (!this.nameVoice) this.pickVoice();

    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this.audio.setSpeechDucking(false);
        resolve();
      };
      try {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        if (this.nameVoice) u.voice = this.nameVoice;
        u.rate = 0.96;
        u.pitch = 0.92;
        u.volume = 1.0;
        u.onstart = () => this.audio.setSpeechDucking(true);
        u.onend = finish;
        u.onerror = finish;
        speechSynthesis.speak(u);
      } catch {
        finish();
      }
      window.setTimeout(finish, 2400);
    });
  }

  starterMarks(isDistance = false): void {
    const clip = isDistance
      ? '/audio/officials/on_your_marks_standing_01.mp3'
      : '/audio/officials/on_your_marks_blocks_01.mp3';
    void this.audio.playVoiceClip(clip, true, 1.0, true);
  }

  starterSet(): void {
    void this.audio.playVoiceClip('/audio/officials/set_01.mp3', true, 1.0, true);
  }

  gunStart(isDistance: boolean): void {
    const clip = isDistance
      ? '/audio/commentary/male/waterfall_01.mp3'
      : '/audio/commentary/male/first_200_01.mp3';
    window.setTimeout(() => {
      void this.audio.playVoiceClip(clip, false, 0.95);
    }, 280);
  }

  greatStart(_rawName: string, _lane: number): void {
    void this.audio.playVoiceClip('/audio/commentary/male/move_up_01.mp3', false, 0.95);
  }

  leaderUpdate(_rawName: string, _schoolName: string, _markMeters: number): void {
    void this.audio.playVoiceClip('/audio/commentary/male/leader_pressing_01.mp3', false, 0.95);
  }

  bellLap(): void {
    this.audio.playBell();
    window.setTimeout(() => {
      void this.audio.playVoiceClip('/audio/commentary/male/bell_01.mp3', false, 0.95);
    }, 220);
  }

  finalStretch(_rawLeader: string, _closeFinish: boolean): void {
    void this.audio.playVoiceClip('/audio/commentary/male/final_stretch_01.mp3', false, 0.96);
  }

  finishWinner(place: number, isPR = false): void {
    this.audio.crowdReaction(place);
    const clip = isPR
      ? '/audio/commentary/male/player_pr_01.mp3'
      : place === 1
        ? '/audio/commentary/male/player_win_01.mp3'
        : place <= 4
          ? '/audio/commentary/male/player_mid_01.mp3'
          : '/audio/commentary/male/player_loss_01.mp3';
    window.setTimeout(() => {
      void this.audio.playVoiceClip(clip, true, 1.0);
    }, 260);
  }

  falseStart(isDQ: boolean): void {
    void this.audio.playVoiceClip(
      isDQ ? '/audio/officials/false_start_01.mp3' : '/audio/officials/recall_01.mp3',
      true,
      1.0,
      true
    );
  }
}
