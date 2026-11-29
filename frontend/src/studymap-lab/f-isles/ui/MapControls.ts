import type { GenParams } from "../data/generateMap";

/** Query-string round trip, so a regenerated map survives the reload and can be shared as a link. */
export function readParams(): GenParams {
  const q = new URLSearchParams(location.search);
  const courses = Math.max(1, Math.min(12, Number(q.get("courses")) || 4));
  const seed = Number(q.get("seed")) || 7;
  const p = (q.get("p") ?? "").split(",").map((v) => Math.max(0, Math.min(100, Number(v) || 0)));
  const progressPct = Array.from({ length: 12 }, (_, i) => p[i] ?? [60, 25, 0, 100][i] ?? 0);
  const fogPct = Math.max(0, Math.min(100, Number(q.get("fog")) || 0));
  return { seed, courses, progressPct, fogPct };
}

function writeParams(p: GenParams) {
  const q = new URLSearchParams(location.search);
  q.set("courses", String(p.courses));
  q.set("seed", String(p.seed));
  q.set("p", p.progressPct.join(","));
  q.set("fog", String(p.fogPct ?? 0));
  history.replaceState(null, "", `${location.pathname}?${q}`);
}

const CSS = `
.mc{position:fixed;left:12px;top:12px;width:min(250px,calc(100vw - 24px));max-height:calc(100vh - 90px);overflow-y:auto;box-sizing:border-box;padding:10px 12px;
  font:12px/1.4 system-ui,sans-serif;color:#e8e8ea;background:rgba(20,22,26,.78);border-radius:12px;z-index:5;user-select:none}
.mc summary{cursor:pointer;font-weight:600;white-space:nowrap}
.mc label{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:2px 8px;margin-top:8px;min-width:0}
.mc label span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mc input[type=range]{grid-column:1/-1;width:100%;margin:0}
.mc b{font-weight:600;font-variant-numeric:tabular-nums}
.mc .row{display:flex;gap:6px;margin-top:8px}
.mc .row input{flex:1;min-width:0;padding:3px 6px;border-radius:6px;border:0;background:rgba(255,255,255,.12);color:inherit;font:inherit}
.mc button{padding:3px 9px;border-radius:6px;border:0;cursor:pointer;background:rgba(255,255,255,.18);color:inherit;font:inherit;white-space:nowrap}
.mc h4{margin:12px 0 0;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;opacity:.65}
`;

export interface MapControlsHooks {
  courseTitles: string[];
  /** Called while a progress slider moves. */
  onProgress?: (pct: number[]) => void;
  /** Called while the fog slider moves (percent of later chapters not generated yet). */
  onFog?: (pct: number) => void;
}

/**
 * Side panel with the generator inputs. Course count and seed regenerate the map (page reload with the same
 * query string); progress sliders only change progress and call `onProgress`.
 */
export function mountMapControls(params: GenParams, hooks: MapControlsHooks) {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  const box = document.createElement("details");
  box.className = "mc";
  box.open = true;
  const pct = params.progressPct.slice();
  box.innerHTML =
    '<summary>Map generator</summary>' +
    `<label><span>Courses (islands)</span><b data-cv>${params.courses}</b><input data-courses type="range" min="1" max="12" step="1" value="${params.courses}" aria-label="Number of courses" /></label>` +
    `<div class="row"><input data-seed type="number" value="${params.seed}" aria-label="Seed" /><button data-shuffle type="button">Shuffle</button></div>` +
    `<label><span>Fog: chapters not generated</span><b data-fv>${params.fogPct ?? 0}%</b><input data-fog type="range" min="0" max="100" step="5" value="${params.fogPct ?? 0}" aria-label="Fog" /></label>` +
    '<h4>Progress per course</h4><div data-list></div>';
  document.body.append(box);

  const reload = (() => {
    let t = 0;
    return () => { clearTimeout(t); t = window.setTimeout(() => location.reload(), 300); };
  })();
  const q = <T extends HTMLElement>(s: string) => box.querySelector(s) as T;

  const courses = q<HTMLInputElement>("[data-courses]");
  courses.oninput = () => {
    params.courses = Number(courses.value);
    q("[data-cv]").textContent = courses.value;
    writeParams(params);
    reload();
  };
  const seed = q<HTMLInputElement>("[data-seed]");
  const setSeed = (v: number) => { params.seed = v; seed.value = String(v); writeParams(params); reload(); };
  seed.onchange = () => setSeed(Math.floor(Number(seed.value)) || 1);
  q<HTMLButtonElement>("[data-shuffle]").onclick = () => setSeed(1 + Math.floor(Math.random() * 9999));

  const fog = q<HTMLInputElement>("[data-fog]");
  fog.oninput = () => {
    params.fogPct = Number(fog.value);
    q("[data-fv]").textContent = `${fog.value}%`;
    writeParams(params);
    hooks.onFog?.(params.fogPct);
  };

  const list = q("[data-list]");
  hooks.courseTitles.forEach((title, i) => {
    const l = document.createElement("label");
    const name = document.createElement("span");
    name.textContent = title;
    const val = document.createElement("b");
    val.textContent = `${pct[i]}%`;
    const r = document.createElement("input");
    Object.assign(r, { type: "range", min: "0", max: "100", step: "5", value: String(pct[i]) });
    r.setAttribute("aria-label", `Progress ${title}`);
    r.oninput = () => {
      pct[i] = Number(r.value);
      val.textContent = `${pct[i]}%`;
      params.progressPct = pct;
      writeParams(params);
      hooks.onProgress?.(pct.slice());
    };
    l.append(name, val, r);
    list.append(l);
  });
  writeParams(params);
  return box;
}
