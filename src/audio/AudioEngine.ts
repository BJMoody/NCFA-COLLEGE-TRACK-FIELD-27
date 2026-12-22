/**
 * Real Recorded Stadium Audio Engine:
 * - Zero AI sawtooth synth music! Uses real recorded stadium crowd atmosphere on Title/Results.
 * - Real looping crowd bed (/audio/sfx/crowd_stadium_loop_01.mp3) with dynamic excitement & speech ducking.
 * - Real crowd reactions (win roar, mid reaction, loss reaction).
 * - Real starter pistol, recall double-shot, final-lap bell, and spikes track loop.
 * - Clean HTMLAudioElement playback queue for officials & commentary MP3s.
 */
export class AudioEngine {
  private readonly cache = new Map<string, HTMLAudioElement>();
  private crowdLoop: HTMLAudioElement | null = null;
  private spikesLoop: HTMLAudioElement | null = null;
  private activeVoice: HTMLAudioElement | null = null;
  private muted = false;
  private excitement = 0.25;
  private targetExcitement = 0.25;
  private speechDuck = 1.0;
  private targetDuck = 1.0;
  private unlocked = false;
  private paCtx: AudioContext | null = null;
  private paInput: GainNode | null = null;

  get isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    this.ensurePaBus();
    if (this.paCtx && this.paCtx.state === 'suspended') {
      void this.paCtx.resume().catch(() => {});
    }
    if (!this.unlocked) {
      this.unlocked = true;
      this.ensureCrowdLoop();
      this.preload([
        '/audio/sfx/starter_gun_01.mp3',
        '/audio/sfx/recall_gun_01.mp3',
        '/audio/sfx/crowd_win_roar_01.mp3',
        '/audio/sfx/crowd_mid_reaction_01.mp3',
        '/audio/sfx/crowd_loss_reaction_01.mp3',
        '/audio/sfx/final_lap_bell_01.mp3',
        '/audio/officials/on_your_marks_blocks_01.mp3',
        '/audio/officials/on_your_marks_standing_01.mp3',
        '/audio/officials/set_01.mp3',
        '/audio/officials/false_start_01.mp3',
        '/audio/officials/recall_01.mp3',
        '/audio/commentary/male/race_open_01.mp3',
        '/audio/commentary/male/race_open_02.mp3',
        '/audio/commentary/male/leader_pressing_01.mp3',
        '/audio/commentary/male/final_stretch_01.mp3',
        '/audio/commentary/male/player_win_01.mp3',
        '/audio/commentary/male/player_mid_01.mp3',
        '/audio/commentary/male/player_loss_01.mp3',
        '/audio/commentary/male/player_pr_01.mp3',
      ]);
    }
    this.ensureCrowdLoop();
  }

  private resolveAudioPath(path: string): string {
    return path.startsWith('/audio/') ? `.${path}` : path;
  }

  private preload(paths: readonly string[]): void {
    for (const p of paths) {
      const rp = this.resolveAudioPath(p);
      if (this.cache.has(rp)) continue;
      const a = new Audio(rp);
      a.preload = 'auto';
      this.cache.set(rp, a);
    }
  }

  private getAudio(path: string): HTMLAudioElement {
    const rp = this.resolveAudioPath(path);
    let base = this.cache.get(rp);
    if (!base) {
      base = new Audio(rp);
      base.preload = 'auto';
      this.cache.set(rp, base);
    }
    return base;
  }

  private ensureCrowdLoop(): void {
    if (!this.crowdLoop) {
      const a = new Audio(this.resolveAudioPath('/audio/sfx/crowd_stadium_loop_01.mp3'));
      a.loop = true;
      a.volume = this.muted ? 0 : 0.24;
      this.crowdLoop = a;
    }
    if (this.muted) {
      this.crowdLoop.pause();
    } else if (this.crowdLoop.paused) {
      void this.crowdLoop.play().catch(() => {});
    }
  }

  setSpikesSpeed(speedMs: number, active: boolean): void {
    if (!this.spikesLoop) {
      const a = new Audio(this.resolveAudioPath('/audio/sfx/spikes_track_loop_01.mp3'));
      a.loop = true;
      a.volume = 0;
      this.spikesLoop = a;
    }
    if (!active || this.muted || speedMs < 1.2) {
      if (!this.spikesLoop.paused) this.spikesLoop.pause();
      return;
    }
    this.spikesLoop.playbackRate = Math.max(0.75, Math.min(1.75, speedMs / 8.5));
    this.spikesLoop.volume = Math.max(0.05, Math.min(0.28, (speedMs / 11) * 0.26));
    if (this.spikesLoop.paused) {
      void this.spikesLoop.play().catch(() => {});
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.crowdLoop?.pause();
      this.spikesLoop?.pause();
      if (this.activeVoice) {
        this.activeVoice.pause();
        this.activeVoice = null;
      }
    } else {
      this.ensureCrowdLoop();
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setExcitement(target: number): void {
    this.targetExcitement = Math.max(0, Math.min(1, target));
  }

  setSpeechDucking(active: boolean): void {
    this.targetDuck = active ? 0.32 : 1.0;
  }

  update(dt: number): void {
    this.excitement += (this.targetExcitement - this.excitement) * (1 - Math.exp(-dt * 2.8));
    this.speechDuck += (this.targetDuck - this.speechDuck) * (1 - Math.exp(-dt * 6.5));
    if (this.crowdLoop && !this.muted) {
      const targetVol = (0.14 + 0.38 * this.excitement) * this.speechDuck;
      this.crowdLoop.volume = Math.max(0.02, Math.min(0.65, targetVol));
    }
  }

  /** Play a real recorded SFX clip once (non-blocking). */
  playSfx(path: string, volume = 0.85): void {
    if (this.muted) return;
    const clip = this.getAudio(path).cloneNode(true) as HTMLAudioElement;
    clip.volume = Math.max(0, Math.min(1, volume));
    void clip.play().catch(() => {});
  }

  /**
   * Lazy Web Audio API Small Starting-Block Speaker Box FX bus:
   * - Cranks a compact 4-inch weatherproof box to 10/10 full volume!
   * - Tight boxy bandpass (580Hz HP -> +11dB @ 1650Hz -> +5.5dB @ 2650Hz -> 3200Hz LP)
   * - Hot overdrive cone saturation + slammed limiter compression
   * - Dual outdoor slapback echoes + compact stadium reverb tail
   */
  private ensurePaBus(): { ctx: AudioContext; input: GainNode } | null {
    if (this.paCtx && this.paInput) {
      if (this.paCtx.state === 'suspended') {
        void this.paCtx.resume().catch(() => {});
      }
      return { ctx: this.paCtx, input: this.paInput };
    }
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      const ctx = new AC();

      const input = ctx.createGain();
      input.gain.value = 2.25;

      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 580;
      hp.Q.value = 1.0;

      const mid = ctx.createBiquadFilter();
      mid.type = 'peaking';
      mid.frequency.value = 1650;
      mid.Q.value = 1.85;
      mid.gain.value = 11.0;

      const midHigh = ctx.createBiquadFilter();
      midHigh.type = 'peaking';
      midHigh.frequency.value = 2650;
      midHigh.Q.value = 1.5;
      midHigh.gain.value = 5.5;

      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3200;
      lp.Q.value = 1.1;

      const shaper = ctx.createWaveShaper();
      const samples = 256;
      const curve = new Float32Array(samples);
      for (let i = 0; i < samples; i++) {
        const x = (i * 2) / (samples - 1) - 1;
        curve[i] = Math.tanh(x * 4.4) * 0.92 + (x > 0 ? 0.04 : -0.04) * Math.min(1, Math.abs(x));
      }
      shaper.curve = curve;
      shaper.oversample = '2x';

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -26;
      comp.knee.value = 4;
      comp.ratio.value = 14;
      comp.attack.value = 0.002;
      comp.release.value = 0.11;

      const dryGain = ctx.createGain();
      dryGain.gain.value = 0.92;

      // Dual slapback echoes bouncing off grandstands
      const slap1 = ctx.createDelay(0.5);
      slap1.delayTime.value = 0.078;
      const slap1LP = ctx.createBiquadFilter();
      slap1LP.type = 'lowpass';
      slap1LP.frequency.value = 1950;
      const slap1Gain = ctx.createGain();
      slap1Gain.gain.value = 0.28;

      const slap2 = ctx.createDelay(0.5);
      slap2.delayTime.value = 0.165;
      const slap2LP = ctx.createBiquadFilter();
      slap2LP.type = 'lowpass';
      slap2LP.frequency.value = 1500;
      const slap2Gain = ctx.createGain();
      slap2Gain.gain.value = 0.18;

      // Compact outdoor stadium reverb IR (0.78s)
      const irLen = Math.floor(ctx.sampleRate * 0.78);
      const irBuf = ctx.createBuffer(2, irLen, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const data = irBuf.getChannelData(ch);
        for (let i = 0; i < irLen; i++) {
          const t = i / irLen;
          data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 3.4);
        }
      }
      const reverb = ctx.createConvolver();
      reverb.buffer = irBuf;
      const reverbGain = ctx.createGain();
      reverbGain.gain.value = 0.26;

      const outGain = ctx.createGain();
      outGain.gain.value = 1.38;

      input.connect(hp);
      hp.connect(mid);
      mid.connect(midHigh);
      midHigh.connect(lp);
      lp.connect(shaper);
      shaper.connect(comp);

      comp.connect(dryGain);
      dryGain.connect(outGain);

      comp.connect(slap1);
      slap1.connect(slap1LP);
      slap1LP.connect(slap1Gain);
      slap1Gain.connect(outGain);

      comp.connect(slap2);
      slap2.connect(slap2LP);
      slap2LP.connect(slap2Gain);
      slap2Gain.connect(outGain);

      comp.connect(reverb);
      reverb.connect(reverbGain);
      reverbGain.connect(outGain);

      outGain.connect(ctx.destination);

      this.paCtx = ctx;
      this.paInput = input;
      return { ctx, input };
    } catch {
      return null;
    }
  }

  /** Play a real recorded voice/commentary MP3 and resolve when finished. */
  playVoiceClip(
    path: string,
    interrupt = false,
    volume = 1.0,
    useStadiumPA = false
  ): Promise<void> {
    if (this.muted) return Promise.resolve();
    if (interrupt && this.activeVoice) {
      this.activeVoice.pause();
      this.activeVoice = null;
      this.setSpeechDucking(false);
    }
    return new Promise((resolve) => {
      const clip = useStadiumPA
        ? new Audio(this.resolveAudioPath(path))
        : (this.getAudio(path).cloneNode(true) as HTMLAudioElement);
      clip.volume = Math.max(0, Math.min(1, volume));
      this.activeVoice = clip;
      this.setSpeechDucking(true);

      let paSource: MediaElementAudioSourceNode | null = null;
      if (useStadiumPA) {
        const bus = this.ensurePaBus();
        if (bus) {
          try {
            paSource = bus.ctx.createMediaElementSource(clip);
            paSource.connect(bus.input);
          } catch {
            paSource = null;
          }
        }
      }

      const finish = () => {
        if (paSource) {
          try {
            paSource.disconnect();
          } catch {
            // ignore disconnect error
          }
          paSource = null;
        }
        if (this.activeVoice === clip) {
          this.activeVoice = null;
          this.setSpeechDucking(false);
        }
        resolve();
      };
      clip.addEventListener('ended', finish, { once: true });
      clip.addEventListener('error', finish, { once: true });
      clip.play().catch(finish);
      // Safety cap so a missing audio codec never hangs a race state
      window.setTimeout(finish, 9000);
    });
  }

  stopActiveVoice(): void {
    if (this.activeVoice) {
      this.activeVoice.pause();
      this.activeVoice = null;
      this.setSpeechDucking(false);
    }
  }

  playGun(recall = false): void {
    this.playSfx(recall ? '/audio/sfx/recall_gun_01.mp3' : '/audio/sfx/starter_gun_01.mp3', 0.92);
  }

  playBell(): void {
    this.playSfx('/audio/sfx/final_lap_bell_01.mp3', 0.78);
  }

  crowdReaction(place: number): void {
    if (place === 1) {
      this.playSfx('/audio/sfx/crowd_win_roar_01.mp3', 0.72);
    } else if (place <= 4) {
      this.playSfx('/audio/sfx/crowd_mid_reaction_01.mp3', 0.58);
    } else {
      this.playSfx('/audio/sfx/crowd_loss_reaction_01.mp3', 0.5);
    }
  }

  triggerApplause(_durationSec = 2.0): void {
    // Use real recorded crowd swell instead of synthetic claps
    this.playSfx('/audio/sfx/crowd_mid_reaction_01.mp3', 0.34);
  }

  playFootstep(_isPlayer: boolean, _laneIndex: number): void {
    // Real recorded spikes_track_loop_01.mp3 handles running audio cleanly
  }

  /** Ambient pre-meet stadium crowd replaces old synthetic brass loop. */
  startBrassLoop(): void {
    this.setExcitement(0.24);
    this.ensureCrowdLoop();
  }

  stopBrassLoop(): void {
    // Keep real ambient crowd bed smoothly running into the meet
  }
}
