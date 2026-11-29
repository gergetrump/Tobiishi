/* Tutor in the margin: select text -> margin thread -> reply streamed from the study API (api.askTutor).
   Reply kinds: chat (an answer about the passage) and hint (one nudge, never the answer). Threads and pinned answers
   live in the learner state and are shown next to the text they are about. */
import { $, $$, esc, ctx, RM, smooth, call, now, topVis } from './util.js';
import { save, rec, DONE } from './store.js';
import { nobr, render } from './math.js';
import { toast } from './notify.js';
import { blockDomId, setDomId } from './lessons.js';
import { api } from '../../api';

const S = () => ctx.S;
let usage = null;

/* ---------- selection -> Ask button ---------- */
let askCtx = null;
/* text of a node or a fragment, with formulas back as $tex$ and blocks kept apart */
function textOf(nodeOrFrag) {
  const div = document.createElement('div'); div.appendChild(nodeOrFrag.nodeType === 11 ? nodeOrFrag : nodeOrFrag.cloneNode(true));
  $$('div,p,li,td,th,tr,h1,h2,h3,h4,br,aside,ol,ul', div).forEach(b => b.after(document.createTextNode(' ')));
  $$('.katex', div).forEach(k => { const a = k.querySelector('annotation'); k.replaceWith(document.createTextNode(a ? '$' + a.textContent + '$' : '')); });
  $$('.katex-html,.katex-mathml,.mark-pin,svg,.chip.know,.opt-tag,.qs-next', div).forEach(k => k.remove());
  return div.textContent.replace(/\s+/g, ' ').trim();
}
/* anywhere in the app except text fields, the composer and the Ask button itself */
const NO_ASK = 'input, textarea, .composer, #askBtn, .lbx-pop, #dev, .dv-ov';
function selInfo() {
  const sel = getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const rg = sel.getRangeAt(0); const node = rg.commonAncestorContainer.nodeType === 1 ? rg.commonAncestorContainer : rg.commonAncestorContainer.parentElement;
  if (!node || node.closest(NO_ASK)) return null;
  const text = textOf(rg.cloneContents()); if (text.length < 2) return null;
  return { host: node, text, rect: rg.getBoundingClientRect() };
}

/* ---------- anchors: the nearest identifiable unit for ANY element ---------- */
const ATTRS = ['data-q', 'data-block', 'data-qset', 'data-set', 'data-unit', 'data-ch', 'data-i', 'data-r', 'data-k', 'data-g', 'data-th', 'data-look', 'data-know'];
export function selectorOf(el) {
  const parts = []; let n = el;
  for (let d = 0; n && n !== document.body && d < 7; d++, n = n.parentElement) {
    if (n.id && !/^__/.test(n.id)) { parts.unshift('#' + CSS.escape(n.id)); break; }
    const a = ATTRS.find(x => n.hasAttribute(x));
    let seg = n.tagName.toLowerCase() + (n.classList[0] ? '.' + CSS.escape(n.classList[0]) : '');
    if (a) seg += `[${a}="${CSS.escape(n.getAttribute(a))}"]`;
    else if (n.parentElement) { const sib = [...n.parentElement.children].filter(c => c.tagName === n.tagName); if (sib.length > 1) seg += `:nth-of-type(${sib.indexOf(n) + 1})`; }
    parts.unshift(seg);
  }
  return parts.join(' > ');
}
export function anchorOf(el) {
  const q = el.closest('[data-q]'); const qs = el.closest('.qset'); const sec = el.closest('.sec');
  const kind = el.closest('.opt') ? 'option' : el.closest('.sol') ? 'solution' : el.closest('.hints') ? 'hint' : el.closest('.fb') ? 'feedback'
    : el.closest('td, th') ? 'table-cell' : el.closest('.q-stem') ? 'question' : el.closest('.blk-h, .sec-h h2, h1, .qs-title') ? 'title'
    : el.closest('#outline, #rail, .railcard') ? 'outline' : el.closest('.thread .msg') ? 'tutor-reply' : el.closest('#tip') ? 'glossary'
    : el.closest('.mslide figcaption, .mslide') ? 'slide-caption' : el.closest('.mg .note') ? 'margin-note' : el.closest('[data-block], .lead, .lc') ? 'lesson' : 'ui';
  const chEl = el.closest('[data-ch]');
  const unit = el.closest('[data-unit]');
  const chapter = (sec && sec.dataset.ch) || (chEl && chEl.dataset.ch) || (unit && ctx.units.find(u => u.id === unit.dataset.unit) || {}).ch || null;
  const blkEl = el.closest('[data-block]') || (el.closest('.row') && el.closest('.row').querySelector('[data-block]'));
  const cp = el.closest('.cp[data-unit]');
  const block = blkEl ? blkEl.dataset.block : cp && ctx.blocks[cp.dataset.unit] && ctx.blocks[cp.dataset.unit].block.kind !== 'qset' ? cp.dataset.unit : null;
  const set = qs ? qs.dataset.set : cp && ctx.sets[cp.dataset.unit] ? cp.dataset.unit : null;
  const inPage = !!el.closest('#lesson') && !el.closest('.th-slot, .mg-under .thread');
  const row = el.closest('#lesson .row');
  return { kind, chapter, block: inPage ? block : null, set: inPage ? set : null, item: q ? q.dataset.q.split('@')[0] : null, sel: selectorOf(el),
    anchorId: inPage && row ? row.id : null, float: !inPage || innerWidth < 761, label: textOf(el).slice(0, 160), refBlock: block, refSet: set };
}
function hostFor(el) { return anchorOf(el); }
function slotFor(row) { const mg = row.querySelector(':scope > .mg'); if (!mg) return null; let s = mg.querySelector(':scope > .th-slot'); if (!s) { s = document.createElement('div'); s.className = 'th-slot'; mg.appendChild(s); } return s; }
function threadRow(th) {
  if (th.set) return document.getElementById(setDomId(th.set));
  if (th.block) return document.getElementById(blockDomId(th.block));
  if (th.anchorId) return document.getElementById(th.anchorId);
  return null;
}
/* places with no margin (titles in the outline, top bar, tooltips, sticky areas, phones) get ONE floating composer host */
function floatHost() { let f = document.getElementById('thFloat'); if (!f) { f = document.createElement('div'); f.id = 'thFloat'; f.className = 'th-float'; document.body.appendChild(f); } return f; }
function threadHost(th) {
  if (th.float) return floatHost();
  const row = threadRow(th); if (!row) return floatHost(); if (row.classList.contains('wide')) return row.querySelector('.mg-under'); return slotFor(row);
}

export function openThread(el, quote, opts = {}) {
  const h = hostFor(el);
  const th = { id: S().seq++, tid: null, block: h.block, set: h.set, item: h.item, chapter: h.chapter, anchorId: h.anchorId, float: h.float || !threadRow(h),
    anchor: { kind: h.kind, sel: h.sel, label: h.label, block: h.refBlock, set: h.refSet }, markId: 'v3m' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    quote: String(quote || h.label || '').slice(0, 600), msgs: [], status: 'draft', min: false, kind: opts.kind || 'chat', seen: [], draft: opts.draft || '' };
  const host = threadHost(th); if (!host) return;
  if (th.float) S().threads.forEach(o => { if (o.float && !o.min && o !== th) { o.min = true; if (!o.msgs.length) o.gone = true; } });
  S().threads.forEach(o => { if (!o.min && threadHost(o) === host) { o.min = true; renderThread(o); } });
  S().threads.push(th); save(); const node = renderThread(th); const ta = $('textarea', node); if (ta) ta.focus({ preventScroll: true });
  node.scrollIntoView({ block: 'nearest', behavior: smooth() });
}

/* ---------- markdown-lite for replies (KaTeX $..$ kept for render()) ---------- */
function md(src) {
  const math = [];
  let s = String(src || '').replace(/\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/g, m => { math.push(m); return `\u0000${math.length - 1}\u0000`; });
  s = esc(s)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([\s\S]+?)\*\*/g, '<b>$1</b>').replace(/__([^_\n]+)__/g, '<b>$1</b>')
    .replace(/(^|[\s(])\*(?!\s)([^*\n]+?)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>');
  const blocks = s.split(/\n{2,}/).map(b => {
    if (/^\s*([-*]|\d+\.)\s/.test(b)) { const ord = /^\s*\d+\./.test(b); return `<${ord ? 'ol' : 'ul'}>${b.split(/\n(?=\s*(?:[-*]|\d+\.)\s)/).map(li => `<li>${li.replace(/^\s*(?:[-*]|\d+\.)\s+/, '')}</li>`).join('')}</${ord ? 'ol' : 'ul'}>`; }
    if (/^#{1,4}\s/.test(b)) return `<p><b>${b.replace(/^#{1,4}\s+/, '')}</b></p>`;
    return `<p>${b.replace(/\n/g, '<br>')}</p>`;
  });
  return blocks.join('').replace(/\u0000(\d+)\u0000/g, (m, i) => esc(math[+i]));
}
export const __md = md;

/* ---------- render ---------- */
export function renderThread(th) {
  const host = threadHost(th); if (!host) return null;
  let node = document.querySelector(`[data-th="${th.id}"]:not(.mark-pin)`);
  if (!node) { node = document.createElement('div'); node.dataset.th = th.id; }
  if (node.parentElement !== host) host.appendChild(node);
  const prevTa = node.querySelector('.composer textarea'); const draft = prevTa ? prevTa.value : (th.draft || ''); const hadFocus = prevTa && document.activeElement === prevTa;
  const prevOl = node.querySelector('.th-msgs'); const keep = prevOl ? { top: prevOl.scrollTop, atEnd: prevOl.scrollTop + prevOl.clientHeight >= prevOl.scrollHeight - 8 } : null;
  if (th.min && th.float) { node.remove(); paintMarks(); return null; }   // a minimised floating mark lives on as its pin
  if (th.min) { node.className = 'th-chip'; node.innerHTML = `<button class="chip" aria-label="Open tutor thread"><svg><use href="#i-ask"/></svg>Tutor · ${th.msgs.filter(m => m.role !== 'tool').length} message${th.msgs.length === 1 ? '' : 's'}</button>`; node.querySelector('button').onclick = () => { th.min = false; save(); renderThread(th); }; return node; }
  node.className = 'thread';
  const running = th.status === 'running' || th.status === 'queued';
  node.innerHTML = `<div class="th-head"><span class="th-l">Tutor · about this ${esc(ANCHOR_WORD[th.anchor && th.anchor.kind] || (th.set ? 'question set' : 'passage'))}</span>${running ? '<button class="btn sm quiet th-stop" aria-label="Stop the tutor"><svg width="12" height="12" style="stroke:currentColor;fill:none;stroke-width:1.8"><use href="#i-stop"/></svg>Stop</button>' : ''}<button class="ibtn th-x" aria-label="Minimise thread"><svg><use href="#i-x"/></svg></button></div>
    <blockquote class="th-quote">${nobr(esc(th.quote))}</blockquote>
    <ol class="th-msgs">${th.msgs.map((m, i) => msgHTML(th, m, i)).join('')}</ol>
    ${th.status && th.status !== 'draft' ? `<div class="th-state" data-st="${esc(th.status)}"><span class="dotst"></span>${esc(stateText(th))}</div>` : ''}
    ${th.limit ? `<div class="th-limit">${esc(th.limit)}</div>` : ''}
    <div class="th-kinds" role="group" aria-label="Reply kind">${['chat', 'hint'].map(k => `<button type="button" data-k="${k}" aria-pressed="${th.kind === k}">${k === 'chat' ? 'ask' : 'hint'}</button>`).join('')}</div>
    <div class="composer"><textarea rows="1" aria-label="Ask the tutor" placeholder="${th.kind === 'chat' ? 'Ask about this…' : 'Where are you stuck?'}"></textarea><button class="btn primary sm th-send">Send</button></div>
    <p class="th-tips nomath">Enter sends · Shift+Enter new line · hint = a nudge, never the answer</p>`;
  render($('.th-msgs', node)); render($('.th-quote', node));
  const ta = $('textarea', node); ta.value = draft;
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(160, ta.scrollHeight + 2) + 'px'; };
  ta.addEventListener('input', () => { grow(); th.draft = ta.value; }); if (draft) grow(); if (hadFocus) ta.focus({ preventScroll: true });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(th, ta.value); } if (e.key === 'Escape') { e.stopPropagation(); minimize(th, true); } });
  $('.th-send', node).onclick = () => send(th, ta.value);
  $('.th-x', node).onclick = () => minimize(th, true);
  const st = $('.th-stop', node); if (st) st.onclick = () => stop(th);
  $$('.th-kinds button', node).forEach(b => b.onclick = () => { th.kind = b.dataset.k; save(); renderThread(th); const t = $('textarea', document.querySelector(`[data-th="${th.id}"]:not(.mark-pin)`)); if (t) t.focus({ preventScroll: true }); });
  $$('.m-pin', node).forEach(b => b.onclick = () => pin(th, +b.dataset.i));
  fitThread(node);
  /* keep their reading position; follow the newest message only if the learner was at the end (a scroll write per render flashed the scrollbar) */
  const ol = $('.th-msgs', node); const want = !keep || keep.atEnd ? ol.scrollHeight : keep.top; if (Math.abs(ol.scrollTop - want) > 1) ol.scrollTop = want;
  return node;
}
/* streaming: replace only the live bubble's text (no rebuild of the scrollable list) */
function patchStream(th, m) {
  const node = document.querySelector(`[data-th="${th.id}"]:not(.mark-pin)`); const li = node && [...node.querySelectorAll('.msg.tutor.streaming')].pop();
  if (!li || th.min) return false;
  const ol = li.parentElement; const atEnd = ol.scrollTop + ol.clientHeight >= ol.scrollHeight - 8;
  const b = li.querySelector('.m-b'); b.innerHTML = md(m.text); render(b);
  if (atEnd && ol.scrollTop + ol.clientHeight < ol.scrollHeight - 1) ol.scrollTop = ol.scrollHeight;
  return true;
}
const ANCHOR_WORD = { option: 'option', solution: 'solution', hint: 'hint', feedback: 'feedback', 'table-cell': 'table cell', question: 'question',
  title: 'title', outline: 'outline entry', 'tutor-reply': 'reply', glossary: 'symbol', 'slide-caption': 'slide', 'margin-note': 'note', lesson: 'passage', ui: 'spot' };
/* close a thread: an empty mark (nothing written, nothing sent) is dropped; otherwise it stays as a pin / chip the learner can reopen */
function minimize(th, focusBack) {
  const node = document.querySelector(`[data-th="${th.id}"]:not(.mark-pin)`);
  if (!th.msgs.length && !(th.draft || '').trim()) {
    S().threads = S().threads.filter(x => x !== th); if (node) node.remove(); save(); paintMarks();
    if (focusBack && th.anchor && th.anchor.sel) { const a = document.querySelector(th.anchor.sel); if (a && a.focus) try { a.focus({ preventScroll: true }); } catch { } }
    return;
  }
  th.min = true; save(); const n = renderThread(th); paintMarks();
  if (focusBack) { const b = n ? n.querySelector('button') : document.querySelector(`.mark-pin[data-th="${th.id}"]`); if (b) b.focus({ preventScroll: true }); }
}
/* small persistent anchors on the marked spot (reopen the thread); idempotent, re-run after re-renders */
export function paintMarks() {
  const want = new Set();
  for (const th of S().threads) {
    if (!th.anchor || !th.anchor.sel || (!th.msgs.length && !(th.draft || '').trim())) continue;
    let el = null; try { el = document.querySelector(th.anchor.sel); } catch { }
    if (!el) continue; want.add(String(th.id));
    if (el.querySelector(`:scope > .mark-pin[data-th="${th.id}"]`)) continue;
    const p = document.createElement('span'); p.className = 'mark-pin'; p.dataset.th = th.id; p.setAttribute('role', 'button'); p.tabIndex = 0;
    p.setAttribute('aria-label', 'Reopen your tutor note here'); p.title = 'Your tutor note here';
    el.appendChild(p);
  }
  $$('.mark-pin').forEach(p => { if (!want.has(p.dataset.th)) p.remove(); });
}
function reopen(id) {
  const th = S().threads.find(t => String(t.id) === String(id)); if (!th) return;
  S().threads.forEach(o => { if (o !== th && o.float && !o.min) o.min = true; });
  th.min = false; save(); const n = renderThread(th); if (n) { const t = $('textarea', n); if (t) t.focus({ preventScroll: true }); }
}
function stateText(th) {
  return { queued: 'waiting' + (th.queued_reason ? ': ' + th.queued_reason : ''), running: 'tutor is working…', done: 'done', failed: 'failed' + (th.error ? ': ' + th.error : ''), interrupted: 'interrupted', note: 'note saved' }[th.status] || th.status;
}
function msgHTML(th, m, i) {
  if (m.role === 'me') return `<li class="msg me"><span class="m-k">you${m.kind && m.kind !== 'chat' ? ' · /' + esc(m.kind) : ''}</span><div class="m-b">${esc(m.text)}</div></li>`;
  if (m.role === 'tool') return `<li class="msg tool">${esc(m.text)}</li>`;
  if (m.role === 'sys') return `<li class="msg sys${m.warn ? ' warn' : ''}">${esc(m.text)}</li>`;
  const label = m.kind === 'hint' ? 'hint' : 'answer';
  return `<li class="msg tutor${m.streaming ? ' streaming' : ''}"><span class="m-k">tutor · ${esc(label)}</span><div class="m-b">${md(m.text)}</div>${!m.streaming ? `<div class="m-act"><button class="m-pin" data-i="${i}"><svg><use href="#i-pin"/></svg>${m.pinned ? 'pinned' : 'pin to text'}</button></div>` : ''}</li>`;
}
/* a margin thread stops above the next full-width block (question card), so it never covers it */
function fitThread(node) {
  if (!node || !node.classList.contains('thread') || !node.parentElement.classList.contains('th-slot')) return;
  const row = node.closest('.row'); let n = row.nextElementSibling; while (n && !n.classList.contains('wide')) n = n.nextElementSibling;
  if (!n) { const sec = row.closest('.sec'); const nx = sec && sec.nextElementSibling; n = nx && nx.querySelector('.row'); }
  node.style.transform = '';
  if (getComputedStyle(node).position !== 'sticky') { node.style.maxHeight = ''; return; }
  const topH = topVis(); const def = innerHeight - topH - 32; const want = Math.min(def, 460); const t = node.getBoundingClientRect().top;
  const avail = n ? n.getBoundingClientRect().top - t - 16 : def;
  if (avail >= want) { node.style.maxHeight = Math.min(def, avail) + 'px'; return; }
  /* not enough room before the next card: shrink, and lift only as far as its own slot allows, so it never covers the
     margin notes / slide above it (the slot starts below them) nor the card below */
  const slotTop = node.parentElement.getBoundingClientRect().top;
  const maxLift = Math.max(0, t - Math.max(slotTop, topH + 8));
  const h = Math.max(160, Math.min(want, avail + maxLift));
  node.style.maxHeight = h + 'px'; node.style.transform = `translateY(${-Math.min(maxLift, Math.max(0, h - avail))}px)`;
}

/* ---------- send + stream ---------- */
const streams = new Map();   // thread id -> AbortController
export async function send(th, raw) {
  const text = String(raw || '').trim(); if (!text) return;
  const kind = th.kind === 'hint' ? 'hint' : 'chat';
  call('autoStart', 'with your tutor question');
  const history = th.msgs.filter(m => m.role === 'me' || m.role === 'tutor').map(m => ({ role: m.role === 'me' ? 'learner' : 'tutor', text: m.text }));
  th.msgs.push({ role: 'me', text, kind, t: now() }); th.draft = ''; th.limit = null; th.lastKind = kind;
  if (th.kind !== 'chat') th.kind = 'chat';
  th.status = 'running'; save();
  const node = renderThread(th); const ta = node && $('textarea', node); if (ta) { ta.value = ''; ta.style.height = ''; ta.focus({ preventScroll: true }); }
  const ac = new AbortController(); streams.set(th.id, ac);
  const req = { lessonId: ctx.lessonId, chapterId: th.chapter || undefined, blockId: th.block || th.set || undefined, itemId: th.item || undefined, kind, quote: th.quote, message: text, history };
  const m = { role: 'tutor', text: '', streaming: true, kind };
  let rq = 0; const rerender = () => { if (rq) return; rq = requestAnimationFrame(() => { rq = 0; renderThread(th); }); };
  try {
    for await (const ev of api.askTutor(req, ac.signal)) {
      if (ev.type === 'delta') { if (!th.msgs.includes(m)) th.msgs.push(m); m.text += ev.text; if (!patchStream(th, m)) rerender(); }
      else if (ev.type === 'error') { th.status = 'failed'; th.error = ev.message; }
    }
    if (th.status === 'running') th.status = 'done';
  } catch (e) { th.status = 'failed'; th.error = String((e && e.message) || e); }
  finally {
    m.streaming = false; streams.delete(th.id); th.msgs = th.msgs.slice(-200);
    if (th.status === 'failed' && !th.msgs.includes(m)) th.msgs.push({ role: 'sys', warn: true, text: 'The tutor could not answer: ' + (th.error || 'unknown error') });
    save(); renderThread(th);
  }
}
function stop(th) { const ac = streams.get(th.id); if (ac) ac.abort(); }

/* ---------- pin a tutor answer as a margin note ---------- */
function pin(th, i) {
  const m = th.msgs[i]; if (!m || m.pinned) return; m.pinned = true;
  S().notes.push({ id: S().seq++, th: th.id, block: th.block, set: th.set, anchorId: th.anchorId, text: m.text.slice(0, 1200) }); save(); renderNotes(); renderThread(th); toast('Pinned as a margin note.');
}
function noteHost(n) { const row = threadRow(n); if (!row) return null; return row.classList.contains('wide') ? row.querySelector('.mg-under') : row.querySelector(':scope > .mg'); }
export function renderNotes() {
  $$('.note.pinned').forEach(n => n.remove());
  S().notes.forEach((n, k) => {
    const host = noteHost(n); if (!host) return; const d = document.createElement('div'); d.className = 'note pinned';
    d.innerHTML = `<span class="nn">T${k + 1}</span>${md(n.text)}<span class="src">pinned from the tutor · <button class="lnk" data-unpin="${n.id}">remove</button></span>`;
    host.insertBefore(d, host.querySelector(':scope > .th-slot, :scope > .thread, :scope > .th-chip')); render(d);
  });
  $$('[data-unpin]').forEach(b => b.onclick = () => { const n = S().notes.find(x => x.id == b.dataset.unpin); S().notes = S().notes.filter(x => x !== n); const th = S().threads.find(t => t.id === n.th); if (th) th.msgs.forEach(m => { if (m.pinned) m.pinned = false; }); save(); renderNotes(); if (th) renderThread(th); });
}

export function initTutor() {
  /* a thread that was streaming when the page closed cannot resume: mark it done */
  S().threads.forEach(th => { if (th.status === 'running' || th.status === 'queued') { th.status = 'interrupted'; th.msgs.forEach(m => { m.streaming = false; }); } });
  const askBtn = $('#askBtn');
  document.addEventListener('selectionchange', () => {
    clearTimeout(askBtn._t); askBtn._t = setTimeout(() => {
      const s = selInfo(); if (!s) { askBtn.classList.remove('show'); askCtx = null; return; }
      askCtx = s; const w = askBtn.offsetWidth || 120; let x = s.rect.right - w / 2, y = s.rect.bottom + 8; if (y > innerHeight - 50) y = s.rect.top - 40;
      askBtn.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + 'px'; askBtn.style.top = y + 'px'; askBtn.classList.add('show');
    }, 140);
  });
  askBtn.addEventListener('pointerdown', e => e.preventDefault());
  askBtn.onclick = () => { if (!askCtx) return; const c = askCtx; askBtn.classList.remove('show'); getSelection().removeAllRanges(); openThread(c.host, c.text); };
  addEventListener('scroll', () => askBtn.classList.remove('show'), { passive: true });
  /* mark any spot without selecting: Alt/Option+click, long-press (touch/pen), or ? / a on the focused or hovered element */
  const markSpot = el => { if (!el || el === document.body || el.closest(NO_ASK) || el.closest('.mark-pin')) return false; getSelection().removeAllRanges(); openThread(el, textOf(el)); return true; };
  document.addEventListener('click', e => {
    const pin = e.target.closest && e.target.closest('.mark-pin');
    if (pin) { e.preventDefault(); e.stopPropagation(); reopen(pin.dataset.th); return; }
    if (!e.altKey || !e.target.closest) return;
    if (markSpot(e.target)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  document.addEventListener('keydown', e => { const pin = e.target.closest && e.target.closest('.mark-pin'); if (pin && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); reopen(pin.dataset.th); } }, true);
  let hoverEl = null; document.addEventListener('pointerover', e => { hoverEl = e.target; }, { passive: true });
  addEventListener('keydown', e => {
    if (!(e.key === '?' || e.key === 'a') || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target; if (t.closest && t.closest('input, textarea, select, [contenteditable], .lbx-pop')) return;
    const el = (document.activeElement && document.activeElement !== document.body) ? document.activeElement : hoverEl;
    if (markSpot(el)) e.preventDefault();
  });
  let lp = 0, lpAt = null;
  document.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') return; lpAt = { x: e.clientX, y: e.clientY, el: e.target }; clearTimeout(lp); lp = setTimeout(() => { if (lpAt && markSpot(lpAt.el)) lpAt = null; }, 600); }, { passive: true });
  document.addEventListener('pointermove', e => { if (lpAt && Math.hypot(e.clientX - lpAt.x, e.clientY - lpAt.y) > 8) { clearTimeout(lp); lpAt = null; } }, { passive: true });
  ['pointerup', 'pointercancel'].forEach(ev => document.addEventListener(ev, () => { clearTimeout(lp); lpAt = null; }, { passive: true }));
  setInterval(paintMarks, 800);
  let fitRaf = 0; addEventListener('scroll', () => { if (fitRaf) return; fitRaf = requestAnimationFrame(() => { fitRaf = 0; $$('.th-slot > .thread').forEach(n => fitThread(n)); }); }, { passive: true });
  S().threads.forEach(th => renderThread(th)); renderNotes();
}
ctx.openThread = openThread; ctx.renderThread = renderThread; ctx.sweepEl = el => { if (!el) return; el.classList.remove('sweep'); void el.offsetWidth; el.classList.add('sweep'); setTimeout(() => el.classList.remove('sweep'), 520); };
export const __tutor = { send, md, streams };
void DONE; void RM; void rec; void usage;
