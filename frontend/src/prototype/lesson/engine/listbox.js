/* Custom single-choice listbox (replaces native <select>, whose <option> text cannot hold KaTeX). Accessible:
   button[aria-haspopup=listbox] + a floating ul[role=listbox] with li[role=option]; keys: Enter/Space/ArrowDown open,
   ArrowUp/Down move, Home/End, Enter/Space choose, Escape/Tab close. The chosen index lives in button.dataset.value ('' = none);
   choosing fires a bubbling 'change' event on the button. Options are HTML + $tex$ and are typeset. */
import { esc } from './util.js';
import { nobr, render } from './math.js';

export function listboxHTML({ cls = '', options, value = '', label, attrs = '' }) {
  const v = value === undefined || value === null ? '' : String(value);
  return `<button type="button" class="lbx ${cls}" data-value="${esc(v)}" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(label || 'choose')}" ${attrs} data-opts="${esc(JSON.stringify(options))}"><span class="lbx-v">${v !== '' && options[+v] != null ? nobr(options[+v]) : 'choose…'}</span><svg aria-hidden="true"><use href="#i-down"/></svg></button>`;
}
let pop = null, owner = null, cur = -1;
function ensurePop() {
  if (pop) return pop;
  pop = document.createElement('ul'); pop.className = 'lbx-pop'; pop.id = 'lbxPop'; pop.setAttribute('role', 'listbox'); pop.hidden = true; pop.tabIndex = -1;
  document.body.appendChild(pop);
  pop.addEventListener('mousedown', e => e.preventDefault());
  pop.addEventListener('click', e => { const li = e.target.closest('[role=option]'); if (li) choose(+li.dataset.i); });
  pop.addEventListener('keydown', onKey);
  document.addEventListener('mousedown', e => { if (!pop.hidden && !pop.contains(e.target) && e.target.closest('.lbx') !== owner) close(); }, true);
  addEventListener('scroll', () => { if (!pop.hidden) place(); }, { passive: true });
  return pop;
}
function place() { const r = owner.getBoundingClientRect(); const h = pop.offsetHeight; let top = r.bottom + 4; if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 4); pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left)) + 'px'; pop.style.top = top + 'px'; pop.style.minWidth = r.width + 'px'; }
function paintCur() { [...pop.children].forEach((li, i) => { li.setAttribute('aria-selected', String(i === cur)); li.classList.toggle('cur', i === cur); }); const li = pop.children[cur]; if (li) { pop.setAttribute('aria-activedescendant', li.id); li.scrollIntoView({ block: 'nearest' }); } }
export function open(btn) {
  ensurePop(); owner = btn; const opts = JSON.parse(btn.dataset.opts || '[]');
  pop.innerHTML = opts.map((o, i) => `<li role="option" id="lbx-o-${i}" data-i="${i}">${nobr(o)}</li>`).join('');
  render(pop); pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); btn.setAttribute('aria-controls', 'lbxPop');
  cur = btn.dataset.value === '' ? 0 : +btn.dataset.value; place(); paintCur(); pop.focus({ preventScroll: true });
}
export function close(refocus = true) {
  if (!pop || pop.hidden) return; pop.hidden = true; if (owner) { owner.setAttribute('aria-expanded', 'false'); if (refocus) owner.focus({ preventScroll: true }); } owner = null;
}
function choose(i) {
  const btn = owner; if (!btn) return; const opts = JSON.parse(btn.dataset.opts || '[]');
  btn.dataset.value = String(i); const v = btn.querySelector('.lbx-v'); v.innerHTML = nobr(opts[i]); render(v);
  close(); btn.dispatchEvent(new Event('change', { bubbles: true }));
}
function onKey(e) {
  const n = pop.children.length;
  if (e.key === 'ArrowDown') { e.preventDefault(); cur = Math.min(n - 1, cur + 1); paintCur(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); cur = Math.max(0, cur - 1); paintCur(); }
  else if (e.key === 'Home') { e.preventDefault(); cur = 0; paintCur(); }
  else if (e.key === 'End') { e.preventDefault(); cur = n - 1; paintCur(); }
  else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); choose(cur); }
  else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  else if (e.key === 'Tab') close(false);
}
export function initListbox() {
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.lbx'); if (!b) return; e.preventDefault(); if (owner === b && pop && !pop.hidden) close(); else open(b); });
  document.addEventListener('keydown', e => { const b = e.target.closest && e.target.closest('.lbx'); if (!b || !(e.key === 'ArrowDown' || e.key === ' ' || (e.key === 'Enter' && b.dataset.value === ''))) return; e.preventDefault(); e.stopPropagation(); open(b); }, true);
}
export const cellValue = c => (c.classList.contains('lbx') ? c.dataset.value : c.value);
