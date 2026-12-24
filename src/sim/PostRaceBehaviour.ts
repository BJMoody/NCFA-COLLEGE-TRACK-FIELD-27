/**
 * Phase 18 — Independent Per-Athlete Post-Race Behaviour & Recovery State Machine.
 * Pure TypeScript (zero Three.js imports), deterministic per meet/race/athlete seed.
 * Never mutates official finish times or placements!
 *
 * V3 Guarantee:
 *  - Athletes ONLY translate horizontally during `run_out`, `walk_to_apron`, and `walk_off`.
 *  - During `react` and `recover` (kneel, sit, lie, hands on knees/hips), root velocity is 0.0 m/s!
 */

export type PostRaceReaction =
  | 'none'
  | 'victory_fist'
  | 'arms_raised'
  | 'hands_on_hips'
  | 'hands_on_knees'
  | 'hands_on_head'
  | 'kneel_one'
  | 'sit_track'
  | 'lie_back'
  | 'disappointed_shake'
  | 'congratulate_partner'
  | 'distressed_crouch';

export const REACTION_CODES: Record<PostRaceReaction, number> = {
  none: 0,
  victory_fist: 1,
  arms_raised: 2,
  hands_on_hips: 3,
  hands_on_knees: 4,
  hands_on_head: 5,
  kneel_one: 6,
  sit_track: 7,
  lie_back: 8,
  disappointed_shake: 9,
  congratulate_partner: 10,
  distressed_crouch: 11,
};

export const CODE_TO_REACTION: readonly PostRaceReaction[] = [
  'none',
  'victory_fist',
  'arms_raised',
  'hands_on_hips',
  'hands_on_knees',
  'hands_on_head',
  'kneel_one',
  'sit_track',
  'lie_back',
  'disappointed_shake',
  'congratulate_partner',
  'distressed_crouch',
];

export type PostRaceStage =
  | 'racing'
  | 'run_out'
  | 'walk_to_apron'
  | 'react'
  | 'recover'
  | 'walk_off';

export interface PostRaceTraits {
  expressiveness: number; // 0..1
  recoveryStyle: 'upright' | 'bent' | 'seated';
  social: number; // 0..1
}

export interface PostRaceState {
  stage: PostRaceStage;
  reaction: PostRaceReaction;
  stageTime: number;
  destX: number;
  destZ: number;
  walkOffX: number;
  walkOffZ: number;
  partnerIndex: number | null;
  reason: string;
}

export function createPostRaceState(): PostRaceState {
  return {
    stage: 'racing',
    reaction: 'none',
    stageTime: 0,
    destX: 112,
    destZ: 4,
    walkOffX: 124,
    walkOffZ: -4.5,
    partnerIndex: null,
    reason: '',
  };
}

function hash01(seed: number, salt: number): number {
  let x = (seed * 1664525 + salt * 1013904223) >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d) >>> 0;
  x ^= x >>> 15;
  return (x >>> 0) / 4294967296;
}

export interface ReactionSelectContext {
  seed: number;
  runnerIndex: number;
  lane: number;
  place: number;
  isPB: boolean;
  fatigue: number; // 0..1 from Phase 20 physical model
  eventDistance: number;
  allowRareDistress: boolean;
  traits: PostRaceTraits;
}

/**
 * Deterministic reaction selection driven separately by physical fatigue vs emotional outcome.
 * Keeps active lanes clear and never synchronizes every runner into the same pose.
 */
export function selectPostRaceReaction(ctx: ReactionSelectContext): {
  reaction: PostRaceReaction;
  destX: number;
  destZ: number;
  reason: string;
} {
  const r = hash01(ctx.seed, ctx.runnerIndex * 31 + 7);
  const r2 = hash01(ctx.seed, ctx.runnerIndex * 97 + 13);
  const ex = ctx.fatigue;
  // Spread destination safely past finish line (109..119m) across lane apron / infield edge
  const destX = 109.5 + r * 9.5;
  const destZ = -3.8 + (ctx.lane - 1) * 1.45 + (r2 - 0.5) * 0.8;

  if (ctx.place === 1 || ctx.isPB) {
    if (ctx.traits.expressiveness > 0.55 || ctx.isPB) {
      return {
        reaction: r > 0.45 ? 'arms_raised' : 'victory_fist',
        destX,
        destZ,
        reason: ctx.isPB ? 'PB celebration' : 'Victory celebration',
      };
    }
    return {
      reaction: ex > 0.55 ? 'hands_on_knees' : 'victory_fist',
      destX,
      destZ,
      reason: 'Restrained victory',
    };
  }

  // Optional rare non-graphic distressed crouch ONLY when extreme fatigue & setting enabled
  if (ctx.allowRareDistress && ctx.eventDistance >= 400 && ex > 0.88 && r < 0.08) {
    return {
      reaction: 'distressed_crouch',
      destX: 112.5,
      destZ: Math.max(-4.5, destZ - 3.0),
      reason: 'Extreme exhaustion recovery (safe apron)',
    };
  }

  // Exhaustion-driven grounded recovery for demanding races
  if (ex > 0.62 || ctx.eventDistance >= 400) {
    if (ctx.traits.recoveryStyle === 'seated' && r < 0.32) {
      return { reaction: 'lie_back', destX, destZ, reason: 'High exertion supine recovery' };
    }
    if (r < 0.46) {
      return { reaction: 'hands_on_knees', destX, destZ, reason: 'Heavy breathing recovery' };
    }
    if (r < 0.64) {
      return { reaction: 'kneel_one', destX, destZ, reason: 'One-knee recovery' };
    }
    if (r < 0.78) {
      return { reaction: 'sit_track', destX, destZ, reason: 'Seated recovery' };
    }
  }

  if (ctx.place <= 3 && ctx.traits.social > 0.48 && r > 0.72) {
    return { reaction: 'congratulate_partner', destX: 111.5, destZ: Math.min(8.5, destZ), reason: 'Sportsmanship check-in' };
  }

  if (ctx.place >= 6 && r < 0.48) {
    return {
      reaction: r2 < 0.5 ? 'hands_on_head' : 'disappointed_shake',
      destX,
      destZ,
      reason: 'Disappointed reaction',
    };
  }

  return {
    reaction: r < 0.5 ? 'hands_on_hips' : 'hands_on_knees',
    destX,
    destZ,
    reason: 'Routine standing recovery',
  };
}

export function stepPostRace(
  pr: PostRaceState,
  speedMs: number,
  dt: number,
  arrivedAtApron = false
): void {
  if (pr.stage === 'racing') return;
  pr.stageTime += dt;

  if (pr.stage === 'run_out') {
    if (speedMs <= 1.2 || pr.stageTime >= 2.2) {
      pr.stage = 'walk_to_apron';
      pr.stageTime = 0;
    }
  } else if (pr.stage === 'walk_to_apron') {
    if (arrivedAtApron || pr.stageTime >= 3.2) {
      pr.stage = 'react';
      pr.stageTime = 0;
    }
  } else if (pr.stage === 'react') {
    if (pr.stageTime >= 5.2) {
      pr.stage = 'recover';
      pr.stageTime = 0;
    }
  } else if (pr.stage === 'recover') {
    if (pr.stageTime >= 6.0) {
      pr.stage = 'walk_off';
      pr.stageTime = 0;
    }
  }
}

export function isPostRaceTranslating(stage: PostRaceStage): boolean {
  return stage === 'run_out' || stage === 'walk_to_apron' || stage === 'walk_off';
}
