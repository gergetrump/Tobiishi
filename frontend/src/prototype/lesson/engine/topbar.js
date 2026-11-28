/* Top bar (setting "Top bar": auto-hide | always show; default auto-hide; persisted in book3 progress + a localStorage mirror
   read by index.html before first paint).
   always show: sticky bar that reserves its height (html without .bar-auto, --bar = bar height).
   auto-hide:   the bar is fixed OVER the page and reserves nothing (--bar = 3px). Hidden = slid up so only its 3px pace hairline
                stays, flush at y = 0. It shows while one of these is true: mouse in the top 48px or over the bar, scrolling up
                (until the learner scrolls down again), focus inside the bar, or something it owns / the page is showing is open
                (popover, dialog, pace popover, a notice with a button, the slide viewer). When none is true any
                more it hides again after 400 ms. Transform only: no layout shift. */
import { $, ctx, call } from './util.js';
import { save } from './store.js';

const html = document.documentElement, body = document.body;
const HOT = 48, HIDE_MS = 400;
const R = { hover: false, scrollUp: false };
let last = scrollY, acc = 0, hideT = 0;
const mode = () => ctx.S.ui.topbar || 'auto';
function held() {
  const top = $('.top');
  return !!document.querySelector(':popover-open') || $('#peek').open || $('#fbView').open
    || $('#pacePop').classList.contains('show')
    || (top && top.contains(document.activeElement))
    || ($('#toast').classList.contains('show') && !$('#toastBtn').hidden);
}
export const shouldShow = () => mode() !== 'auto' || R.hover || R.scrollUp || held();
function apply(hidden) {
  if (body.classList.contains('top-hidden') === hidden) return;
  body.classList.toggle('top-hidden', hidden); call('paintPacer');
}
export function update() {
  if (shouldShow()) { clearTimeout(hideT); hideT = 0; apply(false); return; }
  if (body.classList.contains('top-hidden') || hideT) return;
  hideT = setTimeout(() => { hideT = 0; if (!shouldShow()) apply(true); }, HIDE_MS);
}
export const isHidden = () => body.classList.contains('top-hidden');
function applyMode() {
  const auto = mode() === 'auto';
  html.classList.toggle('bar-auto', auto);
  try { localStorage.setItem('study-prototype-bar', auto ? 'auto' : 'always'); } catch { }
  if (!auto) { R.hover = R.scrollUp = false; clearTimeout(hideT); hideT = 0; apply(false); } else update();
  call('paintPacer');
}

export function initTopbar() {
  addEventListener('scroll', () => {
    const y = scrollY, dy = y - last; last = y;
    if (Math.sign(dy) !== Math.sign(acc)) acc = 0;
    acc += dy;
    if (acc < -12 && !R.scrollUp) { R.scrollUp = true; update(); }
    else if (acc > 12 && R.scrollUp) { R.scrollUp = false; update(); }
  }, { passive: true });
  /* hover reveal: only near the top edge OUTSIDE the sidebar column (rail / outline / chevron never trigger it), and only
     after a 120 ms intent delay so crossing the top edge does not flash the bar. Over the shown bar it stays. */
  let intentT = 0;
  const sideRight = () => {
    const sides = [document.querySelector('.side'), document.getElementById('panel'), document.getElementById('sbEdge')];
    let r = 0; for (const el of sides) { if (!el || !el.getClientRects().length) continue; const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || cs.display === 'none') continue; r = Math.max(r, el.getBoundingClientRect().right); }
    return r;
  };
  addEventListener('pointermove', e => {
    const top = $('.top'); const overBar = !isHidden() && top && e.clientY <= top.getBoundingClientRect().bottom && !(e.target.closest && e.target.closest('.side'));
    const inZone = e.clientY <= HOT && e.clientX > sideRight();
    const h = overBar || inZone;
    if (!h) { clearTimeout(intentT); intentT = 0; if (R.hover) { R.hover = false; update(); } return; }
    if (R.hover) return;
    if (overBar) { R.hover = true; update(); return; }
    if (!intentT) intentT = setTimeout(() => { intentT = 0; R.hover = true; update(); }, 120);
  }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { if (R.hover) { R.hover = false; update(); } });
  $('.top').addEventListener('focusin', update);
  $('.top').addEventListener('focusout', () => setTimeout(update, 0));
  document.addEventListener('toggle', () => setTimeout(update, 0), true);
  setInterval(update, 300);   // dialogs / notices that open or close without an event we hear
  applyMode(); paintTopSetting();
}
export function paintTopSetting() {
  const el = $('#topSeg'); if (!el) return;
  el.innerHTML = [['auto', 'auto-hide'], ['always', 'always show']].map(([v, l]) => `<button aria-pressed="${mode() === v}" data-v="${v}">${l}</button>`).join('');
  el.querySelectorAll('button').forEach(b => b.onclick = () => { ctx.S.ui.topbar = b.dataset.v; save(); applyMode(); paintTopSetting(); });
}
/* test hook */
ctx.topbar = { update, shouldShow, isHidden, reasons: R };
ctx.paintTopSetting = paintTopSetting;
