export interface StateDef<S extends string> {
  enter?: (prev: S | null) => void;
  update?: (dt: number, timeInState: number) => void;
  exit?: (next: S) => void;
}

export class StateMachine<S extends string> {
  private states: Record<S, StateDef<S>>;
  private currentState: S;
  private elapsed = 0;

  constructor(initial: S, states: Record<S, StateDef<S>>) {
    this.states = states;
    this.currentState = initial;
    this.states[initial].enter?.(null);
  }

  get current(): S {
    return this.currentState;
  }

  get timeInState(): number {
    return this.elapsed;
  }

  transition(next: S): void {
    if (next === this.currentState) return;
    const prev = this.currentState;
    this.states[prev].exit?.(next);
    this.currentState = next;
    this.elapsed = 0;
    this.states[next].enter?.(prev);
  }

  forceEnter(state: S): void {
    const prev = this.currentState;
    this.states[prev].exit?.(state);
    this.currentState = state;
    this.elapsed = 0;
    this.states[state].enter?.(prev);
  }

  update(dt: number): void {
    this.elapsed += dt;
    this.states[this.currentState].update?.(dt, this.elapsed);
  }
}
