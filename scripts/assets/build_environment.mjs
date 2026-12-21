// Renders the city itself into public/assets/textures/environment_night.jpg,
// the equirectangular panorama that windows and shopfronts reflect.
//
//   node scripts/assets/build_environment.mjs [--seed 4217 --at -12,-12 --alt 420 --out file.jpg]
//
// Six square views from one point above a crossing, taken with the game's own
// renderer on the real GPU, are resampled into one panorama. They overlap, and
// blend where they meet, because bloom and haze differ a little between views.
// The windows in the picture reflect the previous panorama; that is too faint
// to see, so one run is enough.

import { spawn, execSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const argv = process.argv.slice(2);
const args = {};
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) args[argv[i].slice(2)] = argv[++i];
const seed = args.seed || '4217';
const at = args.at || '-12,-12';
const alt = args.alt || '420';
const out = args.out || 'public/assets/textures/environment_night.jpg';
// scales the panorama's light: how bright the reflections are, city-wide
const gain = Number(args.gain || 1);
const SIZE = 1024; // of a view, pixels
const FOV = 104; // of a view, degrees: 90 and an overlap
const PORT = 4398;

const dist = mkdtempSync(join(tmpdir(), 'synthcity-env-'));
execSync(`npx vite build --logLevel warn --outDir ${dist} --emptyOutDir`, { stdio: 'inherit' });
const server = spawn('npx', ['vite', 'preview', '--outDir', dist, '--port', String(PORT), '--strictPort'], {
  stdio: ['ignore', 'pipe', 'inherit'],
  detached: true,
});
const gl = { darwin: ['--use-angle=metal'], win32: ['--use-angle=d3d11'], linux: ['--use-angle=vulkan'] };

try {
  await new Promise((resolve, reject) => {
    server.stdout.on('data', (d) => d.toString().includes(String(PORT)) && resolve());
    server.on('exit', (code) => reject(new Error(`vite preview exited (${code})`)));
  });
  const browser = await chromium.launch({
    args: [...(gl[process.platform] || []), '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
  const q = new URLSearchParams({ seed, at, alt, mode: 'freeroam', yaw: 0, pitch: 0, fov: 90 });
  await page.goto(`http://localhost:${PORT}/?${q}&dpr=1&gui=0&videos=0&hold=1&quality=cinematic`);
  await page.waitForFunction(() => window.__synthcityReady === true, null, { timeout: 90_000 });
  await page.evaluate(() => window.__synthcityLaunch());
  await page.waitForTimeout(8000); // let the buildings near the camera reach full detail

  const jpeg = await page.evaluate(
    ({ SIZE, FOV, gain }) => {
      const game = window.__synthcityGame;
      const { player, renderer, composer } = game;
      player.update = () => {}; // hold the camera
      const { camera } = player;
      camera.fov = FOV;
      camera.updateProjectionMatrix();
      const context = renderer.getContext();
      const f = 1 / Math.tan((FOV * Math.PI) / 360);
      // yaw (0 along +z, towards +x) and pitch of the views
      const views = [
        [0, 0],
        [90, 0],
        [180, 0],
        [270, 0],
        [0, 90],
        [0, -90],
      ].map(([yaw, pitch]) => {
        camera.rotation.set((pitch * Math.PI) / 180, Math.PI + (yaw * Math.PI) / 180, 0);
        camera.updateMatrixWorld(true);
        game.instances.cull(camera);
        composer.render();
        const pixels = new Uint8Array(SIZE * SIZE * 4);
        context.readPixels(0, 0, SIZE, SIZE, context.RGBA, context.UNSIGNED_BYTE, pixels);
        return { pixels, axes: camera.matrixWorldInverse.elements.slice() };
      });

      const width = 2048;
      const height = 1024;
      const canvas = Object.assign(document.createElement('canvas'), { width, height });
      const image = canvas.getContext('2d').createImageData(width, height);
      const edge = Math.tan((FOV * Math.PI) / 360); // of a view, on its plane at distance 1
      for (let j = 0; j < height; j++)
        for (let i = 0; i < width; i++) {
          // three.js equirectUv: u = atan(z, x) / 2pi + .5, v = asin(y) / pi + .5
          const a = ((i + 0.5) / width - 0.5) * 2 * Math.PI;
          const b = (0.5 - (j + 0.5) / height) * Math.PI;
          const x = Math.cos(a) * Math.cos(b);
          const y = Math.sin(b);
          const z = Math.sin(a) * Math.cos(b);
          let r = 0;
          let g = 0;
          let bl = 0;
          let total = 0;
          for (const { pixels, axes: m } of views) {
            const vz = m[2] * x + m[6] * y + m[10] * z;
            if (vz > -0.1) continue;
            const px = (m[0] * x + m[4] * y + m[8] * z) / -vz;
            const py = (m[1] * x + m[5] * y + m[9] * z) / -vz;
            // full weight inside the 90 degrees less the overlap, none at the edge
            const w = Math.min(1, (edge - Math.max(Math.abs(px), Math.abs(py))) / (2 * (edge - 1)));
            if (w <= 0) continue;
            const sx = Math.min(Math.max((px * f * 0.5 + 0.5) * SIZE - 0.5, 0), SIZE - 1.001);
            const sy = Math.min(Math.max((py * f * 0.5 + 0.5) * SIZE - 0.5, 0), SIZE - 1.001);
            const x0 = Math.floor(sx);
            const y0 = Math.floor(sy);
            const at = (dx, dy, c) => pixels[((y0 + dy) * SIZE + x0 + dx) * 4 + c];
            const tx = sx - x0;
            const ty = sy - y0;
            const sample = (c) =>
              (at(0, 0, c) * (1 - tx) + at(1, 0, c) * tx) * (1 - ty) +
              (at(0, 1, c) * (1 - tx) + at(1, 1, c) * tx) * ty;
            r += sample(0) * w;
            g += sample(1) * w;
            bl += sample(2) * w;
            total += w;
          }
          const k = (j * width + i) * 4;
          image.data[k] = (r / total) * gain;
          image.data[k + 1] = (g / total) * gain;
          image.data[k + 2] = (bl / total) * gain;
          image.data[k + 3] = 255;
        }
      canvas.getContext('2d').putImageData(image, 0, 0);
      return canvas.toDataURL('image/jpeg', 0.88).split(',')[1];
    },
    { SIZE, FOV, gain },
  );
  writeFileSync(out, Buffer.from(jpeg, 'base64'));
  console.log(out, Math.round((jpeg.length * 0.75) / 1024) + ' KiB');
  await browser.close();
} finally {
  if (server.exitCode === null) process.kill(-server.pid);
  rmSync(dist, { recursive: true, force: true });
}
