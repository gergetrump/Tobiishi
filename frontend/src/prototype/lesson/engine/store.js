/* Learner state for the lesson view: one object S, saved through the study API (debounced).
   The API owns persistence (the mock keeps it in localStorage); this module only shapes and syncs the object. */
import { ctx, $, now } from './util.js';
import { api } from '../../api';

const DEF = () => ({
  v: 1, updated: 0,
  items: {},                 // item id -> {tries, solved, firstOk, hintsUsed, last:{t,ans,ok}, t, st, ...ui fields}
  ui: { scroll: null, open: {}, tabs: {}, auto: {}, sidebar: 'open', theme: 'system', xopen: {}, skipped: {}, derive: {}, visits: {} },
  clock: { elapsedMs: 0, running: false, idleMin: 3, pausedBy: null, started: false },
  progress: 0, secT: {},
  credit: {},                // block id -> {dwell (s), credit 0..1, known} (attention.js)
  threads: [],               // tutor threads
  notes: [],                 // pinned tutor notes
  seq: 1,
});

export const store = { lessonId: null, server: 'unknown', lastPush: 0, error: null };
let S = null, saveT = 0, resetting = false;

export function useLesson(lessonId) { store.lessonId = lessonId; }

function normalise(x) {
  const d = DEF(); if (!x || typeof x !== 'object') return d;
  const o = Object.assign(d, x);
  o.ui = Object.assign(DEF().ui, x.ui || {}); o.clock = Object.assign(DEF().clock, x.clock || {});
  for (const k of ['items', 'secT', 'credit']) if (!o[k] || typeof o[k] !== 'object' || Array.isArray(o[k])) o[k] = {};
  for (const k of ['threads', 'notes']) if (!Array.isArray(o[k])) o[k] = [];
  return o;
}

export async function loadState() {
  let saved = null;
  try { saved = await api.loadLessonState(store.lessonId); setServer('ok'); }
  catch (e) { setServer('down', e); }
  S = normalise(saved);
  ctx.S = S;
  addEventListener('pagehide', () => { void push(); });
  return S;
}

export function save() {
  if (!S || resetting) return;
  S.updated = now();
  clearTimeout(saveT); saveT = setTimeout(push, 250);
}
export const saveNow = () => { if (S) { S.updated = now(); return push(); } };

export async function push() {
  if (resetting || !S) return false;
  try { await api.saveLessonState(store.lessonId, JSON.parse(JSON.stringify(trimmed()))); store.lastPush = now(); setServer('ok'); return true; }
  catch (e) { setServer('down', e); return false; }
}
function trimmed() {   // keep stored state small: long tutor histories are cut
  const c = Object.assign({}, S);
  c.threads = S.threads.map(t => (t.msgs && t.msgs.length > 60 ? Object.assign({}, t, { msgs: t.msgs.slice(-60) }) : t));
  return c;
}

function setServer(st, err) {
  store.server = st; store.error = err ? String(err.message || err) : null;
  const b = $('#banner'); if (b) {
    if (st === 'down') { b.hidden = false; b.innerHTML = 'Progress could not be saved. <button type="button" id="bnRetry">Retry</button>'; b.querySelector('#bnRetry').onclick = () => push(); }
    else b.hidden = true;
  }
  const s = $('#setStore'); if (s) s.textContent = st === 'ok' ? 'Progress is saved with your account data (prototype: this device only).' : 'Progress could not be saved.';
}

export async function reset() {
  resetting = true; clearTimeout(saveT);
  try { await api.resetLessonState(store.lessonId); } catch { }
  location.reload();
}

/* per-item record */
export function rec(id) {
  if (!S.items[id]) S.items[id] = { tries: 0, solved: false, firstOk: null, hintsUsed: 0, last: null, t: 0, st: 'todo' };
  return S.items[id];
}
export const DONE = ['correct1', 'correcth', 'skipped', 'missed'];
