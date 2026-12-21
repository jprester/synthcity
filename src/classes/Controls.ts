// Keyboard and mouse state for the frame loop. Reads input only while enabled
// (the pointer is locked).

export class Controls {
  enabled = false;
  // since the last endFrame()
  lookX = 0;
  lookY = 0;
  wheel = 0;
  readonly pressed = new Set<string>(); // KeyboardEvent.code
  readonly held = new Set<string>();

  listen(target: Document): void {
    target.addEventListener('mousemove', (e) => this.onMouseMove(e));
    target.addEventListener('wheel', (e) => this.onWheel(e));
    target.addEventListener('keydown', (e) => this.onKey(e, true));
    target.addEventListener('keyup', (e) => this.onKey(e, false));
  }

  onKey(e: Pick<KeyboardEvent, 'code'> & { repeat?: boolean }, down: boolean): void {
    if (!down) this.held.delete(e.code);
    else if (this.enabled) {
      this.held.add(e.code);
      if (!e.repeat) this.pressed.add(e.code);
    }
  }
  // Browsers may send several moves per frame: they add up.
  onMouseMove(e: Pick<MouseEvent, 'movementX' | 'movementY'>): void {
    if (!this.enabled) return;
    this.lookX += e.movementX || 0;
    this.lookY += e.movementY || 0;
  }
  // Firefox reports lines (deltaMode 1) where Chrome reports pixels: a notch
  // is about 3 lines or 100 px.
  onWheel(e: Pick<WheelEvent, 'deltaMode' | 'deltaY'>): void {
    this.wheel += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
  }

  // -1, 0 or 1 from two groups of keys
  axis(minus: readonly string[], plus: readonly string[]): number {
    const any = (keys: readonly string[]) => Number(keys.some((k) => this.held.has(k)));
    return any(plus) - any(minus);
  }

  endFrame(): void {
    this.lookX = this.lookY = this.wheel = 0;
    this.pressed.clear();
  }

  // let go of everything, when control is lost
  release(): void {
    this.held.clear();
    this.endFrame();
  }
}
