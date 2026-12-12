/* Botverse — side-by-side Artifacts pane.
 * Zero dependencies, no bundler. Works over http:// and file:// (pywebview).
 * Code blocks in chat get an "Open in pane" button (see bridge.js) that calls
 * window.BotverseArtifacts.open({ lang, code }).
 * HTML/SVG previews use click-to-run gating inside a sandboxed iframe
 * (allow-scripts only; no allow-same-origin, no forms, no popups) with a strict
 * CSP (default-src 'none') that blocks fetch/XHR/subresource requests.
 * Note: CSP does not block self-navigation or WebRTC in all engines, and
 * click-to-run does not prevent infinite loops (while(true){}) or WebKitGTK
 * process freezes once executed; keep previews paused until clicked and tear
 * down/disarm the iframe on code-switch, artifact-switch, and close.
 */
(function (root) {
  'use strict';

  const MAX_ITEMS = 8;
  const PREVIEWABLE = new Set(['html', 'htm', 'svg']);
  const items = [];
  let current = -1;
  let view = 'code';
  let els = null;

  function $(id) {
    return document.getElementById(id);
  }

  function init() {
    if (els) return els;
    els = {
      pane: $('artifact-pane'),
      select: $('artifact-select'),
      tabCode: $('artifact-tab-code'),
      tabPreview: $('artifact-tab-preview'),
      copy: $('artifact-copy'),
      close: $('artifact-close'),
      body: $('artifact-body'),
    };
    if (!els.pane) return null;

    els.close.addEventListener('click', close);
    els.tabCode.addEventListener('click', () => setView('code'));
    els.tabPreview.addEventListener('click', () => setView('preview'));
    els.select.addEventListener('change', () => {
      if (items[current]) items[current].armed = false;
      current = Number(els.select.value);
      view = canPreview(items[current]) ? 'preview' : 'code';
      render();
    });
    els.copy.addEventListener('click', async () => {
      const it = items[current];
      if (!it) return;
      const ok = await copyText(it.code);
      els.copy.textContent = ok ? 'Copied' : 'Copy failed';
      setTimeout(() => {
        els.copy.textContent = 'Copy';
      }, 1400);
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && !els.pane.classList.contains('hidden') && els.pane.contains(document.activeElement)) {
        close();
      }
    });
    return els;
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (_) {
      /* fall through */
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (_) {
      return false;
    }
  }

  function normLang(lang) {
    return String(lang || 'code').trim().toLowerCase().split(/\s+/)[0];
  }

  function canPreview(it) {
    return !!it && PREVIEWABLE.has(it.lang);
  }

  function buildSrcdoc(it) {
    const csp =
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data: blob:; " +
      "media-src data: blob:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'\">";
    const base =
      '<style>html,body{margin:0;background:#fff;color:#111;font-family:system-ui,sans-serif}</style>';
    let code = String((it && it.code) || '');
    if (it && it.lang === 'svg') {
      return '<!doctype html>' + csp + base + code;
    }
    // Strip a leading doctype so our CSP meta is parsed first.
    code = code.replace(/^\s*<!doctype[^>]*>/i, '');
    return '<!doctype html>' + csp + code;
  }

  function teardownBody(bodyEl) {
    if (!bodyEl) return;
    const frames = bodyEl.querySelectorAll ? bodyEl.querySelectorAll('iframe') : [];
    for (let i = 0; i < frames.length; i += 1) {
      try {
        frames[i].srcdoc = '';
        frames[i].removeAttribute('srcdoc');
      } catch (_) {
        /* ignore */
      }
    }
    bodyEl.replaceChildren();
  }

  function setView(next) {
    const nextView = next === 'preview' && canPreview(items[current]) ? 'preview' : 'code';
    if (nextView === 'code' && items[current]) items[current].armed = false;
    view = nextView;
    render();
  }

  function render() {
    const e = init();
    if (!e) return;
    const it = items[current];
    if (!it) return;

    e.select.replaceChildren();
    items.forEach((x, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = `${idx + 1}. ${x.lang} · ${x.code.split('\n').length} lines`;
      if (idx === current) opt.selected = true;
      e.select.appendChild(opt);
    });

    const previewable = canPreview(it);
    e.tabPreview.hidden = !previewable;
    e.tabCode.classList.toggle('active', view === 'code');
    e.tabPreview.classList.toggle('active', view === 'preview');
    e.tabCode.setAttribute('aria-selected', String(view === 'code'));
    e.tabPreview.setAttribute('aria-selected', String(view === 'preview'));

    teardownBody(e.body);
    if (view === 'preview' && previewable) {
      if (!it.armed) {
        const gate = document.createElement('div');
        gate.className = 'artifact-preview-gate';

        const title = document.createElement('p');
        title.className = 'artifact-preview-gate-title';
        title.textContent = 'Sandboxed preview paused';

        const note = document.createElement('p');
        note.className = 'artifact-preview-gate-note';
        note.textContent =
          'Click Run preview to render this ' +
          it.lang.toUpperCase() +
          ' snippet in an isolated iframe (allow-scripts, CSP subresource-blocked).';

        const actions = document.createElement('div');
        actions.className = 'artifact-preview-gate-actions';

        const runBtn = document.createElement('button');
        runBtn.id = 'artifact-run-preview';
        runBtn.type = 'button';
        runBtn.className = 'btn-primary-sm';
        runBtn.textContent = 'Run preview';
        runBtn.addEventListener('click', () => {
          it.armed = true;
          render();
        });

        const codeBtn = document.createElement('button');
        codeBtn.type = 'button';
        codeBtn.className = 'btn-secondary-sm';
        codeBtn.textContent = 'View code';
        codeBtn.addEventListener('click', () => setView('code'));

        actions.appendChild(runBtn);
        actions.appendChild(codeBtn);
        gate.appendChild(title);
        gate.appendChild(note);
        gate.appendChild(actions);
        e.body.appendChild(gate);
        return;
      }

      const frame = document.createElement('iframe');
      frame.className = 'artifact-frame';
      frame.title = 'Artifact preview';
      frame.setAttribute('sandbox', 'allow-scripts');
      frame.setAttribute('referrerpolicy', 'no-referrer');
      frame.srcdoc = buildSrcdoc(it);
      e.body.appendChild(frame);
    } else {
      const pre = document.createElement('pre');
      pre.className = 'artifact-code';
      const codeEl = document.createElement('code');
      codeEl.textContent = it.code;
      pre.appendChild(codeEl);
      e.body.appendChild(pre);
    }
  }

  function open(payload) {
    const e = init();
    if (!e) return;
    const code = String((payload && payload.code) || '');
    if (!code.trim()) return;
    const lang = normLang(payload && payload.lang);

    const prevItem = current !== -1 ? items[current] : null;
    // Re-opening identical content just focuses it.
    let idx = items.findIndex((x) => x.lang === lang && x.code === code);
    if (idx === -1) {
      if (prevItem) prevItem.armed = false;
      items.push({ lang, code, armed: false });
      if (items.length > MAX_ITEMS) {
        const evicted = items.shift();
        if (evicted) evicted.armed = false;
      }
      idx = items.length - 1;
    } else if (prevItem && prevItem !== items[idx]) {
      prevItem.armed = false;
    }
    current = idx;
    view = canPreview(items[current]) ? 'preview' : 'code';
    e.pane.classList.remove('hidden');
    document.body.classList.add('artifact-open');
    render();
  }

  function close() {
    const e = init();
    if (!e) return;
    // Drop the iframe and disarm previews so scripts stop and memory is freed.
    for (let i = 0; i < items.length; i += 1) {
      items[i].armed = false;
    }
    teardownBody(e.body);
    e.pane.classList.add('hidden');
    document.body.classList.remove('artifact-open');
  }

  if (root && typeof root.document !== 'undefined') {
    root.BotverseArtifacts = { open, close };
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { MAX_ITEMS, normLang, canPreview, buildSrcdoc };
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
