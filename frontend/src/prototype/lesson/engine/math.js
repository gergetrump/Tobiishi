/* KaTeX rendering (vendored, offline) + glossary term marking on the rendered formulas + no-break for short inline math. */
import { $$, esc, ctx } from './util.js';

/* ONE place for KaTeX settings: delimiters $$..$$ \[..\] $..$ \(..\), never throw (errors show in the error
   colour, the test walker reports any .katex-error), trust only \htmlClass / \htmlData, course notation macros.
   Text that must keep a literal '$' (costs like "$0.09") sits in an element with class "nomath". */
export const MACROS = { '\\argmax': '\\operatorname*{arg\\,max}', '\\argmin': '\\operatorname*{arg\\,min}', '\\yhat': '\\hat y', '\\Ntilde': '\\tilde N', '\\R': '\\mathbb{R}' };
const TRUST = c => c.command === '\\htmlClass' || c.command === '\\htmlData';
export const KOPTS = {
  delimiters: [{ left: '$$', right: '$$', display: true }, { left: '\\[', right: '\\]', display: true }, { left: '$', right: '$', display: false }, { left: '\\(', right: '\\)', display: false }],
  throwOnError: false, strict: false, errorColor: 'var(--bad)', trust: TRUST, macros: MACROS,
  ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'option', 'input', 'select', 'annotation'],
  ignoredClasses: ['nomath', 'katex'],
};
/* unicode fallback for places that cannot hold HTML (attributes, native controls, window title): documented, lossy */
const UNI = { alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', eta: 'η', theta: 'θ', Theta: 'Θ', lambda: 'λ', mu: 'μ', pi: 'π', sigma: 'σ', Sigma: 'Σ', phi: 'φ', omega: 'ω',
  cdot: '·', times: '×', le: '≤', leq: '≤', ge: '≥', geq: '≥', neq: '≠', approx: '≈', propto: '∝', sum: 'Σ', prod: '∏', infty: '∞', to: '→', mid: '|', ln: 'ln', log: 'log', exp: 'exp', partial: '∂' };
export function texPlain(s) {
  return String(s ?? '').replace(/\$\$?([^$]+)\$\$?/g, (m, t) => t
    .replace(/\\hat\s*\{?(\w)\}?/g, '$1̂').replace(/\\tilde\s*\{?(\w)\}?/g, '$1̃')
    .replace(/\\(?:d?frac)\{([^}]*)\}\{([^}]*)\}/g, '($1)/($2)').replace(/\\text\{([^}]*)\}/g, '$1')
    .replace(/\\([A-Za-z]+)/g, (mm, c) => UNI[c] ?? '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim().normalize('NFC'))
    .replace(/<[^>]+>/g, '');
}

/* keep short inline formulas (and the punctuation after them) on one line */
export function nobr(html) {
  return String(html ?? '').split(/(\$\$[\s\S]+?\$\$|<[^>]+>)/).map((seg, i) => i % 2 ? seg
    : seg.replace(/\$([^$]+?)\$([.,;:!?)\]]*)/g, (m, t) => t.replace(/\\[a-z]+|[{}\s]/gi, '').length > 22 ? m : '<span class="nobr">' + m + '</span>')).join('');
}

export function render(el) {
  if (!el) return;
  try { if (window.renderMathInElement) window.renderMathInElement(el, KOPTS); } catch (e) { /* raw TeX stays visible */ }
  annotate(el);
  if (el.isConnected) markScroll(el);
}
export const typeset = render;   // the ONE function for any dynamic text insertion
/* safety net: anything inserted later (any module, any overlay) that still holds raw TeX gets typeset (debounced) */
const RAW = /\$[^$\s][^$]*\$|\\\(|\\\[/;
export function installTypesetObserver() {
  const pending = new Set(); let t = 0;
  const skip = el => !el || el.closest('.katex, code, pre, textarea, script, style, select, .nomath, [contenteditable]');
  const flush = () => { t = 0; const els = [...pending]; pending.clear(); for (const el of els) if (el.isConnected && !skip(el) && RAW.test(el.textContent)) render(el); };
  new MutationObserver(ms => {
    for (const m of ms) {
      const el = m.type === 'characterData' ? m.target.parentElement : m.target;
      if (!el || skip(el)) continue;
      if (m.type === 'childList' && ![...m.addedNodes].some(n => n.nodeType === 3 || (n.nodeType === 1 && RAW.test(n.textContent)))) continue;
      pending.add(el);
    }
    if (pending.size && !t) t = setTimeout(flush, 30);
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}
export function tex(t, display) {
  try { return window.katex.renderToString(String(t), { throwOnError: false, strict: false, displayMode: !!display, trust: TRUST, macros: MACROS, errorColor: 'var(--bad)' }); }
  catch { return '<code>' + esc(t) + '</code>'; }
}
export function setHTML(el, html) { el.innerHTML = nobr(html); render(el); }

/* ---- glossary: mark symbols in rendered KaTeX ---- */
const norm = s => String(s).replace(/[​⁡-⁤]/g, '').replace(/\s+/g, '');
let GL = null;                 // key -> entry, also an alias map (N_{vc} / N_vc / Nvc)
function gl() {
  if (GL) return GL;
  GL = new Map();
  const g = (ctx.M && ctx.M.glossary) || {};
  for (const [k, v] of Object.entries(g)) {
    const e = Object.assign({ key: k }, v);
    GL.set(k, e);
    const flat = k.replace(/[{}\\]/g, '');
    if (!GL.has(flat)) GL.set(flat, e);
    if (flat.includes('_')) { const nb = flat.replace('_', ''); if (!GL.has('#' + nb)) GL.set('#' + nb, e); }
  }
  return GL;
}
export const glossEntry = k => gl().get(k);
/* Every distinct SYMBOL gets its own colour (12 hues spaced 30deg in OKLCH, odd/even steps also differ in lightness, tokens --v1..--v12), so x and y never look alike.
   Words/terms ('kind: term') keep their concept colour (--h1..--h6). Related symbols (N, N_c, N_vc, Ñ) share one hue on purpose. */
const SYM_HUE = {
  x: 8, y: 2, 'ŷ': 11, yhat: 11, 'θ': 6, theta: 6, 'Θ': 6, 'π': 4, pi: 4, 'α': 10, alpha: 10,
  c: 1, C: 1,   /* class index: red, so it never looks like x (blue) in P(x|y=c); z (also red) lives in other chapters */
  P: 0, p: 0,   /* probability letters stay ink: they are everywhere and would drown the real symbols */
  N: 3, 'Ñ': 3, Ntilde: 3, w: 9, W: 9, b: 5, z: 1, 'σ': 7, sigma: 7, L: 12, LL: 12, 'η': 4, 'λ': 10, V: 12, r: 12, F: 3, R: 8, T: 5, H: 11, 'δ': 2,
};
function symHue(key) {
  /* '\hat y' -> 'yhat', '\tilde N' -> 'Ntilde' (accented symbols keep their own hue, not the bare letter's) */
  const k = String(key).replace(/[{}\\ ]/g, '').replace(/^(hat|tilde)(.+)$/, '$2$1');
  const base = k.split('_')[0].split(/\s/)[0];
  if (k in SYM_HUE) return SYM_HUE[k];
  if (base in SYM_HUE) return SYM_HUE[base];
  let h = 0; for (const ch of base) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return (h % 12) + 1;
}
export function hueOf(entry) {
  if (entry && entry.key && entry.kind !== 'term') { const h = symHue(entry.key); return h ? `v${h}` : null; }
  const c = entry && entry.concept && ctx.M && ctx.M.concepts && ctx.M.concepts[entry.concept];
  return c && c.hue ? `h${((c.hue - 1) % 6) + 1}` : null;
}

function mark(el, key, entry, seen) {
  el.classList.add('tm'); el.dataset.g = key;
  const h = hueOf(entry); if (h) el.classList.add('k-' + h);
  el.setAttribute('role', 'button');
  el.tabIndex = seen.has(key) ? -1 : 0; seen.add(key);      // one tab stop per symbol per block
  el.setAttribute('aria-label', `${key}: ${String(entry.kind || '')}`);
}

export function annotate(root) {
  const G = gl(); if (!G.size) return;
  for (const kh of $$('.katex-html', root)) {
    if (kh.dataset.ann) continue; kh.dataset.ann = '1';
    const blk = kh.closest('[data-block],[data-q],.tip,.railcard,.thread') || root;
    const seen = blk.__seen || (blk.__seen = new Set());
    /* 0) accented symbols: \hat y -> 'ŷ' or '\hat y'; \tilde N -> 'Ñ' or '\tilde N'. The whole accent is the term, not the bare letter. */
    for (const ac of $$('.mord.accent', kh)) {
      if (ac.classList.contains('tm')) continue;
      const body = ac.querySelector('.accent-body');
      const baseEl = [...ac.querySelectorAll('.mord')].find(m => !m.closest('.accent-body') && !m.firstElementChild);
      if (!body || !baseEl) continue;
      const b0 = norm(baseEl.textContent), mk = norm(body.textContent);
      const kind = /[\^ˆ̂]/.test(mk) ? 'hat' : /[~˜̃]/.test(mk) ? 'tilde' : null; if (!kind || !b0) continue;
      const composed = (b0 + (kind === 'hat' ? '̂' : '̃')).normalize('NFC');
      const e = G.get(composed) || G.get(`\\${kind} ${b0}`) || G.get(`${kind}${b0}`);
      if (e) mark(ac, e.key, e, seen);
    }
    /* 1) subscripted symbols: <mord><mord>N</mord><msupsub>vc</msupsub></mord> -> 'N_vc' */
    for (const ss of $$('.msupsub', kh)) {
      const outer = ss.parentElement; if (!outer || outer.classList.contains('tm')) continue;
      const base = outer.firstElementChild; if (!base || base === ss) continue;
      const b = norm(base.textContent), sub = norm(ss.textContent);
      if (!b || b.length > 3 || !sub) continue;
      const e = G.get(`${b}_${sub}`) || G.get('#' + b + sub);
      if (e) { mark(outer, e.key, e, seen); outer.dataset.sub = '1'; }
    }
    /* 2) single symbols (leaf .mord / .mop), not inside an already marked term, not tiny sub/superscripts */
    for (const n of $$('.mord, .mop', kh)) {
      if (n.firstElementChild || n.closest('.tm') || n.closest('.msupsub')) continue;
      const t = norm(n.textContent); if (!t || t.length > 3) continue;
      const e = G.get(t); if (e) mark(n, e.key, e, seen);
    }
  }
}

/* wide display formulas: fade + 'scroll' hint */
const HX = '.katex-display, .tip .tt-f, .tblwrap, .derive .dl .eq, .qtbl-wrap, .railcard .rc-f, .msg .m-b pre';
/* wide formulas/tables: only a wrapper whose content is really wider scrolls (horizontally); everything else stays
   overflow:visible, so a formula that fits can never be scrolled vertically or clipped. Reads first, then writes. */
export function markScroll(root = document) {
  const els = [...(root.matches && root.matches(HX) ? [root] : []), ...$$(HX, root)];
  const wide = els.map(el => el.scrollWidth > el.clientWidth + 2);
  els.forEach((el, i) => {
    el.classList.toggle('hx-on', wide[i]);
    if (!el.classList.contains('katex-display')) return;
    const k = el, sc = wide[i]; k.classList.toggle('scrolls', sc); const p = k.parentElement; p.classList.toggle('fx-hint', sc);
    const end = () => { const e = k.scrollLeft + k.clientWidth >= k.scrollWidth - 2; k.classList.toggle('at-end', e); p.classList.toggle('fx-end', e); };
    if (sc && !k._fx) { k._fx = 1; k.addEventListener('scroll', end, { passive: true }); }
    if (!sc && k.scrollLeft) k.scrollLeft = 0;
    end();
  });
}

export function waitKatex() {
  return new Promise(res => {
    let n = 0;
    (function poll() {
      if (window.katex && window.renderMathInElement) return res(true);
      if (++n > 80) { console.warn('KaTeX did not load; showing raw TeX'); window.renderMathInElement = () => { }; window.katex = { renderToString: t => esc(t) }; return res(false); }
      setTimeout(poll, 50);
    })();
  });
}
