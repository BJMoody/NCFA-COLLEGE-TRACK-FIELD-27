import { ApparelBottom, ApparelTop, BibMode, HAIR_STYLES } from '../athlete/AthleteModel';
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
  QualityTier,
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

export interface PhotoFinishMeta {
  playing: boolean;
  speed: number;
  progress: number;
  timeSec: number;
  slitCanvas: HTMLCanvasElement | null;
}

export interface PhotoFinishCallbacks {
  onTogglePlay: () => void;
  onSetSpeed: (speed: number) => void;
  onScrub: (norm: number) => void;
  onContinueResults: () => void;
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

const HAIR_LABELS: Record<string, string> = {
  Hair_Buzz: 'Buzz',
  Hair_Fade: 'Fade',
  Hair_ShortCrop: 'Short Crop',
  Hair_Curly: 'Curly',
  Hair_Afro: 'Afro',
  Hair_Braids: 'Braids',
  Hair_Locs: 'Locs',
  Hair_Ponytail: 'Ponytail',
  Hair_Bun: 'Bun',
  Hair_HeadbandCrop: 'Headband Crop',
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

type HomePanel = 'none' | 'play' | 'gear' | 'settings';

export class Screens {
  private readonly titleWrap: HTMLElement;
  private readonly pauseWrap: HTMLElement;
  private readonly resultsWrap: HTMLElement;
  private readonly pfOverlay: HTMLElement;
  private readonly pfLineLayer: HTMLElement;
  private readonly pfToolbar: HTMLElement;
  private readonly pfPlayBtn: HTMLButtonElement;
  private readonly pfTimeEl: HTMLElement;
  private readonly pfScrub: HTMLInputElement;
  private readonly pfSlitMount: HTMLElement;
  private readonly homeNavWrap: HTMLElement;
  private readonly playModal: HTMLElement;
  private readonly gearDrawer: HTMLElement;
  private readonly settingsModal: HTMLElement;
  private readonly quickBtn: HTMLButtonElement;
  private readonly enterBtn: HTMLButtonElement;
  private readonly nameInput: HTMLInputElement;
  private readonly activeSummaryEl: HTMLElement;
  private readonly resultsTitle: HTMLElement;
  private readonly resultsBody: HTMLElement;
  private readonly resultsWind: HTMLElement;

  private draft: GameSettings;
  private ready = false;
  private panel: HomePanel = 'none';
  private mountedSlitCanvas: HTMLCanvasElement | null = null;
  private scrubbing = false;
  private readonly refreshPBs: () => void;

  constructor(
    container: HTMLElement,
    initialSettings: GameSettings,
    private readonly onStart: (settings: GameSettings) => void,
    private readonly onResume: () => void,
    private readonly onRestart: () => void,
    private readonly onQuitTitle: () => void,
    private readonly onLightingPreview: (preset: LightingPreset) => void,
    private readonly onVenuePreview: (venueId: VenueId) => void,
    private readonly onGearPreview: (open: boolean, previewDraft?: GameSettings) => void,
    private readonly onQualityChange: (tier: QualityTier) => void,
    private readonly pfCallbacks: PhotoFinishCallbacks
  ) {
    this.draft = {
      ...initialSettings,
      venueId: initialSettings.venueId ?? 'hayward',
      hairStyle: initialSettings.hairStyle ?? 'Hair_Fade',
      apparelTop: initialSettings.apparelTop ?? 'singlet',
      apparelBottom: initialSettings.apparelBottom ?? 'shorts',
      bibMode: initialSettings.bibMode ?? 'front_rear',
      allowRareDistress: initialSettings.allowRareDistress ?? true,
      qualityTier: initialSettings.qualityTier ?? 'high',
    };

    const venueMeta = VENUES.find((v) => v.id === this.draft.venueId) ?? VENUES[0];

    container.innerHTML = `
      <div id="scr-title" class="v2-home">
        <header class="v2-topbar">
          <div class="ea-brand">
            <div class="ea-crest">NCFA</div>
            <div class="ea-brand-copy">
              <div class="ea-brand-title">COLLEGE TRACK &amp; FIELD 27</div>
              <div class="ea-brand-sub">CHAMPIONSHIP EDITION</div>
            </div>
          </div>

          <div class="v2-top-right">
            <div class="ea-venue-pill">
              <span class="ea-live-dot"></span>
              <span id="ea-venue-label">${venueMeta.name.toUpperCase()} &bull; ${venueMeta.city}</span>
            </div>
            <div id="v2-active-badge" class="v2-active-badge tabular"></div>
          </div>
        </header>

        <nav id="v2-home-nav" class="v2-nav" aria-label="Main Menu">
          <button id="btn-nav-play" type="button" class="v2-menu-btn primary">
            <span class="v2-menu-kicker">EXHIBITION MEET</span>
            <span class="v2-menu-label">PLAY NOW</span>
          </button>
          <button id="btn-quick-race" type="button" class="v2-menu-btn" disabled>
            <span class="v2-menu-kicker">LAST SELECTION</span>
            <span class="v2-menu-label">LOADING ATHLETES...</span>
          </button>
          <button id="btn-nav-gear" type="button" class="v2-menu-btn">
            <span class="v2-menu-kicker">3D STUDIO PREVIEW</span>
            <span class="v2-menu-label">ATHLETE &amp; GEAR</span>
          </button>
          <button id="btn-nav-settings" type="button" class="v2-menu-btn">
            <span class="v2-menu-kicker">GRAPHICS &amp; RULES</span>
            <span class="v2-menu-label">SETTINGS</span>
          </button>
        </nav>

        <div id="v2-home-hint" class="v2-home-hint">
          <span><b>F / J</b> SPRINT STRIDE</span>
          <span><b>W / S</b> DISTANCE EFFORT</span>
          <span><b>A / D</b> RAIL</span>
          <span><b>SPACE</b> LEAN / KICK</span>
        </div>

        <!-- PLAY NOW MODAL -->
        <section id="v2-play-modal" class="v2-modal hidden" aria-label="Play Now Setup">
          <div class="v2-modal-head">
            <div>
              <div class="ea-section-label">RACE SETUP</div>
              <h2>PLAY NOW</h2>
            </div>
            <button id="btn-play-close" type="button" class="ea-seg-btn">BACK</button>
          </div>

          <div class="v2-modal-body">
            <div class="ea-card">
              <div class="ea-section-label">EVENT</div>
              <div class="v2-events-grid">
                ${EVENT_IDS.map((id) => {
                  const ev = EVENTS[id];
                  const pb = readSavedPB(id);
                  const sub = id === '100m' ? 'BLOCK START' : id === '400m' ? 'BLOCK • 2-TURN STAGGER' : id === '800m' ? '1-TURN STAGGER' : 'WATERFALL';
                  return `
                    <button type="button" class="v2-event-pill" data-event="${id}">
                      <span class="v2-ev-dist tabular">${id.toUpperCase()}</span>
                      <span class="v2-ev-meta">${sub}</span>
                      <span class="v2-ev-pb tabular">PB <b data-pb="${id}">${pb != null ? formatRaceTime(pb, ev.kind === 'distance') : '--'}</b></span>
                    </button>`;
                }).join('')}
              </div>
            </div>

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

            <div class="v2-split-row">
              <div class="ea-card">
                <div class="ea-section-label">CONDITIONS &amp; LIGHTING</div>
                <div class="ea-seg-group v2-wrap">
                  <button type="button" class="ea-seg-btn" data-light="afternoon">AFTERNOON</button>
                  <button type="button" class="ea-seg-btn" data-light="golden">GOLDEN HOUR</button>
                  <button type="button" class="ea-seg-btn" data-light="overcast">OVERCAST</button>
                  <button type="button" class="ea-seg-btn" data-light="night">NIGHT FINALS</button>
                </div>
              </div>
              <div class="ea-card">
                <div class="ea-section-label">STARTING LANE</div>
                <div class="ea-lane-pills">
                  ${[1, 2, 3, 4, 5, 6, 7, 8]
                    .map((l) => `<button type="button" class="ea-pill tabular" data-lane="${l}">${l}</button>`)
                    .join('')}
                </div>
              </div>
            </div>

            <div class="ea-card">
              <div class="ea-section-label">SCHOOL PROGRAM</div>
              <div class="ea-schools-grid">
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
          </div>

          <div class="v2-modal-foot">
            <span class="v2-foot-note">Tip: Customize hair, apparel &amp; spikes anytime inside <b>ATHLETE &amp; GEAR</b>.</span>
            <button id="btn-enter-stadium" type="button" class="ea-play-btn" disabled>
              <span>LOADING ATHLETES...</span>
            </button>
          </div>
        </section>

        <!-- ATHLETE & GEAR 3D PREVIEW DRAWER (leaves left/center unobstructed!) -->
        <aside id="v2-gear-drawer" class="v2-drawer hidden" aria-label="Athlete and Gear Studio">
          <div class="v2-drawer-head">
            <div>
              <div class="ea-section-label">3D LOCKER ROOM</div>
              <h2>ATHLETE &amp; GEAR</h2>
            </div>
            <button id="btn-gear-close" type="button" class="ea-seg-btn">DONE</button>
          </div>

          <div class="v2-drag-hint">Drag athlete on canvas to rotate 360&deg;</div>

          <div class="v2-drawer-body">
            <div class="v2-ctrl-group">
              <span class="ea-section-label">BODY BUILD</span>
              <div class="ea-seg-group">
                <button type="button" class="ea-seg-btn" data-build="male">MEN'S</button>
                <button type="button" class="ea-seg-btn" data-build="female">WOMEN'S</button>
              </div>
            </div>

            <div class="v2-ctrl-group">
              <span class="ea-section-label">HAIRSTYLE (10)</span>
              <div class="v2-chip-grid">
                ${HAIR_STYLES.map(
                  (h) => `<button type="button" class="v2-chip" data-hair="${h}">${HAIR_LABELS[h] ?? h.replace('Hair_', '')}</button>`
                ).join('')}
              </div>
            </div>

            <div class="v2-ctrl-group">
              <span class="ea-section-label">TOP &amp; BOTTOM</span>
              <div class="v2-dual-seg">
                <div class="ea-seg-group">
                  <button type="button" class="ea-seg-btn" data-top="singlet">SINGLET</button>
                  <button type="button" class="ea-seg-btn" data-top="crop">CROP TOP</button>
                </div>
                <div class="ea-seg-group">
                  <button type="button" class="ea-seg-btn" data-bottom="shorts">SHORTS</button>
                  <button type="button" class="ea-seg-btn" data-bottom="halftights">HALF-TIGHTS</button>
                </div>
              </div>
            </div>

            <div class="v2-ctrl-group">
              <span class="ea-section-label">COMPETITION BIB</span>
              <div class="ea-seg-group">
                <button type="button" class="ea-seg-btn" data-bib="front">FRONT ONLY</button>
                <button type="button" class="ea-seg-btn" data-bib="front_rear">FRONT + REAR</button>
              </div>
            </div>

            <div class="v2-ctrl-group">
              <span class="ea-section-label">SCHOOL KIT</span>
              <div class="v2-schools-mini">
                ${SCHOOLS.map(
                  (s) => `
                  <button type="button" class="v2-school-mini" data-school="${s.id}" title="${s.name}">
                    <span class="ea-school-stripe" style="background:linear-gradient(135deg, ${s.primary} 55%, ${s.secondary} 55%)"></span>
                    <span>${s.abbr}</span>
                  </button>`
                ).join('')}
              </div>
            </div>

            <div class="v2-ctrl-group">
              <span class="ea-section-label">TRACK SPIKES (10)</span>
              <div class="v2-spikes-list">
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
          </div>
        </aside>

        <!-- SETTINGS MODAL -->
        <section id="v2-settings-modal" class="v2-modal v2-settings hidden" aria-label="Settings">
          <div class="v2-modal-head">
            <div>
              <div class="ea-section-label">SYSTEM &amp; COMPETITION</div>
              <h2>SETTINGS</h2>
            </div>
            <button id="btn-settings-close" type="button" class="ea-seg-btn">DONE</button>
          </div>
          <div class="v2-modal-body">
            <div class="ea-card">
              <div class="ea-section-label">GRAPHICS QUALITY (APPLIES NEXT LOAD)</div>
              <div class="ea-seg-group v2-wrap">
                <button type="button" class="ea-seg-btn" data-quality="ultra">ULTRA (RTX)</button>
                <button type="button" class="ea-seg-btn" data-quality="high">HIGH</button>
                <button type="button" class="ea-seg-btn" data-quality="medium">MEDIUM</button>
                <button type="button" class="ea-seg-btn" data-quality="mobile">MOBILE (60FPS)</button>
              </div>
            </div>

            <div class="ea-card">
              <div class="ea-section-label">AI DIFFICULTY</div>
              <div class="ea-seg-group">
                ${(Object.keys(DIFFICULTY_TABLE) as Difficulty[])
                  .map(
                    (k) => `<button type="button" class="ea-seg-btn" data-diff="${k}">${DIFFICULTY_TABLE[k].label.toUpperCase()}</button>`
                  )
                  .join('')}
              </div>
            </div>

            <div class="ea-card">
              <div class="ea-section-label">FALSE START RULES</div>
              <div class="ea-seg-group">
                <button type="button" class="ea-seg-btn" data-rules="casual">CASUAL</button>
                <button type="button" class="ea-seg-btn" data-rules="strict">STRICT DQ</button>
              </div>
            </div>

            <div class="ea-card">
              <div class="ea-section-label">STADIUM LIGHTING</div>
              <div class="ea-seg-group v2-wrap">
                <button type="button" class="ea-seg-btn" data-light="afternoon">AFTERNOON</button>
                <button type="button" class="ea-seg-btn" data-light="golden">GOLDEN HOUR</button>
                <button type="button" class="ea-seg-btn" data-light="overcast">OVERCAST</button>
                <button type="button" class="ea-seg-btn" data-light="night">NIGHT FINALS</button>
              </div>
            </div>

            <div class="ea-card v2-toggle-row">
              <div>
                <div class="ea-section-label" style="margin-bottom:2px;">POST-RACE RECOVERY</div>
                <div style="font-size:12px;color:#b8c4d4;">Allow rare, non-graphic extreme exhaustion crouches after 400m+ races</div>
              </div>
              <button id="btn-toggle-distress" type="button" class="ea-seg-btn">ON</button>
            </div>
          </div>
        </section>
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

      <div id="pf-overlay" class="pf-overlay hidden">
        <div id="pf-line-layer"></div>
        <div id="pf-toolbar" class="pf-toolbar">
          <div class="pf-slit-wrap" id="pf-slit-mount"></div>
          <div class="pf-controls-row">
            <button id="pf-btn-play" type="button" class="ea-seg-btn">PAUSE</button>
            <div class="ea-seg-group" id="pf-speed-group">
              <button type="button" class="ea-seg-btn" data-pf-speed="0.1">0.1&times;</button>
              <button type="button" class="ea-seg-btn" data-pf-speed="0.25">0.25&times;</button>
              <button type="button" class="ea-seg-btn" data-pf-speed="0.5">0.5&times;</button>
            </div>
            <input id="pf-scrub" class="pf-scrub" type="range" min="0" max="1" step="0.002" value="0.5" aria-label="Photo finish timeline scrubber" />
            <span id="pf-time" class="pf-time tabular">0.00s</span>
            <button id="pf-btn-results" type="button" class="primary-btn pf-results-btn">OFFICIAL RESULTS</button>
          </div>
        </div>
      </div>
    `;

    this.titleWrap = container.querySelector('#scr-title')!;
    this.pauseWrap = container.querySelector('#scr-pause')!;
    this.resultsWrap = container.querySelector('#scr-results')!;
    this.pfOverlay = container.querySelector('#pf-overlay')!;
    this.pfLineLayer = container.querySelector('#pf-line-layer')!;
    this.pfToolbar = container.querySelector('#pf-toolbar')!;
    this.pfPlayBtn = container.querySelector('#pf-btn-play')!;
    this.pfTimeEl = container.querySelector('#pf-time')!;
    this.pfScrub = container.querySelector('#pf-scrub')!;
    this.pfSlitMount = container.querySelector('#pf-slit-mount')!;
    this.homeNavWrap = container.querySelector('#v2-home-nav')!;
    this.playModal = container.querySelector('#v2-play-modal')!;
    this.gearDrawer = container.querySelector('#v2-gear-drawer')!;
    this.settingsModal = container.querySelector('#v2-settings-modal')!;
    this.quickBtn = container.querySelector('#btn-quick-race')!;
    this.enterBtn = container.querySelector('#btn-enter-stadium')!;
    this.nameInput = container.querySelector('#opt-name')!;
    this.activeSummaryEl = container.querySelector('#v2-active-badge')!;
    this.resultsTitle = container.querySelector('#res-title')!;
    this.resultsBody = container.querySelector('#res-body')!;
    this.resultsWind = container.querySelector('#res-wind')!;

    this.nameInput.value = this.draft.athleteName;

    const setPanel = (next: HomePanel) => {
      const wasGear = this.panel === 'gear';
      this.panel = next;
      this.playModal.classList.toggle('hidden', next !== 'play');
      this.gearDrawer.classList.toggle('hidden', next !== 'gear');
      this.settingsModal.classList.toggle('hidden', next !== 'settings');
      this.homeNavWrap.classList.toggle('dimmed', next !== 'none');
      if (next === 'gear') {
        this.onGearPreview(true, { ...this.draft });
      } else if (wasGear) {
        this.onGearPreview(false);
      }
    };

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

      const sMeta = SCHOOLS.find((s) => s.id === this.draft.schoolId) ?? SCHOOLS[0];
      const evLabel = EVENTS[this.draft.eventId]?.label.toUpperCase() ?? this.draft.eventId.toUpperCase();
      this.activeSummaryEl.textContent = `${sMeta.abbr} • ${evLabel} • ${this.draft.lighting.toUpperCase()}`;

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
      container.querySelectorAll<HTMLButtonElement>('[data-hair]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.hair === this.draft.hairStyle);
      });
      container.querySelectorAll<HTMLButtonElement>('[data-top]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.top === this.draft.apparelTop);
      });
      container.querySelectorAll<HTMLButtonElement>('[data-bottom]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.bottom === this.draft.apparelBottom);
      });
      container.querySelectorAll<HTMLButtonElement>('[data-bib]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.bib === this.draft.bibMode);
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
      container.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((b) => {
        b.classList.toggle('selected', b.dataset.quality === this.draft.qualityTier);
      });
      const distressBtn = container.querySelector<HTMLButtonElement>('#btn-toggle-distress');
      if (distressBtn) {
        const on = Boolean(this.draft.allowRareDistress);
        distressBtn.textContent = on ? 'ON' : 'OFF';
        distressBtn.classList.toggle('selected', on);
      }

      if (this.ready) {
        this.enterBtn.innerHTML = `<span>ENTER STADIUM &bull; ${evLabel}</span>`;
        const quickLabel = this.quickBtn.querySelector('.v2-menu-label');
        if (quickLabel) quickLabel.textContent = `QUICK RACE (${this.draft.eventId.toUpperCase()})`;
      }
    };

    const previewIfGearOpen = () => {
      if (this.panel === 'gear') {
        this.onGearPreview(true, { ...this.draft });
      }
    };

    // Main nav
    container.querySelector('#btn-nav-play')!.addEventListener('click', () => setPanel('play'));
    container.querySelector('#btn-nav-gear')!.addEventListener('click', () => setPanel('gear'));
    container.querySelector('#btn-nav-settings')!.addEventListener('click', () => setPanel('settings'));
    container.querySelector('#btn-play-close')!.addEventListener('click', () => setPanel('none'));
    container.querySelector('#btn-gear-close')!.addEventListener('click', () => setPanel('none'));
    container.querySelector('#btn-settings-close')!.addEventListener('click', () => setPanel('none'));

    this.quickBtn.addEventListener('click', () => {
      this.draft.athleteName = this.nameInput.value.trim() || this.draft.athleteName || 'Jordan Carter';
      setPanel('none');
      this.onStart({ ...this.draft });
    });

    this.enterBtn.addEventListener('click', () => {
      this.draft.athleteName = this.nameInput.value.trim() || 'Jordan Carter';
      setPanel('none');
      this.onStart({ ...this.draft });
    });

    // Data selectors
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
        previewIfGearOpen();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-school]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.schoolId = btn.dataset.school!;
        refreshSelections();
        previewIfGearOpen();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-spike]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.spikeModel = btn.dataset.spike as SpikeModelId;
        refreshSelections();
        previewIfGearOpen();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-hair]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.hairStyle = btn.dataset.hair!;
        refreshSelections();
        previewIfGearOpen();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-top]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.apparelTop = btn.dataset.top as ApparelTop;
        refreshSelections();
        previewIfGearOpen();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-bottom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.apparelBottom = btn.dataset.bottom as ApparelBottom;
        refreshSelections();
        previewIfGearOpen();
      });
    });
    container.querySelectorAll<HTMLButtonElement>('[data-bib]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draft.bibMode = btn.dataset.bib as BibMode;
        refreshSelections();
        previewIfGearOpen();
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
    container.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.quality as QualityTier;
        this.draft.qualityTier = q;
        this.onQualityChange(q);
        refreshSelections();
      });
    });
    container.querySelector('#btn-toggle-distress')!.addEventListener('click', () => {
      this.draft.allowRareDistress = !this.draft.allowRareDistress;
      refreshSelections();
    });

    // Pause & results
    container.querySelector('#btn-resume')!.addEventListener('click', this.onResume);
    container.querySelector('#btn-pause-restart')!.addEventListener('click', this.onRestart);
    container.querySelector('#btn-pause-quit')!.addEventListener('click', this.onQuitTitle);
    container.querySelector('#btn-res-again')!.addEventListener('click', this.onRestart);
    container.querySelector('#btn-res-title')!.addEventListener('click', this.onQuitTitle);

    // Interactive Photo Finish toolbar (Phase 11)
    this.pfPlayBtn.addEventListener('click', () => this.pfCallbacks.onTogglePlay());
    container.querySelectorAll<HTMLButtonElement>('[data-pf-speed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.pfCallbacks.onSetSpeed(Number(btn.dataset.pfSpeed));
      });
    });
    this.pfScrub.addEventListener('pointerdown', () => {
      this.scrubbing = true;
    });
    window.addEventListener('pointerup', () => {
      this.scrubbing = false;
    });
    this.pfScrub.addEventListener('input', () => {
      this.pfCallbacks.onScrub(Number(this.pfScrub.value));
    });
    container.querySelector('#pf-btn-results')!.addEventListener('click', () => {
      this.pfCallbacks.onContinueResults();
    });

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

  setReady(): void {
    this.ready = true;
    this.quickBtn.disabled = false;
    this.enterBtn.disabled = false;
    const evLabel = EVENTS[this.draft.eventId]?.label.toUpperCase() ?? 'RACE';
    this.enterBtn.innerHTML = `<span>ENTER STADIUM &bull; ${evLabel}</span>`;
    const quickLabel = this.quickBtn.querySelector('.v2-menu-label');
    if (quickLabel) quickLabel.textContent = `QUICK RACE (${this.draft.eventId.toUpperCase()})`;
  }

  showTitle(): void {
    this.refreshPBs();
    this.titleWrap.classList.remove('hidden');
    this.pauseWrap.classList.add('hidden');
    this.resultsWrap.classList.add('hidden');
    this.pfOverlay.classList.add('hidden');
  }

  hideAll(): void {
    this.onGearPreview(false);
    this.panel = 'none';
    this.playModal.classList.add('hidden');
    this.gearDrawer.classList.add('hidden');
    this.settingsModal.classList.add('hidden');
    this.homeNavWrap.classList.remove('dimmed');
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
        const placeStr = r.place == null || r.dq || r.dnf ? '—' : String(r.place);
        const timeStr = r.dq
          ? 'DQ'
          : r.dnf
            ? 'DNF'
            : r.officialTime != null
              ? `${formatRaceTime(r.officialTime, isDistance)}${r.windLegal ? '' : 'w'}`
              : '--';
        const rtStr = r.reaction != null ? r.reaction.toFixed(3) : '--';
        const tag = r.pbTag ? `<span class="pb-tag">${r.pbTag}</span>` : '';
        return `<tr class="${r.isPlayer ? 'is-player' : ''}">
          <td>${placeStr}</td>
          <td>${r.lane}</td>
          <td>${r.name}${tag}</td>
          <td><span style="display:inline-block;width:4px;height:12px;background:${r.school.primary};margin-right:8px;vertical-align:middle;"></span>${r.school.name}</td>
          <td>${rtStr}</td>
          <td>${timeStr}</td>
        </tr>`;
      })
      .join('');
  }

  showPhotoFinish(
    lineX: number | null,
    labels: PhotoFinishLabel[],
    meta?: PhotoFinishMeta
  ): void {
    if (lineX === null) {
      this.pfOverlay.classList.add('hidden');
      this.pfLineLayer.innerHTML = '';
      this.mountedSlitCanvas = null;
      return;
    }
    this.pfOverlay.classList.remove('hidden');
    const tagsHtml = labels
      .map(
        (l) =>
          `<div class="pf-tag tabular" style="left:${l.screenX}px;top:${l.screenY}px;border-left-color:${l.color}">${l.text}</div>`
      )
      .join('');
    this.pfLineLayer.innerHTML = `<div class="pf-line" style="left:${lineX}px"></div>${tagsHtml}`;

    if (meta) {
      this.pfToolbar.classList.remove('hidden');
      this.pfPlayBtn.textContent = meta.playing ? 'PAUSE' : 'PLAY';
      this.pfTimeEl.textContent = `${meta.timeSec.toFixed(2)}s`;
      if (!this.scrubbing) {
        this.pfScrub.value = meta.progress.toFixed(3);
      }
      this.pfToolbar.querySelectorAll<HTMLButtonElement>('[data-pf-speed]').forEach((b) => {
        b.classList.toggle('selected', Math.abs(Number(b.dataset.pfSpeed) - meta.speed) < 0.01);
      });
      if (meta.slitCanvas && meta.slitCanvas !== this.mountedSlitCanvas) {
        this.pfSlitMount.innerHTML = '';
        meta.slitCanvas.className = 'pf-slit-canvas';
        this.pfSlitMount.appendChild(meta.slitCanvas);
        this.mountedSlitCanvas = meta.slitCanvas;
      }
    } else {
      this.pfToolbar.classList.add('hidden');
    }
  }
}
