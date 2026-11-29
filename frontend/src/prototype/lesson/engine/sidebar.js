/* Left outline (chapters -> blocks -> question dots) with text-colour progress, rail of chapter numbers with hover cards,
   gliding scroll-spy indicator, collapse to rail. */
import { $, $$, esc, ctx, RM, smooth, call, titleOf, chTitle } from './util.js';
import { save, rec, DONE } from './store.js';
import { tex, render, texPlain } from './math.js';
import { chDomId, blockDomId, setDomId, eff } from './lessons.js';
import { eff1 } from './attention.js';

const body = document.body;
const WIDE = () => innerWidth >= 1500;
/* setting: 'auto' (docked from 1500px), 'open' (docked from 1100px; slim 220px below 1500px: content then ~83% at 1280, the learner's choice),
   'rail' (numbers only). Old saved value 'open' from before this setting existed meant 'auto'. */
const mode = () => (ctx.S.ui.sidebar2 || (ctx.S.ui.sidebar === 'rail' ? 'rail' : 'auto'));
const DOCK = () => { const m = mode(); return m === 'rail' ? false : m === 'open' ? innerWidth >= 1100 : innerWidth >= 1500; };

export function applySidebar() {
  body.classList.toggle('wide-open', DOCK());
  body.classList.toggle('slim-dock', DOCK() && innerWidth < 1500);
  const open = body.classList.contains('wide-open') || body.classList.contains('overlay-open');
  $('#sbToggle').setAttribute('aria-expanded', String(open));
  const e = $('#sbEdge'); if (e) { e.setAttribute('aria-expanded', String(open)); e.setAttribute('aria-label', (open ? 'Collapse the chapter outline to numbers' : 'Expand the chapter outline') + ' ([)'); }
}
/* edge chevron / '[' / top-bar button (mobile): overlay open -> close; docked -> numbers; numbers -> docked from 1100px
   (slim 220px below 1500px, i.e. the 'expanded' setting), overlay below 1100px. The choice is saved. */
export function toggleSidebar() {
  if (body.classList.contains('overlay-open')) body.classList.remove('overlay-open');
  else if (DOCK()) { ctx.S.ui.sidebar2 = 'rail'; save(); }
  else if (innerWidth >= 1100) { ctx.S.ui.sidebar2 = innerWidth >= 1500 ? 'auto' : 'open'; save(); }
  else body.classList.add('overlay-open');
  applySidebar(); setTimeout(placeGlide, 450); call('paintSettings');
}

const unitProg = u => Math.max(0, Math.min(1, (ctx.S.progress - u.start) / (u.plan || 1)));
export function setDone(id) { const s = ctx.sets[id]; return s && (s.set.items || []).map(eff).every(it => DONE.includes(rec(it.id).st)); }
export function chStatus(ch) {
  if (ctx.S.ui.skipped[ch.id]) return { st: 'skipped', fill: 0 };
  /* colour follows CREDIT (attention.js: dwell-credited reading + answered questions + "I know this"), never scroll position */
  const us = ctx.units.filter(u => u.ch === ch.id && u.plan > 0); if (!us.length) return { st: 'later', fill: 0 };
  const tot = us.reduce((a, u) => a + u.plan, 0), got = us.reduce((a, u) => a + u.plan * eff1(u.id), 0);
  const known = us.every(u => ctx.S.credit && ctx.S.credit[u.id] && ctx.S.credit[u.id].known);
  if (got >= tot * 0.995) return { st: known ? 'known' : 'done', fill: 100 };
  if (got > 0) return { st: 'current', fill: Math.round(got / tot * 100) };
  return { st: 'later', fill: 0 };
}
export const requiredItems = ch => (ch.blocks || []).filter(b => b.kind === 'qset' && !b.extra && !b.optional && b.role !== 'warmup').flatMap(b => (b.items || []).filter(it => !it.optional).map(eff));
const unitDom = u => (ctx.blocks[u.id] && ctx.blocks[u.id].block.kind === 'qset') ? setDomId(u.id) : blockDomId(u.id);

export function buildOutline() {
  const ol = $('#outline'); ol.innerHTML = '';
  for (const ch of ctx.chapters) {
    const li = document.createElement('li'); li.className = 'ch'; li.dataset.ch = ch.id;
    const us = ctx.units.filter(u => u.ch === ch.id);
    li.innerHTML = `<a class="ch-a" href="#${chDomId(ch.id)}"><span class="ch-n"><span class="cbar" aria-hidden="true"><i></i></span>${esc(ch.n)}</span><span class="ch-t">${chTitle(ch)}</span><span class="ch-m">${Math.round(+ch.plannedMin || 0)}′</span></a>`;
    const ul = document.createElement('ul'); ul.className = 'concepts';
    ul.innerHTML = us.map(u => {
      const b = ctx.blocks[u.id] && ctx.blocks[u.id].block;
      const dots = b && b.kind === 'qset' ? `<span class="dots" aria-hidden="true">${(b.items || []).map(eff).map(it => `<i data-it="${esc(it.id)}"></i>`).join('')}</span>` : '';
      return `<li class="cp" data-unit="${esc(u.id)}"><a href="#${unitDom(u)}"><span class="cpt">${b ? titleOf(b) : esc(u.title || '')}</span><span class="sub">${b && b.kind === 'qset' ? (b.items || []).length + ' questions · ' : ''}${Math.max(1, Math.round(u.plan))} min</span>${dots}</a></li>`;
    }).join('');
    li.appendChild(ul); ol.appendChild(li);
  }
  $$('.ch-a, .cp a', ol).forEach(a => a.addEventListener('click', () => { if (!DOCK()) body.classList.remove('overlay-open'); applySidebar(); }));
  render(ol);
  const rail = $('#rail'); rail.innerHTML = '';
  for (const ch of ctx.chapters) {
    const b = document.createElement('button'); b.className = 'rnum'; b.dataset.ch = ch.id; b.innerHTML = `<span class="cbar" aria-hidden="true"><i></i></span><span class="lbl">${esc(ch.n)}</span>`;
    b.setAttribute('aria-label', `Chapter ${ch.n}: ${texPlain(ch.h)}`);
    b.addEventListener('mouseenter', () => showRail(b, ch)); b.addEventListener('focus', () => showRail(b, ch));
    b.addEventListener('mouseleave', hideRail); b.addEventListener('blur', hideRail);
    b.onclick = () => { const s = document.getElementById(chDomId(ch.id)); if (s) s.scrollIntoView({ behavior: smooth() }); };
    rail.appendChild(b);
  }
  const btns = $$('.rnum', rail); const ci = Math.max(0, ctx.chapters.findIndex(c => ctx.units.some(u => u.ch === c.id && u.id === ctx.activeUnit)));
  btns.forEach((b, i) => b.tabIndex = i === ci ? 0 : -1);
  rail.addEventListener('keydown', e => {
    const i = btns.indexOf(document.activeElement); if (i < 0) return; let j = null;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') j = Math.min(btns.length - 1, i + 1); if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') j = Math.max(0, i - 1);
    if (e.key === 'Home') j = 0; if (e.key === 'End') j = btns.length - 1; if (j == null) return;
    e.preventDefault(); btns.forEach((b, k) => b.tabIndex = k === j ? 0 : -1); btns[j].focus();
  });
  paintOutline();
}

export function paintOutline() {
  for (const ch of ctx.chapters) {
    const { st, fill } = chStatus(ch);
    const li = $(`.ch[data-ch="${CSS.escape(ch.id)}"]`); const t = li && $('.ch-t', li); const rn = $(`.rnum[data-ch="${CSS.escape(ch.id)}"]`);
    if (t) { t.classList.remove('st-later', 'st-done', 'st-current', 'st-skipped', 'st-known'); t.classList.add('st-' + st); }
    if (t) t.title = st === 'current' ? `${fill}% of the planned time credited (reading you dwelt on + answers)` : st === "done" ? "fully credited" : st === "known" ? "marked as known" : st;
    const act = ctx.units.some(u => u.ch === ch.id && u.id === ctx.activeUnit);
    if (li) li.classList.toggle('open', act);
    if (rn) rn.classList.toggle('active', act);
    /* the only progress mark next to a number: the current chapter's bar, filled from the top by its credited fraction */
    for (const bar of [li && li.querySelector('.ch-n .cbar'), rn && rn.querySelector('.cbar')]) if (bar) { const f = act ? (fill / 100).toFixed(3) : '0'; if (bar.style.getPropertyValue('--f') !== f) bar.style.setProperty('--f', f); }
    if (rn) rn.title = act ? `you are here · ${fill}% of this chapter credited` : '';
  }
  for (const u of ctx.units) {
    const li = $(`.cp[data-unit="${CSS.escape(u.id)}"]`); if (!li) continue; const a = $('.cpt', li); const p = unitProg(u);
    const b = ctx.blocks[u.id] && ctx.blocks[u.id].block;
    let st = 'later', fill = 0;
    if (b && b.kind === 'qset') { const its = (b.items || []).map(eff); const d = its.filter(it => DONE.includes(rec(it.id).st)).length; fill = Math.round(d / Math.max(1, its.length) * 100); st = d === its.length ? 'done' : its.some(it => rec(it.id).st !== 'todo') ? 'current' : 'later'; }
    else { const r = ctx.S.credit && ctx.S.credit[u.id]; const c = eff1(u.id); st = r && r.known ? 'known' : c >= 0.999 ? 'done' : c > 0 ? 'current' : 'later'; fill = Math.round(c * 100); void p; }
    a.classList.remove('st-later', 'st-done', 'st-current', 'st-known'); a.classList.add('st-' + st);
    li.classList.toggle('here', u.id === ctx.activeUnit);
    $$('.dots i', li).forEach(i => { i.className = 's-' + rec(i.dataset.it).st; });
  }
}
export function placeGlide() { /* the gliding marker was removed: the current chapter's bar is the only 'you are here' */ }

const railCard = () => $('#railCard'); let railT = 0;
function showRail(b, ch) {
  clearTimeout(railT); const { st, fill } = chStatus(ch); const RC = railCard();
  const f = (ch.keyFormulas || []).slice(0, 4), tp = (ch.topicsHtml || (ch.topics || []).map(esc)).slice(0, 4);
  RC.innerHTML = `<h4>${esc(ch.n)} · ${chTitle(ch)}</h4><div class="rc-meta">${st === 'done' ? 'fully credited' : st === 'known' ? 'marked as known' : st === 'skipped' ? 'skipped' : st === 'current' ? fill + '% credited' : 'nothing credited yet'} · ${Math.round(+ch.plannedMin || 0)} min planned${ch.optional ? ' · optional' : ''}</div>`
    + `<div class="rc-bar"><i style="transform:scaleX(${fill / 100})"></i></div>`
    + f.map(x => `<div class="rc-f">${tex(x, false)}</div>`).join('')
    + (tp.length ? `<ul>${tp.map(t => `<li>${t}</li>`).join('')}</ul>` : '');
  render(RC);
  const r = b.getBoundingClientRect(); RC.style.left = (r.right + 10) + 'px';
  const h = RC.offsetHeight; RC.style.top = Math.max(60, Math.min(innerHeight - h - 12, r.top - 10)) + 'px';
  $$('.rnum.hot').forEach(x => x.classList.remove('hot')); RC.classList.add('show'); b.classList.add('hot');
}
function hideRail() { clearTimeout(railT); $$('.rnum.hot').forEach(x => x.classList.remove('hot')); railT = setTimeout(() => railCard().classList.remove('show'), 80); }

let io = null;
export function initSidebar() {
  $('#sbToggle').onclick = toggleSidebar;
  $('#sbEdge').onclick = toggleSidebar;
  addEventListener('keydown', e => {
    if (e.key !== '[' || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target; if (t.closest && t.closest('input,textarea,select,[contenteditable]')) return;
    e.preventDefault(); toggleSidebar();
  });
  $('#scrim').onclick = () => { body.classList.remove('overlay-open'); applySidebar(); };
  addEventListener('resize', () => { if (DOCK()) body.classList.remove('overlay-open'); applySidebar(); }, { passive: true });
  addEventListener('keydown', e => { if (e.key === 'Escape') { hideRail(); if (body.classList.contains('overlay-open')) { body.classList.remove('overlay-open'); applySidebar(); } } });
  const visited = new Set();
  io = new IntersectionObserver(es => { es.forEach(e => { if (e.isIntersecting) { ctx.activeUnit = e.target.dataset.unit; const u = ctx.units.find(x => x.id === ctx.activeUnit); if (u && !visited.has(u.ch)) { visited.add(u.ch); const v = ctx.S.ui.visits || (ctx.S.ui.visits = {}); v[u.ch] = (v[u.ch] || 0) + 1; save(); } paintOutline(); placeGlide(); } }); }, { rootMargin: '-38% 0px -58% 0px' });
  ctx.units.forEach(u => io.observe(u.el));
  applySidebar(); buildOutline();
}
ctx.paintOutline = paintOutline; ctx.placeGlide = placeGlide; ctx.applySidebar = applySidebar;
