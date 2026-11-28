/* Settings popover (idle pause, theme, outline) + theme button. Theme is also mirrored to a tiny localStorage key
   so the very first paint (inline script in index.html) uses it. */
import { $, $$, ctx, call } from './util.js';
import { save } from './store.js';

function seg(el, opts, cur, fn) { el.innerHTML = opts.map(o => `<button aria-pressed="${String(o.v) === String(cur)}" data-v="${o.v}">${o.l}</button>`).join(''); $$('button', el).forEach(b => b.onclick = () => fn(b.dataset.v)); }
export function paintSettings() {
  const S = ctx.S;
  seg($('#idleSeg'), [{ v: 1, l: '1′' }, { v: 3, l: '3′' }, { v: 5, l: '5′' }, { v: 10, l: '10′' }, { v: 0, l: 'off' }], S.clock.idleMin, v => { S.clock.idleMin = +v; save(); paintSettings(); });
  seg($('#themeSeg'), [{ v: 'system', l: 'auto' }, { v: 'light', l: 'light' }, { v: 'dark', l: 'dark' }], S.ui.theme, v => setTheme(v));
  seg($('#autoSeg'), [{ v: 'on', l: 'on' }, { v: 'off', l: 'off' }], S.ui.autoExpand === false ? 'off' : 'on', v => { S.ui.autoExpand = v === 'on'; save(); paintSettings(); });
  seg($('#gapSeg'), [{ v: 'on', l: 'on' }, { v: 'off', l: 'off' }], S.ui.hairGaps === false ? 'off' : 'on', v => { S.ui.hairGaps = v === 'on'; save(); call('paintPacer'); paintSettings(); });
  const sbm = S.ui.sidebar2 || (S.ui.sidebar === 'rail' ? 'rail' : 'auto');
  seg($('#sbSeg'), [{ v: 'auto', l: 'auto' }, { v: 'open', l: 'expanded' }, { v: 'rail', l: 'numbers' }], sbm, v => { S.ui.sidebar2 = v; save(); call('applySidebar'); paintSettings(); setTimeout(() => call('placeGlide'), 450); });
}
export function setTheme(v) {
  ctx.S.ui.theme = v; save();
  try { localStorage.setItem('study-prototype-theme', v); } catch { }
  if (v === 'system') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', v);
  paintSettings();
}
function placePop(pop, btn) { pop.addEventListener('beforetoggle', e => { if (e.newState !== 'open') return; const r = btn.getBoundingClientRect(); pop.style.top = (r.bottom + 8) + 'px'; pop.style.right = Math.max(12, innerWidth - r.right) + 'px'; pop.style.left = 'auto'; }); }
export function initSettings() {
  const t = ctx.S.ui.theme; if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme');
  $('#themeBtn').onclick = () => { const d = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; setTheme(d ? 'light' : 'dark'); };
  placePop($('#settings'), $('#setBtn'));
  paintSettings();
}
ctx.paintSettings = paintSettings;
