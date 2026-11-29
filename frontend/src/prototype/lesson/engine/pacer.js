/* Pacer line + active-time clock (bound to the manifest's plannedMin):
   head = how far the learner has read/answered (in plan minutes), ghost = where the plan says the learner should be (elapsed minutes),
   idle auto-stop (setting), ahead/behind labels, pace popover with per-chapter plan vs actual. */
import { $, $$, esc, ctx, clockStr, fmtMin, mmss, now, RM, topVis, chTitle } from './util.js';
import { save, rec } from './store.js';
import { eff } from './lessons.js';
import { notify, drop } from './notify.js';
import { render } from './math.js';
import * as A from './attention.js';

let geomCache = null;
const pacer = () => $('#pacer');
export function geom() {
  const lesson = $('#lesson'); const lt = lesson.getBoundingClientRect().top + scrollY;
  const g = ctx.units.map(u => { const r = u.el.getBoundingClientRect(); return { top: r.top + scrollY - lt, h: Math.max(1, r.height) }; });
  geomCache = { lt, g, H: lesson.offsetHeight }; return geomCache;
}
export function pmToPx(pm) {
  const G = geomCache || geom(), U = ctx.units; if (!U.length) return 0; pm = Math.max(0, Math.min(ctx.planTotal, pm));
  for (let i = 0; i < U.length; i++) { const s = U[i]; if (pm <= s.start + s.plan || i === U.length - 1) return G.g[i].top + Math.min(1, (pm - s.start) / (s.plan || 1)) * G.g[i].h; }
  return 0;
}
export function pxToPm(px) {
  const G = geomCache || geom(), U = ctx.units; if (!U.length) return 0;
  if (px <= G.g[0].top) return 0;
  for (let i = 0; i < U.length; i++) { const g = G.g[i]; if (px < g.top + g.h) return U[i].start + Math.max(0, (px - g.top) / g.h) * U[i].plan; }
  return ctx.planTotal;
}
const S = () => ctx.S;
export const elMin = () => S().clock.elapsedMs / 60000;
export const gap = () => S().progress - elMin();
export function mode() { if (!S().clock.running) return 'paused'; const g = gap(); if (g >= 1) return 'ahead'; if (g > -2) return 'ontime'; if (g > -6) return 'behind'; return 'far'; }
export function gapWords() {
  const c = S().clock, g = gap(); if (!c.started) return 'not started'; if (!c.running) return 'paused';
  return g >= 1 ? `${fmtMin(g)} min ahead` : g > -1 ? 'on time' : `${fmtMin(-g)} min behind`;
}
export const fmtGap = g => { const r = Math.round(g); return r === 0 ? '±0 min' : (r > 0 ? '+' : '−') + Math.abs(r) + ' min'; };
export function budgetLine() {   // for the tutor: where the learner is against the plan
  const e = Math.floor(elMin()), T = Math.round(ctx.planTotal), g = gap(), m = mode();
  const st = !S().clock.started ? 'clock not started' : m === 'paused' ? 'clock paused' : g >= 1 ? `${fmtMin(g)} min ahead` : g > -1 ? 'on time' : `${fmtMin(-g)} min behind`;
  return `Time: ${e} of ${T} min (core plan) used, ${st}; engaged with (dwell-credited reading + answered questions) ${Math.floor(S().progress)} min of the plan.`;
}

let readUnit = null, setTouch = { unit: null, t: 0 };
export function touchSet(unitId) { setTouch = { unit: unitId, t: performance.now() }; }
const timeUnitNow = () => (setTouch.unit && performance.now() - setTouch.t < 60000) ? setTouch.unit : readUnit;
export function trackProgress() {
  const G = geomCache || geom(); if (!ctx.units.length) return;
  const line = scrollY + innerHeight * 0.42 - G.lt;
  /* progress no longer follows scrolling (attention.js credits dwell + answers); this only tracks the block for time attribution */
  const i = G.g.findIndex(g => line >= g.top && line < g.top + g.h); if (i >= 0) readUnit = ctx.units[i].id;
}
export const creditSet = setId => A.creditSet(setId);

let lastMode = '', labT = 0;
function showLab(ms) { const l = $('#pLab'); l.classList.add('show'); clearTimeout(labT); if (ms) labT = setTimeout(() => l.classList.remove('show'), ms); }
function hideLab() { clearTimeout(labT); labT = setTimeout(() => $('#pLab').classList.remove('show'), 300); }
/* skipped questions -> 2px notches in the top hairline's fill, at the item's place on the plan scale (same scale as the head:
   (set start + set plan x (i + 0.5)/items) / core minutes). Only skipped items; never lessons, known blocks or unanswered items.
   Repainted only when the set of skips (or the setting) changes. */
let gapSig = '';
export function hairGaps() {
  const T = ctx.planTotal || 1, out = [];
  for (const u of ctx.units) {
    const s = ctx.sets[u.id]; if (!s || !(u.plan > 0)) continue;
    const its = (s.set.items || []).map(eff);
    its.forEach((it, i) => { if (rec(it.id).st === 'skipped') out.push({ id: it.id, pos: Math.min(1, (u.start + u.plan * (i + 0.5) / its.length) / T) }); });
  }
  return out;
}
function paintHairGaps() {
  const el = document.querySelector('#topLine .tl-gaps'); if (!el) return;
  const on = S().ui.hairGaps !== false; const gaps = on ? hairGaps() : [];
  const sig = (on ? '1' : '0') + gaps.map(g => g.pos.toFixed(5)).join(','); if (sig === gapSig) return; gapSig = sig;
  el.hidden = !gaps.length;
  el.style.backgroundImage = gaps.map(g => { const p = (g.pos * 100).toFixed(4); return `linear-gradient(90deg,transparent calc(${p}% - 1px),var(--tl-track) calc(${p}% - 1px) calc(${p}% + 1px),transparent calc(${p}% + 1px))`; }).join(',') || 'none';
}
export function paintPacer() {
  if (!ctx.units.length) return;
  const T = ctx.planTotal, head = ctx.devProgress != null ? pmToPx(S().progress) : A.frontier().px, ghost = pmToPx(Math.min(elMin(), T)), m = mode(), pc = pacer();
  pc.className = 'pacer m-' + m;
  $('#pFill').style.transform = `scaleY(${Math.max(1, head)})`;
  $('#pHead').style.transform = `translateY(${head}px)`;
  const pr = pc.getBoundingClientRect(), topH = topVis();
  const vt = topH - pr.top + 18, vb = innerHeight - pr.top - 18; let gy = ghost, off = '';
  if (gy < vt) { gy = vt; off = 'up'; } else if (gy > vb) { gy = vb; off = 'down'; }
  const gh = $('#pGhost'); gh.style.transform = `translateY(${gy}px)`; if (gh.dataset.off !== off) gh.dataset.off = off; gh.hidden = !S().clock.started;
  const a = Math.min(head, ghost), b = Math.max(head, ghost);
  const gp = $('#pGap'); gp.style.transform = `translateY(${a}px)`; gp.style.height = (S().clock.started ? Math.max(0, b - a) : 0) + 'px';
  const lab = $('#pLab'); lab.style.transform = `translateY(${head}px)`;
  const lk = $('#pLook'), lp = A.lookPx(); if (lk) { lk.hidden = lp == null; if (lp != null) lk.style.transform = `translateY(${lp}px)`; }
  /* compact label that fits the gutter beside the head (never over the prose); words in the top bar + popover */
  const r = Math.round(gap());
  const lt = m === 'paused' ? (S().clock.started ? 'II' : '–') : (r === 0 ? '±0′' : (r > 0 ? '+' : '−') + Math.abs(r) + '′');
  if (lab.textContent !== lt) lab.textContent = lt;
  lab.title = gapWords();
  const gw = $('#clockGap'); if (gw) { const w = gapWords(); if (gw.textContent !== w) gw.textContent = w; gw.dataset.m = m; }
  if (m !== lastMode) { if (lastMode) showLab(2000); lastMode = m; }
  paintHairGaps();
  const tl = $('#topLine');   // 3px hairline under / instead of the top bar: progress fill + plan ghost, coloured by pace
  if (tl) { tl.style.setProperty('--hp', Math.min(1, S().progress / (T || 1)).toFixed(4)); tl.style.setProperty('--hg', Math.min(1, elMin() / (T || 1)).toFixed(4)); tl.dataset.started = S().clock.started ? '1' : '0'; const cls = 'top-line m-' + m; if (tl.className !== cls) tl.className = cls; tl.title = gapWords(); }
  const ct = `${Math.floor(elMin())} / ${Math.round(T)} min`; if ($('#clockT').textContent !== ct) $('#clockT').textContent = ct;
  const ic = $('#clockBtn use'); const want = S().clock.running ? '#i-pause' : '#i-play';
  if (ic.getAttribute('href') !== want) { ic.setAttribute('href', want); $('#clockBtn').setAttribute('aria-label', (S().clock.running ? 'Pause' : 'Start') + ' clock (p)'); }
  if ($('#pacePop').classList.contains('show')) fillPace();
}

let pauseOffered = false, lastAct = performance.now(), lastTick = performance.now(), secTick = 0;
export function setRunning(on, by) {
  const c = S().clock; c.running = on; c.pausedBy = on ? null : (by || 'user'); if (on) c.started = true; lastAct = performance.now();
  pauseOffered = false; save(); paintPacer(); if (on) drop(['idle', 'start', 'resume']);
}
export const idleNow = ms => { lastAct = performance.now() - ms; };
let offerT = 0;
function activity(e) {
  if (e && e.type === 'keydown' && (e.key === 'Unidentified' || !e.key)) return;   // headless tools can emit endless synthetic keydowns
  lastAct = performance.now();
  if (!S().clock.running && S().clock.started && !offerT) offerT = setTimeout(() => { offerT = 0; offerResume(); }, 350);
}
/* first real interaction (answer, hint, tutor message) starts a never-started clock, with a quiet note in the top bar */
export function autoStart(why) {
  const c = S().clock; if (c.started || c.running) return;
  setRunning(true);
  const n = $('#clockNote'); if (n) { n.textContent = 'clock started' + (why ? ' · ' + why : ''); n.classList.add('show'); setTimeout(() => n.classList.remove('show'), 5000); }
}
function tick() {
  const t = performance.now(), dt = t - lastTick; lastTick = t; const c = S().clock;
  if (c.running) {
    c.elapsedMs += dt * ctx.speed;
    const u = timeUnitNow(); if (u) S().secT[u] = (S().secT[u] || 0) + dt * ctx.speed;
    const idleMs = (t - lastAct) * ctx.speed;
    if (c.idleMin && idleMs > c.idleMin * 60000) { setRunning(false, 'idle'); notify({ key: 'idle', msg: `Clock paused after ${c.idleMin} min without activity.`, btn: 'Resume', fn: () => setRunning(true), ttl: 15000 }); }
    A.tick(dt);
    secTick += dt; if (secTick > 5000) { secTick = 0; save(); }
  }
  paintPacer(); if (ctx.dev && ctx.paintDev) ctx.paintDev();
}
function offerResume() {
  const c = S().clock; if (c.running) return;
  if (!c.started) return;   // never started: it starts by itself on the first answer / hint / tutor message
  if (c.pausedBy === 'idle' || pauseOffered) return;
  pauseOffered = true; notify({ key: 'resume', msg: 'Clock paused.', btn: 'Resume', fn: () => setRunning(true), ttl: 8000 });
}

/* pace popover */
let paceHide = 0;
function fillPace() {
  const pop = $('#pacePop'); const g = gap(), m = mode(), e = elMin(), T = ctx.planTotal, c = S().clock;
  const word = m === 'paused' ? (c.started ? 'paused' : 'not started') : g >= 1 ? `${fmtMin(g)} min ahead` : g > -1 ? 'on time' : `${fmtMin(-g)} min behind`;
  const rate = S().progress > 2 && e > 1 ? e / S().progress : 1; const remain = (T - S().progress) * rate; const fin = now() + remain * 60000 / ctx.speed;
  const idle = c.idleMin ? `pauses after ${c.idleMin} min idle` : 'idle pause off';
  /* build once, then update text in place: rebuilding the scrollable table every tick made its scrollbar flash (overlay scrollbars) */
  if (!pop.querySelector('.pp-tbl') || pop.dataset.n !== String(ctx.chapters.length)) {
    const rows = ctx.chapters.map(ch => `<tr><td>${esc(ch.n)} · ${chTitle(ch)}</td><td>${Math.round(+ch.plannedMin || 0)}:00</td><td data-act="${esc(ch.id)}"></td></tr>`).join('');
    pop.innerHTML = `<h5><span class="gapword"></span></h5><div class="pp-sub"></div>`
      + `<div class="pp-tbl"><table><tr><th>Chapter</th><th>plan</th><th>actual</th></tr>${rows}</table></div>`
      + `<div class="pp-row"><span>est. finish</span><span class="pp-fin"></span></div><div class="pp-row"><span>idle</span><span class="pp-idle"></span></div>`;
    pop.dataset.n = String(ctx.chapters.length); render(pop);
  }
  const put = (sel, t) => { const el = pop.querySelector(sel); if (el && el.textContent !== t) el.textContent = t; };
  put('.gapword', word);
  put('.pp-sub', `${Math.floor(e)} of ${Math.round(T)} min used · credited ${Math.floor(S().progress)} min of the plan (reading you dwelt on + answers)`);
  for (const ch of ctx.chapters) { const act = ctx.units.filter(u => u.ch === ch.id).reduce((a, u) => a + (S().secT[u.id] || 0), 0); put(`[data-act="${CSS.escape(ch.id)}"]`, mmss(act)); }
  put('.pp-fin', c.started ? clockStr(fin) : 'start the clock');
  put('.pp-idle', c.running ? idle : (c.pausedBy === 'idle' ? 'auto-paused (idle)' : c.started ? 'paused' : 'not started'));
  const pc = getComputedStyle(pacer()).getPropertyValue('--pc'); if (pop.style.getPropertyValue('--pc') !== pc) pop.style.setProperty('--pc', pc);
}
function showPace(anchor, y) {
  const pop = $('#pacePop'); clearTimeout(paceHide); fillPace();
  const r = anchor.getBoundingClientRect(); const w = pop.offsetWidth, h = pop.offsetHeight; let left, top;
  if (anchor.id === 'pHit') { left = r.right + 8; top = (y ?? (r.top + r.height / 2)) - h / 2; } else { left = r.right - w; top = r.bottom + 8; }
  left = Math.max(12, Math.min(innerWidth - w - 12, left)); top = Math.max(60, Math.min(innerHeight - h - 12, top));
  pop.style.left = left + 'px'; pop.style.top = top + 'px'; pop.classList.add('show');
}
export function hidePace() { paceHide = setTimeout(() => $('#pacePop').classList.remove('show'), 120); }

export function initPacer() {
  $('#clockBtn').onclick = () => setRunning(!S().clock.running, 'user');
  ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach(ev => addEventListener(ev, activity, { passive: true }));
  addEventListener('pointermove', () => { lastAct = performance.now(); }, { passive: true });
  addEventListener('keydown', e => {
    if (e.key !== 'p' || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target; if (t.closest && t.closest('input,textarea,select,[contenteditable]')) return;
    e.preventDefault(); setRunning(!S().clock.running, 'user');
  });
  addEventListener('keydown', e => { if (e.key === 'Escape') hidePace(); });
  $('#pGhost').addEventListener('click', () => { const G = geom(); scrollTo({ top: G.lt + pmToPx(Math.min(elMin(), ctx.planTotal)) - innerHeight * 0.42, behavior: RM() ? 'auto' : 'smooth' }); });
  const pHit = $('#pHit');
  pHit.addEventListener('pointermove', e => { showPace(pHit, e.clientY); showLab(0); });
  pHit.addEventListener('pointerleave', () => { hidePace(); hideLab(); });
  pHit.addEventListener('focus', () => { const h = $('#pHead').getBoundingClientRect(); showPace(pHit, Math.max(80, Math.min(innerHeight - 80, h.top))); showLab(0); });
  pHit.addEventListener('blur', () => { hidePace(); hideLab(); });
  pHit.addEventListener('click', e => showPace(pHit, e.clientY));
  const cTxt = $('#clockTxt');
  cTxt.addEventListener('mouseenter', () => showPace(cTxt)); cTxt.addEventListener('mouseleave', hidePace);
  cTxt.addEventListener('focus', () => showPace(cTxt)); cTxt.addEventListener('blur', hidePace);
  cTxt.addEventListener('click', () => showPace(cTxt));
  $('#pacePop').addEventListener('mouseenter', () => clearTimeout(paceHide)); $('#pacePop').addEventListener('mouseleave', hidePace);
  /* a running clock stays running after a reload; time while the page was closed is never counted (tick uses deltas from load) */
  setInterval(tick, 250);
  addEventListener('scroll', () => { trackProgress(); paintPacer(); }, { passive: true });
  new ResizeObserver(() => { geom(); paintPacer(); if (ctx.placeGlide) ctx.placeGlide(); }).observe($('#lesson'));
}
ctx.autoStart = autoStart; ctx.paintPacer = paintPacer; ctx.budgetLine = budgetLine; ctx.touchSet = touchSet;
