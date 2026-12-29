import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  bedLevels,
  doppler,
  eventLevels,
  FAR_EVENTS,
  livelyAt,
  type Surroundings,
} from '../src/audio/mix.ts';
import { soundPreferences } from '../src/audio/preferences.ts';
import { ONCE, pickEvent, pickSources, Soundscape, TRACKS } from '../src/audio/Soundscape.ts';
import { AD_VOICES, pickAd } from '../src/audio/ads.ts';
import { AD_ATLASES } from '../src/rendering/adArt.ts';
import { trainsOn } from '../src/audio/trains.ts';
import { pointOn, type SkywayPiece } from '../src/generation/skyways.ts';
import { MONORAIL } from '../src/rendering/monorail.ts';

const place: Surroundings = {
  altitude: 20,
  speed: 10,
  rain: 0,
  sheltered: false,
  district: 'mixed',
  lively: 1,
};

describe('sound mix', () => {
  it('keeps every level between silence and full, everywhere', () => {
    for (const altitude of [-5, 0, 40, 300, 1800, 1e5])
      for (const speed of [0, 60, 1e4])
        for (const rain of [0, 0.5, 1])
          for (const district of ['mixed', 'downtown', 'neon', 'industrial', 'residential'] as const) {
            const at = { ...place, altitude, speed, rain, district };
            for (const level of [...Object.values(bedLevels(at)), ...Object.values(eventLevels(at))]) {
              expect(level).toBeGreaterThanOrEqual(0);
              expect(level).toBeLessThanOrEqual(1);
            }
          }
  });
  it('leaves the city behind on the way up, for the wind', () => {
    const low = bedLevels(place);
    const high = bedLevels({ ...place, altitude: 900 });
    // already in the cruise's lower storey
    expect(bedLevels({ ...place, altitude: 120 }).city).toBeLessThan(0.5 * low.city);
    expect(high.city).toBeLessThan(0.1);
    for (const crowd of ['street', 'crossing', 'alley', 'market', 'arcade', 'plaza'] as const)
      expect(high[crowd]).toBe(0);
    expect(high.wind).toBeGreaterThan(low.wind);
    expect(high.hum).toBe(0);
  });
  it('has more people out in the neon district than at the works', () => {
    const crowd = (district: Surroundings['district']) => {
      const { street, crossing, alley, market, arcade } = bedLevels({ ...place, district });
      return street + crossing + alley + market + arcade;
    };
    expect(crowd('neon')).toBeGreaterThan(crowd('residential'));
    expect(crowd('residential')).toBeGreaterThan(crowd('industrial'));
  });
  it('lets the traffic lead on every street, however lively', () => {
    const { trim } = new Soundscape();
    for (const district of ['mixed', 'downtown', 'neon', 'industrial', 'residential'] as const) {
      const levels = bedLevels({ ...place, altitude: 8, district });
      for (const bed of Object.keys(levels) as (keyof typeof levels)[])
        if (bed !== 'traffic')
          expect(levels[bed] * trim[bed], `${district} ${bed}`).toBeLessThan(levels.traffic * trim.traffic);
    }
  });
  it('gathers the crowds in patches, without jumps between them', () => {
    let quiet = 0;
    for (let n = 0; n < 4000; n++) {
      const [x, z] = [(n % 63) * 97 - 3000, Math.floor(n / 63) * 97 - 3000];
      const here = livelyAt(9746, x, z);
      if (here < 0.15) quiet++;
      expect(Math.abs(livelyAt(9746, x + 1, z) - here)).toBeLessThan(0.05);
    }
    expect(quiet / 4000).toBeGreaterThan(0.35);
    expect(quiet / 4000).toBeLessThan(0.75);
  });
  it('has rain only when it rains, softer under a deck', () => {
    expect(bedLevels(place).rain).toBe(0);
    const open = bedLevels({ ...place, rain: 1 }).rain;
    expect(bedLevels({ ...place, rain: 1, sheltered: true }).rain).toBeLessThan(open);
  });
  it('raises the pitch of what comes closer, within bounds', () => {
    expect(doppler(0)).toBe(1);
    expect(doppler(60)).toBeGreaterThan(1);
    expect(doppler(-60)).toBeLessThan(1);
    for (const v of [-1e6, 1e6]) expect(Math.abs(doppler(v) - 1)).toBeLessThan(0.75);
  });
});

describe('sound sources', () => {
  const at = { x: 0, y: 0, z: 0 };
  const source = (id: string, x: number) => ({ id, x, y: 0, z: 0 });
  it('picks the nearest in range, and does not flicker between two', () => {
    const sources = [source('far', 300), source('b', 52), source('a', 50), source('c', 90)];
    const ids = (held: string[], n = 1) =>
      pickSources(sources, at, 170, n, new Set(held)).map((c) => c.source.id);
    expect(ids([], 9)).toEqual(['a', 'b', 'c']);
    expect(ids(['b'])).toEqual(['b']);
    expect(ids(['c'])).toEqual(['a']);
  });
  it('never plays the same event twice running, nor one that is not heard here', () => {
    const levels = eventLevels({ ...place, altitude: 900 });
    for (let r = 0; r < 1; r += 0.05) {
      const event = pickEvent(FAR_EVENTS, levels, 'horn', r)!;
      expect(event).not.toBe('horn');
      expect(levels[event]).toBeGreaterThan(0.05);
    }
  });
  it('has a file for every track and loop', () => {
    for (const { file } of TRACKS)
      expect(existsSync(`public/assets/audio/music/${file}.mp3`), file).toBe(true);
    const loops = Object.keys(new Soundscape().trim).filter((name) => !['far', 'near', 'ads'].includes(name));
    for (const name of [...loops, ...ONCE])
      expect(existsSync(`public/assets/audio/${name}.mp3`), name).toBe(true);
  });
});

describe('speaking billboards', () => {
  const ad = (art: string, z: number, yaw = 0) => ({ art, x: 0, y: 20, z, yaw });
  const at = { x: 0, y: 20, z: 0 };
  it('has a voice only for ads that exist', () => {
    const ids = AD_ATLASES.billboards.entries.map((e) => e.id);
    for (const art of Object.keys(AD_VOICES)) expect(ids).toContain(art);
  });
  it('picks the nearest that is in range, faces the camera and was not just heard', () => {
    const near = ad('port-raijin', -30);
    const far = ad('land-umami', -60);
    const ads = [ad('port-hana', -5), ad('land-kitsu', -10, Math.PI), far, near, ad('wide-mochi', -500)];
    expect(pickAd(ads, at, [])).toBe(near);
    expect(pickAd(ads, at, ['ad-raijin'])).toBe(far);
    expect(pickAd(ads, at, ['ad-raijin', 'ad-umami'])).toBeNull();
  });
});

describe('monorail sound', () => {
  const piece = (s: number, x = 0, z = s, more: Partial<SkywayPiece> = {}): SkywayPiece => ({
    ...{ style: 'viaduct', x, y: 52.5, z, heading: 0, curve: 0, length: 152, s, half: 7, tint: 0.37 },
    ...{ rails: [[], []], portals: [], pylons: [], ...more },
  });
  it('hands each train from piece to piece without a jump', () => {
    const line = [0, 1, 2, 3].map((n) => piece(n * 152));
    const last = new Map<string, number>();
    let moved = 0;
    for (let time = 100; time < 130; time += 0.1) {
      const trains = line.flatMap((p) => trainsOn(p, time));
      expect(new Set(trains.map((t) => t.id)).size).toBe(trains.length);
      for (const { id, z } of trains) {
        if (last.has(id)) {
          expect(Math.abs(z - last.get(id)!)).toBeCloseTo(MONORAIL.speed * 0.1, 5);
          moved++;
        }
        last.set(id, z);
      }
    }
    expect(moved).toBeGreaterThan(500);
  });
  it('keeps to the track in a bend, and only under viaducts', () => {
    const bend = piece(0, 0, 0, { curve: 1 / 19, length: 28 });
    let seen = 0;
    for (let time = 0; time < 40; time += 0.25)
      for (const t of trainsOn(bend, time)) {
        const off = Math.abs(Math.hypot(t.x - 19, t.z) - 19);
        expect(off).toBeCloseTo(2.2, 5);
        seen++;
      }
    expect(seen).toBeGreaterThan(0);
    expect(pointOn(bend, 0).x).toBe(0);
    expect(trainsOn({ ...bend, style: 'deck' }, 0)).toEqual([]);
  });
});

describe('sound preferences', () => {
  it('survives broken storage', () => {
    for (const saved of [null, 3, 'x', { music: 'loud', city: NaN }])
      expect(soundPreferences(saved)).toEqual(soundPreferences({}));
    expect(soundPreferences({ music: 7, city: -1, muted: true })).toEqual({ music: 1, city: 0, muted: true });
  });
});
