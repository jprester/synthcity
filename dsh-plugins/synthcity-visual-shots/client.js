window.__ModuleLoader__.load({
  id: '@local/synthcity-visual-shot-review',
  factory(require) {
    const React = require('react');
    const { useEffect, useId, useMemo, useRef, useState } = React;
    const h = React.createElement;

    const ID = '@local/synthcity-visual-shot-review';
    const KIND = 'visual-shot-review';
    const NS = 'visualShotReview';
    const ENDPOINT = '/visual-shot-review';
    const MODE = { WIPE: 'wipe', BASELINE: 'baseline', CURRENT: 'current', DIFF: 'diff' };

    const EN = {
      title: 'Visual shots',
      guide: 'Compare baseline, current and diff captures',
      refresh: 'Refresh',
      scanning: 'Scanning…',
      loading: 'Comparing baseline and current captures…',
      summary: '{changed} changed of {total} shots',
      summaryMissing: '{changed} changed · {missing} missing current · {total} shots',
      showAll: 'Show unchanged shots',
      scanFailed: 'Could not compare the shots: {message}',
      noShots: 'No visual shots found. Run npm run visual:compare to create screenshots/visual captures.',
      noChanged: 'No changed shots. All current captures match their baselines.',
      changedBadge: '{value} diff',
      dimensionsDiffer: 'Dimensions differ',
      dimensionsDifferNote: 'Baseline and current capture dimensions differ, so no diff image was produced.',
      matches: 'Matches',
      missingCurrent: 'Missing current',
      modeGroup: 'Comparison mode',
      modeWipe: 'Wipe',
      modeBaseline: 'Baseline',
      modeCurrent: 'Current',
      modeDiff: 'Diff',
      wipeHint: 'Baseline reveal',
      zoom: 'Zoom',
      zoomFit: 'Fit',
      zoomValue: '{value}%',
      blink: 'Blink',
      blinkHint: 'Blink between baseline and current',
      imageAlt: '{mode} — {shot}',
      imageFailed: 'Could not load this image.',
      retry: 'Retry',
      missingCurrentMessage: 'This shot has no current capture. Run npm run visual:compare, then refresh.',
      acceptBaseline: 'Accept as baseline',
      acceptTitle: 'Replace this baseline?',
      acceptBody: 'Replace the baseline for {name} with its current capture? Its diff image will be removed.',
      acceptConfirm: 'Replace baseline',
      acceptCancel: 'Cancel',
      accepting: 'Saving…',
      accepted: 'Baseline replaced for {name}.',
      acceptFailed: 'Could not replace the baseline: {message}',
      footerHint:
        'Refresh re-runs the pixel comparison. To recapture, run npm run visual:compare, then Refresh.',
    };

    const CSS = `
      .vsr-root {
        display: flex;
        flex-direction: column;
        gap: 10px;
        min-height: 100%;
        box-sizing: border-box;
        padding: 12px 12px 18px;
        color: var(--dsw-alias-label-primary);
        font-size: 13px;
        line-height: 1.4;
      }
      .vsr-root *, .vsr-root *::before, .vsr-root *::after { box-sizing: border-box; }
      .vsr-header { display: flex; align-items: flex-start; gap: 10px; }
      .vsr-heading { flex: 1; min-width: 0; }
      .vsr-title { margin: 0; font-size: 15px; font-weight: 600; line-height: 1.25; }
      .vsr-subtitle { margin: 3px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .vsr-btn {
        appearance: none;
        flex: 0 0 auto;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 7px;
        background: var(--dsw-alias-bg-layer-1);
        color: var(--dsw-alias-label-primary);
        padding: 4px 9px;
        font: inherit;
        line-height: 1.35;
        cursor: pointer;
      }
      .vsr-btn:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2); }
      .vsr-btn:focus-visible, .vsr-shot:focus-visible, .vsr-seg:focus-visible {
        outline: 2px solid var(--dsw-alias-brand-primary);
        outline-offset: 1px;
      }
      .vsr-btn:disabled { opacity: .45; cursor: not-allowed; }
      .vsr-btn[aria-pressed="true"] {
        border-color: var(--dsw-alias-brand-primary);
        background: var(--dsw-alias-bg-overlay);
      }
      .vsr-progress { height: 3px; overflow: hidden; border-radius: 2px; background: var(--dsw-alias-border-l1); }
      .vsr-progress > span {
        display: block;
        width: 34%;
        height: 100%;
        background: var(--dsw-alias-brand-primary);
        animation: vsr-progress 1.1s ease-in-out infinite;
      }
      @keyframes vsr-progress {
        from { transform: translateX(-110%); }
        to { transform: translateX(310%); }
      }
      @media (prefers-reduced-motion: reduce) {
        .vsr-progress > span { width: 100%; animation: none; opacity: .5; }
      }
      .vsr-notice {
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 7px;
        background: var(--dsw-alias-bg-layer-1);
        color: var(--dsw-alias-label-primary);
        padding: 6px 8px;
        font-size: 12px;
      }
      .vsr-notice.is-error {
        border-color: var(--dsw-alias-state-error-primary);
      }
      .vsr-notice.is-success {
        border-color: var(--dsw-alias-state-success-primary);
      }
      .vsr-note {
        margin: 0;
        padding: 6px 8px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 7px;
        color: var(--dsw-alias-label-secondary);
        font-size: 12px;
      }
      .vsr-empty { margin: 0; padding: 12px 0; color: var(--dsw-alias-label-secondary); }
      .vsr-list-tools { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .vsr-check { display: inline-flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
      .vsr-list {
        display: flex;
        flex-direction: column;
        gap: 1px;
        max-height: min(32vh, 260px);
        overflow: auto;
        margin: 0;
        padding: 4px;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 8px;
        list-style: none;
      }
      .vsr-shot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        width: 100%;
        padding: 5px 7px;
        border: 0;
        border-radius: 5px;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      .vsr-shot:hover { background: var(--dsw-alias-bg-layer-2); }
      .vsr-shot[aria-pressed="true"] { background: var(--dsw-alias-bg-layer-2); }
      .vsr-shot:disabled { opacity: .55; cursor: default; }
      .vsr-shot-name {
        min-width: 0;
        overflow-wrap: anywhere;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 11px;
      }
      .vsr-badge {
        flex: 0 0 auto;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 999px;
        color: var(--dsw-alias-label-primary);
        padding: 0 6px;
        font-size: 11px;
        line-height: 1.6;
        white-space: nowrap;
      }
      .vsr-badge.is-bad { border-color: var(--dsw-alias-state-error-primary); }
      .vsr-badge.is-warn { border-color: var(--dsw-alias-state-warn-primary); }
      .vsr-badge.is-ok { border-color: var(--dsw-alias-state-success-primary); }
      .vsr-viewer { display: flex; flex-direction: column; gap: 8px; }
      .vsr-shot-title { margin: 0; font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
      .vsr-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      .vsr-seg {
        appearance: none;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 7px;
        background: var(--dsw-alias-bg-layer-1);
        color: var(--dsw-alias-label-primary);
        padding: 3px 8px;
        font: inherit;
        font-size: 12px;
        line-height: 1.35;
        cursor: pointer;
      }
      .vsr-seg:hover:not(:disabled) { border-color: var(--dsw-alias-border-l2); }
      .vsr-seg:disabled { opacity: .4; cursor: not-allowed; }
      .vsr-seg[aria-pressed="true"] {
        border-color: var(--dsw-alias-brand-primary);
        background: var(--dsw-alias-bg-overlay);
      }
      .vsr-control-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; font-size: 12px; }
      .vsr-control-row label { display: inline-flex; align-items: center; gap: 5px; color: var(--dsw-alias-label-secondary); }
      .vsr-control-row input[type="range"] { width: 110px; accent-color: var(--dsw-alias-brand-primary); }
      .vsr-control-row input:focus-visible, .vsr-check input:focus-visible {
        outline: 2px solid var(--dsw-alias-brand-primary);
        outline-offset: 2px;
      }
      .vsr-stage {
        min-height: 160px;
        overflow: auto;
        border: 1px solid var(--dsw-alias-border-l1);
        border-radius: 8px;
        background: var(--dsw-alias-bg-layer-1);
      }
      .vsr-canvas { position: relative; margin: 0 auto; }
      .vsr-canvas img {
        display: block;
        width: 100%;
        height: auto;
        user-select: none;
        -webkit-user-drag: none;
      }
      .vsr-overlay { position: absolute; inset: 0; }
      .vsr-overlay img { height: 100%; object-fit: cover; }
      .vsr-split {
        position: absolute;
        top: 0;
        bottom: 0;
        width: 0;
        border-left: 2px solid var(--dsw-alias-brand-primary);
        pointer-events: none;
      }
      .vsr-split::after {
        content: "";
        position: absolute;
        top: 50%;
        left: -5px;
        width: 8px;
        height: 24px;
        border-radius: 4px;
        background: var(--dsw-alias-brand-primary);
        transform: translateY(-50%);
      }
      .vsr-image-error {
        display: flex;
        min-height: 180px;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 16px;
        color: var(--dsw-alias-label-secondary);
        text-align: center;
      }
      .vsr-confirm {
        display: flex;
        flex-direction: column;
        gap: 7px;
        padding: 9px 10px;
        border: 1px solid var(--dsw-alias-state-warn-primary);
        border-radius: 8px;
        background: var(--dsw-alias-bg-layer-2);
      }
      .vsr-confirm p { margin: 0; }
      .vsr-confirm-actions { display: flex; flex-wrap: wrap; gap: 6px; }
      .vsr-footer { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 11px; }
    `;

    function messageOf(error) {
      return error && typeof error.message === 'string' ? error.message : String(error);
    }

    function formatPercent(mismatch) {
      const value = mismatch * 100;
      if (value >= 10) return value.toFixed(1);
      if (value >= 1) return value.toFixed(2);
      return value.toFixed(3);
    }

    function shotImageUrl(sessionId, shot, kind, version) {
      const query = new URLSearchParams({
        sessionId,
        shot,
        kind,
        v: String(version),
      });
      return `${ENDPOINT}/image?${query.toString()}`;
    }

    function ShotsIcon() {
      return h(
        'svg',
        {
          viewBox: '0 0 36 36',
          width: 20,
          height: 20,
          fill: 'none',
          'aria-hidden': true,
          focusable: 'false',
        },
        h('rect', {
          x: 5.5,
          y: 8,
          width: 25,
          height: 20,
          rx: 3,
          stroke: 'currentColor',
          strokeWidth: 1.7,
        }),
        h('path', { d: 'M18 8v20', stroke: 'currentColor', strokeWidth: 1.7 }),
        h('path', {
          d: 'M8 24.5 12.4 17.8 15.1 21 17 19.2 18 24.5Z',
          fill: 'currentColor',
          opacity: '0.85',
        }),
        h('path', {
          d: 'M18 23.7 21.4 14.6 24.3 19.8 28 16.8 28 24.5H18Z',
          fill: 'currentColor',
          opacity: '0.6',
        }),
        h('circle', {
          cx: 18,
          cy: 18,
          r: 2.4,
          fill: 'var(--dsw-alias-bg-base)',
          stroke: 'currentColor',
          strokeWidth: 1.4,
        }),
      );
    }

    function VisualShotsPanel({ sessionId, t }) {
      const tr = typeof t === 'function' ? t : (key) => EN[key] || key;
      const [phase, setPhase] = useState('loading');
      const [results, setResults] = useState([]);
      const [scanVersion, setScanVersion] = useState(0);
      const [tolerance, setTolerance] = useState(0.001);
      const [error, setError] = useState(null);
      const [showAll, setShowAll] = useState(false);
      const [selectedName, setSelectedName] = useState(null);
      const [refreshToken, setRefreshToken] = useState(0);
      const [mode, setMode] = useState(MODE.WIPE);
      const [zoom, setZoom] = useState(100);
      const [wipe, setWipe] = useState(50);
      const [blink, setBlink] = useState(false);
      const [blinkBaseline, setBlinkBaseline] = useState(false);
      const [confirming, setConfirming] = useState(false);
      const [accepting, setAccepting] = useState(false);
      const [notice, setNotice] = useState(null);
      const [brokenImage, setBrokenImage] = useState(null);
      const cancelRef = useRef(null);
      const acceptRef = useRef(null);
      const listRef = useRef(null);
      const focusListAfterScan = useRef(null);
      const confirmTitleId = useId();
      const confirmBodyId = useId();

      useEffect(() => {
        setResults([]);
        setSelectedName(null);
        setShowAll(false);
        setNotice(null);
        setConfirming(false);
        setBlink(false);
        setBlinkBaseline(false);
        setMode(MODE.WIPE);
        setZoom(100);
        setWipe(50);
        setBrokenImage(null);
        setTolerance(0.001);
      }, [sessionId]);

      useEffect(() => {
        const controller = new AbortController();
        setPhase('loading');
        setError(null);
        void (async () => {
          try {
            const response = await fetch(`${ENDPOINT}/scan`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ sessionId }),
              credentials: 'same-origin',
              signal: controller.signal,
            });
            let data = null;
            try {
              data = await response.json();
            } catch {
              data = null;
            }
            if (!response.ok || !data || !data.ok) {
              throw new Error((data && data.error) || `HTTP ${response.status}`);
            }
            if (controller.signal.aborted) return;
            setResults(Array.isArray(data.results) ? data.results : []);
            setScanVersion(data.scannedAt || Date.now());
            setTolerance(typeof data.tolerance === 'number' ? data.tolerance : 0.001);
            setPhase('ready');
          } catch (caught) {
            if (controller.signal.aborted) return;
            focusListAfterScan.current = null;
            setError(messageOf(caught));
            setPhase('error');
          }
        })();
        return () => controller.abort();
      }, [sessionId, refreshToken]);

      const changed = useMemo(
        () =>
          results
            .filter((result) => !result.missing && result.mismatch > 0)
            .sort((a, b) => b.mismatch - a.mismatch || a.name.localeCompare(b.name)),
        [results],
      );
      const missing = useMemo(() => results.filter((result) => result.missing), [results]);
      const selected = useMemo(
        () => (selectedName === null ? null : results.find((result) => result.name === selectedName) || null),
        [results, selectedName],
      );
      const visible = showAll ? results : changed.concat(missing);

      useEffect(() => {
        if (phase !== 'ready') return;
        if (selectedName !== null) {
          const entry = results.find((result) => result.name === selectedName);
          if (entry && (showAll || entry.missing || entry.mismatch > 0)) return;
        }
        const next = showAll ? changed[0] || missing[0] || results[0] : changed[0] || missing[0];
        setSelectedName(next ? next.name : null);
      }, [phase, scanVersion, results, showAll, selectedName, changed, missing]);

      useEffect(() => {
        if (
          phase === 'ready' &&
          results.length > 0 &&
          changed.length === 0 &&
          missing.length === 0 &&
          !showAll
        ) {
          setShowAll(true);
        }
      }, [phase, scanVersion, results, changed, missing, showAll]);

      const selectedNameValue = selected ? selected.name : null;
      useEffect(() => {
        setZoom(100);
        setWipe(50);
        setBlink(false);
        setBlinkBaseline(false);
        setConfirming(false);
        setBrokenImage(null);
        if (selected && !selected.missing && selected.mismatch > 0 && selected.hasDiff) setMode(MODE.WIPE);
        else setMode(MODE.CURRENT);
      }, [selectedNameValue]);

      useEffect(() => {
        if (!blink) {
          setBlinkBaseline(false);
          return undefined;
        }
        const timer = setInterval(() => setBlinkBaseline((value) => !value), 550);
        return () => clearInterval(timer);
      }, [blink]);

      useEffect(() => {
        setBrokenImage(null);
      }, [mode, selectedNameValue, scanVersion]);

      const hasCurrent = !!selected && !selected.missing;
      const differs = !!selected && !selected.missing && selected.mismatch > 0;
      const hasDiff = !!selected && !!selected.hasDiff;
      const both = hasCurrent;
      const dimensionsDiffer = differs && !hasDiff;

      useEffect(() => {
        if (!selected) return;
        if ((mode === MODE.WIPE || blink) && (!both || dimensionsDiffer)) {
          setBlink(false);
          if (mode === MODE.WIPE) setMode(MODE.CURRENT);
        }
        if (mode === MODE.DIFF && !hasDiff) setMode(MODE.CURRENT);
      }, [selected, mode, blink, both, hasDiff, dimensionsDiffer]);

      useEffect(() => {
        if (confirming) cancelRef.current?.focus();
      }, [confirming]);

      useEffect(() => {
        if (phase !== 'ready' || focusListAfterScan.current === null) return;
        if (scanVersion === focusListAfterScan.current) return;
        focusListAfterScan.current = null;
        const focused =
          listRef.current?.querySelector('.vsr-shot[aria-pressed="true"]') ??
          listRef.current?.querySelector('.vsr-shot');
        focused?.focus();
      }, [phase, selectedName, scanVersion]);

      const summary =
        missing.length > 0
          ? tr('summaryMissing', {
              changed: changed.length,
              missing: missing.length,
              total: results.length,
            })
          : tr('summary', { changed: changed.length, total: results.length });
      const scanning = phase === 'loading';

      const requestRefresh = () => {
        if (accepting) return;
        setNotice(null);
        setConfirming(false);
        setRefreshToken((value) => value + 1);
      };

      const chooseMode = (next) => {
        setMode(next);
        setBlink(false);
        setBlinkBaseline(false);
      };

      const closeConfirm = () => {
        if (accepting) return;
        setConfirming(false);
        requestAnimationFrame(() => acceptRef.current?.focus());
      };

      const acceptBaseline = async () => {
        if (!selected || accepting) return;
        const acceptedName = selected.name;
        const currentStamp = selected.currentStamp;
        const baselineStamp = selected.baselineStamp;
        setAccepting(true);
        setNotice(null);
        try {
          const response = await fetch(`${ENDPOINT}/accept`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId, shot: acceptedName, currentStamp, baselineStamp }),
            credentials: 'same-origin',
          });
          let data = null;
          try {
            data = await response.json();
          } catch {
            data = null;
          }
          if (!response.ok || !data || !data.ok) {
            throw new Error((data && data.error) || `HTTP ${response.status}`);
          }
          setConfirming(false);
          focusListAfterScan.current = scanVersion;
          setNotice({ tone: 'success', text: tr('accepted', { name: acceptedName }) });
          setRefreshToken((value) => value + 1);
        } catch (caught) {
          setNotice({ tone: 'error', text: tr('acceptFailed', { message: messageOf(caught) }) });
        } finally {
          setAccepting(false);
        }
      };

      const image = (kind, imageMode, extraStyle) =>
        h('img', {
          key: kind,
          src: shotImageUrl(sessionId, selected.name, kind, scanVersion),
          alt: tr('imageAlt', { mode: tr(imageMode), shot: selected.name }),
          draggable: false,
          style: extraStyle,
          onError: () => setBrokenImage(kind),
        });

      let imageView = null;
      if (selected && !selected.missing) {
        if (brokenImage) {
          imageView = h(
            'div',
            { className: 'vsr-image-error', role: 'status' },
            h('span', null, tr('imageFailed')),
            h(
              'button',
              { type: 'button', className: 'vsr-btn', onClick: () => setBrokenImage(null) },
              tr('retry'),
            ),
          );
        } else if (blink && both) {
          imageView = blinkBaseline ? image('baseline', 'modeBaseline') : image('current', 'modeCurrent');
        } else if (mode === MODE.DIFF && hasDiff) {
          imageView = image('diff', 'modeDiff');
        } else if (mode === MODE.BASELINE && both) {
          imageView = image('baseline', 'modeBaseline');
        } else if (mode === MODE.CURRENT || !both) {
          imageView = image('current', 'modeCurrent');
        } else {
          imageView = [
            image('current', 'modeCurrent'),
            h(
              'div',
              {
                key: 'overlay',
                className: 'vsr-overlay',
                style: { clipPath: `inset(0 ${100 - wipe}% 0 0)` },
              },
              image('baseline', 'modeBaseline'),
            ),
            h('div', { key: 'split', className: 'vsr-split', style: { left: `${wipe}%` } }),
          ];
        }
      } else if (selected && selected.missing) {
        imageView = h('div', { className: 'vsr-image-error', role: 'status' }, tr('missingCurrentMessage'));
      }

      return h(
        'div',
        { className: 'vsr-root' },
        h('style', null, CSS),
        h(
          'header',
          { className: 'vsr-header' },
          h(
            'div',
            { className: 'vsr-heading' },
            h('h2', { className: 'vsr-title' }, tr('title')),
            h('p', { className: 'vsr-subtitle' }, summary),
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'vsr-btn',
              onClick: requestRefresh,
              disabled: scanning || accepting,
              title: tr('footerHint'),
            },
            scanning ? tr('scanning') : tr('refresh'),
          ),
        ),
        scanning
          ? h(
              'div',
              { className: 'vsr-progress', role: 'progressbar', 'aria-label': tr('loading') },
              h('span'),
            )
          : null,
        error
          ? h(
              'div',
              { className: 'vsr-notice is-error', role: 'alert' },
              tr('scanFailed', { message: error }),
            )
          : null,
        notice ? h('div', { className: `vsr-notice is-${notice.tone}`, role: 'status' }, notice.text) : null,
        results.length > 0
          ? h(
              'div',
              { className: 'vsr-list-tools' },
              h(
                'label',
                { className: 'vsr-check' },
                h('input', {
                  type: 'checkbox',
                  checked: showAll,
                  disabled: accepting,
                  onChange: (event) => setShowAll(event.target.checked),
                }),
                tr('showAll'),
              ),
            )
          : null,
        phase === 'loading' && results.length === 0
          ? h('p', { className: 'vsr-empty', role: 'status' }, tr('loading'))
          : phase === 'ready' && results.length === 0
            ? h('p', { className: 'vsr-empty' }, tr('noShots'))
            : phase === 'ready' && visible.length === 0
              ? h('p', { className: 'vsr-empty' }, tr('noChanged'))
              : visible.length > 0
                ? h(
                    'ul',
                    { className: 'vsr-list', 'aria-label': tr('title'), ref: listRef },
                    visible.map((result) => {
                      const active = result.name === selectedName;
                      const label = result.missing
                        ? tr('missingCurrent')
                        : result.mismatch > 0
                          ? result.hasDiff
                            ? tr('changedBadge', { value: formatPercent(result.mismatch) })
                            : tr('dimensionsDiffer')
                          : tr('matches');
                      const tone = result.missing
                        ? 'is-warn'
                        : result.mismatch > 0
                          ? result.mismatch > tolerance
                            ? 'is-bad'
                            : 'is-warn'
                          : 'is-ok';
                      return h(
                        'li',
                        { key: result.name },
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'vsr-shot',
                            'aria-pressed': active,
                            disabled: accepting,
                            onClick: () => setSelectedName(result.name),
                            title: result.name,
                          },
                          h('span', { className: 'vsr-shot-name' }, result.name),
                          h('span', { className: `vsr-badge ${tone}` }, label),
                        ),
                      );
                    }),
                  )
                : null,
        selected
          ? h(
              'section',
              { className: 'vsr-viewer', 'aria-label': tr('title') },
              h('p', { className: 'vsr-shot-title' }, selected.name),
              h(
                'div',
                { className: 'vsr-toolbar', role: 'group', 'aria-label': tr('modeGroup') },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'vsr-seg',
                    'aria-pressed': mode === MODE.WIPE,
                    disabled: !both || dimensionsDiffer,
                    onClick: () => chooseMode(MODE.WIPE),
                  },
                  tr('modeWipe'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'vsr-seg',
                    'aria-pressed': mode === MODE.BASELINE,
                    disabled: !both,
                    onClick: () => chooseMode(MODE.BASELINE),
                  },
                  tr('modeBaseline'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'vsr-seg',
                    'aria-pressed': mode === MODE.CURRENT,
                    disabled: !hasCurrent,
                    onClick: () => chooseMode(MODE.CURRENT),
                  },
                  tr('modeCurrent'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'vsr-seg',
                    'aria-pressed': mode === MODE.DIFF,
                    disabled: !hasDiff,
                    onClick: () => chooseMode(MODE.DIFF),
                  },
                  tr('modeDiff'),
                ),
                both && !dimensionsDiffer
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'vsr-btn',
                        'aria-pressed': blink,
                        title: tr('blinkHint'),
                        onClick: () => {
                          const next = !blink;
                          setBlink(next);
                          setBlinkBaseline(false);
                        },
                      },
                      tr('blink'),
                    )
                  : null,
              ),
              h(
                'div',
                { className: 'vsr-control-row' },
                both && mode === MODE.WIPE && !blink && !dimensionsDiffer
                  ? h(
                      'label',
                      null,
                      tr('wipeHint'),
                      h('input', {
                        type: 'range',
                        min: 0,
                        max: 100,
                        step: 1,
                        value: wipe,
                        'aria-label': tr('wipeHint'),
                        onChange: (event) => {
                          setWipe(Number(event.target.value));
                          setBlink(false);
                          setBlinkBaseline(false);
                        },
                      }),
                    )
                  : null,
                hasCurrent
                  ? h(
                      'label',
                      null,
                      tr('zoom'),
                      h('input', {
                        type: 'range',
                        min: 100,
                        max: 250,
                        step: 5,
                        value: zoom,
                        'aria-label': tr('zoom'),
                        'aria-valuetext': zoom === 100 ? tr('zoomFit') : tr('zoomValue', { value: zoom }),
                        onChange: (event) => setZoom(Number(event.target.value)),
                      }),
                      h('span', null, zoom === 100 ? tr('zoomFit') : tr('zoomValue', { value: zoom })),
                    )
                  : null,
              ),
              h(
                'div',
                { className: 'vsr-stage' },
                selected.missing
                  ? imageView
                  : h('div', { className: 'vsr-canvas', style: { width: `${zoom}%` } }, imageView),
              ),
              differs && !hasDiff ? h('p', { className: 'vsr-note' }, tr('dimensionsDifferNote')) : null,
              differs
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'vsr-btn',
                      ref: acceptRef,
                      'aria-expanded': confirming,
                      disabled: accepting || scanning || confirming,
                      onClick: () => setConfirming(true),
                    },
                    tr('acceptBaseline'),
                  )
                : null,
              confirming
                ? h(
                    'div',
                    {
                      className: 'vsr-confirm',
                      role: 'alertdialog',
                      'aria-modal': false,
                      'aria-labelledby': confirmTitleId,
                      'aria-describedby': confirmBodyId,
                      onKeyDown: (event) => {
                        if (event.key === 'Escape' && !accepting) {
                          event.preventDefault();
                          event.stopPropagation();
                          closeConfirm();
                        }
                      },
                    },
                    h('strong', { id: confirmTitleId }, tr('acceptTitle')),
                    h('p', { id: confirmBodyId }, tr('acceptBody', { name: selected.name })),
                    h(
                      'div',
                      { className: 'vsr-confirm-actions' },
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'vsr-btn',
                          disabled: accepting,
                          onClick: acceptBaseline,
                        },
                        accepting ? tr('accepting') : tr('acceptConfirm'),
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'vsr-btn',
                          disabled: accepting,
                          ref: cancelRef,
                          onClick: closeConfirm,
                        },
                        tr('acceptCancel'),
                      ),
                    ),
                  )
                : null,
            )
          : null,
        h('p', { className: 'vsr-footer' }, tr('footerHint')),
      );
    }

    return {
      inject: ['slots', 'locale', 'sidebarRightTabs'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en: EN }), 'visual-shot-review: labels');
        const translate = ctx.locale.bind(NS);
        ctx.effect(
          () =>
            ctx.sidebarRightTabs.register({
              id: ID,
              kind: KIND,
              priority: 'extension',
              title: () => translate('title'),
              guide: [
                {
                  id: KIND,
                  order: 55,
                  title: () => translate('title'),
                  description: () => translate('guide'),
                  icon: ShotsIcon,
                },
              ],
            }),
          'visual-shot-review: sidebar page',
        );
        ctx.effect(
          () =>
            ctx.slots.inject('sidebar.right.pane.tab', () =>
              ctx.slots.register(
                {
                  name: 'sidebar.right.pane.tab',
                  key: ID,
                  locale: NS,
                },
                VisualShotsPanel,
              ),
            ),
          'visual-shot-review: tab body',
        );
      },
    };
  },
});
