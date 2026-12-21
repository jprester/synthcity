import { describe, it, expect } from 'vitest';
import { Controls } from '../src/classes/Controls.ts';
import { applyQueryParams, userSettings } from '../src/settings.ts';

describe('controls', () => {
  it('lets go of a key held when the pointer lock ends', () => {
    const c = new Controls();
    c.onKey({ code: 'KeyW' }, true); // ignored: not in control yet
    expect(c.held.size).toBe(0);
    c.enabled = true;
    c.onKey({ code: 'KeyW' }, true);
    expect(c.axis(['KeyS'], ['KeyW'])).toBe(1);
    c.enabled = false; // Esc
    c.release();
    expect(c.axis(['KeyS'], ['KeyW'])).toBe(0);
    c.enabled = true;
    expect(c.axis(['KeyS'], ['KeyW'])).toBe(0);
  });

  it('adds up the mouse moves of a frame, and presses once per press', () => {
    const c = new Controls();
    c.enabled = true;
    c.onMouseMove({ movementX: 3, movementY: 1 });
    c.onMouseMove({ movementX: 4, movementY: -2 });
    expect([c.lookX, c.lookY]).toEqual([7, -1]);
    c.onKey({ code: 'Space' }, true);
    expect(c.pressed.has('Space')).toBe(true);
    c.endFrame();
    c.onKey({ code: 'Space', repeat: true }, true);
    expect(c.pressed.has('Space')).toBe(false);
    expect([c.lookX, c.lookY]).toEqual([0, 0]);
  });
});

describe('launch settings', () => {
  it('takes numbers and text as seeds, and ignores a broken scale', () => {
    expect(applyQueryParams('?seed=4217').worldSeed).toBe(4217);
    expect(applyQueryParams('?seed=tokyo').worldSeed).toBe('tokyo');
    expect(applyQueryParams('?seed=').worldSeed).toBe('tokyo'); // empty: unchanged
    expect(applyQueryParams('?scale=abc').renderScaling).toBeUndefined();
    expect(applyQueryParams('?scale=0.5').renderScaling).toBe(0.5);
    delete userSettings.renderScaling;
  });
});
