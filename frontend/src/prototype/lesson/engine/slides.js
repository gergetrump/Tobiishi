/* Source links open the slide image in a dialog; plus the "Peek ahead" drawer that lists upcoming chapters' slides. */
import { $, $$, esc, ctx, chTitle } from './util.js';
import { srcLink } from './lessons.js';

export function openSource(src) { fallback(src.img, src.label); }
function fallback(img, label) {
  const d = $('#fbView'); $('#fbImg').src = img; $('#fbImg').alt = label || 'slide'; $('#fbLab').textContent = label || img;
  if (!d.open) d.showModal();
}
export function buildPeek() {
  const cur = ctx.chapters.findIndex(c => ctx.units.some(u => u.ch === c.id && u.id === ctx.activeUnit));
  const ahead = ctx.chapters.slice(Math.max(0, cur + 1));
  $('#pkStrip').innerHTML = ahead.map(ch => {
    const seen = new Set(); const srcs = [];
    for (const b of ch.blocks || []) if (b.source && b.source.img && !seen.has(b.source.img)) { seen.add(b.source.img); srcs.push(b.source); }
    return `<div class="pk-grp"><h6><span>${esc(ch.n)}</span>${chTitle(ch)}</h6><div class="pk-row">${srcs.length ? srcs.map(s => srcLink(s, 'pk-th', `<span class="im"><img src="${esc(s.img)}" alt="${esc(s.alt || s.label || '')}" loading="lazy" width="1200" height="900"></span><span class="cap">${esc(s.label || '')}</span>`)).join('')
      : `<div class="pk-th pk-empty"><span class="im">${ch.optional ? 'Optional chapter' : 'No slide'}: ${(ch.topicsHtml || [])[0] || esc((ch.topics || [])[0] || '') || chTitle(ch)}</span><span class="cap">no slide</span></div>`}</div></div>`;
  }).join('') || '<p class="tray-empty" style="padding:0 18px">You are at the last chapter.</p>';
}
export function initSlides() {
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[data-srcl]'); if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const img = a.getAttribute('href') !== '#' ? a.getAttribute('href') : (a.querySelector('img') || {}).src;
    if (img) fallback(img, a.dataset.label || a.title);
  });
  const peek = $('#peek');
  $('#peekBtn').onclick = () => { buildPeek(); peek.showModal(); };
  $('#pkClose').onclick = () => peek.close();
  peek.addEventListener('click', e => { if (e.target === peek) peek.close(); });
  /* close the modal drawer first, or the slide dialog would open under it */
  addEventListener('click', e => { if (peek.open && e.target.closest && e.target.closest('#peek a[data-srcl]')) peek.close(); }, true);
  $('#fbClose').onclick = () => $('#fbView').close();
  $('#fbView').addEventListener('click', e => { if (e.target === $('#fbView')) $('#fbView').close(); });
}
ctx.openSource = openSource;
