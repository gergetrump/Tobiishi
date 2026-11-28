/* Lesson view boot: load lesson -> learner state -> render -> wire modules -> restore scroll.
   URL: ?lesson=<lesson id> (required) · ?clock=fast (clock runs 60x) */
import { $, $$, P, ctx, esc } from './util.js';
import { loadState, save, useLesson } from './store.js';
import { waitKatex, markScroll, installTypesetObserver, texPlain } from './math.js';
import { renderBook } from './lessons.js';
import { initGlossary } from './glossary.js';
import { initSidebar, paintOutline, placeGlide } from './sidebar.js';
import { initPacer, geom, trackProgress, paintPacer } from './pacer.js';
import { initQsets } from './qset.js';
import { initTutor } from './tutor.js';
import { initSlides } from './slides.js';
import { initSettings } from './settings.js';
import { initTopbar } from './topbar.js';
import { initListbox } from './listbox.js';
import './notify.js';
import { api } from '../../api';

async function boot() {
  const lessonId = (P.get('lesson') || '').replace(/[^a-z0-9-]/gi, '');
  if (!lessonId) { $('#lesson').innerHTML = '<p class="stub" style="margin-top:48px">No lesson selected. <a href="/prototype.html">Back to the map</a></p>'; return; }
  let M;
  try { M = Object.assign({}, await api.getLesson(lessonId)); }
  catch (e) { $('#lesson').innerHTML = `<p class="stub" style="margin-top:48px">Could not load this lesson (${esc(e.message || e)}). <a href="/prototype.html">Back to the map</a></p>`; return; }
  M.module = M.id;
  ctx.M = M; ctx.lessonId = lessonId;
  useLesson(lessonId);
  await loadState();
  await waitKatex();
  document.title = `${texPlain(M.title)} · Study`;
  $('#crumbT').textContent = (M.goal && M.goal.label) || M.title;
  $('#crumbS').textContent = M.title || '';
  $('#pnHead').textContent = (M.goal && M.goal.label) || 'Chapters';
  $('#footSrc').textContent = M.title;
  initSettings();
  renderBook(M);
  installTypesetObserver();
  (await import('./attention.js')).recompute();
  /* ONE budget everywhere: core = sum of plannedMin of the non-optional chapters (pacer, clock, tutor); optional shown separately */
  $('#goal').textContent = `${(M.goal && M.goal.label || 'Lesson').replace(/ · .*/, '')} · core ${Math.round(ctx.coreMin)} min${ctx.optMin ? ` · optional +${Math.round(ctx.optMin)}` : ''}`;
  $('#goal').title = `Pacer and clock use the core plan (${Math.round(ctx.coreMin)} min = planned minutes of the required chapters). Optional chapters add ${Math.round(ctx.optMin)} min.`;
  initGlossary(); initListbox(); initSidebar(); initTopbar(); initPacer(); initQsets(); initSlides(); initTutor();
  /* Esc closes the top-most overlay explicitly too (native Esc already does for dialogs/popovers; this also covers synthetic keys) */
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const pop = document.querySelector(':popover-open'); if (pop) { pop.hidePopover(); e.preventDefault(); return; }
    for (const d of ['#fbView', '#peek']) { const el = $(d); if (el && el.open) { el.close(); e.preventDefault(); return; } }
  });
  history.scrollRestoration = 'manual';
  const fin = () => { geom(); markScroll(); restoreScroll(); trackProgress(); paintPacer(); paintOutline(); requestAnimationFrame(() => { document.body.classList.add('ready'); placeGlide(); }); };
  const fr = document.fonts && document.fonts.ready ? Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1500))]) : Promise.resolve();
  fr.then(fin);
  let scT = 0; addEventListener('scroll', () => { clearTimeout(scT); scT = setTimeout(() => { ctx.S.ui.scroll = anchorNow(); save(); }, 220); }, { passive: true });
  addEventListener('resize', () => { clearTimeout(window.__mk); window.__mk = setTimeout(() => markScroll(), 200); }, { passive: true });
  ctx.markScroll = markScroll;
}
/* scroll is stored relative to a block row so it survives content above it changing */
const ROWS = () => $$('#lesson .row');
function anchorNow() {
  const topH = $('.top').offsetHeight;
  for (const r of ctx.units.map(u => u.el).concat(ROWS())) { const b = r.getBoundingClientRect(); if (b.bottom > topH + 4 && r.id) return { id: r.id, off: topH - b.top, y: scrollY }; }
  return { y: scrollY };
}
function restoreScroll() {
  const s = ctx.S.ui.scroll; if (!s) return; let y = s.y || 0;
  if (s.id) { const el = document.getElementById(s.id); if (el) y = el.getBoundingClientRect().top + scrollY - $('.top').offsetHeight + (s.off || 0); }
  scrollTo({ top: y, behavior: 'instant' });
}
boot().catch(e => { console.error('boot failed', e); });
