/* Pure answer checking (no DOM). Keys stay in JS memory; nothing here renders. */
export function parseNum(s) {
  s = String(s ?? '').trim().replace(/\s+/g, '').replace(/[−–]/g, '-').replace(',', '.'); if (!s) return NaN;
  let m;
  if ((m = s.match(/^(-?\d*\.?\d+(?:e-?\d+)?)%$/i))) return parseFloat(m[1]) / 100;
  if ((m = s.match(/^(-?\d*\.?\d+)\/(-?\d*\.?\d+)$/))) { const d = parseFloat(m[2]); return d ? parseFloat(m[1]) / d : NaN; }
  if (/^-?\d*\.?\d+(e-?\d+)?$/i.test(s)) return parseFloat(s);
  return NaN;
}
/* tolerance: absolute `tol` or relative `rel` (whichever is larger); with neither, exact up to 1e-9 */
export function near(x, y, tol, rel) {
  const lim = Math.max(+tol || 0, Math.abs(y) * (+rel || 0), 1e-9);
  return Math.abs(x - y) <= lim + 1e-12;
}
export const correctSet = q => (Array.isArray(q.correct) ? q.correct : [q.correct]).map(Number).sort();
export const isMulti = q => !!q.multi || (Array.isArray(q.correct) && q.correct.length > 1);

/* returns {ok, cells?} ; table cells: per-cell booleans for input cells (null for given cells) */
export function checkItem(item, ans) {
  const q = item.q || {};
  switch (item.type) {
    case 'mcq': case 'predict': {
      const want = correctSet(q); const got = (Array.isArray(ans) ? ans : [ans]).map(Number).sort();
      return { ok: want.length === got.length && want.every((v, i) => v === got[i]) };
    }
    case 'num': {
      const v = parseNum(ans); if (isNaN(v)) return { ok: false, unreadable: true };
      return { ok: near(v, +q.answer, q.tol, q.rel ?? 0.01), v };
    }
    case 'table': {
      const cells = (q.rows || []).map((row, r) => row.map((c, k) => {
        if (!c || typeof c !== 'object') return null;
        const a = ans && ans[r] ? ans[r][k] : undefined;
        if (Array.isArray(c.sel)) return a !== undefined && a !== '' && +a === +c.a;
        const v = parseNum(a); return !isNaN(v) && near(v, +c.a, c.tol ?? q.tol, c.rel ?? q.rel ?? 0.01);
      }));
      const all = cells.flat().filter(x => x !== null);
      return { ok: all.length > 0 && all.every(Boolean), cells };
    }
    default: return { ok: null };
  }
}
/* specific wrong-answer message if the content has one (q.why per option, q.mistakes [{v,m}], q.wrong) */
export function wrongMessage(item, ans) {
  const q = item.q || {};
  if ((item.type === 'mcq' || item.type === 'predict') && q.why && !Array.isArray(ans) && q.why[ans] != null) return q.why[ans];
  if (item.type === 'num' && Array.isArray(q.mistakes)) { const v = parseNum(ans); const mk = q.mistakes.find(m => near(v, +m.v, 0, 0.01)); if (mk) return mk.m; }
  if (Array.isArray(q.wrong)) {   // [{index, msg}] for options, [{value, msg}] for numbers (MANIFEST.md extras)
    if (item.type === 'num') { const v = parseNum(ans); const w = q.wrong.find(m => m.value != null && near(v, +m.value, 0, q.rel || 0.01)); if (w) return w.msg; }
    else { const w = q.wrong.find(m => m.index != null && !Array.isArray(ans) && +m.index === +ans); if (w) return w.msg; }
  } else if (q.wrong && typeof q.wrong === 'object' && q.wrong[ans] != null) return q.wrong[ans];
  return null;
}
