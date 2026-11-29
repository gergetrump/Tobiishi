/* Small shared helpers + the shared context object (no state logic here). */
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const P = new URLSearchParams(location.search);
export const RM = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const now = () => Date.now();
export const clockStr = t => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export const fmtMin = m => Math.round(m);
export const mmss = ms => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
export const plain = html => { const d = document.createElement('div'); d.innerHTML = html || ''; return d.textContent.replace(/\s+/g, ' ').trim(); };
export const cssId = s => String(s).replace(/[^A-Za-z0-9_-]/g, '_');
export const smooth = () => (RM() ? 'auto' : 'smooth');

/* One shared context: modules register their paint functions here so they can call each other without import cycles. */
export const ctx = {
  M: null,              // the manifest
  S: null,              // the persisted state (store.js)
  units: [],            // pacer units: {id, el, plan, start, ch, kind, title}
  planTotal: 0,
  chapters: [],         // manifest chapters
  blocks: {},           // block id -> {block, chapter}
  items: {},            // item id -> {item, set, chapter}
  sets: {},             // set id -> {set, chapter}
  setOrder: [],
  activeUnit: null,
  dev: P.get('dev') === '1',
  speed: P.get('clock') === 'fast' ? 60 : 1,
};
export const call = (name, ...a) => (typeof ctx[name] === 'function' ? ctx[name](...a) : undefined);
/* how much of the top bar covers the page right now (3px hairline when it is auto-hidden) */
export const topVis = () => document.body.classList.contains('top-hidden') ? 3 : (document.querySelector('.top') || { offsetHeight: 0 }).offsetHeight;
/* manifest rich titles (HTML + $tex$, trusted: built by author/m3v3_manifest.py); plain esc() only as a fallback */
export const titleOf = b => (b && (b.titleHtml || b.hHtml)) || esc((b && (b.title || b.h)) || '');
export const chTitle = ch => (ch && ch.hHtml) || esc((ch && ch.h) || '');
