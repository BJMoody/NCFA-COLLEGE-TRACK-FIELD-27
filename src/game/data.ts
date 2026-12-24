import { SpikeModelId } from '../athlete/SpikeTextures';

export type KitStyle = 'aero' | 'tristripe' | 'velocity' | 'apex';
export type AthleteBuild = 'male' | 'female';

export interface School {
  id: string;
  name: string;
  wordmark: string;
  abbr: string;
  primary: string;
  secondary: string;
  shorts: string;
  kitStyle: KitStyle;
}

export const SCHOOLS: readonly School[] = [
  { id: 'hawthorne', name: 'Hawthorne', wordmark: 'HAWTHORNE', abbr: 'HAW', primary: '#0b5d3b', secondary: '#f2c318', shorts: '#073623', kitStyle: 'aero' },
  { id: 'peach-state', name: 'Peach State', wordmark: 'PEACH STATE', abbr: 'PST', primary: '#b3132b', secondary: '#141414', shorts: '#111111', kitStyle: 'tristripe' },
  { id: 'lone-star', name: 'Lone Star Tech', wordmark: 'LONE STAR', abbr: 'LST', primary: '#c2561a', secondary: '#f4f4f0', shorts: '#4a210a', kitStyle: 'velocity' },
  { id: 'gulf-coast', name: 'Gulf Coast', wordmark: 'GULF COAST', abbr: 'GCF', primary: '#0b3a8c', secondary: '#f26a1b', shorts: '#072254', kitStyle: 'apex' },
  { id: 'liberty-penn', name: 'Liberty Penn', wordmark: 'LIBERTY', abbr: 'LBP', primary: '#9b1b30', secondary: '#011f5b', shorts: '#011f5b', kitStyle: 'velocity' },
  { id: 'pacific-bay', name: 'Pacific Bay', wordmark: 'PACIFIC', abbr: 'PBU', primary: '#2d68c4', secondary: '#f2a900', shorts: '#16376a', kitStyle: 'aero' },
  { id: 'carolina-tech', name: 'Carolina Tech', wordmark: 'CAROLINA', abbr: 'CTU', primary: '#13294b', secondary: '#c99700', shorts: '#0a182e', kitStyle: 'apex' },
  { id: 'summit-state', name: 'Summit State', wordmark: 'SUMMIT', abbr: 'SUM', primary: '#1a1d22', secondary: '#b8bcc2', shorts: '#111317', kitStyle: 'tristripe' },
];

export const FIRST_NAMES = [
  'Devon', 'Malik', 'Caleb', 'Trey', 'Isaiah', 'Jordan', 'Jalen', 'Xavier',
  'Marcus', 'Andre', 'Noah', 'Elijah', 'Kameron', 'Darius', 'Grant', 'Micah',
  'Bryce', 'Tyler', 'Lukas', 'Cole', 'Mateo', 'Julian', 'Damon', 'Zeke',
] as const;

export const LAST_NAMES = [
  'Carter', 'Brooks', 'Hayes', 'Coleman', 'Bell', 'Foster', 'Reed', 'Washington',
  'Sanders', 'Price', 'Bennett', 'Jenkins', 'Grant', 'Simmons', 'Ford', 'Knight',
  'Ortiz', 'Walker', 'Griffin', 'Dixon', 'Mercer', 'Lawson', 'Pierce', 'Holloway',
] as const;

export const CLASS_YEARS = ['FR', 'SO', 'JR', 'SR'] as const;

export const SKIN_PALETTE = [
  0x4a2c1c, // deep rich mahogany
  0x5f3823, // warm deep brown
  0x7c4b2d, // medium-deep brown
  0x9a623c, // warm chestnut / golden brown
  0xb97f4e, // medium tan / olive
  0xd4a170, // light golden tan
  0xe4ba91, // light warm beige
  0xf0cfb0, // fair warm ivory
] as const;

export const SPIKE_PALETTE = [
  0xff4522,
  0x22e5ff,
  0xddff11,
  0xff22aa,
  0x11ff88,
  0xff8800,
  0xffffff,
] as const;

export type EventId = '100m' | '400m' | '800m' | '1500m' | '5000m';

export interface EventMeta {
  id: EventId;
  label: string;
  shortLabel: string;
  distance: number;
  kind: 'sprint' | 'distance';
  /** True when athletes launch from adjustable starting blocks (100m, 400m) */
  usesBlocks: boolean;
  laps: number;
  baseSpeed: number;
  pbKey: string;
  defaultPB: number;
}

export const EVENTS: Record<EventId, EventMeta> = {
  '100m': {
    id: '100m',
    label: '100m Dash',
    shortLabel: "MEN'S 100M • FINAL",
    distance: 100,
    kind: 'sprint',
    usesBlocks: true,
    laps: 0.25,
    baseSpeed: 10.0,
    pbKey: 'ncfa-next:pb100',
    defaultPB: 10.38,
  },
  '400m': {
    id: '400m',
    label: '400m Dash',
    shortLabel: "MEN'S 400M • FINAL",
    distance: 400,
    kind: 'distance',
    usesBlocks: true,
    laps: 1,
    baseSpeed: 8.45,
    pbKey: 'ncfa-next:pb400',
    defaultPB: 46.2,
  },
  '800m': {
    id: '800m',
    label: '800m Run',
    shortLabel: "MEN'S 800M • FINAL",
    distance: 800,
    kind: 'distance',
    usesBlocks: false,
    laps: 2,
    baseSpeed: 7.1,
    pbKey: 'ncfa-next:pb800',
    defaultPB: 108.4,
  },
  '1500m': {
    id: '1500m',
    label: '1500m Run',
    shortLabel: "MEN'S 1500M • FINAL",
    distance: 1500,
    kind: 'distance',
    usesBlocks: false,
    laps: 3.75,
    baseSpeed: 6.45,
    pbKey: 'ncfa-next:pb1500',
    defaultPB: 224.8,
  },
  '5000m': {
    id: '5000m',
    label: '5000m Run',
    shortLabel: "MEN'S 5000M • FINAL",
    distance: 5000,
    kind: 'distance',
    usesBlocks: false,
    laps: 12.5,
    baseSpeed: 5.95,
    pbKey: 'ncfa-next:pb5000',
    defaultPB: 822.0,
  },
};

export const EVENT_IDS: readonly EventId[] = ['100m', '400m', '800m', '1500m', '5000m'];

export function formatRaceTime(sec: number | null, forceMinutes = false): string {
  if (sec == null || !Number.isFinite(sec)) return '--';
  if (forceMinutes || sec >= 60) {
    const m = Math.floor(sec / 60);
    const rem = sec - m * 60;
    return `${m}:${rem.toFixed(2).padStart(5, '0')}`;
  }
  return sec.toFixed(2);
}

export type Difficulty = 'walkon' | 'varsity' | 'allamerican';
export type LightingPreset = 'afternoon' | 'golden' | 'overcast' | 'night';
export type FalseStartRules = 'casual' | 'strict';
export type QualityTier = 'ultra' | 'high' | 'medium' | 'mobile';

export interface DifficultyConfig {
  label: string;
  timingSd: number;
  vmaxMin: number;
  vmaxMax: number;
  distFactorMin: number;
  distFactorMax: number;
}

export const DIFFICULTY_TABLE: Record<Difficulty, DifficultyConfig> = {
  walkon: {
    label: 'Walk-On',
    timingSd: 0.17,
    vmaxMin: 10.5,
    vmaxMax: 11.0,
    distFactorMin: 0.94,
    distFactorMax: 0.99,
  },
  varsity: {
    label: 'Varsity',
    timingSd: 0.12,
    vmaxMin: 10.9,
    vmaxMax: 11.45,
    distFactorMin: 0.97,
    distFactorMax: 1.03,
  },
  allamerican: {
    label: 'All-American',
    timingSd: 0.08,
    vmaxMin: 11.2,
    vmaxMax: 11.75,
    distFactorMin: 1.0,
    distFactorMax: 1.06,
  },
};

export const LANE_WIDTH = 1.22;
export const NUM_LANES = 8;
export const FINISH_X = 100.0;

export function laneCenterZ(lane: number): number {
  return (lane - 0.5) * LANE_WIDTH;
}

export type VenueId = 'hayward' | 'franklin' | 'sanford' | 'austin';

export interface VenueMeta {
  id: VenueId;
  name: string;
  shortName: string;
  city: string;
  trackColor: number;
  fasciaColor: number;
  wallColor: number;
  accentColor: string;
  primaryCss: string;
  seatColor: number;
  ribbonText: string;
}

export const VENUES: readonly VenueMeta[] = [
  {
    id: 'hayward',
    name: 'Hayward Classic',
    shortName: 'HAYWARD',
    city: 'EUGENE, OR',
    trackColor: 0xb2402f,
    fasciaColor: 0x0b5d3b,
    wallColor: 0x767a7e,
    accentColor: '#f2c318',
    primaryCss: '#0b5d3b',
    seatColor: 0x0f5a32,
    ribbonText: 'HAYWARD CLASSIC   •   EUGENE, OR   •   NCFA LIVE   •',
  },
  {
    id: 'franklin',
    name: 'Franklin Field',
    shortName: 'FRANKLIN FIELD',
    city: 'PHILADELPHIA, PA',
    trackColor: 0xa4342a,
    fasciaColor: 0x011f5b,
    wallColor: 0x7c2d23,
    accentColor: '#990000',
    primaryCss: '#011f5b',
    seatColor: 0x0c285e,
    ribbonText: 'FRANKLIN FIELD   •   PHILADELPHIA, PA   •   PENN RELAYS CLASSIC   •',
  },
  {
    id: 'sanford',
    name: 'Peach State Complex',
    shortName: 'PEACH STATE',
    city: 'ATHENS, GA',
    trackColor: 0x9e232b,
    fasciaColor: 0x16181d,
    wallColor: 0x5c181e,
    accentColor: '#ef4444',
    primaryCss: '#b3132b',
    seatColor: 0x8f1422,
    ribbonText: 'PEACH STATE COMPLEX   •   ATHENS, GA   •   LIVE   •',
  },
  {
    id: 'austin',
    name: 'Lone Star Stadium',
    shortName: 'LONE STAR',
    city: 'AUSTIN, TX',
    trackColor: 0x1b5fa8,
    fasciaColor: 0xc2561a,
    wallColor: 0xd4cab8,
    accentColor: '#ffffff',
    primaryCss: '#c2561a',
    seatColor: 0xa84612,
    ribbonText: 'LONE STAR STADIUM   •   AUSTIN, TX   •   NCFA LIVE   •',
  },
];

export interface GameSettings {
  eventId: EventId;
  venueId: VenueId;
  athleteBuild: AthleteBuild;
  spikeModel: SpikeModelId;
  hairStyle?: string;
  apparelTop?: 'singlet' | 'crop' | 'speedsuit';
  apparelBottom?: 'shorts' | 'halftights' | 'speedsuit';
  bibMode?: 'front' | 'front_rear';
  allowRareDistress?: boolean;
  athleteName: string;
  schoolId: string;
  lane: number;
  lighting: LightingPreset;
  rules: FalseStartRules;
  difficulty: Difficulty;
  qualityTier?: QualityTier;
}

export const DEFAULT_SETTINGS: GameSettings = {
  eventId: '100m',
  venueId: 'hayward',
  athleteBuild: 'male',
  spikeModel: 'maxfly2',
  hairStyle: 'Hair_Fade',
  apparelTop: 'singlet',
  apparelBottom: 'shorts',
  bibMode: 'front_rear',
  allowRareDistress: true,
  athleteName: 'Jordan Carter',
  schoolId: 'hawthorne',
  lane: 4,
  lighting: 'afternoon',
  rules: 'casual',
  difficulty: 'varsity',
  qualityTier: 'high',
};
