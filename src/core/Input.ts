export type InputAction =
  | 'stepL'
  | 'stepR'
  | 'lean'
  | 'confirm'
  | 'back'
  | 'pause'
  | 'camera'
  | 'mute'
  | 'simSpeed';

export interface InputEvent {
  action: InputAction;
  /** High-resolution performance.now() timestamp of press. */
  timestamp: number;
}

const KEY_MAP: Record<string, InputAction> = {
  KeyF: 'stepL',
  ArrowLeft: 'stepL',
  KeyJ: 'stepR',
  ArrowRight: 'stepR',
  Space: 'lean',
  Enter: 'confirm',
  Backspace: 'back',
  Escape: 'pause',
  KeyC: 'camera',
  KeyM: 'mute',
  KeyT: 'simSpeed',
};

const PREVENT_DEFAULT = new Set(['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

export class Input {
  private queue: InputEvent[] = [];
  private padPrev = new Map<string, boolean>();
  private heldKeys = new Set<string>();
  private listeners: Array<(ev: InputEvent) => void> = [];
  public readonly isTouch: boolean;

  constructor() {
    this.isTouch =
      (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) ||
      (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);

    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }

  isHeld(code: string): boolean {
    return this.heldKeys.has(code);
  }

  setVirtualHeld(code: string, down: boolean): void {
    if (down) this.heldKeys.add(code);
    else this.heldKeys.delete(code);
  }

  onPress(cb: (ev: InputEvent) => void): () => void {
    this.listeners.push(cb);
    return () => {
      const i = this.listeners.indexOf(cb);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  push(action: InputAction, timestamp = performance.now()): void {
    const ev: InputEvent = { action, timestamp };
    this.queue.push(ev);
    for (let i = 0; i < this.listeners.length; i++) {
      this.listeners[i](ev);
    }
  }

  drain(filter?: (ev: InputEvent) => boolean): InputEvent[] {
    if (!this.queue.length) return [];
    if (!filter) {
      const out = this.queue;
      this.queue = [];
      return out;
    }
    const matched: InputEvent[] = [];
    const remaining: InputEvent[] = [];
    for (let i = 0; i < this.queue.length; i++) {
      const ev = this.queue[i];
      if (filter(ev)) matched.push(ev);
      else remaining.push(ev);
    }
    this.queue = remaining;
    return matched;
  }

  clear(): void {
    this.queue.length = 0;
  }

  /** Poll connected standard gamepads once per animation frame. */
  pollGamepads(): void {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const pads = navigator.getGamepads();
    const now = performance.now();

    for (let p = 0; p < pads.length; p++) {
      const pad = pads[p];
      if (!pad) continue;
      const b = pad.buttons;

      const checkAnalog = (key: string, btn: GamepadButton | undefined, action: InputAction) => {
        if (!btn) return;
        const val = btn.value ?? (btn.pressed ? 1 : 0);
        const prev = this.padPrev.get(key) ?? false;
        if (!prev && val > 0.5) {
          this.padPrev.set(key, true);
          this.push(action, now);
        } else if (prev && val < 0.3) {
          this.padPrev.set(key, false);
        }
      };

      const checkDigital = (key: string, pressed: boolean, action: InputAction) => {
        const prev = this.padPrev.get(key) ?? false;
        if (!prev && pressed) {
          this.padPrev.set(key, true);
          this.push(action, now);
        } else if (prev && !pressed) {
          this.padPrev.set(key, false);
        }
      };

      // Triggers (LT/L2 = 6, RT/R2 = 7) with hysteresis
      checkAnalog(`${p}:LT`, b[6], 'stepL');
      checkAnalog(`${p}:RT`, b[7], 'stepR');
      // Bumpers (LB = 4, RB = 5)
      checkDigital(`${p}:LB`, Boolean(b[4]?.pressed), 'stepL');
      checkDigital(`${p}:RB`, Boolean(b[5]?.pressed), 'stepR');
      // D-pad left/right also step
      checkDigital(`${p}:DL`, Boolean(b[14]?.pressed), 'stepL');
      checkDigital(`${p}:DR`, Boolean(b[15]?.pressed), 'stepR');
      // Face / utility buttons
      checkDigital(`${p}:A`, Boolean(b[0]?.pressed), 'lean');
      checkDigital(`${p}:A_confirm`, Boolean(b[0]?.pressed), 'confirm');
      checkDigital(`${p}:B`, Boolean(b[1]?.pressed), 'back');
      checkDigital(`${p}:Y`, Boolean(b[3]?.pressed), 'camera');
      checkDigital(`${p}:Start`, Boolean(b[9]?.pressed), 'pause');
    }
  }

  private onKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
      if (e.code === 'Enter') {
        this.push('confirm', e.timeStamp);
      }
      return;
    }

    this.heldKeys.add(e.code);
    if (PREVENT_DEFAULT.has(e.code)) {
      e.preventDefault();
    }
    if (e.repeat) return;

    const action = KEY_MAP[e.code];
    if (action) {
      this.push(action, e.timeStamp);
    }
  };
}
