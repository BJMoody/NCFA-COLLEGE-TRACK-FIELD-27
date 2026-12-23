import { SPIKE_MODELS, SpikeModelId } from '../athlete/SpikeTextures';
import {
  AthleteBuild,
  DIFFICULTY_TABLE,
  Difficulty,
  EVENT_IDS,
  EventId,
  EVENTS,
  FalseStartRules,
  formatRaceTime,
  GameSettings,
  LightingPreset,
  SCHOOLS,
  VenueId,
  VENUES,
} from '../game/data';
import { RaceResultRow } from '../sim/Race';

export interface PhotoFinishLabel {
  screenX: number;
  screenY: number;
  text: string;
  color: string;
}

const SPIKE_SWATCHES: Record<SpikeModelId, string> = {
  maxfly2: 'linear-gradient(90deg, #f5f6f8 0%, #18d4e8 50%, #ff4d6d 100%)',
  victory2: 'linear-gradient(90deg, #10b981 0%, #0ea5e9 55%, #ffffff 100%)',
  dragonfly2: 'linear-gradient(90deg, #ff542e 0%, #ffd23f 55%, #111827 100%)',
  sp3: 'linear-gradient(90deg, #1b2029 0%, #ff6b1a 55%, #6ee7ff 100%)',
  sp4: 'linear-gradient(90deg, #111827 0%, #e5e7eb 50%, #d4ff24 100%)',
  ambition: 'linear-gradient(90deg, #e62e2d 0%, #ffffff 55%, #14161a 100%)',
  avanti: 'linear-gradient(90deg, #eef2f6 0%, #d9f99d 55%, #10b981 100%)',
  sdx: 'linear-gradient(90deg, #f8fafc 0%, #dc2626 55%, #111827 100%)',
  mdx: 'linear-gradient(90deg, #f4f6f9 0%, #1850b8 55%, #d92338 100%)',
  ldx: 'linear-gradient(90deg, #f8fafc 0%, #7c3aed 55%, #0f172a 100%)',
  md500: 'linear-gradient(90deg, #f4f6f9 0%, #1850b8 55%, #d92338 100%)',
};

const KIT_LABELS: Record<string, string> = {
  aero: 'AERO',
  tristripe: 'TRI-STRIPE',
  velocity: 'VELOCITY',
  apex: 'APEX',
};

function readSavedPB(eventId: EventId): number | null {
  try {
    const raw = localStorage.getItem(EVENTS[eventId].pbKey);
    const num = raw ? Number(raw) : NaN;
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

export class Screens {
  private readonly titleWrap: HTMLElement;
  private readonly pauseWrap: HTMLElement;
  private readonly resultsWrap: HTMLElement;
  private readonly pfOverlay: HTMLElement;
  private readonly startBtn: HTMLButtonElement;
  private readonly nameInput: HTMLInputElement;
  private readonly controlsCard: HTMLElement;
  private readonly resultsTitle: HTMLElement;
  private readonly resultsBody: HTMLElement;
  private readonly resultsWind: HTMLElement;

  private draft: GameSettings;
  private ready = false;

  constructor(
    container: HTMLElement,
    initialSettings: GameSettings,
    private readonly onStart: (settings: GameSettings) => void,
    private readonly onResume: () => void,
    private readonly onRestart: () => void,
    private readonly onQuitTitle: () => void,
    private readonly onLightingPreview: (preset: LightingPreset) => void,
    private readonly onVenuePreview: (venueId: VenueId) => void
  ) {
    this.draft = { ...initialSettings, venueId: initialSettings.venueId ?? 'hayward' };

    container.innerHTML = `
      <div id="scr-title" class="ea-hub">
        <header class="ea-topbar">
          <div class="ea-brand">
            <div class="ea-crest">NCFA</div>
            <div class="ea-brand-copy">
              <div class="ea-brand-title">COLLEGE TRACK &amp; FIELD 27</div>
              <div class="ea-brand-sub">CHAMPIONSHIP EDITION</div>
            </div>
          </div>

          <div class="ea-venue-pill">
            <span class="ea-live-dot"></span>
            <span id="ea-venue-label">${(VENUES.find((v) => v.id === this.draft.venueId) ?? VENUES[0]).name.toUpperCase()} &bull; ${(VENUES.find((v) => v.id === this.draft.venueId) ?? VENUES[0]).city}</span>
          </div>

          <div class="ea-light-toggle" role="group" aria-label="Lighting preset">
            <button type="button" class="ea-seg-btn" data-light="afternoon">AFTERNOON</button>
            <button type="button" class="ea-seg-btn" data-light="golden">GOLDEN HOUR</button>
            <button type="button" class="ea-seg-btn" data-light="night">NIGHT FINALS</button>
          </div>
        </header>

        <main class="ea-hub-body">
          <section class="ea-events-rail" aria-label="Select Event">
            <div class="ea-section-label">SELECT EVENT</div>
            <div id="ea-events-list" class="ea-events-list">
              ${EVENT_IDS.map((id) => {
                const ev = EVENTS[id];
                const startType =
                  id === '100m'
                    ? 'BLOCK START'
                    : id === '800m'
                      ? '1-TURN STAGGER'
                      : 'WATERFALL START';
                const lapsText =
                  ev.laps < 1 ? 'STRAIGHTAWAY' : ev.laps === 1 ? '1 LAP' : `${ev.laps} LAPS`;
                const distNum = id.replace('m', '');
                const pb = readSavedPB(id);
                return `
                  <button type="button" class="ea-event-card" data-event="${id}">
                    <div class="ea-event-left">
                      <span class="ea-event-num tabular">${distNum}<small>M</small></span>
                      <span class="ea-event-tag">${ev.kind === 'sprint' ? 'SPRINT' : 'DISTANCE'}</span>
                    </div>
                    <div class="ea-event-right">
                      <div class="ea-event-name">${ev.label}</div>
                      <div class="ea-event-meta">${startType} &bull; ${lapsText}</div>
                      <div class="ea-event-pb tabular">PB: <b data-pb="${id}">${pb != null ? formatRaceTime(pb, ev.kind === 'distance') : '--'}</b></div>
                    </div>
                  </button>
                `;
              }).join('')}
            </div>
          </section>

          <section class="ea-deck" aria-label="Athlete & Meet Setup">
            <div class="ea-card ea-identity-row">
              <div class="ea-id-field">
                <label class="ea-section-label" for="opt-name">ATHLETE NAME</label>
                <input id="opt-name" class="ea-name-input" type="text" maxlength="22" placeholder="JORDAN CARTER" />
              </div>
              <div class="ea-id-field ea-id-div">
                <span class="ea-section-label">DIVISION</span>
                <div class="ea-seg-group">
                  <button type="button" class="ea-seg-btn" data-build="male">MEN'S</button>
                  <button type="button" class="ea-seg-btn" data-build="female">WOMEN'S</button>
                </div>
              </div>
            </div>

            <div class="ea-card">
              <div class="ea-section-label">STADIUM VENUE</div>
              <div class="ea-venues-grid">
                ${VENUES.map(
                  (v) => `
                  <button type="button" class="ea-venue-btn" data-venue="${v.id}">
                    <span class="ea-venue-dot" style="background:#${v.trackColor.toString(16).padStart(6, '0')}"></span>
                    <span class="ea-venue-copy">
                      <span class="ea-venue-name">${v.shortName}</span>
                      <span class="ea-venue-city">${v.city}</span>
                    </span>
                  </button>`
                ).join('')}
              </div>
            </div>

            <div class="ea-card">
              <div class="ea-section-label">SCHOOL PROGRAM &amp; KIT</div>
              <div id="opt-schools" class="ea-schools-grid">
                ${SCHOOLS.map(
                  (s) => `
                  <button type="button" class="ea-school-card" data-school="${s.id}">
                    <span class="ea-school-stripe" style="background:linear-gradient(135deg, ${s.primary} 0%, ${s.primary} 62%, ${s.secondary} 62%, ${s.secondary} 100%)"></span>
                    <span class="ea-school-text">
                      <span class="ea-school-abbr">${s.abbr}</span>
                      <span class="ea-school-name">${s.name}</span>
                      <span class="ea-school-kit">${KIT_LABELS[s.kitStyle] ?? s.kitStyle.toUpperCase()}</span>
                    </span>
                  </button>`
                ).join('')}
              </div>
            </div>

            <div class="ea-card">
              <div class="ea-section-label">TRACK SPIKES</div>
              <div id="opt-spikes" class="ea-spikes-grid">
                ${SPIKE_MODELS.map(
                  (m) => `
                  <button type="button" class="ea-spike-card" data-spike="${m.id}">
                    <span class="ea-spike-bar" style="background:${SPIKE_SWATCHES[m.id]}"></span>
                    <span class="ea-spike-name">${m.label.replace(/\s*\(.*?\)/, '')}</span>
                    <span class="ea-spike-kind">${m.kind.toUpperCase()} &bull; ${m.pinCount}P</span>
                  </button>`
                ).join('')}
              </div>
            </div>

            <div class="ea-card ea-options-strip">
              <div class="ea-opt-group">
                <span class="ea-section-label">LANE</span>
                <div class="ea-lane-pills">
                  ${[1, 2, 3, 4, 5, 6, 7, 8]
                    .map((l) => `<button type="button" class="ea-pill tabular" data-lane="${l}">${l}</button>`)
                    .join('')}
                </div>
              </div>

              <div class="ea-opt-group">
                <span class="ea-section-label">DIFFICULTY</span>
                <div class="ea-seg-group">
                  ${(Object.keys(DIFFICULTY_TABLE) as Difficulty[])
                    .map(
                      (k) =>
                        `<button type="button" class="ea-seg-btn" data-diff="${k}">${DIFFICULTY_TABLE[k].label.toUpperCase()}</button>`
                    )
                    .join('')}
                </div>
              </div>

              <div class="ea-opt-group">
                <span class="ea-section-label">FALSE START</span>
                <div class="ea-seg-group">
                  <button type="button" class="ea-seg-btn" data-rules="casual">CASUAL</button>
                  <button type="button" class="ea-seg-btn" data-rules="strict">STRICT DQ</button>
                </div>
              </div>
            </div>
          </section>
        </main>

        <footer class="ea-launch-bar">
          <div id="title-controls" class="ea-controls-strip"></div>
          <button id="btn-start" type="button" class="ea-play-btn" disabled>
            <span>LOADING ATHLETES...</span>
          </button>
        </footer>
      </div>

      <div id="scr-pause" class="screen-backdrop hidden">
        <div class="pause-panel">
          <h2>PAUSED</h2>
          <button id="btn-resume" class="primary-btn">Resume</button>
          <button id="btn-pause-restart" class="secondary-btn">Restart Race</button>
          <button id="btn-pause-quit" class="secondary-btn">Quit to Title</button>
        </div>
      </div>

      <div id="scr-results" class="screen-backdrop hidden">
        <div class="results-panel">
          <div class="results-head">
            <h2 id="res-title">Official Results &bull; 100m</h2>
            <div id="res-wind" class="results-wind tabular">WIND +0.0 m/s</div>
          </div>
          <table class="results-table tabular">
            <thead>
              <tr>
                <th>Pl</th>
                <th>Ln</th>
                <th>Athlete</th>
                <th>School</th>
                <th>RT</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody id="res-body"></tbody>
          </table>
          <div class="results-actions">
            <button id="btn-res-title" class="secondary-btn">Title Screen</button>
            <button id="btn-res-again" class="primary-btn">Race Again</button>
          </div>
        </div>
      </div>

      <div id="pf-overlay" class="pf-overlay hidden"></div>
    `;

    this.titleWrap = container.querySelector('#scr-title')!;
    this.pauseWrap = container.querySelector('#scr-pause')!;
    this.resultsWrap = container.querySelector('#scr-results')!;
    this.pfOverlay = container.querySelector('#pf-overlay')!;
    this.startBtn = container.querySelector('#btn-start')!;
    this.nameInput = container.querySelector('#opt-name')!;
    this.controlsCard = container.querySelector('#title-controls')!;
    this.resultsTitle = container.querySelector('#res-title')!;
    this.resultsBody = container.querySelector('#res-body')!;
    this.resultsWind = container.querySelector('#res-wind')!;

    this.nameInput.value = this.draft.athleteName;

    const refreshSelections = () => {
      container.querySelectorAll<HTMLButtonElement>('[data-event]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.event === this.draft.eventId);
      });
      container.querySelectorAll<HTMLButtonElement>('[data-venue]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.venue === this.draft.venueId);
      });
      const vMeta = VENUES.find((v) => v.id === this.draft.venueId) ?? VENUES[0];
      const vLabel = container.querySelector('#ea-venue-label');
      if (vLabel) vLabel.textContent = `${vMeta.name.toUpperCase()} • ${vMeta.city}`;
      container.querySelectorAll<HTMLButtonElement>('[data-build]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.build === this.draft.athleteBuild);
      });
      container.querySelectorAll<HTMLButtonElement>('[data-school]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.school === this.draft.schoolId);
      });
      container.querySelectorAll<HTMLButtonElement>('[data-spike]').forEach((b) => {
        const cur = this.draft.spikeModel === 'md500' ? 'mdx' : this.draft.spikeModel;
        b.classList.toggle('selected', b.dataset.spike === cur);
      });
      container.querySelectorAll<HTMLButtonElement>('[data-lane]').forEach((b) => {
        b.classList.toggle('selected', Number(b.dataset.lane) === this.draft.lane);
      });
      container.querySelectorAll<HTMLButtonElement>('[data-light]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.light === this.draft.lighting);
      });
      container.querySelectorAll<HTMLButtonElement>('[data-diff]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.diff === this.draft.difficulty);
      });
      container.querySelectorAll<HTMLButtonElement>('[data-rules]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.rules === this.draft.rules);
      });

      const isDist = EVENTS[this.draft.eventId]?.kind === 'distance';
      this.controlsCard.innerHTML = isDist
        ? `<span><b>W / S</b> EFFORT</span>
           <span><b>A / D</b> LANE / RAIL</span>
           <span><b>SPACE</b> KICK / SURGE</span>
           <span><b>T</b> 1X/2X/4X &bull; <b>C</b> CAM &bull; <b>M</b> MUTE</span>`
        : `<span><b>F / J</b> or <b>&larr; / &rarr;</b> STRIDE</span>
           <span><b>LT / RT</b> GAMEPAD</span>
           <span><b>SPACE</b> TAPE LEAN</span>
           <span><b>C</b> CAM &bull; <b>M</b> MUTE</span>`;

      if (this.ready) {
        const label = EVENTS[this.draft.eventId]?.label.toUpperCase() ?? 'RACE';
        this.startBtn.innerHTML = `<span>ENTER STADIUM &bull; ${label}</span>`;
      }
    };

    container.querySelectorAll<HTMLButtonElement>('[data-event]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.eventId = btn.dataset.event as EventId;
        refreshSelections();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-venue]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.venueId = btn.dataset.venue as VenueId;
        this.onVenuePreview(this.draft.venueId);
        refreshSelections();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-build]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.athleteBuild = btn.dataset.build as AthleteBuild;
        refreshSelections();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-school]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.schoolId = btn.dataset.school!;
        refreshSelections();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-spike]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.spikeModel = btn.dataset.spike as SpikeModelId;
        refreshSelections();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-lane]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.lane = Number(btn.dataset.lane) || 4;
        refreshSelections();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-light]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.lighting = btn.dataset.light as LightingPreset;
        this.onLightingPreview(this.draft.lighting);
        refreshSelections();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-diff]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.difficulty = btn.dataset.diff as Difficulty;
        refreshSelections();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-rules]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.rules = btn.dataset.rules as FalseStartRules;
        refreshSelections();
      });
    });

    this.startBtn.addEventListener('click', () => {
      this.draft.athleteName = this.nameInput.value.trim() || 'Jordan Carter';
      this.onStart({ ...this.draft });
    });

    container.querySelector('#btn-resume')!.addEventListener('click', this.onResume);
    container.querySelector('#btn-pause-restart')!.addEventListener('click', this.onRestart);
    container.querySelector('#btn-pause-quit')!.addEventListener('click', this.onQuitTitle);
    container.querySelector('#btn-res-again')!.addEventListener('click', this.onRestart);
    container.querySelector('#btn-res-title')!.addEventListener('click', this.onQuitTitle);

    this.refreshPBs = () => {
      EVENT_IDS.forEach((id) => {
        const el = container.querySelector(`[data-pb="${id}"]`);
        if (!el) return;
        const pb = readSavedPB(id);
        el.textContent = pb != null ? formatRaceTime(pb, EVENTS[id].kind === 'distance') : '--';
      });
    };

    refreshSelections();
  }

  private readonly refreshPBs: () => void;

  setReady(): void {
    this.ready = true;
    this.startBtn.disabled = false;
    const label = EVENTS[this.draft.eventId]?.label.toUpperCase() ?? 'RACE';
    this.startBtn.innerHTML = `<span>ENTER STADIUM &bull; ${label}</span>`;
  }

  showTitle(): void {
    this.refreshPBs();
    this.titleWrap.classList.remove('hidden');
    this.pauseWrap.classList.add('hidden');
    this.resultsWrap.classList.add('hidden');
    this.pfOverlay.classList.add('hidden');
  }

  hideAll(): void {
    this.titleWrap.classList.add('hidden');
    this.pauseWrap.classList.add('hidden');
    this.resultsWrap.classList.add('hidden');
    this.pfOverlay.classList.add('hidden');
  }

  setPaused(paused: boolean): void {
    this.pauseWrap.classList.toggle('hidden', !paused);
  }

  showResults(rows: RaceResultRow[], wind: number, eventLabel = '100m', isDistance = false): void {
    this.titleWrap.classList.add('hidden');
    this.pauseWrap.classList.add('hidden');
    this.pfOverlay.classList.add('hidden');
    this.resultsWrap.classList.remove('hidden');

    this.resultsTitle.textContent = `Official Results • ${eventLabel}`;
    const sign = wind > 0 ? '+' : '';
    const legal = isDistance || wind <= 2.0;
    this.resultsWind.textContent = isDistance
      ? 'OVAL DISTANCE FINAL'
      : `WIND ${sign}${wind.toFixed(1)} m/s${legal ? '' : ' (WIND-AIDED)'}`;

    this.resultsBody.innerHTML = rows
      .map((r) => {
        const timeStr = r.dq
          ? 'DQ'
          : r.officialTime != null
            ? `${formatRaceTime(r.officialTime, isDistance)}${r.windLegal ? '' : 'w'}`
            : '--';
        const rtStr = r.reaction != null ? r.reaction.toFixed(3) : '--';
        const tag = r.pbTag ? `<span class="pb-tag">${r.pbTag}</span>` : '';
        return `<tr class="${r.isPlayer ? 'is-player' : ''}">
          <td>${r.dq ? '—' : r.place}</td>
          <td>${r.lane}</td>
          <td>${r.name}${tag}</td>
          <td><span style="display:inline-block;width:4px;height:12px;background:${r.school.primary};margin-right:8px;vertical-align:middle;"></span>${r.school.name}</td>
          <td>${rtStr}</td>
          <td>${timeStr}</td>
        </tr>`;
      })
      .join('');
  }

  showPhotoFinish(lineX: number | null, labels: PhotoFinishLabel[]): void {
    if (lineX === null) {
      this.pfOverlay.classList.add('hidden');
      this.pfOverlay.innerHTML = '';
      return;
    }
    this.pfOverlay.classList.remove('hidden');
    const tagsHtml = labels
      .map(
        (l) =>
          `<div class="pf-tag tabular" style="left:${l.screenX}px;top:${l.screenY}px;border-left-color:${l.color}">${l.text}</div>`
      )
      .join('');
    this.pfOverlay.innerHTML = `<div class="pf-line" style="left:${lineX}px"></div>${tagsHtml}`;
  }
}
