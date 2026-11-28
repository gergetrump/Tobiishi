/* Renders the manifest into the reading column: chapter sections, lesson rows (prose + margin), question-set rows.
   Builds the pacer units (one per block) with planned minutes scaled to each chapter's plannedMin. */
import { $, $$, esc, ctx, cssId, plain, titleOf, chTitle } from './util.js';
import { nobr, render } from './math.js';
import { save } from './store.js';

export const blockDomId = id => 'b-' + cssId(id);
export const setDomId = id => 's-' + cssId(id);
export const chDomId = id => 'ch-' + cssId(id);

function words(html) { return plain(html).split(' ').filter(Boolean).length; }

export function srcLink(src, cls, inner) {
  if (!src) return '';
  const label = esc(src.label || `p.${src.page}`);
  if (src.doc) return `<a class="${cls}" href="#" data-doc="${esc(src.doc)}" data-page="${+src.page || 1}" ${src.item ? `data-doc-item="${esc(src.item)}"` : ''} data-srcl="1" title="Open ${label}">${inner}</a>`;
  return `<a class="${cls}" href="${esc(src.img)}" data-srcl="1" data-label="${label}" title="Open ${label}">${inner}</a>`;
}
const slideChip = src => srcLink(src, 'chip', `<svg><use href="#i-slide"/></svg>${esc(shortLabel(src))}`);
export const shortLabel = s => (s.kind === 'exam' ? 'Exam ' : 'Slide ') + (s.lec ? s.lec + ' ' : '') + 'p.' + s.page;

/* rep items with variants: show variants[(seed + visit) % n], visit = how many sessions the learner has opened this chapter before;
   progress is recorded under '<item id>@<variant id>'. Fixed for the whole page session. */
const effCache = new Map();
export function eff(it) {
  if (!it || !Array.isArray(it.variants) || !it.variants.length) return it;
  if (effCache.has(it.id)) return effCache.get(it.id);
  const ch = ctx.items[it.id] && ctx.items[it.id].chapter; const visits = (ctx.visits0 || {})[ch && ch.id] || 0;
  const n = (it.pick && it.pick.n) || it.variants.length; const v = it.variants[(((it.pick && it.pick.seed) || 0) + visits) % n] || it.variants[0];
  const e = Object.assign({}, it, { id: `${it.id}@${v.id}`, baseId: it.id, variantId: v.id, q: v.q || it.q });
  effCache.set(it.id, e); return e;
}
export function index(M) {
  ctx.chapters = M.chapters || [];
  ctx.blocks = {}; ctx.items = {}; ctx.sets = {}; ctx.setOrder = []; effCache.clear();
  ctx.visits0 = Object.assign({}, ctx.S.ui.visits || {});
  for (const ch of ctx.chapters) for (const b of ch.blocks || []) {
    ctx.blocks[b.id] = { block: b, chapter: ch };
    if (b.kind === 'sketch') continue;
    if (b.kind === 'qset') {
      ctx.sets[b.id] = { set: b, chapter: ch }; ctx.setOrder.push(b.id);
      for (const it of b.items || []) ctx.items[it.id] = { item: it, set: b, chapter: ch };
    }
  }
}

/* sanitise-light: the manifest html is ours (authored), but strip scripts/handlers defensively */
function clean(html) {
  const t = document.createElement('template'); t.innerHTML = html || '';
  t.content.querySelectorAll('script,style,iframe,object,embed').forEach(n => n.remove());
  t.content.querySelectorAll('*').forEach(n => { [...n.attributes].forEach(a => { if (/^on/i.test(a.name) || (/^(href|src)$/i.test(a.name) && /^\s*javascript:/i.test(a.value))) n.removeAttribute(a.name); }); });
  t.content.querySelectorAll('table').forEach(tb => { if (!tb.parentElement || !tb.parentElement.classList.contains('tblwrap')) { const w = document.createElement('div'); w.className = 'tblwrap'; tb.replaceWith(w); w.appendChild(tb); } });
  t.content.querySelectorAll('.v2derive').forEach(n => n.classList.add('derive'));
  t.content.querySelectorAll('.v2dl, .derive > .line').forEach(n => n.classList.add('dl'));
  return t.innerHTML;
}
export const cleanHTML = clean;

export function lessonRow(b) {
  const mg = [];
  if (b.source && b.source.img) {
    const marks = (b.source.marks || []).map(m => `<span class="smk" style="left:${+m.x}%;top:${+m.y}%">${esc(m.n)}</span>`).join('');
    mg.push(`<figure class="mslide">${srcLink(b.source, 'ms-a', `<span class="ms-box"><img src="${esc(b.source.img)}" alt="${esc(b.source.alt || b.source.label || 'slide')}" loading="lazy" width="1200" height="900">${marks}</span>`)}<figcaption>${esc(b.source.label || '')}</figcaption></figure>`);
  }
  if (b.why) mg.push(`<div class="note why"><span class="nk">why it matters</span>${nobr(b.why)}</div>`);
  return `<div class="row blk" id="${blockDomId(b.id)}" data-unit="${esc(b.id)}">
    <div class="pr"><h3 class="blk-h">${nobr(titleOf(b))}${b.skippable || b.badge ? `<span class="opt-tag">${esc(b.badge || 'optional')}</span>` : ''}<button class="chip know" type="button" data-know="${esc(b.id)}" aria-pressed="false" title="Counts this block as done without reading it">I know this</button></h3>${b.gist ? `<p class="lead">${nobr(b.gist)}</p>` : ''}<div class="lc" data-block="${esc(b.id)}"></div></div>
    <div class="mg">${mg.join('')}</div></div>`;
}

export function renderBook(M) {
  index(M);
  const art = $('#lesson');
  const core = ctx.chapters.filter(c => !c.optional).reduce((a, c) => a + (+c.plannedMin || 0), 0), opt = ctx.chapters.filter(c => c.optional).reduce((a, c) => a + (+c.plannedMin || 0), 0);
  const lecs = [...new Set(ctx.chapters.map(c => c.lec).filter(Boolean))];
  let h = `<header class="ch-head row" id="top"><div class="pr"><p class="kicker">${esc(lecs.join(' · ') || 'Lesson')} · ${ctx.chapters.length} chapters · core ${Math.round(core)} min${opt ? ` · optional +${Math.round(opt)}` : ''}</p><h1>${nobr(esc(M.title || M.module))}</h1></div><div class="mg"></div></header>`;
  for (const ch of ctx.chapters) {
    const srcs = []; const seenP = new Set();
    for (const b of ch.blocks || []) if (b.source && b.source.img && !seenP.has(b.source.img)) { seenP.add(b.source.img); srcs.push(b.source); }
    const skipped = ctx.S.ui.skipped[ch.id];
    h += `<section class="sec${skipped ? ' skipped' : ''}" id="${chDomId(ch.id)}" data-ch="${esc(ch.id)}">
      <div class="row sec-h"><div class="pr"><h2><span class="sec-n">${esc(ch.n)}</span>${nobr(chTitle(ch))}</h2>
        ${srcs.length ? `<div class="chips">${srcs.slice(0, 6).map(slideChip).join('')}</div>` : ''}
        ${ch.optional ? `<div class="ch-opt"><button class="btn sm quiet ch-skip" data-ch="${esc(ch.id)}">${skipped ? 'Skipped · undo' : 'Optional · skip this chapter'}</button></div>` : ''}
      </div><div class="mg"><span class="plan">${esc(ch.lec || '')}${ch.lec ? ' · ' : ''}${ch.optional ? 'optional · ' : ''}planned ${+ch.plannedMin || 0} min</span></div></div>`;
    if (!(ch.blocks || []).length) h += `<div class="row blk" id="${blockDomId(ch.id + '.stub')}" data-unit="${esc(ch.id)}.stub"><div class="pr"><div class="stub">This chapter has no content in this manifest yet.</div></div><div class="mg"></div></div>`;
    for (const b of ch.blocks || []) {
      if (b.kind === 'sketch') { h += `<div class="row sketch" id="sk-${esc(cssId(b.id))}"><div class="pr">${clean(b.html || '')}</div><div class="mg"></div></div>`; continue; }
      if (b.kind === 'qset') h += `<div class="row wide blk" id="${setDomId(b.id)}" data-unit="${esc(b.id)}" data-setrow="${esc(b.id)}"><div class="pr" data-qset="${esc(b.id)}"></div><div class="mg-under"></div></div>`;
      else h += lessonRow(b);
    }
    h += `</section>`;
  }
  art.innerHTML = h;
  art.removeAttribute('aria-busy');
  // fill lesson html, then typeset
  for (const id of Object.keys(ctx.blocks)) if (ctx.blocks[id].block.kind === 'lesson' || !ctx.blocks[id].block.kind) fillBlock(id);
  render($('#top'));
  $$('.sec-h, .mg, .lead, .blk-h', art).forEach(el => render(el));
  $$('.chip.know', art).forEach(b => {
    const id = b.dataset.know; const known = () => !!(ctx.S.credit && ctx.S.credit[id] && ctx.S.credit[id].known);
    const paint = () => { b.setAttribute('aria-pressed', String(known())); b.textContent = known() ? 'known ✓' : 'I know this'; };
    paint(); b.onclick = () => { ctx.setKnown && ctx.setKnown(id, !known()); paint(); };
  });
  $$('.ch-skip', art).forEach(b => b.onclick = () => { const id = b.dataset.ch; ctx.S.ui.skipped[id] = !ctx.S.ui.skipped[id]; save(); const sec = b.closest('.sec'); sec.classList.toggle('skipped', !!ctx.S.ui.skipped[id]); b.textContent = ctx.S.ui.skipped[id] ? 'Skipped · undo' : 'Optional · skip this chapter'; ctx.paintOutline && ctx.paintOutline(); });
  buildUnits();
}

/* the html a block shows now */
export function blockHTML(id) {
  const b = ctx.blocks[id] && ctx.blocks[id].block;
  return b ? clean(b.html) : '';
}
export function fillBlock(id) {
  const el = document.querySelector(`[data-block="${CSS.escape(id)}"]`); if (!el) return;
  el.innerHTML = nobr(blockHTML(id));
  render(el);
  wireDerive(el, id);
  wireDetails(el, id);
}
/* reveal-by-line derivations: first line shown, a button reveals the next (count persisted) */
function wireDerive(el, id) {
  $$('.derive', el).forEach((d, k) => {
    const lines = $$(':scope > .dl', d); if (lines.length < 2) return;
    const key = id + ':' + k; const shown = () => Math.max(1, ctx.S.ui.derive[key] || 1);
    let more = d.querySelector(':scope > .dl-more');
    if (!more) { more = document.createElement('button'); more.className = 'btn sm dl-more'; d.appendChild(more); }
    const paint = () => { const n = shown(); lines.forEach((l, i) => l.hidden = i >= n); more.hidden = n >= lines.length; more.textContent = `Next line (${n} of ${lines.length})`; };
    more.onclick = () => { ctx.S.ui.derive[key] = shown() + 1; save(); paint(); const l = lines[shown() - 1]; if (l) l.scrollIntoView({ block: 'nearest' }); };
    $$('.v2hint', d).forEach(x => x.remove());
    paint();
  });
}
function wireDetails(el, id) {
  $$('details', el).forEach((d, k) => {
    const key = id + ':d' + k; if (ctx.S.ui.xopen[key]) d.open = true;
    d.addEventListener('toggle', () => { ctx.S.ui.xopen[key] = d.open; save(); });
  });
}

/* pacer units: one per block row; minutes scaled so each chapter sums to its plannedMin */
export function buildUnits() {
  const units = [];
  for (const ch of ctx.chapters) {
    const rows = $$(`#${chDomId(ch.id)} [data-unit]`);
    const raw = rows.map(r => {
      const id = r.dataset.unit, bk = ctx.blocks[id];
      if (!bk) return 1;
      const b = bk.block;
      if (b.kind === 'qset') return (b.extra || b.optional) ? 0.001 : (+b.minutes || 1.5 * (b.items || []).length || 2);   // extra/optional sets carry no core minutes
      return Math.max(0.5, words(blockHTML(id)) / 150);
    });
    const sum = raw.reduce((a, x) => a + x, 0) || 1; const plan = ch.optional ? 0 : (+ch.plannedMin || sum);   // optional chapters are outside the core budget
    rows.forEach((r, i) => units.push({ id: r.dataset.unit, el: r, plan: raw[i] / sum * plan, ch: ch.id, kind: ctx.blocks[r.dataset.unit] ? ctx.blocks[r.dataset.unit].block.kind : 'stub', title: ctx.blocks[r.dataset.unit] ? (ctx.blocks[r.dataset.unit].block.title || '') : ch.h }));
  }
  let c = 0; units.forEach(u => { u.start = c; c += u.plan; });
  ctx.units = units; ctx.planTotal = c;
  ctx.coreMin = ctx.chapters.filter(ch => !ch.optional).reduce((a, ch) => a + (+ch.plannedMin || 0), 0);
  ctx.optMin = ctx.chapters.filter(ch => ch.optional).reduce((a, ch) => a + (+ch.plannedMin || 0), 0);
  if (!ctx.activeUnit && units[0]) ctx.activeUnit = units[0].id;
}
