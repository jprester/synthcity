import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';

// Opt-in only. Rotate one asynchronous timer across passes and the whole
// composer. Never wait for a result or nest TIME_ELAPSED queries.
export function profileComposer(composer: EffectComposer, labels: string[]) {
  const gl = composer.renderer.getContext() as WebGL2RenderingContext;
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  if (!ext) {
    console.warn('GPU profile: timer queries unavailable');
    return;
  }
  const pending: { query: WebGLQuery; name: string }[] = [];
  const samples = new Map<string, number[]>();
  let frame = 0;
  let active = -1;
  function timed(index: number, draw: () => void) {
    const query = active === index && pending.length < 16 ? gl.createQuery() : null;
    if (!query) return draw();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    try {
      draw();
    } finally {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      pending.push({ query, name: labels[index] ?? 'composer' });
    }
  }
  composer.passes.forEach((pass, i) => {
    const draw = pass.render.bind(pass);
    pass.render = (...args) => timed(i, () => draw(...args));
  });
  const render = composer.render.bind(composer);
  composer.render = (delta) => {
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      for (const p of pending) gl.deleteQuery(p.query);
      pending.length = 0;
    }
    while (pending.length && gl.getQueryParameter(pending[0].query, gl.QUERY_RESULT_AVAILABLE)) {
      const { query, name } = pending.shift()!;
      const ms = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
      gl.deleteQuery(query);
      const values = samples.get(name) ?? [];
      values.push(ms);
      samples.set(name, values);
    }
    active = frame < 90 ? -1 : (frame - 90) % (composer.passes.length + 1);
    timed(composer.passes.length, () => render(delta));
    if (++frame % 300 === 0) {
      let total = 0,
        passes = 0;
      const summary = Array.from(samples, ([name, values]) => {
        values.sort((a, b) => a - b);
        const median = values[Math.floor(values.length / 2)];
        if (name === 'composer') total = median;
        else passes += median;
        return name + ' ' + median.toFixed(3);
      });
      // Metal/ANGLE can charge an entire command buffer to each query.
      // Compare independent medians as a sanity check, never as a sum.
      const suspect = !total || Math.abs(passes - total) > total * 0.3;
      console.log(
        'GPU profile: ' +
          (suspect ? 'unreliable timers | ' : '') +
          'median ms at frame ' +
          frame +
          ' | ' +
          summary.join(' | '),
      );
      samples.clear();
    }
  };
}
