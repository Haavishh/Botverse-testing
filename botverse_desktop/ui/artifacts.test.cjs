'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ARTIFACTS_PATH = path.join(__dirname, 'artifacts.js');
const ARTIFACTS_SRC = fs.readFileSync(ARTIFACTS_PATH, 'utf8');

function loadUmdExports() {
  const mod = { exports: {} };
  const ctx = {
    module: mod,
    exports: mod.exports,
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(ARTIFACTS_SRC, ctx, { filename: ARTIFACTS_PATH });
  return mod.exports;
}

function makeMockEl(id) {
  const classes = new Set(id === 'artifact-pane' ? ['hidden'] : []);
  const attrs = {};
  const listeners = {};
  const el = {
    id,
    children: [],
    className: '',
    textContent: '',
    value: '',
    hidden: false,
    srcdoc: '',
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, force) => (force ? classes.add(c) : classes.delete(c)),
      contains: (c) => classes.has(c),
    },
    setAttribute: (k, v) => {
      attrs[k] = String(v);
    },
    getAttribute: (k) => attrs[k],
    removeAttribute: (k) => {
      delete attrs[k];
    },
    addEventListener: (ev, fn) => {
      listeners[ev] = listeners[ev] || [];
      listeners[ev].push(fn);
    },
    trigger: (ev) => {
      (listeners[ev] || []).forEach((fn) => fn());
    },
    click: () => {
      (listeners.click || []).forEach((fn) => fn());
    },
    appendChild: (child) => {
      el.children.push(child);
      return child;
    },
    replaceChildren: () => {
      el.children = [];
    },
    querySelectorAll: (tag) => el.children.filter((c) => c.tagName === tag.toLowerCase()),
    contains: () => false,
  };
  return el;
}

function loadBrowserApi() {
  const ids = [
    'artifact-pane',
    'artifact-select',
    'artifact-tab-code',
    'artifact-tab-preview',
    'artifact-copy',
    'artifact-close',
    'artifact-body',
  ];
  const byId = Object.fromEntries(ids.map((id) => [id, makeMockEl(id)]));
  const bodyEl = makeMockEl('document-body');
  const doc = {
    body: bodyEl,
    activeElement: null,
    getElementById: (id) => byId[id] || null,
    createElement: (tag) => {
      const el = makeMockEl('');
      el.tagName = tag.toLowerCase();
      return el;
    },
    addEventListener: () => {},
  };
  const win = { document: doc };
  vm.runInNewContext(
    ARTIFACTS_SRC,
    { window: win, globalThis: win, document: doc, setTimeout, clearTimeout },
    { filename: ARTIFACTS_PATH },
  );
  return { api: win.BotverseArtifacts, byId, bodyEl };
}

test('normLang normalizes language tags and defaults empty input to code', () => {
  const { normLang } = loadUmdExports();
  assert.equal(normLang('HTML'), 'html');
  assert.equal(normLang('  svg  width=100 '), 'svg');
  assert.equal(normLang(''), 'code');
  assert.equal(normLang(null), 'code');
});

test('canPreview allows only html, htm, and svg', () => {
  const { canPreview } = loadUmdExports();
  assert.equal(canPreview({ lang: 'html' }), true);
  assert.equal(canPreview({ lang: 'htm' }), true);
  assert.equal(canPreview({ lang: 'svg' }), true);
  assert.equal(canPreview({ lang: 'javascript' }), false);
  assert.equal(canPreview({ lang: 'python' }), false);
  assert.equal(canPreview(null), false);
});

test('buildSrcdoc places CSP meta first and strips leading doctype for HTML', () => {
  const { buildSrcdoc } = loadUmdExports();
  const html = '  <!DOCTYPE HTML>\n<html><body><h1>Hi</h1><script>1+1</script></body></html>';
  const out = buildSrcdoc({ lang: 'html', code: html });
  assert.ok(out.startsWith('<!doctype html><meta http-equiv="Content-Security-Policy"'));
  assert.ok(out.includes("default-src 'none'"));
  assert.ok(out.includes("img-src data: blob:"));
  assert.ok(out.includes("script-src 'unsafe-inline'"));
  assert.equal(out.match(/<!doctype/gi)?.length, 1);
});

test('buildSrcdoc wraps SVG with base style after CSP meta', () => {
  const { buildSrcdoc } = loadUmdExports();
  const out = buildSrcdoc({ lang: 'svg', code: '<svg><circle r="5"/></svg>' });
  assert.ok(out.startsWith('<!doctype html><meta http-equiv="Content-Security-Policy"'));
  assert.ok(out.includes('<style>html,body{'));
  assert.ok(out.endsWith('<svg><circle r="5"/></svg>'));
});

test('click-to-run gate, code-tab teardown, close teardown, and reopen disarming', () => {
  const { api, byId, bodyEl } = loadBrowserApi();
  api.open({ lang: 'html', code: '<h1>Hello</h1>' });

  assert.equal(byId['artifact-pane'].classList.contains('hidden'), false);
  assert.equal(bodyEl.classList.contains('artifact-open'), true);
  assert.equal(byId['artifact-body'].querySelectorAll('iframe').length, 0);
  const gate = byId['artifact-body'].children[0];
  assert.equal(gate.className, 'artifact-preview-gate');

  // Click Run preview -> iframe mounts with exact allow-scripts sandbox
  gate.children[2].children[0].click();
  const frames = byId['artifact-body'].querySelectorAll('iframe');
  assert.equal(frames.length, 1);
  assert.equal(frames[0].getAttribute('sandbox'), 'allow-scripts');
  assert.equal(frames[0].getAttribute('referrerpolicy'), 'no-referrer');
  assert.ok(frames[0].srcdoc.includes("default-src 'none'"));

  // Switch to Code tab -> iframe torn down and disarmed
  byId['artifact-tab-code'].click();
  assert.equal(frames[0].srcdoc, '');
  assert.equal(byId['artifact-body'].querySelectorAll('iframe').length, 0);
  assert.equal(byId['artifact-body'].children[0].className, 'artifact-code');

  // Switch back to Preview tab -> requires fresh Run preview click
  byId['artifact-tab-preview'].click();
  assert.equal(byId['artifact-body'].querySelectorAll('iframe').length, 0);
  assert.equal(byId['artifact-body'].children[0].className, 'artifact-preview-gate');

  // Arm again, then close -> iframe torn down and pane hidden
  byId['artifact-body'].children[0].children[2].children[0].click();
  const frames2 = byId['artifact-body'].querySelectorAll('iframe');
  assert.equal(frames2.length, 1);
  api.close();
  assert.equal(frames2[0].srcdoc, '');
  assert.equal(byId['artifact-body'].children.length, 0);
  assert.equal(byId['artifact-pane'].classList.contains('hidden'), true);
  assert.equal(bodyEl.classList.contains('artifact-open'), false);

  // Reopen previously previewed artifact -> still requires fresh explicit click
  api.open({ lang: 'html', code: '<h1>Hello</h1>' });
  assert.equal(byId['artifact-body'].querySelectorAll('iframe').length, 0);
  assert.equal(byId['artifact-body'].children[0].className, 'artifact-preview-gate');
});

test('switching artifacts tears down active iframe and disarms previous item', () => {
  const { api, byId } = loadBrowserApi();
  api.open({ lang: 'html', code: '<h1>First</h1>' });
  byId['artifact-body'].children[0].children[2].children[0].click();
  const firstFrame = byId['artifact-body'].querySelectorAll('iframe')[0];
  assert.ok(firstFrame);

  // Open second artifact -> previous iframe torn down, second starts paused
  api.open({ lang: 'svg', code: '<svg><circle r="4"/></svg>' });
  assert.equal(firstFrame.srcdoc, '');
  assert.equal(byId['artifact-body'].querySelectorAll('iframe').length, 0);
  assert.equal(byId['artifact-body'].children[0].className, 'artifact-preview-gate');

  // Arm second, then switch back to first via #artifact-select -> tears down second, first is paused
  byId['artifact-body'].children[0].children[2].children[0].click();
  const secondFrame = byId['artifact-body'].querySelectorAll('iframe')[0];
  assert.ok(secondFrame);
  byId['artifact-select'].value = '0';
  byId['artifact-select'].trigger('change');
  assert.equal(secondFrame.srcdoc, '');
  assert.equal(byId['artifact-body'].querySelectorAll('iframe').length, 0);
  assert.equal(byId['artifact-body'].children[0].className, 'artifact-preview-gate');
});

test('artifacts.js preserves MAX_ITEMS=8 and allow-scripts-only sandbox', () => {
  const { MAX_ITEMS } = loadUmdExports();
  assert.equal(MAX_ITEMS, 8);
  assert.ok(ARTIFACTS_SRC.includes("frame.setAttribute('sandbox', 'allow-scripts')"));
});


test('evicting oldest artifact when MAX_ITEMS is exceeded disarms it and caps list at MAX_ITEMS', () => {
  const { api, byId } = loadBrowserApi();
  for (let i = 1; i <= 9; i += 1) {
    api.open({ lang: 'html', code: `<p>Item ${i}</p>` });
    if (i === 1) {
      byId['artifact-body'].children[0].children[2].children[0].click();
      assert.equal(byId['artifact-body'].querySelectorAll('iframe').length, 1);
    }
  }
  assert.equal(byId['artifact-select'].children.length, 8);
  assert.equal(byId['artifact-body'].querySelectorAll('iframe').length, 0);

  // Re-opening evicted Item 1 starts paused (fresh Run preview click required)
  api.open({ lang: 'html', code: '<p>Item 1</p>' });
  assert.equal(byId['artifact-body'].querySelectorAll('iframe').length, 0);
  assert.equal(byId['artifact-body'].children[0].className, 'artifact-preview-gate');
});

test('arming artifact 8, opening artifact 9 (evicting 1), then re-selecting artifact 8 requires fresh Run preview click', () => {
  const { api, byId } = loadBrowserApi();
  for (let i = 1; i <= 8; i += 1) {
    api.open({ lang: 'html', code: `<p>Artifact ${i}</p>` });
  }
  // Arm artifact 8 (currently active at index 7 before eviction)
  byId['artifact-body'].children[0].children[2].children[0].click();
  assert.equal(byId['artifact-body'].querySelectorAll('iframe').length, 1);

  // Open artifact 9 -> shifts array so artifact 8 moves from index 7 to 6
  api.open({ lang: 'html', code: '<p>Artifact 9</p>' });
  assert.equal(byId['artifact-body'].querySelectorAll('iframe').length, 0);

  // Re-select artifact 8 (now at index 6 in #artifact-select)
  const select = byId['artifact-select'];
  assert.equal(select.children.length, 8);
  select.value = '6';
  select.trigger('change');

  assert.equal(byId['artifact-body'].querySelectorAll('iframe').length, 0);
  assert.equal(byId['artifact-body'].children[0].className, 'artifact-preview-gate');
});
