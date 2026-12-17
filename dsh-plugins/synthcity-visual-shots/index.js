import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const PREFIX = '/visual-shot-review';
const SHOTS = ['screenshots', 'visual'];
const SHOT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.png$/;
const TOLERANCE = 0.001;
const MAX_BODY = 64 * 1024;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(res, status, body) {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(data.length),
    'cache-control': 'no-store',
  });
  res.end(data);
}

async function readJson(req) {
  if (req.method !== 'POST') throw new HttpError(405, 'Use POST.');
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, 'Request body is too large.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Request body must be JSON.');
  }
}

function assertSessionId(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 256) {
    throw new HttpError(400, 'A session id is required.');
  }
  return value;
}

function assertShot(value) {
  if (typeof value !== 'string' || !SHOT_NAME.test(value)) {
    throw new HttpError(400, 'A valid PNG shot name is required.');
  }
  return value;
}

function shotPath(directory, shot) {
  const file = path.resolve(directory, shot);
  if (path.dirname(file) !== path.resolve(directory)) {
    throw new HttpError(400, 'The shot must name a file in its visual directory.');
  }
  return file;
}

async function stampOf(file) {
  try {
    const stat = await fs.stat(file);
    return stat.isFile() ? `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}` : null;
  } catch {
    return null;
  }
}

function reportError(res, error) {
  if (res.headersSent) {
    res.end();
    return;
  }
  if (error instanceof HttpError) {
    json(res, error.status, { ok: false, error: error.message });
    return;
  }
  console.warn('visual-shot-review:', error);
  json(res, 500, { ok: false, error: error instanceof Error ? error.message : String(error) });
}

async function workspaceRoot(ctx, sessionId) {
  const scope = await ctx.workspaceFiles.scopeOf(sessionId);
  if (!scope) throw new HttpError(404, 'The Session workspace could not be resolved.');
  return scope.workspaceRoot;
}

export const inject = ['webServer', 'workspaceFiles'];

/**
 * Register the small Host HTTP surface used by the right-sidebar panel.
 * Generation is kept in the existing scripts/visual harness; this plugin only
 * invokes it for reading, and separately copies one explicitly confirmed shot.
 */
export function apply(ctx) {
  const scan = async (req, res) => {
    try {
      const { sessionId } = await readJson(req);
      const root = await workspaceRoot(ctx, assertSessionId(sessionId));
      const visual = path.join(root, ...SHOTS);
      const baseline = path.join(visual, 'baseline');
      const current = path.join(visual, 'current');
      const diff = path.join(visual, 'diff');
      const compareFile = path.join(root, 'scripts', 'visual', 'compare.mjs');
      try {
        await fs.access(compareFile);
      } catch {
        throw new HttpError(
          404,
          'scripts/visual/compare.mjs was not found. This panel is for a SynthCity workspace.',
        );
      }
      await fs.rm(diff, { recursive: true, force: true });
      await fs.mkdir(diff, { recursive: true });
      let compareDirs;
      try {
        ({ compareDirs } = await import(pathToFileURL(compareFile).href));
      } catch (error) {
        throw new HttpError(500, `Could not load scripts/visual/compare.mjs: ${error.message}`);
      }
      let results;
      try {
        results = compareDirs({ baseline, current, diff });
      } catch (error) {
        throw new HttpError(500, `Visual comparison failed: ${error.message}`);
      }
      let diffNames;
      try {
        diffNames = new Set(await fs.readdir(diff));
      } catch {
        diffNames = new Set();
      }
      const stamped = await Promise.all(
        results.map(async (result) => ({
          ...result,
          hasDiff: diffNames.has(result.name),
          baselineStamp: await stampOf(shotPath(baseline, result.name)),
          currentStamp: await stampOf(shotPath(current, result.name)),
        })),
      );
      json(res, 200, {
        ok: true,
        tolerance: TOLERANCE,
        results: stamped,
        scannedAt: Date.now(),
      });
    } catch (error) {
      reportError(res, error);
    }
  };

  const accept = async (req, res) => {
    try {
      const body = await readJson(req);
      const sessionId = assertSessionId(body.sessionId);
      const shot = assertShot(body.shot);
      const root = await workspaceRoot(ctx, sessionId);
      const visual = path.join(root, ...SHOTS);
      const baselineDirectory = path.join(visual, 'baseline');
      const currentDirectory = path.join(visual, 'current');
      const diffDirectory = path.join(visual, 'diff');
      const source = shotPath(currentDirectory, shot);
      const destination = shotPath(baselineDirectory, shot);
      const diff = shotPath(diffDirectory, shot);
      if (typeof body.currentStamp !== 'string' || typeof body.baselineStamp !== 'string') {
        throw new HttpError(400, 'Refresh the shot comparison before accepting its baseline.');
      }
      const currentStamp = await stampOf(source);
      if (currentStamp === null) throw new HttpError(404, 'The current capture does not exist.');
      if (currentStamp !== body.currentStamp || (await stampOf(destination)) !== body.baselineStamp) {
        throw new HttpError(
          409,
          'The baseline or current capture changed since the comparison. Refresh and review it again.',
        );
      }
      const temporary = path.join(baselineDirectory, `.${shot}.${randomUUID()}.tmp`);
      try {
        await fs.mkdir(baselineDirectory, { recursive: true });
        await fs.copyFile(source, temporary);
        if ((await stampOf(source)) !== currentStamp) {
          throw new HttpError(
            409,
            'The current capture changed while it was being accepted. Refresh and review it again.',
          );
        }
        if ((await stampOf(destination)) !== body.baselineStamp) {
          throw new HttpError(
            409,
            'The baseline changed while it was being accepted. Refresh and review it again.',
          );
        }
        await fs.rename(temporary, destination);
        await fs.rm(diff, { force: true });
      } catch (error) {
        await fs.rm(temporary, { force: true });
        throw error;
      }
      json(res, 200, { ok: true, shot });
    } catch (error) {
      reportError(res, error);
    }
  };

  const image = async (req, res) => {
    try {
      if (req.method !== 'GET') throw new HttpError(405, 'Use GET.');
      const url = new URL(req.url ?? '/', 'http://localhost');
      const sessionId = assertSessionId(url.searchParams.get('sessionId'));
      const shot = assertShot(url.searchParams.get('shot'));
      const kind = url.searchParams.get('kind');
      if (kind !== 'baseline' && kind !== 'current' && kind !== 'diff') {
        throw new HttpError(400, 'Unknown shot image kind.');
      }
      const root = await workspaceRoot(ctx, sessionId);
      const directory = path.join(root, ...SHOTS, kind);
      const file = shotPath(directory, shot);
      let bytes;
      try {
        const realFile = await fs.realpath(file);
        const realDirectory = await fs.realpath(directory);
        if (path.dirname(realFile) !== realDirectory) {
          throw new HttpError(403, 'The shot image must stay inside its visual directory.');
        }
        const stat = await fs.stat(realFile);
        if (!stat.isFile()) throw new HttpError(404, 'Shot image not found.');
        bytes = await fs.readFile(realFile);
      } catch (error) {
        if (error instanceof HttpError) throw error;
        throw new HttpError(404, 'Shot image not found.');
      }
      res.writeHead(200, {
        'content-type': 'image/png',
        'content-length': String(bytes.length),
        'cache-control': 'no-store',
      });
      res.end(bytes);
    } catch (error) {
      reportError(res, error);
    }
  };

  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: `${PREFIX}/scan`, handler: scan }),
    'visual-shot-review: scan route',
  );
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: `${PREFIX}/accept`, handler: accept }),
    'visual-shot-review: accept route',
  );
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: `${PREFIX}/image`, handler: image }),
    'visual-shot-review: image route',
  );
}
