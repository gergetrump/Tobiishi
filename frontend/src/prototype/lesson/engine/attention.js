/* Dwell-weighted credit: progress = what the learner actually engaged with, not how far the learner scrolled.
   - Blocks = pacer units (each lesson block / question set / stub, plan minutes scaled to the chapter's plannedMin).
   - Every 250 ms while the clock runs and the tab is visible, one SAMPLE = the block under the reading line (35% of the
     viewport height), or nothing when the learner scrolls faster than 1.5 viewport heights per second.
   - CANDIDATE (the block the learner is reading) changes only when one block holds >= 75% of the last 8 s of samples AND >= 4 s of
     them (hysteresis + glance filter): a 3-5 s peek at a neighbour never moves it. When a block becomes the candidate,
     its samples still in the window count retroactively, so the first seconds of real reading are not lost.
   - DWELL accrues only for samples on the candidate. Lesson credit = min(1, dwell / (0.35 * planMin * 60)), but 0 until 4 s.
   - Question sets: credit = answered-or-skipped items / items. Each newly answered item also adds 30% of the remaining
     credit to every lesson in its `uses`, if the learner has dwelt there >= 2 s.
   - "I know this" = credit 1 (known). Credit never decreases (except when the learner un-ticks "I know this").
   - HEAD (credited minutes) = sum(planMin * credit). Ahead/behind = head - elapsed active minutes. */
import { ctx } from './util.js';
import { save, rec, DONE } from './store.js';
import { eff } from './lessons.js';

export const CFG = { line: 0.35, windowS: 8, share: 0.75, minDwell: 4, fullFrac: 0.35, fastVh: 1.5, usesShare: 0.3, usesMinDwell: 2, dt: 0.25 };
const S = () => ctx.S;
const store = () => S().credit || (S().credit = {});
export const rc = id => store()[id] || (store()[id] = { dwell: 0, credit: 0, known: false });
let samples = [];            // {t, id, counted}
let candidate = null, look = null, paused = false;
const scrollHist = [];       // {t, y} for speed

const unitOf = id => ctx.units.find(u => u.id === id);
const kind = u => (u && ctx.blocks[u.id] && ctx.blocks[u.id].block.kind) || 'lesson';
export const eff1 = id => { const r = store()[id]; return r ? (r.known ? 1 : r.credit) : 0; };

/* the block under the reading line right now (viewport coordinates) */
export function blockUnderLine() {
  const y = innerHeight * CFG.line;
  for (const u of ctx.units) { const r = u.el.getBoundingClientRect(); if (r.top <= y && r.bottom > y) return u.id; }
  return null;
}
function speedVh(now) {
  scrollHist.push({ t: now, y: scrollY }); while (scrollHist.length && now - scrollHist[0].t > 1) scrollHist.shift();
  const a = scrollHist[0], dt = now - a.t; return dt > 0.2 ? Math.abs(scrollY - a.y) / innerHeight / dt : 0;
}
const lessonCredit = (u, r) => (r.dwell < CFG.minDwell ? 0 : Math.min(1, r.dwell / (CFG.fullFrac * Math.max(0.1, u.plan) * 60)));

/* one sample (id may be null = no attention). t in seconds. */
export function step(id, dt, t) {
  samples.push({ t, id, counted: false });
  while (samples.length && t - samples[0].t >= CFG.windowS) samples.shift();
  look = id;
  const covered = Math.min(CFG.windowS, samples.length * dt);
  const tally = {}; for (const s of samples) if (s.id) tally[s.id] = (tally[s.id] || 0) + dt;
  for (const [bid, sec] of Object.entries(tally)) if (bid !== candidate && sec >= CFG.minDwell && sec >= CFG.share * covered - 1e-9) candidate = bid;
  if (!candidate) return;
  const u = unitOf(candidate); if (!u) return;
  const r = rc(candidate); let add = 0;
  for (const s of samples) if (s.id === candidate && !s.counted) { s.counted = true; add += dt; }
  if (!add) return;
  r.dwell = Math.round((r.dwell + add) * 100) / 100;
  if (kind(u) !== 'qset') r.credit = Math.max(r.credit, lessonCredit(u, r));
}
const active = () => S().clock.running && document.visibilityState !== 'hidden';
/* called by the pacer tick (real time) */
export function tick(dtMs) {
  if (paused || !active() || !ctx.units.length) { look = null; return; }
  const now = performance.now() / 1000, dt = Math.min(1, dtMs / 1000);
  const fast = speedVh(now) > CFG.fastVh;
  step(fast ? null : blockUnderLine(), dt, now);
  recompute();
}
/* question sets: credit from answers; newly answered items lend part of the credit to the lessons they use */
export function creditSet(setId) {
  const s = ctx.sets[setId]; if (!s) return;
  const its = (s.set.items || []).map(eff); if (!its.length) return;
  const done = its.filter(it => DONE.includes(rec(it.id).st));
  const r = rc(setId); r.credit = Math.max(r.credit, done.length / its.length);
  for (const it of done) {
    const a = rec(it.id); if (a.usesCredited) continue; a.usesCredited = true;
    for (const uid of it.uses || []) { const lr = store()[uid]; if (lr && lr.dwell >= CFG.usesMinDwell && !lr.known) lr.credit = Math.min(1, lr.credit + CFG.usesShare * (1 - lr.credit)); }
  }
  recompute(); save(); ctx.paintPacer && ctx.paintPacer(); ctx.paintOutline && ctx.paintOutline();
}
export function setKnown(id, on) {
  const r = rc(id); r.known = !!on;
  if (!on && kind(unitOf(id)) !== 'qset') r.credit = lessonCredit(unitOf(id), r);   // back to what their reading earned
  recompute(); save(); ctx.paintPacer && ctx.paintPacer(); ctx.paintOutline && ctx.paintOutline();
}
/* head in plan minutes; S.progress mirrors it for everything that reads progress */
export function recompute() {
  if (ctx.devProgress != null) { S().progress = ctx.devProgress; return S().progress; }   // ?dev / tests pin the head in minutes
  let m = 0; for (const u of ctx.units) m += (u.plan || 0) * eff1(u.id);
  S().progress = Math.round(Math.min(ctx.planTotal, m) * 1000) / 1000;
  return S().progress;
}
/* pacer: the head sits at the CREDITED frontier = first required block not fully credited (+ its partial credit) */
export function frontier() {
  const lesson = document.getElementById('lesson'); const lt = lesson.getBoundingClientRect().top;
  for (const u of ctx.units) {
    if (!(u.plan > 0) || eff1(u.id) >= 0.999) continue;
    const r = u.el.getBoundingClientRect(); return { px: r.top - lt + eff1(u.id) * r.height, id: u.id };
  }
  return { px: lesson.offsetHeight, id: null };
}
export function lookPx() {
  if (!look || !active()) return null;
  const lesson = document.getElementById('lesson'); return scrollY + innerHeight * CFG.line - (lesson.getBoundingClientRect().top + scrollY);
}
export const attn = {
  get candidate() { return candidate; }, get look() { return look; }, get samples() { return samples.length; },
  pause(on) { paused = !!on; }, reset() { samples = []; candidate = null; look = null; },
  /* synthetic trace for tests / ?dev=1: `seconds` of samples on block `id` (null = looking at nothing); respects the clock */
  feed(id, seconds, opt = {}) {
    if (!active()) return false;
    let t = samples.length ? samples[samples.length - 1].t : 0;
    for (let k = 0; k < Math.round(seconds / CFG.dt); k++) { t += CFG.dt; step(opt.fast ? null : id, CFG.dt, t); }
    recompute(); save(); ctx.paintPacer && ctx.paintPacer(); ctx.paintOutline && ctx.paintOutline(); return true;
  },
  credit: id => ({ ...rc(id), effective: eff1(id) }),
  all: () => JSON.parse(JSON.stringify(store())),
  cfg: CFG,
};
ctx.attn = attn; ctx.creditSet = creditSet; ctx.setKnown = setKnown;
