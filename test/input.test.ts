import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { AudioListener } from 'three';
import { Radio } from '../src/classes/Radio.ts';
import { applyQueryParams, userSettings } from '../src/settings.ts';
import { fakeController } from './helpers.ts';

describe('PlayerController.release', () => {
  it('lets go of a key held when the pointer lock ends', () => {
    const c = fakeController({ enabled: true });
    c.on_key_down({ code: 'KeyW' } as KeyboardEvent);
    c.on_key_down({ code: 'ShiftLeft' } as KeyboardEvent);
    expect([c.key_up, c.key_shift]).toEqual([true, true]);
    c.enabled = false; // Esc
    c.release();
    c.on_key_up({ code: 'KeyW' } as KeyboardEvent); // ignored: not in control
    expect([c.key_up, c.key_shift]).toEqual([false, false]);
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

const audio = vi.hoisted(() => {
  class FakeAudio {
    static all: FakeAudio[] = [];
    buffer: unknown = null;
    isPlaying = false;
    onEnded = () => {};
    gain = { disconnect() {} };
    constructor() {
      FakeAudio.all.push(this);
    }
    setBuffer(b: unknown) {
      this.buffer = b;
    }
    setVolume() {}
    play() {
      this.isPlaying = true;
    }
    pause() {
      this.isPlaying = false;
    }
    stop() {
      this.isPlaying = false;
    }
  }
  const loads: { ok: () => void; fail: () => void }[] = [];
  class FakeLoader {
    load(_url: string, ok: (b: unknown) => void, _progress: unknown, fail: () => void) {
      loads.push({ ok: () => ok({}), fail });
    }
  }
  return { FakeAudio, FakeLoader, loads };
});
vi.mock('three', async (original) => ({
  ...(await original<typeof import('three')>()),
  Audio: audio.FakeAudio,
  AudioLoader: audio.FakeLoader,
}));

describe('Radio', () => {
  beforeEach(() => {
    audio.FakeAudio.all.length = audio.loads.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());
  const start = () => {
    const controller = fakeController();
    const radio = new Radio({ audioListener: {} as AudioListener, controller });
    const press = (key: 'key_pressed_p' | 'key_pressed_right_bracket') => {
      controller[key] = true;
      radio.update();
      controller[key] = false;
    };
    return { radio, press };
  };

  it('pausing while a track loads keeps it silent, and P starts it', () => {
    const { press } = start();
    press('key_pressed_p');
    audio.loads[0].ok();
    expect(audio.FakeAudio.all[0].isPlaying).toBe(false);
    press('key_pressed_p');
    expect(audio.FakeAudio.all[0].isPlaying).toBe(true);
  });

  it('holds only the current track, and never starts a skipped one', () => {
    const { radio, press } = start();
    press('key_pressed_right_bracket');
    audio.loads[0].ok();
    audio.loads[1].ok();
    expect(audio.FakeAudio.all.map((a) => a.isPlaying)).toEqual([false, true]);
    for (let i = 1; i < 40; i++) {
      audio.FakeAudio.all[i].onEnded();
      audio.loads[i + 1].ok();
      expect(radio.tracks.filter((t) => t.audio).length).toBe(1);
      expect(audio.FakeAudio.all.filter((a) => a.isPlaying).length).toBe(1);
    }
  });

  it('skips tracks that fail to load, and gives up when all do', () => {
    const { radio } = start();
    for (let i = 0; i < audio.loads.length; i++) audio.loads[i].fail();
    expect(audio.loads.length).toBe(radio.tracks.length);
  });
});
