// Loading overlay and pause hint (index.html #blocker). The game launches
// itself as soon as the assets have loaded; a click takes control (the
// pointer lock needs a user gesture), Esc releases it and shows the hint again.

const HINT =
  'space cruises, or hands you the camera\n' +
  'w a s d fly · e/q up and down · shift faster\n' +
  'mouse looks · wheel zooms';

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
export function showPaused(): void {
  const blocker = $('blocker');
  if (!blocker) return;
  blocker.classList.add('paused');
  blocker.classList.remove('hide');
  setBootStatus('click to take control');
  const hint = $('bootHint');
  if (hint) hint.textContent = HINT + '\nesc releases the mouse · g toggles graphics';
}

export function hideOverlay(): void {
  $('blocker')?.classList.add('hide');
}
