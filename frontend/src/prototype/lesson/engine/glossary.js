/* Hover / focus / tap explanation for every marked formula symbol (.tm[data-g]); built from the manifest glossary. */
import { $, esc, ctx, call, topVis } from './util.js';
import { nobr, render, glossEntry, hueOf } from './math.js';

const tip = () => $('#tip');
let tipFor = null, tipHide = 0;

function symHTML(key) {
  const m = String(key).match(/^([^_]+)_\{?([^}]+)\}?$/);
  return m ? `<i>${esc(m[1])}</i><sub>${esc(m[2])}</sub>` : `<i>${esc(key)}</i>`;
}
export function showTip(el) {
  const e = glossEntry(el.dataset.g); if (!e) return; clearTimeout(tipHide);
  if (tipFor && tipFor !== el) tipFor.classList.remove('on');
  tipFor = el; el.classList.add('on');
  const T = tip(); const h = hueOf(e);
  T.className = 'tip'; T.style.setProperty('--hue', h ? `var(--${h})` : 'var(--accent)');
  const concept = e.concept && ctx.M.concepts && ctx.M.concepts[e.concept];
  T.innerHTML = `<div class="tt-h"><span class="dot"></span><span class="tt-f">${symHTML(e.key)}</span><span class="tt-n">${nobr(esc(e.kind || ''))}${concept ? ' · ' + esc(concept.title) : ''}</span></div><div class="tt-x">${nobr(e.text || '')}</div><div class="tt-a"><button class="btn sm" id="tipAsk"><svg width="13" height="13" style="stroke:currentColor;fill:none;stroke-width:1.8"><use href="#i-ask"/></svg>Ask about this</button></div><span class="tt-arrow"></span>`;
  $('#tipAsk').onclick = () => { hideTip(true); call('openThread', el.closest('[data-block],[data-q],.pr') || el, `${e.key} (${e.kind || 'symbol'})`); };
  render($('.tt-x', T)); $('.tt-x', T).querySelectorAll('.tm').forEach(x => { x.classList.remove('tm'); x.removeAttribute('role'); x.removeAttribute('tabindex'); });
  T.style.left = '0px'; T.style.top = '0px';
  const r = el.getBoundingClientRect(), w = T.offsetWidth, hh = T.offsetHeight, vw = innerWidth, topH = topVis();
  const blk = el.closest('.katex-display'); const ar = blk ? blk.getBoundingClientRect() : r;
  let left = r.left + r.width / 2 - w / 2; left = Math.max(12, Math.min(vw - w - 12, left));
  let top = ar.top - hh - 10, below = false;
  if (top < topH + 8) { top = ar.bottom + 10; below = true; }
  T.style.left = left + 'px'; T.style.top = top + 'px';
  T.style.setProperty('--ax', Math.max(14, Math.min(w - 14, r.left + r.width / 2 - left)) + 'px');
  if (below) T.classList.add('below');
  requestAnimationFrame(() => T.classList.add('show'));
}
export function hideTip(now) {
  clearTimeout(tipHide);
  const f = () => { tip().classList.remove('show'); if (tipFor) tipFor.classList.remove('on'); tipFor = null; };
  if (now) f(); else tipHide = setTimeout(f, 140);
}
export const tipOpen = () => tip().classList.contains('show');

export function initGlossary() {
  const T = tip();
  document.addEventListener('pointerover', e => { const t = e.target.closest && e.target.closest('.tm[data-g]'); if (t && e.pointerType !== 'touch') showTip(t); else if (e.target.closest && e.target.closest('#tip')) clearTimeout(tipHide); });
  document.addEventListener('pointerout', e => { const t = e.target.closest && e.target.closest('.tm[data-g],#tip'); if (t && !(e.relatedTarget && e.relatedTarget.closest && (e.relatedTarget.closest('#tip') || e.relatedTarget === t || t.contains(e.relatedTarget)))) hideTip(); });
  document.addEventListener('focusin', e => { const t = e.target.closest && e.target.closest('.tm[data-g]'); if (t) showTip(t); });
  document.addEventListener('focusout', e => { const t = e.target.closest && e.target.closest('.tm[data-g]'); if (t && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('#tip'))) hideTip(); });
  document.addEventListener('click', e => { const t = e.target.closest && e.target.closest('.tm[data-g]'); if (t) { if (!(tipFor === t && T.classList.contains('show'))) showTip(t); } else if (!(e.target.closest && e.target.closest('#tip'))) hideTip(true); });
  addEventListener('scroll', () => { if (tipFor) hideTip(true); }, { passive: true });
  addEventListener('keydown', e => { if (e.key === 'Escape') hideTip(true); });
}
ctx.hideTip = hideTip;
