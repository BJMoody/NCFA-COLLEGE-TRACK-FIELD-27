import { StateDef, StateMachine } from '../core/StateMachine';

export type RacePhase =
  | 'TITLE'
  | 'INTRO_FLYOVER'
  | 'ATHLETE_INTROS'
  | 'ON_YOUR_MARKS'
  | 'SET'
  | 'GUN'
  | 'RUNNING'
  | 'FINISHING'
  | 'PHOTO_FINISH'
  | 'RESULTS'
  | 'FALSE_START';

export function createRaceStateMachine(
  states: Record<RacePhase, StateDef<RacePhase>>
): StateMachine<RacePhase> {
  return new StateMachine<RacePhase>('TITLE', states);
}
