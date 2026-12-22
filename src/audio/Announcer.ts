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
  // Prefer male voice to match the recorded male broadcast commentary MP3s
  if (name.includes('samantha') || name.includes('victoria') || name.includes('karen') || name.includes('moira')) {
    score -= 10;
  }
  if (name.includes('albert') || name.includes('bad') || name.includes('boing') || name.includes('trinoids') || name.includes('zarvox')) {
    score -= 100;
  }
  return score;
}

/**
 * Real Human Recorded Broadcast Announcer + Starter Official.
 * Uses real MP3 studio recordings from /audio/ for all starter & race commentary calls,
 * and falls back cleanly to a non-cut-off natural voice only for dynamic custom athlete names.
 */
export class Announcer {
  private nameVoice: SpeechSynthesisVoice | null = null;
  private introToken = 0;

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
    this.audio.stopActiveVoice();
    if (typeof speechSynthesis !== 'undefined') {
      try {
        speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    this.audio.setSpeechDucking(false);
  }

  /** Plays recorded flyover race intro commentary. */
  introFlyover(_eventLabel: string): void {
    const clip = Math.random() < 0.5
      ? '/audio/commentary/male/race_open_01.mp3'
      : '/audio/commentary/male/race_open_02.mp3';
    void this.audio.playVoiceClip(clip, true, 0.96);
  }

  /** Plays real studio female PA event call over the stadium loudspeaker bus. */
  eventCall(eventId: string): void {
    const valid = ['100m', '800m', '1500m', '5000m'];
    if (!valid.includes(eventId)) return;
    void this.audio.playVoiceClip(`/audio/pa/female/event_${eventId}_01.mp3`, false, 0.88, true);
  }

  /** Plays real studio PA announcement over the stadium loudspeaker bus when official results post. */
  officialResults(): void {
    window.setTimeout(() => {
      void this.audio.playVoiceClip('/audio/pa/female/Official%20results%20have%20been%20posted.mp3', false, 0.9, true);
    }, 2400);
  }

  /**
   * Speaks custom lane/school/athlete name using realistic Neural TTS (/api/tts) cached on disk,
   * falling back to browser SpeechSynthesis only if /api/tts is unavailable.
   * Resolves only after speech completes (+ 250ms pause, 1550ms minimum card time).
   */
  async introAthlete(lane: number, rawName: string, schoolName: string): Promise<void> {
    if (this.audio.isMuted) {
      return new Promise((r) => window.setTimeout(r, 1550));
    }
    const myToken = ++this.introToken;
    const text = `In lane ${lane}, from ${schoolName}, ${toTitleCase(rawName)}!`;
    const startedAt = performance.now();
    const minCardMs = 1550;

    const waitRemainder = (pauseAfterSpeech = 250) =>
      new Promise<void>((resolve) => {
        if (myToken !== this.introToken) {
          resolve();
          return;
        }
        const elapsed = performance.now() - startedAt;
        const waitMs = Math.max(pauseAfterSpeech, minCardMs - elapsed);
        window.setTimeout(resolve, waitMs);
      });

    // 1. Try realistic neural human TTS endpoint (cached on disk as MP3)
    try {
      const ttsUrl = `/api/tts?text=${encodeURIComponent(text)}`;
      const res = await fetch(ttsUrl);
      if (res.ok) {
        if (myToken !== this.introToken) return;
        const blob = await res.blob();
        if (blob.size > 256) {
          const objUrl = URL.createObjectURL(blob);
          try {
            await this.audio.playVoiceClip(objUrl, true, 1.0);
          } finally {
            URL.revokeObjectURL(objUrl);
          }
          await waitRemainder(250);
          return;
        }
      }
    } catch {
      // Graceful fallback below
    }

    // 2. Fallback to browser SpeechSynthesis only if neural endpoint unavailable
    if (typeof speechSynthesis === 'undefined' || myToken !== this.introToken) {
      await waitRemainder(250);
      return;
    }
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
      window.setTimeout(finish, 4200);
    });
    await waitRemainder(250);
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
