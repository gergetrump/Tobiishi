/* ONE notification queue: one toast at a time, never while another overlay is open. */
import { $, ctx } from './util.js';

const NQ = []; let NC = null, NT = 0;
const el = () => $('#toast');
function busy() {
  return $('#tip').classList.contains('show') || $('#pacePop').classList.contains('show') || $('#railCard').classList.contains('show')
    || !!document.querySelector(':popover-open') || $('#peek').open || $('#fbView').open || $('#backPill').classList.contains('show'); 
}
export function notify(o) { if (o.key && ((NC && NC.key === o.key) || NQ.some(x => x.key === o.key))) return; NQ.push(o); pump(); }
function pump() {
  if (NC || !NQ.length) return;
  if (busy()) { clearTimeout(NT); NT = setTimeout(pump, 700); return; }
  NC = NQ.shift(); $('#toastTxt').textContent = NC.msg; const b = $('#toastBtn'); b.hidden = !NC.btn;
  if (NC.btn) { b.textContent = NC.btn; b.onclick = () => { const f = NC && NC.fn; done(); if (f) f(); }; } else b.onclick = null;
  el().dataset.key = NC.key || ''; el().classList.add('show'); clearTimeout(NT); NT = setTimeout(done, NC.ttl || 4000);
}
function done() { clearTimeout(NT); el().classList.remove('show'); NC = null; setTimeout(pump, 260); }
export function drop(keys) { for (let i = NQ.length - 1; i >= 0; i--) if (keys.includes(NQ[i].key)) NQ.splice(i, 1); if (NC && keys.includes(NC.key)) done(); }
export const toast = msg => notify({ msg, ttl: 3500 });
export const notices = () => ({ current: NC && NC.key, queued: NQ.map(x => x.key) });
ctx.toast = toast;
