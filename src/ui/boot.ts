// Loading overlay and pause hint (index.html #blocker). The game launches
// itself as soon as the assets have loaded; a click takes control (pointer
// and audio need a user gesture), Esc releases it and shows the hint again.

import type { Mode } from '../settings.ts';

const HINTS: Record<Mode, string> = {
  drive:
    'mouse steers · w boost · s brake · space autopilot\nwheel zoom · ] next song · p pause music · +/- volume',
  freeroam:
    'w a s d move · r/f height · shift faster · mouse looks\nwheel zoom · ] next song · p pause music · +/- volume',
};

const $ = (id: string) => document.getElementById(id);

// loading progress, 0..1
export function setLoadProgress(loaded: number, total: number): void {
  const bar = $('bootProgress');
  if (bar) bar.style.width = `${Math.round((100 * loaded) / Math.max(total, 1))}%`;
}

export function setBootStatus(text: string): void {
  const el = $('bootStatus');
  if (el) el.textContent = text;
}

// the overlay over a running city: what to click, the controls
export function showPaused(mode: Mode): void {
  const blocker = $('blocker');
  if (!blocker) return;
  blocker.classList.add('paused');
  blocker.classList.remove('hide');
  setBootStatus('click to take control');
  const hint = $('bootHint');
  if (hint) hint.textContent = HINTS[mode] + '\nesc releases the mouse';
}

export function hideOverlay(): void {
  $('blocker')?.classList.add('hide');
}
