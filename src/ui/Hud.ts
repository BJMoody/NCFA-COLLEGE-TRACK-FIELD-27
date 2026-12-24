import { formatRaceTime, School } from '../game/data';
import { Foot, StepGrade } from '../sim/SprintPhysics';

export interface DistanceHudState {
  lapText: string;
  distLeft: number;
  effort: number;
  stamina: number;
  kickReserve: number;
  speedMs: number;
  drafting: boolean;
  simSpeed: number;
  laneStatus?: string;
}

export interface LadderItem {
  place: number;
  name: string;
  schoolColor: string;
  gapText: string;
  isPlayer: boolean;
}

export interface LowerThirdData {
  name: string;
  school: School;
  classYear: string;
  pb: number;
  sb: number;
  lane: number;
}

export class Hud {
  private readonly root: HTMLElement;
  private readonly scoreBug: HTMLElement;
  private readonly bugEventEl: HTMLElement;
  private readonly clockEl: HTMLElement;
  private readonly windEl: HTMLElement;
  private readonly ladderEl: HTMLElement;
  private readonly lowerThird: HTMLElement;
  private readonly ltBlock: HTMLElement;
  private readonly ltName: HTMLElement;
  private readonly ltStats: HTMLElement;
  private readonly bigCall: HTMLElement;
  private readonly bigCallCard: HTMLElement;
  private readonly bigCallText: HTMLElement;
  private readonly bigCallSub: HTMLElement;
  private readonly rhythmHud: HTMLElement;
  private readonly distHud: HTMLElement;
  private readonly distLapEl: HTMLElement;
  private readonly distEffortVal: HTMLElement;
  private readonly distEffortBar: HTMLElement;
  private readonly distStamVal: HTMLElement;
  private readonly distStamBar: HTMLElement;
  private readonly distKickVal: HTMLElement;
  private readonly distKickBar: HTMLElement;
  private readonly distSpeedEl: HTMLElement;
  private readonly distDraftBadge: HTMLElement;
  private readonly distLaneBadge: HTMLElement;
  private readonly distSimBadge: HTMLElement;
  private readonly gradePopup: HTMLElement;
  private readonly footL: HTMLElement;
  private readonly footR: HTMLElement;
  private readonly cursorEl: HTMLElement;
  private readonly speedEl: HTMLElement;
  private readonly rhythmPctEl: HTMLElement;
  private readonly lactateFill: HTMLElement;
  private readonly reactionChip: HTMLElement;
  private readonly tickerEl: HTMLElement;
  private readonly replayBug: HTMLElement;
  private readonly skipIntroChip: HTMLElement;
  private readonly touchWrap: HTMLElement;

  // Dirty-check caches to minimize DOM thrashing
  private lastClock = '';
  private lastWind = '';
  private lastSpeed = '';
  private lastRhythmPct = '';
  private lastLadderHtml = '';
  private tickerTimer: number | null = null;
  private gradeTimer: number | null = null;

  constructor(
    container: HTMLElement,
    isTouch: boolean,
    onTouchAction: (action: 'stepL' | 'stepR' | 'lean') => void
  ) {
    this.root = container;
    this.root.innerHTML = `
      <div class="letterbox-bar top"></div>
      <div class="letterbox-bar bottom"></div>
      <div id="hud-replay-bug" class="replay-bug hidden">INSTANT REPLAY</div>
      <div id="hud-skip-intro" class="skip-intro-chip hidden">SKIP INTROS (SPACE / ENTER)</div>

      <div id="hud-score-bug" class="score-bug hidden">
        <div class="bug-meta">
          <div class="bug-eyebrow">NCFA OUTDOOR CHAMPIONSHIPS</div>
          <div id="hud-event" class="bug-event">MEN'S 100M &bull; FINAL</div>
          <div id="hud-wind" class="bug-wind tabular">WIND +0.0 m/s</div>
        </div>
        <div id="hud-clock" class="bug-clock tabular">0.00</div>
      </div>

      <div id="hud-ladder" class="live-ladder hidden"></div>

      <div id="hud-lower-third" class="lower-third">
        <div id="hud-lt-block" class="lt-school-block">HAW</div>
        <div class="lt-body">
          <div id="hud-lt-name" class="lt-name">ATHLETE</div>
          <div id="hud-lt-stats" class="lt-stats tabular"></div>
        </div>
      </div>

      <div id="hud-big-call" class="big-call">
        <div id="hud-big-card" class="penalty-card hidden"></div>
        <div id="hud-big-text" class="big-call-text"></div>
        <div id="hud-big-sub" class="big-call-sub"></div>
      </div>

      <div id="hud-rhythm" class="rhythm-hud hidden">
        <div id="hud-grade" class="grade-popup"></div>
        <div class="rhythm-panel">
          <div id="hud-foot-l" class="foot-chip">L</div>
          <div class="rhythm-track">
            <div class="win-good"></div>
            <div class="win-perfect"></div>
            <div class="win-center"></div>
            <div id="hud-cursor" class="rhythm-cursor"></div>
          </div>
          <div id="hud-foot-r" class="foot-chip">R</div>
        </div>
        <div class="rhythm-telemetry tabular">
          <span>SPD <b id="hud-speed">0.0</b> KM/H</span>
          <span>RHYTHM <b id="hud-rhythm-pct">60</b>%</span>
          <span>LACTATE<span class="lactate-bar"><span id="hud-lactate" class="lactate-fill"></span></span></span>
          <span id="hud-reaction" class="reaction-chip hidden">RT 0.000s</span>
        </div>
      </div>

      <div id="hud-dist" class="dist-hud hidden">
        <div class="dist-badges tabular">
          <span id="dist-lap" class="dist-badge">LAP 1 / 2</span>
          <span id="dist-spd" class="dist-badge">0.0 KM/H</span>
          <span id="dist-draft" class="dist-badge draft hidden">DRAFTING</span>
          <span id="dist-lane" class="dist-badge hidden">IN LANE</span>
          <span id="dist-sim" class="dist-badge speed">SIM 1X (T)</span>
        </div>
        <div class="dist-panel tabular">
          <div class="dist-meter">
            <div class="dist-meter-head"><span>EFFORT (W/S)</span><b id="dist-eff-v">72%</b></div>
            <div class="dist-bar effort"><i id="dist-eff-b"></i></div>
          </div>
          <div class="dist-meter">
            <div class="dist-meter-head"><span>STAMINA</span><b id="dist-stam-v">100%</b></div>
            <div class="dist-bar stamina"><i id="dist-stam-b"></i></div>
          </div>
          <div class="dist-meter">
            <div class="dist-meter-head"><span>KICK (SPACE)</span><b id="dist-kick-v">100%</b></div>
            <div class="dist-bar kick"><i id="dist-kick-b"></i></div>
          </div>
        </div>
        <div class="dist-badges" style="opacity:0.86;">
          <span class="dist-badge">A / D: MOVE OUT / RAIL</span>
          <span class="dist-badge">C: CAMERA</span>
        </div>
      </div>

      <div id="hud-ticker" class="ticker"></div>

      <div id="hud-touch" class="touch-controls ${isTouch ? '' : 'hidden'}">
        <button class="touch-btn" id="touch-l">L</button>
        <div style="display:flex;gap:12px;">
          <button class="touch-btn" id="touch-lean">LEAN</button>
          <button class="touch-btn" id="touch-r">R</button>
        </div>
      </div>
    `;

    this.scoreBug = this.root.querySelector('#hud-score-bug')!;
    this.bugEventEl = this.root.querySelector('#hud-event')!;
    this.clockEl = this.root.querySelector('#hud-clock')!;
    this.windEl = this.root.querySelector('#hud-wind')!;
    this.ladderEl = this.root.querySelector('#hud-ladder')!;
    this.lowerThird = this.root.querySelector('#hud-lower-third')!;
    this.ltBlock = this.root.querySelector('#hud-lt-block')!;
    this.ltName = this.root.querySelector('#hud-lt-name')!;
    this.ltStats = this.root.querySelector('#hud-lt-stats')!;
    this.bigCall = this.root.querySelector('#hud-big-call')!;
    this.bigCallCard = this.root.querySelector('#hud-big-card')!;
    this.bigCallText = this.root.querySelector('#hud-big-text')!;
    this.bigCallSub = this.root.querySelector('#hud-big-sub')!;
    this.rhythmHud = this.root.querySelector('#hud-rhythm')!;
    this.distHud = this.root.querySelector('#hud-dist')!;
    this.distLapEl = this.root.querySelector('#dist-lap')!;
    this.distEffortVal = this.root.querySelector('#dist-eff-v')!;
    this.distEffortBar = this.root.querySelector('#dist-eff-b')!;
    this.distStamVal = this.root.querySelector('#dist-stam-v')!;
    this.distStamBar = this.root.querySelector('#dist-stam-b')!;
    this.distKickVal = this.root.querySelector('#dist-kick-v')!;
    this.distKickBar = this.root.querySelector('#dist-kick-b')!;
    this.distSpeedEl = this.root.querySelector('#dist-spd')!;
    this.distDraftBadge = this.root.querySelector('#dist-draft')!;
    this.distLaneBadge = this.root.querySelector('#dist-lane')!;
    this.distSimBadge = this.root.querySelector('#dist-sim')!;
    this.gradePopup = this.root.querySelector('#hud-grade')!;
    this.footL = this.root.querySelector('#hud-foot-l')!;
    this.footR = this.root.querySelector('#hud-foot-r')!;
    this.cursorEl = this.root.querySelector('#hud-cursor')!;
    this.speedEl = this.root.querySelector('#hud-speed')!;
    this.rhythmPctEl = this.root.querySelector('#hud-rhythm-pct')!;
    this.lactateFill = this.root.querySelector('#hud-lactate')!;
    this.reactionChip = this.root.querySelector('#hud-reaction')!;
    this.tickerEl = this.root.querySelector('#hud-ticker')!;
    this.replayBug = this.root.querySelector('#hud-replay-bug')!;
    this.skipIntroChip = this.root.querySelector('#hud-skip-intro')!;
    this.touchWrap = this.root.querySelector('#hud-touch')!;

    this.root.querySelector('#touch-l')?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      onTouchAction('stepL');
    });
    this.root.querySelector('#touch-r')?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      onTouchAction('stepR');
    });
    this.root.querySelector('#touch-lean')?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      onTouchAction('lean');
    });
  }

  setLetterbox(on: boolean, replay = false): void {
    document.body.classList.toggle('letterbox-active', on);
    this.replayBug.classList.toggle('hidden', !replay);
  }

  setIntroSkipVisible(visible: boolean): void {
    this.skipIntroChip.classList.toggle('hidden', !visible);
  }

  setRaceChromeVisible(visible: boolean): void {
    this.scoreBug.classList.toggle('hidden', !visible);
    this.ladderEl.classList.toggle('hidden', !visible);
  }

  setEventLabel(label: string): void {
    this.bugEventEl.textContent = label;
  }

  setRhythmVisible(visible: boolean): void {
    this.rhythmHud.classList.toggle('hidden', !visible);
    if (visible) this.distHud.classList.add('hidden');
    if (this.touchWrap && !this.touchWrap.classList.contains('hidden')) {
      this.touchWrap.style.opacity = visible ? '1' : '0.45';
    }
  }

  setDistanceHudVisible(visible: boolean): void {
    this.distHud.classList.toggle('hidden', !visible);
    if (visible) this.rhythmHud.classList.add('hidden');
  }

  updateDistanceHud(d: DistanceHudState): void {
    this.distLapEl.textContent = d.lapText;
    this.distSpeedEl.textContent = `${(d.speedMs * 3.6).toFixed(1)} KM/H`;
    const ePct = Math.round(d.effort * 100);
    const sPct = Math.round(d.stamina * 100);
    const kPct = Math.round(d.kickReserve * 100);
    this.distEffortVal.textContent = `${ePct}%`;
    this.distEffortBar.style.width = `${ePct}%`;
    this.distStamVal.textContent = `${sPct}%`;
    this.distStamBar.style.width = `${sPct}%`;
    this.distKickVal.textContent = `${kPct}%`;
    this.distKickBar.style.width = `${kPct}%`;
    this.distDraftBadge.classList.toggle('hidden', !d.drafting);
    if (d.laneStatus) {
      this.distLaneBadge.textContent = d.laneStatus;
      this.distLaneBadge.classList.remove('hidden');
    } else {
      this.distLaneBadge.classList.add('hidden');
    }
    this.distSimBadge.textContent = `SIM ${d.simSpeed}X (T)`;
  }

  updateClock(sec: number): void {
    const str = formatRaceTime(sec);
    if (str !== this.lastClock) {
      this.lastClock = str;
      this.clockEl.textContent = str;
    }
  }

  updateWind(wind: number, isDistance = false): void {
    const str = isDistance
      ? 'PACED OVAL RACE'
      : `WIND ${wind > 0 ? '+' : ''}${wind.toFixed(1)} m/s${wind > 2.0 ? ' w' : ''}`;
    if (str !== this.lastWind) {
      this.lastWind = str;
      this.windEl.textContent = str;
    }
  }

  updateLadder(items: LadderItem[]): void {
    const html = items
      .slice(0, 3)
      .map(
        (it) =>
          `<div class="ladder-row ${it.isPlayer ? 'is-player' : ''}">
            <span class="ladder-pos tabular">${it.place}</span>
            <span class="ladder-swatch" style="background:${it.schoolColor}"></span>
            <span class="ladder-name">${it.name}</span>
            <span class="ladder-gap tabular">${it.gapText}</span>
          </div>`
      )
      .join('');
    if (html !== this.lastLadderHtml) {
      this.lastLadderHtml = html;
      this.ladderEl.innerHTML = html;
    }
  }

  showLowerThird(data: LowerThirdData | null): void {
    if (!data) {
      this.lowerThird.classList.remove('show');
      return;
    }
    this.ltBlock.style.background = data.school.primary;
    this.ltBlock.style.borderRightColor = data.school.secondary;
    this.ltBlock.textContent = data.school.abbr;
    this.ltName.textContent = data.name;
    this.ltStats.innerHTML = `
      <span><b>${data.school.name.toUpperCase()}</b></span>
      <span>${data.classYear}</span>
      <span>LANE <b>${data.lane}</b></span>
      <span>PB <b>${formatRaceTime(data.pb)}</b></span>
      <span>SB <b>${formatRaceTime(data.sb)}</b></span>
    `;
    this.lowerThird.classList.add('show');
  }

  showBigCall(text: string, sub = '', card: 'none' | 'yellow' | 'red' = 'none'): void {
    if (!text) {
      this.bigCall.classList.remove('show');
      return;
    }
    this.bigCallText.textContent = text;
    this.bigCallSub.textContent = sub;
    this.bigCallCard.className = card === 'none' ? 'penalty-card hidden' : `penalty-card ${card}`;
    this.bigCall.classList.add('show');
  }

  updateRhythm(
    cursorRatio: number,
    nextFoot: Foot | null,
    speedMs: number,
    rhythm: number,
    fatigue: number
  ): void {
    const clamped = Math.max(0, Math.min(1.6, cursorRatio));
    this.cursorEl.style.left = `${(clamped / 1.6) * 100}%`;

    this.footL.classList.toggle('next', nextFoot === 'L');
    this.footR.classList.toggle('next', nextFoot === 'R');

    const kmh = (speedMs * 3.6).toFixed(1);
    if (kmh !== this.lastSpeed) {
      this.lastSpeed = kmh;
      this.speedEl.textContent = kmh;
    }
    const rPct = String(Math.round(rhythm * 100));
    if (rPct !== this.lastRhythmPct) {
      this.lastRhythmPct = rPct;
      this.rhythmPctEl.textContent = rPct;
    }
    this.lactateFill.style.width = `${Math.round(fatigue * 100)}%`;
  }

  showGrade(grade: StepGrade): void {
    this.gradePopup.textContent = grade;
    this.gradePopup.className = `grade-popup grade-${grade}`;
    void this.gradePopup.offsetWidth; // restart keyframe
    this.gradePopup.classList.add('pop');
    if (this.gradeTimer !== null) window.clearTimeout(this.gradeTimer);
    this.gradeTimer = window.setTimeout(() => {
      this.gradePopup.textContent = '';
    }, 520);
  }

  setReaction(reaction: number | null): void {
    if (reaction == null) {
      this.reactionChip.classList.add('hidden');
      return;
    }
    this.reactionChip.textContent = `RT ${reaction.toFixed(3)}s`;
    this.reactionChip.classList.remove('hidden');
  }

  showCommentary(msg: string): void {
    this.tickerEl.textContent = msg;
    this.tickerEl.classList.add('show');
    if (this.tickerTimer !== null) window.clearTimeout(this.tickerTimer);
    this.tickerTimer = window.setTimeout(() => {
      this.tickerEl.classList.remove('show');
    }, 3000);
  }

  hideCommentary(): void {
    if (this.tickerTimer !== null) window.clearTimeout(this.tickerTimer);
    this.tickerEl.classList.remove('show');
  }

  resetForRace(): void {
    this.lastClock = '';
    this.lastLadderHtml = '';
    this.setReaction(null);
    this.setIntroSkipVisible(false);
    this.showBigCall('');
    this.showLowerThird(null);
    this.gradePopup.textContent = '';
  }
}
