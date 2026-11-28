/* Question-set cards (tab strip, Enter flow, keys, 3-step hints, look-back chips).
   LEAK GATE: answers, solutions, reveal texts, rubrics and unused hints are rendered ONLY after an attempt (or a hint request);
   before that they live in JS memory only. */
import { $, $$, esc, ctx, RM, smooth, call, now, titleOf } from './util.js';
import { save, rec, DONE } from './store.js';
import { nobr, render, hueOf, texPlain } from './math.js';
import { checkItem, wrongMessage, isMulti, parseNum } from './check.js';
import { blockDomId, setDomId, eff } from './lessons.js';
import { listboxHTML, cellValue } from './listbox.js';

const KIND = { mcq: 'Pick', predict: 'Guess first', num: 'Compute', table: 'Fill the table', reveal: 'Explain', own: 'Your own questions', exam: 'Exam style' };
const TABL = { mcq: 'pick', predict: 'guess', num: 'compute', table: 'table', reveal: 'explain', own: 'own', exam: 'exam' };
const setDef = id => ctx.sets[id].set;
const itemsOf = id => (setDef(id).items || []).map(eff);
const ui = () => ctx.S.ui;
const ss = id => { if (!ui().tabs[id]) ui().tabs[id] = 0; return { get tab() { return ui().tabs[id] || 0; }, set tab(v) { ui().tabs[id] = v; } }; };
const isOpen = id => ui().open[id] === true;
const tried = a => a.tries > 0 || a.st === 'skipped' || a.revealed;

export function setStatus(id) {
  const its = itemsOf(id); if (its.every(it => DONE.includes(rec(it.id).st))) return 'done';
  if (isWarm(id)) return 'active';
  const firstOpen = ctx.setOrder.find(x => !setDef(x).extra && !setDef(x).optional && !isWarm(x) && !itemsOf(x).every(it => DONE.includes(rec(it.id).st)) && !ui().skipped[ctx.sets[x].chapter.id]);
  if (firstOpen === id) return 'next';
  if (isOpen(id) || its.some(it => rec(it.id).st !== 'todo')) return 'active';
  return 'later';
}
function summary(id) {
  const its = itemsOf(id); const c = its.filter(it => ['correct1', 'correcth'].includes(rec(it.id).st)).length;
  const h = its.reduce((a, it) => a + (rec(it.id).hintsUsed || 0), 0); const sk = its.filter(it => rec(it.id).st === 'skipped').length;
  return `${c}/${its.length}${h ? `, ${h} hint${h > 1 ? 's' : ''}` : ''}${sk ? `, ${sk} skipped` : ''}`;
}
const isWarm = id => setDef(id).role === 'warmup';
const est = id => `about ${Math.max(1, Math.round(+setDef(id).minutes || 1.5 * itemsOf(id).length))} min`;
function subline(id, st) { const n = itemsOf(id).length; if (isWarm(id) && st !== 'done') return `optional warm-up · ${n} question${n === 1 ? '' : 's'} · ${est(id)}`; return st === 'done' ? 'done · ' + summary(id) : st === 'later' ? `later · ${n} question${n === 1 ? '' : 's'} · ${est(id)}` : `${n} question${n === 1 ? '' : 's'} · ${est(id)}`; }

export function renderSet(id, anim) {
  const host = document.querySelector(`[data-qset="${CSS.escape(id)}"]`); if (!host) return;
  const st = setStatus(id), def = setDef(id), its = itemsOf(id), s = ss(id);
  s.tab = Math.max(0, Math.min(its.length - 1, s.tab));
  const open = isOpen(id);
  host.innerHTML = `<div class="qset ${open ? 'open' : ''} ${anim ? '' : 'noanim'}" id="set-${esc(cid(id))}" data-set="${esc(id)}" data-status="${st}">
    <button class="qs-toggle" aria-expanded="${open}" aria-controls="qsb-${esc(cid(id))}">
      <span class="qs-title">${nobr(def.titleHtml || esc(def.title || 'Questions'))}${def.extra || def.optional ? '<span class="opt-tag">extra</span>' : ''}<small>${esc(subline(id, st))}</small></span>
      <span class="qs-next">Next</span><svg class="qs-chev"><use href="#i-down"/></svg>
    </button>
    <div class="qs-body" id="qsb-${esc(cid(id))}"><div class="qs-inner"><div class="qs-pad">
      <div class="qs-strip">
        <button class="qs-arrow qs-prev" aria-label="Previous question"><svg><use href="#i-left"/></svg></button>
        <div class="qs-tabs" role="tablist" aria-label="${esc(texPlain(def.title || 'Questions'))}">${its.map((it, i) => tabHTML(id, it, i, s.tab)).join('')}</div>
        <button class="qs-arrow qs-nxt" aria-label="Next question"><svg><use href="#i-right"/></svg></button>
      </div>
      <div class="qs-panel" role="tabpanel" id="qp-${esc(cid(id))}"></div>
    </div></div></div></div>`;
  render($('.qs-title', host));
  const card = host.firstElementChild;
  if (!anim) requestAnimationFrame(() => requestAnimationFrame(() => card.classList.remove('noanim')));
  $('.qs-toggle', card).onclick = () => { const o = !card.classList.contains('open'); card.classList.toggle('open', o); $('.qs-toggle', card).setAttribute('aria-expanded', String(o)); ui().open[id] = o; ui().auto[id] = true; save(); card.dataset.status = setStatus(id); paintTabs(id); };
  $('.qs-prev', card).onclick = () => selectTab(id, s.tab - 1);
  $('.qs-nxt', card).onclick = () => selectTab(id, s.tab + 1);
  wireTabs(id, card);
  $('.qs-tabs', card).addEventListener('keydown', e => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); selectTab(id, s.tab + (e.key === 'ArrowRight' ? 1 : -1), true); }
    if (e.key === 'Home') { e.preventDefault(); selectTab(id, 0, true); } if (e.key === 'End') { e.preventDefault(); selectTab(id, its.length - 1, true); }
  });
  card.addEventListener('keydown', e => cardKeys(e, id));
  const touch = () => { call('touchSet', id); ctx.curSet = id; };
  card.addEventListener('focusin', touch); card.addEventListener('pointerdown', touch); card.addEventListener('keydown', touch);
  renderQ(id);
}
const cid = id => String(id).replace(/[^A-Za-z0-9_-]/g, '_');
const qp = id => document.getElementById('qp-' + cid(id));
const cardEl = id => document.getElementById('set-' + cid(id));

function tabHTML(id, it, i, cur) {
  const a = rec(it.id);
  const stName = { todo: 'to do', wrong: 'tried, not yet right', correct1: 'correct first try', correcth: 'correct with help', skipped: 'skipped', missed: 'missed' }[a.st] || a.st;
  return `<button class="qtab s-${a.st}" role="tab" data-i="${i}" id="tab-${cid(id)}-${i}" aria-selected="${i === cur}" aria-controls="qp-${cid(id)}" tabindex="${i === cur ? 0 : -1}" title="${esc((KIND[it.type] || it.type) + ': ' + stName)}">${i + 1}<span class="tsub">${esc(TABL[it.type] || '')}</span></button>`;
}
function wireTabs(id, card) { $$('.qtab', card).forEach(b => b.onclick = () => selectTab(id, +b.dataset.i)); }
export function paintTabs(id) {
  const card = cardEl(id); if (!card) return; const its = itemsOf(id), s = ss(id);
  $('.qs-tabs', card).innerHTML = its.map((it, i) => tabHTML(id, it, i, s.tab)).join(''); wireTabs(id, card);
  $('.qs-prev', card).disabled = s.tab === 0; $('.qs-nxt', card).disabled = s.tab === its.length - 1;
  const st = setStatus(id); card.dataset.status = st; $('.qs-title small', card).textContent = subline(id, st);
}
function selectTab(id, i, focusTab) {
  const its = itemsOf(id), s = ss(id); if (i < 0 || i >= its.length) return; s.tab = i; ctx.curSet = id; save();
  paintTabs(id); renderQ(id);
  if (focusTab) { const t = document.getElementById(`tab-${cid(id)}-${i}`); if (t) t.focus(); }
}

/* ---------- one question ---------- */
function stemHTML(it) {
  const q = it.q || {};
  const t = document.createElement('template'); t.innerHTML = q.q || '';
  t.content.querySelectorAll('table').forEach(tb => { const w = document.createElement('div'); w.className = 'tblwrap'; tb.replaceWith(w); w.appendChild(tb); });
  return nobr(t.innerHTML);
}
function inputHTML(it, a) {
  const q = it.q || {}; const iid = cid(it.id); const locked = ['correct1', 'correcth'].includes(a.st) || (it.type === 'predict' && a.tries > 0);
  if (it.type === 'mcq' || it.type === 'predict') {
    const multi = isMulti(q); const sel = new Set(Array.isArray(a.choice) ? a.choice : a.choice != null ? [a.choice] : []);
    return `<div class="opts${multi ? ' multi' : ''}" role="${multi ? 'group' : 'radiogroup'}" aria-label="Options${multi ? ' (pick all that apply)' : ''}">${(q.options || []).map((o, i) => {
      let cls = ''; if (a.checked && sel.has(i)) cls = a.lastOk ? 'is-right' : (it.type === 'predict' ? '' : 'is-wrong');
      return `<button class="opt ${cls}" role="${multi ? 'checkbox' : 'radio'}" aria-checked="${sel.has(i)}" data-i="${i}" ${locked ? 'aria-disabled="true"' : ''}><span class="ok${multi ? ' sq' : ''}">${i + 1}</span><span>${nobr(o)}</span></button>`;
    }).join('')}</div>${multi ? '<p class="plan" style="margin:-6px 0 12px">Pick all that apply.</p>' : ''}`;
  }
  if (it.type === 'num') return `<div class="numrow"><label class="vh" for="in-${iid}">Your answer</label><input class="numin" id="in-${iid}" inputmode="decimal" autocomplete="off" value="${esc(a.val || '')}" placeholder="your answer"><span class="acc">decimal, fraction a/b or %</span></div>`;
  if (it.type === 'table') {
    const cols = q.cols || [];
    const cell = (c, r, k) => {
      if (c && typeof c === 'object') {
        const v = a.cells && a.cells[r] ? a.cells[r][k] : '';
        const mk = a.cellOk && a.cellOk[r] && a.cellOk[r][k] != null ? (a.cellOk[r][k] ? 'c-ok' : 'c-bad') : '';
        const lab = `row ${r + 1}${cols[k] ? ', ' + texPlain(String(cols[k])) : ''}`;   // attributes cannot hold KaTeX: unicode fallback
        if (Array.isArray(c.sel)) return listboxHTML({ cls: `cellin cellsel ${mk}`, options: c.sel.map(String), value: v ?? '', label: lab, attrs: `data-r="${r}" data-k="${k}"` }) + `${mk ? `<span class="cellmark ${mk}" aria-label="${mk === 'c-ok' ? 'right' : 'not right'}">${mk === 'c-ok' ? '✓' : '✗'}</span>` : ''}`;
        return `<input class="cellin ${mk}" data-r="${r}" data-k="${k}" inputmode="decimal" autocomplete="off" value="${esc(v ?? '')}" aria-label="${esc(lab)}" placeholder="?">${mk ? `<span class="cellmark ${mk}" aria-label="${mk === 'c-ok' ? 'right' : 'not right'}">${mk === 'c-ok' ? '✓' : '✗'}</span>` : ''}`;
      }
      return nobr(String(c ?? ''));
    };
    return `<div class="qtbl-wrap"><table class="qtbl">${cols.length ? `<tr>${cols.map(c => `<th>${nobr(c)}</th>`).join('')}</tr>` : ''}${(q.rows || []).map((row, r) => `<tr>${row.map((c, k) => `<td>${cell(c, r, k)}</td>`).join('')}</tr>`).join('')}</table></div>`;
  }
  if (it.type === 'own') {
    const n = Math.max(1, +q.n || 1); a.own = a.own || [];
    return `<div class="own-list">${Array.from({ length: n }, (_, i) => `<label class="vh" for="own-${iid}-${i}">Question ${i + 1}</label><textarea class="ta own-ta" id="own-${iid}-${i}" data-i="${i}" rows="2" placeholder="Question ${i + 1} and your answer">${esc(a.own[i] || '')}</textarea>`).join('')}</div>`;
  }
  if (it.type === 'exam' && Array.isArray(q.parts)) {
    a.parts = a.parts || [];
    return `<ol class="xparts">${q.parts.map((p, i) => `<li class="xp"><div class="xp-h"><b>${esc(p.l || '(' + String.fromCharCode(97 + i) + ')')}</b><span>${nobr(p.q)}</span><span class="pts">${esc(p.p ?? '')} P</span></div><textarea class="ta xp-ta" data-part="${i}" rows="2" aria-label="Answer ${esc(p.l || i + 1)}">${esc(a.parts[i] || '')}</textarea></li>`).join('')}</ol>`;
  }
  return `<label class="vh" for="in-${iid}">Your answer</label><textarea class="ta" id="in-${iid}" placeholder="${esc(q.ph || 'Write your answer first (Shift+Enter for a new line)')}">${esc(a.text || '')}</textarea>`;
}
const isReveal = it => it.type === 'reveal' || it.type === 'exam' || it.type === 'own';
const answered = (it, a) => DONE.includes(a.st) || (it.type === 'predict' && a.tries > 0);

export function renderQ(id) {
  const s = ss(id), it = itemsOf(id)[s.tab]; if (!it) return; const q = it.q || {}, a = rec(it.id);
  const panel = qp(id); panel.setAttribute('aria-labelledby', `tab-${cid(id)}-${s.tab}`);
  const done = answered(it, a), rev = isReveal(it);
  const hue = it.concept && hueOf({ concept: it.concept });
  const uses = (it.uses || []).filter(u => ctx.blocks[u] && ctx.blocks[u].block.kind !== 'qset');
  const hints = Array.isArray(q.hints) ? q.hints : [];
  const primaryLabel = done ? 'Next' : it.type === 'own' ? 'Done' : rev ? (a.revealed ? 'Next' : (q.btn ? 'Show model answer' : 'Show model answer')) : 'Check';
  panel.innerHTML = `<div class="q" data-q="${esc(it.id)}"><div class="q-main">
    <div class="q-meta"><span>${hue ? `<span class="cdot k-${hue}" style="--hue:var(--${hue})"></span>` : ''}${esc(KIND[it.type] || it.type)}</span>${it.lvl ? `<span class="lvl">level ${esc(it.lvl)}</span>` : ''}${it.examFamily ? `<span>exam ${esc(it.examFamily)}</span>` : ''}${it.title ? `<span>${it.titleHtml || esc(it.title)}</span>` : ''}</div>
    <div class="q-stem" id="stem-${cid(it.id)}">${it.intro ? `<div class="q-intro">${nobr(it.intro)}</div>` : ''}${stemHTML(it)}</div>
    ${(q.conf || it.selfMarked) && !done && !a.revealed ? `<div class="conf"><span>How sure are you?</span><div class="seg conf-seg">${[[1, 'guess'], [2, 'maybe'], [3, 'sure']].map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${a.conf === v}">${l}</button>`).join('')}</div></div>` : ''}
    ${inputHTML(it, a)}
    <div class="q-act">
      <button class="btn primary q-check">${primaryLabel} <kbd>Enter</kbd></button>
      ${hints.length && !(rev && a.revealed) && it.type !== 'own' ? `<button class="btn q-hint" ${a.hintsUsed >= hints.length || done ? 'disabled' : ''}>${a.hintsUsed >= hints.length ? 'No more hints' : `Hint ${a.hintsUsed + 1} of ${hints.length}`}</button>` : ''}
      ${!rev && it.type !== 'predict' ? `<button class="btn q-sol" ${tried(a) ? '' : 'disabled'} title="${tried(a) ? '' : 'Try once first'}">Solution</button>` : ''}
      <span class="sp"></span>
      ${done ? '' : '<button class="btn quiet q-skip">Skip</button>'}
    </div></div><div class="q-side">
    ${uses.length ? `<div class="q-look"><span>Look back</span>${uses.map(u => `<button class="chip look" data-look="${esc(u)}">${titleOf(ctx.blocks[u].block) || esc(u)}</button>`).join('')}</div>` : ''}
    <div class="fb" aria-live="polite"></div>
    <div class="hints"></div>
    <div class="q-reveal"></div>
    <div class="sol"></div>
  </div></div>`;
  const qe = panel.firstElementChild; render(qe);
  const hw = $('.hints', qe); for (let i = 0; i < Math.min(a.hintsUsed || 0, hints.length); i++) hw.insertAdjacentHTML('beforeend', `<div class="hint"><b>hint ${i + 1}</b>${nobr(hints[i])}</div>`); render(hw);
  if (a.fb) showFb(qe, a.fb.c, a.fb.k, a.fb.m, done);
  if (it.type === 'predict' && a.tries > 0 && q.reveal) showReveal(qe, q.reveal);
  if (a.sol && !rev) showSol(qe, it);
  if (rev && a.revealed) showRubric(qe, id, it);
  wireQ(qe, id, it, a);
}
function wireQ(qe, id, it, a) {
  const q = it.q || {};
  $$('.opt', qe).forEach(b => b.onclick = () => choose(id, it, +b.dataset.i));
  $$('textarea.ta', qe).forEach(t => { const g = () => { t.style.height = 'auto'; t.style.height = Math.min(160, t.scrollHeight + 2) + 'px'; }; t.addEventListener('input', g); if (t.value) g(); });
  const qw = $('.qtbl-wrap', qe); if (qw) { const f = () => { const sc = qw.scrollWidth > qw.clientWidth + 2; qw.classList.toggle('scrolls', sc); qw.classList.toggle('at-end', !sc || qw.scrollLeft + qw.clientWidth >= qw.scrollWidth - 2); }; qw.addEventListener('scroll', f, { passive: true }); requestAnimationFrame(f); }
  const inp = $('.numin', qe) || $('.ta:not(.xp-ta):not(.own-ta)', qe);
  if (inp) inp.addEventListener('input', () => { if (it.type === 'num') a.val = inp.value; else a.text = inp.value; save(); });
  $$('.xp-ta', qe).forEach(t => t.addEventListener('input', () => { a.parts = a.parts || []; a.parts[+t.dataset.part] = t.value; save(); }));
  $$('.own-ta', qe).forEach(t => t.addEventListener('input', () => { a.own = a.own || []; a.own[+t.dataset.i] = t.value; save(); }));
  $$('.cellin', qe).forEach(c => c.addEventListener(c.classList.contains('lbx') ? 'change' : 'input', () => { a.cells = a.cells || []; const r = +c.dataset.r, k = +c.dataset.k; (a.cells[r] = a.cells[r] || [])[k] = cellValue(c); save(); }));
  $$('.conf-seg button', qe).forEach(b => b.onclick = () => { a.conf = +b.dataset.v; save(); $$('.conf-seg button', qe).forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
  $('.q-check', qe).onclick = () => primary(id);
  const hb = $('.q-hint', qe); if (hb) hb.onclick = () => hint(id, it);
  const sb = $('.q-sol', qe); if (sb) sb.onclick = () => { if (!tried(a)) return; a.sol = true; if (!DONE.includes(a.st)) { a.st = 'correcth'; a.solved = false; } stamp(a); save(); showSol(qe, it); paintTabs(id); after(id); $('.q-check', qe).innerHTML = 'Next <kbd>Enter</kbd>'; };
  const sk = $('.q-skip', qe); if (sk) sk.onclick = () => { a.st = 'skipped'; stamp(a); save(); paintTabs(id); after(id); goNext(id); };
  $$('.look', qe).forEach(b => b.onclick = () => lookBack(b.dataset.look, qe));
  void q;
}
const stamp = a => { a.t = now(); };
function showFb(qe, cls, k, msg, done) { const fb = $('.fb', qe); fb.className = 'fb ' + cls; fb.innerHTML = `<span class="fb-k">${esc(k)}</span>${nobr(msg || '')}${done ? '<span class="nexthint">Press Enter for the next question.</span>' : ''}`; render(fb); }
function showSol(qe, it) { const q = it.q || {}; const s = $('.sol', qe); const txt = q.sol || q.model || (q.answer != null ? String(q.answer) : ''); s.innerHTML = `<span class="sol-k">solution</span>${nobr(txt)}`; render(s); }
function showReveal(qe, txt) { const s = $('.q-reveal', qe); s.innerHTML = `<span class="sol-k">what is going on</span>${nobr(txt)}`; render(s); }
function choose(id, it, i) {
  const a = rec(it.id); if (['correct1', 'correcth'].includes(a.st) || (it.type === 'predict' && a.tries > 0)) return;
  if (isMulti(it.q || {})) { const s = new Set(Array.isArray(a.choice) ? a.choice : []); s.has(i) ? s.delete(i) : s.add(i); a.choice = [...s].sort(); }
  else a.choice = i;
  a.checked = false; save();
  const sel = new Set(Array.isArray(a.choice) ? a.choice : [a.choice]);
  $$('.opt', qp(id)).forEach(b => { b.setAttribute('aria-checked', String(sel.has(+b.dataset.i))); b.classList.remove('is-wrong', 'is-right'); });
}

function primary(id) {
  const s = ss(id), it = itemsOf(id)[s.tab], q = it.q || {}, a = rec(it.id), qe = $('.q', qp(id));
  if (answered(it, a) || (isReveal(it) && a.revealed && it.type !== 'own')) return goNext(id);
  call('autoStart', 'on your first answer');
  const firstTry = () => a.tries === 1 && !a.hintsUsed && !a.sol;
  const record = (ans, ok) => { a.last = { t: now(), ans, ok }; if (a.firstOk == null) a.firstOk = !!ok; if (ok) a.solved = true; stamp(a); };
  if (it.type === 'mcq' || it.type === 'predict') {
    const none = a.choice == null || (Array.isArray(a.choice) && !a.choice.length);
    if (none) { showFb(qe, 'info', 'pick one', `Pick an option first: click it or press 1–${(q.options || []).length}.`); return; }
    a.tries++; a.checked = true; const r = checkItem(it, a.choice); a.lastOk = r.ok; record(a.choice, r.ok);
    if (it.type === 'predict') {
      a.st = r.ok ? 'correct1' : 'missed';
      a.fb = r.ok ? { c: 'ok', k: 'your guess was right', m: '' } : { c: 'info', k: 'your guess', m: wrongMessage(it, a.choice) || 'A guess before the lesson is fine: read why below.' };
    } else if (r.ok) { a.st = firstTry() ? 'correct1' : 'correcth'; a.fb = { c: 'ok', k: a.st === 'correct1' ? 'correct, first try' : 'correct', m: q.sol || '' }; }
    else { a.st = 'wrong'; const lab = Array.isArray(a.choice) ? 'not quite' : `not option ${a.choice + 1}`; a.fb = { c: 'bad', k: lab, m: wrongMessage(it, a.choice) || generic(it) }; }
  } else if (it.type === 'num') {
    const inp = $('.numin', qe); a.val = inp.value; const v = parseNum(inp.value);
    if (isNaN(v)) { showFb(qe, 'info', 'could not read that', 'I could not read a number. Try 0.6, 3/5 or 60%.'); return; }
    a.tries++; const r = checkItem(it, inp.value); record(inp.value.trim(), r.ok);
    if (r.ok) { a.st = firstTry() ? 'correct1' : 'correcth'; a.fb = { c: 'ok', k: a.st === 'correct1' ? 'correct, first try' : 'correct', m: q.sol || '' }; }
    else { a.st = 'wrong'; a.fb = { c: 'bad', k: `${inp.value.trim()} is not it`, m: wrongMessage(it, inp.value) || generic(it) }; }
  } else if (it.type === 'table') {
    a.cells = a.cells || []; $$('.cellin', qe).forEach(c => { const r = +c.dataset.r, k = +c.dataset.k; (a.cells[r] = a.cells[r] || [])[k] = cellValue(c); });
    const filled = $$('.cellin', qe).filter(c => String(cellValue(c)).trim() !== '').length;
    if (!filled) { showFb(qe, 'info', 'fill in a cell', 'Fill in the empty cells first (Enter moves to the next one).'); return; }
    a.tries++; const r = checkItem(it, a.cells); a.cellOk = r.cells; record(a.cells, r.ok);
    const nb = r.cells.flat().filter(x => x === false).length;
    if (r.ok) { a.st = firstTry() ? 'correct1' : 'correcth'; a.fb = { c: 'ok', k: a.st === 'correct1' ? 'all cells right, first try' : 'all cells right', m: q.sol || '' }; }
    else { a.st = 'wrong'; a.fb = { c: 'bad', k: `${nb} cell${nb === 1 ? '' : 's'} not right yet`, m: 'The cells marked ✗ are off. Fix them and press Enter, or take a hint.' }; }
  } else if (it.type === 'own') {
    a.own = $$('.own-ta', qe).map(t => t.value); if (!a.own.some(x => x.trim())) { showFb(qe, 'info', 'write first', 'Write at least one question with your answer.'); return; }
    a.tries++; a.st = 'correct1'; record(a.own, true); a.fb = { c: 'ok', k: 'saved', m: 'Saved with your progress. Bring them to the tutor if you want them checked.' };
  } else {   // reveal / exam: write first, then the model answer
    if (it.type === 'exam') a.parts = $$('.xp-ta', qe).map(t => t.value); else { const ta = $('.ta', qe); a.text = ta ? ta.value : ''; }
    a.revealed = true; a.tries++; record(it.type === 'exam' ? a.parts : a.text, null); save(); renderQ(id);
    const r = $('.sol', qp(id)); if (r) r.scrollIntoView({ block: 'nearest', behavior: smooth() }); return;
  }
  save(); renderQ(id); paintTabs(id); after(id);
  const nq = $('.q', qp(id)); const f = answered(it, a) ? $('.q-check', nq) : ($('.numin', nq) || $('.cellin.c-bad', nq) || $(`.opt[aria-checked="true"]`, nq));
  if (f) f.focus({ preventScroll: true });
}
const generic = it => it.q && it.q.generic ? it.q.generic : 'Not yet. Try again, take a hint, or open the solution.';

function showRubric(qe, id, it) {
  const q = it.q || {}, a = rec(it.id), s = $('.sol', qe);
  const rub = Array.isArray(q.rubric) ? q.rubric : [];
  const pts = rub.some(r => r && typeof r === 'object' && r.p != null);
  if (pts) {
    const got = a.score || [];
    s.innerHTML = `<span class="sol-k">${esc(q.rubric_title || 'marking scheme · tick what your answer has')}</span><ul class="rubric">${rub.map((r, i) => `<li><input type="checkbox" id="rb-${cid(it.id)}-${i}" ${got[i] ? 'checked' : ''}><label for="rb-${cid(it.id)}-${i}">${nobr(r.t ?? r)} <span class="pts">${esc(r.p ?? '')} P</span></label></li>`).join('')}</ul><div class="selfcheck"><button class="btn sm primary rb-mark">Mark it</button><span class="rb-sum">${got.filter(Boolean).length} / ${rub.length} points</span></div>`;
    render(s);
    $$('input', s).forEach((c, i) => c.onchange = () => { a.score = a.score || []; a.score[i] = c.checked; save(); $('.rb-sum', s).textContent = `${a.score.filter(Boolean).length} / ${rub.length} points`; });
    $('.rb-mark', s).onclick = () => { const n = (a.score || []).filter(Boolean).length; a.st = n === rub.length ? 'correct1' : n >= rub.length / 2 ? 'correcth' : 'missed'; a.solved = a.st !== 'missed'; stamp(a); a.fb = { c: n === rub.length ? 'ok' : a.st === 'correcth' ? 'info' : 'bad', k: `${n} / ${rub.length} points`, m: n === rub.length ? 'Full marks.' : 'Compare the unticked lines with the lesson; the look-back chips point to the right place.' }; save(); renderQ(id); paintTabs(id); after(id); };
    return;
  }
  const model = q.model ? `<div style="margin-top:6px">${nobr(q.model)}</div>` : '';
  s.innerHTML = `<span class="sol-k">${esc(q.rubric_title || 'model answer · compare with yours')}</span>${rub.length ? `<ul class="rubric">${rub.map(r => `<li><span class="pts">·</span><span>${nobr(typeof r === 'object' ? (r.t || '') : r)}</span></li>`).join('')}</ul>` : ''}${model}<div class="selfcheck"><span>How did yours compare?</span><button class="btn sm" data-v="correct1">Had it</button><button class="btn sm" data-v="correcth">Partly</button><button class="btn sm" data-v="missed">Missed it</button></div>`;
  render(s);
  $$('.selfcheck .btn', s).forEach(b => { if (a.st === b.dataset.v) b.classList.add('primary'); b.onclick = () => { a.st = b.dataset.v; a.solved = a.st !== 'missed'; if (a.firstOk == null) a.firstOk = a.st === 'correct1'; stamp(a); a.fb = { c: a.st === 'missed' ? 'bad' : 'ok', k: { correct1: 'had it', correcth: 'partly', missed: 'missed it' }[a.st], m: a.st === 'missed' ? 'Reread the passage behind the look-back chip, then try the wording again tomorrow.' : 'Good. The key phrase is the one the model answer marks in bold.' }; save(); renderQ(id); paintTabs(id); after(id); }; });
}
function hint(id, it) {
  const q = it.q || {}, a = rec(it.id), hs = q.hints || []; if (a.hintsUsed >= hs.length) return;
  a.hintsUsed = (a.hintsUsed || 0) + 1; stamp(a); save(); call('autoStart', 'on your first hint'); renderQ(id);
  const h = $$('.hint', qp(id)).pop(); if (h) h.scrollIntoView({ block: 'nearest', behavior: smooth() });
}
export function openHint(id) {   // used by the tutor /hint command
  const s = ss(id), it = itemsOf(id)[s.tab]; if (!it) return null; ui().open[id] = true; ui().auto[id] = true; renderSet(id, true);
  const a = rec(it.id); if ((it.q.hints || []).length && a.hintsUsed < 1) { a.hintsUsed = 1; save(); renderQ(id); }
  return it;
}
function goNext(id) {
  const s = ss(id), its = itemsOf(id);
  if (s.tab < its.length - 1) { selectTab(id, s.tab + 1); focusQ(id); return; }
  const firstOpen = its.findIndex(it => !DONE.includes(rec(it.id).st));
  if (firstOpen >= 0) { selectTab(id, firstOpen); focusQ(id); return; }
  ui().open[id] = false; save(); renderSet(id, true); paintAllSets(); call('paintOutline');
  const row = document.getElementById(setDomId(id)); const nx = row && (row.nextElementSibling || (row.closest('.sec') && row.closest('.sec').nextElementSibling));
  if (nx) setTimeout(() => nx.scrollIntoView({ behavior: smooth(), block: 'start' }), RM() ? 0 : 200);
}
function focusQ(id) { const q = $('.q', qp(id)); const f = q && ($('.numin,.cellin,.ta,.opt', q) || $('.q-check', q)); if (f) f.focus({ preventScroll: true }); }
function after(id) {
  const its = itemsOf(id); call('creditSet', id, its.filter(it => DONE.includes(rec(it.id).st)).length, its.length);
  call('paintOutline'); paintAllSets();
}
function cardKeys(e, id) {
  const t = e.target; const s = ss(id), it = itemsOf(id)[s.tab]; if (!it) return;
  if (t.closest('.qs-toggle')) return;
  if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if (t.tagName === 'BUTTON' && !t.classList.contains('opt') && !t.classList.contains('q-check') && !t.classList.contains('qtab')) return;
    if (t.tagName === 'A') return;
    if (t.classList.contains('qtab')) { e.preventDefault(); focusQ(id); return; }
    if (t.type === 'checkbox') return;
    if (t.classList.contains('xp-ta')) { const nx = t.closest('.xp').nextElementSibling; if (nx) { e.preventDefault(); nx.querySelector('textarea').focus(); return; } }
    if (t.classList.contains('own-ta')) { const all = $$('.own-ta', qp(id)); const i = all.indexOf(t); if (i < all.length - 1) { e.preventDefault(); all[i + 1].focus(); return; } }
    if (t.classList.contains('cellin')) { const all = $$('.cellin', qp(id)); const i = all.indexOf(t); const empty = all.find((c, j) => j > i && !String(cellValue(c)).trim()); if (empty && !t.classList.contains('lbx')) { e.preventDefault(); empty.focus(); return; } }
    if (t.classList.contains('lbx')) return;
    e.preventDefault(); primary(id); return;
  }
  if (/^[1-9]$/.test(e.key) && (it.type === 'mcq' || it.type === 'predict') && !t.closest('input,textarea,select')) {
    const i = +e.key - 1; if (i < (it.q.options || []).length) { e.preventDefault(); choose(id, it, i); const b = $(`.opt[data-i="${i}"]`, qp(id)); if (b) b.focus(); }
  }
}
export function paintAllSets() { ctx.setOrder.forEach(x => { const c = cardEl(x); if (c) c.dataset.status = setStatus(x); }); }

/* ---------- look-back ---------- */
let backTo = null;
function lookBack(bid, fromQ) {
  const t = document.getElementById(blockDomId(bid)); if (!t) return;
  backTo = { el: fromQ.closest('.qset'), y: scrollY, left: false }; progHold();
  const pill = $('#backPill');
  pill.dataset.dir = (t.getBoundingClientRect().top + scrollY < backTo.y) ? 'down' : 'up';   // arrow points toward the question
  t.scrollIntoView({ behavior: smooth(), block: 'start' });
  const f = t.querySelector('.pr') || t; f.classList.remove('flash'); void f.offsetWidth; f.classList.add('flash'); setTimeout(() => f.classList.remove('flash'), 1900);
  pill.classList.add('show');
}
let holdUntil = 0; const progHold = (ms = 1400) => { holdUntil = performance.now() + ms; };
export function initQsets() {
  const pill = $('#backPill');
  pill.onclick = () => { if (!backTo) return; progHold(); scrollTo({ top: backTo.y, behavior: smooth() }); const el = backTo.el; backTo = null; pill.classList.remove('show'); setTimeout(() => { const f = el && el.querySelector('.q-check'); if (f) f.focus({ preventScroll: true }); }, RM() ? 0 : 450); };
  addEventListener('scroll', () => { if (!backTo) return; const d = Math.abs(scrollY - backTo.y); if (d > 160) backTo.left = true; if (backTo.left && d < 40) { backTo = null; pill.classList.remove('show'); } }, { passive: true });
  ctx.setOrder.forEach(id => renderSet(id, false));
  initAutoExpand();
}

/* ---------- auto-expand (setting "Auto-expand next questions", default on) ----------
   Tuned so a set does not open too eagerly: a collapsed unfinished set opens only when its top has come up to about
   the MIDDLE of the window (between 5% and 55% of the height) and the learner has then been scrolling DOWN slowly, or paused, for
   250 ms. It opens softly (--d-set 520 ms, ease-out; instant with reduced motion) and its card glows once so the 'Next'
   card is easy to notice. One set per settle. Never: scrolling up, done (answered or skipped) sets, optional/extra sets or
   skipped chapters, a set the learner collapsed by hand, during a look-back jump. Fast scrolling (> 1.5 viewports/s) opens nothing;
   after it only the first set in the zone opens and the others in the zone at that moment are passed over. It grows
   downward below what the learner is reading, so nothing the learner looks at moves; focus is never touched. */
const BAND_TOP = 0.05, BAND_LINE = 0.55, FAST = 1.5, SETTLE_MS = 250;
const passed = new Set();
function eligible(id) {
  const d = setDef(id), ch = ctx.sets[id].chapter;
  if (ctx.S.ui.autoExpand === false) return false;
  if (d.optional || d.extra || ch.optional || ui().skipped[ch.id]) return false;
  if (isOpen(id) || ui().manual && ui().manual[id] || passed.has(id)) return false;
  return setStatus(id) !== 'done';
}
function openAuto(id) {
  const card = cardEl(id); if (!card) return;
  ui().open[id] = true; ui().auto[id] = true; save();
  card.classList.remove('noanim'); card.classList.add('open'); $('.qs-toggle', card).setAttribute('aria-expanded', 'true');
  card.dataset.status = setStatus(id); paintTabs(id);
  card.classList.add('just-open'); setTimeout(() => card.classList.remove('just-open'), 1600);
}
function initAutoExpand() {
  ui().manual = ui().manual || {};
  /* a click on the header is a manual choice: never auto-open that set again */
  document.addEventListener('click', e => { const t = e.target.closest && e.target.closest('.qs-toggle'); if (t) { const id = t.closest('.qset').dataset.set; ui().manual[id] = true; save(); } }, true);
  let lastY = scrollY, lastDir = 0, wasFast = false, settleT = 0; const hist = [];
  const speed = () => { const now = performance.now(); hist.push({ t: now, y: scrollY }); while (hist.length && now - hist[0].t > 300) hist.shift(); const a = hist[0], dt = (now - a.t) / 1000; return dt > 0.05 ? Math.abs(scrollY - a.y) / innerHeight / dt : 0; };
  const inBand = () => ctx.setOrder.filter(id => { const row = document.getElementById(setDomId(id)); if (!row) return false; const t = row.getBoundingClientRect().top; return t >= innerHeight * BAND_TOP && t <= innerHeight * BAND_LINE; });
  function consider() {
    settleT = 0;
    if (performance.now() < holdUntil || lastDir <= 0) return;
    const band = inBand().filter(eligible); if (!band.length) { wasFast = false; return; }
    openAuto(band[0]);
    if (wasFast) band.slice(1).forEach(id => passed.add(id));
    wasFast = false;
  }
  addEventListener('scroll', () => {
    const dy = scrollY - lastY; lastY = scrollY; if (dy) lastDir = Math.sign(dy);
    if (speed() > FAST) { wasFast = true; clearTimeout(settleT); settleT = 0; return; }   // fast: nothing, restart the settle wait
    if (!settleT) settleT = setTimeout(consider, SETTLE_MS);                            // slow or pausing: open after 250 ms
  }, { passive: true });
  ctx.autoExpand = { consider, eligible, passed };
}
ctx.renderSet = renderSet; ctx.setStatus = setStatus; ctx.openHint = openHint;
