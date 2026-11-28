import "@fontsource-variable/fraunces";
import { select } from "d3-selection";
import { zoom, zoomIdentity, ZoomTransform } from "d3-zoom";
import { COURSES, Topic } from "../core/data";
import { build, Model, Tile, topics as TOPICS } from "./render";
import "./style.css";

const app = document.getElementById("app")!;
const byId = new Map(TOPICS.map((t) => [t.id, t]));
const dependents = new Map<string, Topic[]>();
for (const t of TOPICS) for (const p of t.prereqs) dependents.set(p, [...(dependents.get(p) ?? []), t]);
const courseOf = (id: string) => COURSES.find((c) => c.id === id)!;
const courseCol = (id: string) => `hsl(${courseOf(id).hue} 42% 38%)`;
const tierName = (t: Topic, st?: string) =>
  st === "locked" ? "Unexplored forest" : st === "frontier" ? "Empty meadow, lantern lit" : t.mastery < 0.3 ? "A field and a cottage" : t.mastery < 0.55 ? "Hamlet" : t.mastery < 0.85 ? "Village" : "Town with a tower";

app.innerHTML = `<div class="loading">Drawing the map…</div>`;
setTimeout(init, 30);

function init() {
  let m: Model;
  try { m = build(); } catch (e) { app.innerHTML = `<div class="err">Could not draw the map: ${(e as Error).message}</div>`; throw e; }
  app.innerHTML = "";
  const view = document.createElement("div"); view.className = "view";
  const world = document.createElement("div"); world.className = "world"; world.style.width = m.W + "px"; world.style.height = m.H + "px";
  m.canvas.style.width = m.W + "px"; m.canvas.style.height = m.H + "px";
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg"); svg.setAttribute("width", String(m.W)); svg.setAttribute("height", String(m.H));
  svg.setAttribute("viewBox", `${m.minX} ${m.minY} ${m.W} ${m.H}`);
  world.append(m.canvas, svg);
  for (const l of m.lanterns) { const g = document.createElement("div"); g.className = "glow"; g.style.left = l.x - m.minX + "px"; g.style.top = l.y - m.minY + "px"; world.append(g); }
  const labels = new Map<string, HTMLElement>();
  for (const t of m.tiles) if (t.topic) {
    const el = document.createElement("div"); el.className = "lab" + (t.state === "locked" ? " locked" : "");
    el.style.left = t.c.x - m.minX + "px"; el.style.top = t.c.y - m.minY + "px"; el.style.setProperty("--c", courseCol(t.topic.course));
    el.innerHTML = `<span></span><i></i>`; (el.firstChild as HTMLElement).textContent = t.topic.title; world.append(el); labels.set(t.topic.id, el);
  }
  view.append(world);
  const title = document.createElement("div"); title.className = "title"; title.innerHTML = `Study map<small>drag to pan, scroll to zoom, tap a tile</small>`;
  const zbox = document.createElement("div"); zbox.className = "zoom"; zbox.innerHTML = `<button aria-label="Zoom in">+</button><button aria-label="Zoom out">−</button><button aria-label="Fit" style="font-size:14px">⌂</button>`;
  const panel = document.createElement("div"); panel.className = "panel";
  app.append(view, title, zbox, panel);

  // ---- zoom
  let tf: ZoomTransform = zoomIdentity;
  const isMobile = () => matchMedia("(max-width:640px)").matches;
  const visible = () => {
    const w = view.clientWidth, h = view.clientHeight, open = panel.classList.contains("open");
    return isMobile() ? { x: 0, y: 0, w, h: open ? h * 0.56 : h } : { x: 0, y: 0, w: open ? w - 346 : w, h };
  };
  const coverK = () => Math.max(view.clientWidth / m.W, view.clientHeight / m.H);
  const lb = { cx: (m.landBox.x0 + m.landBox.x1) / 2 - m.minX, cy: (m.landBox.y0 + m.landBox.y1) / 2 - m.minY, w: m.landBox.x1 - m.landBox.x0, h: m.landBox.y1 - m.landBox.y0 };
  const fitK = () => { const v = visible(); return Math.max(coverK(), Math.min(v.w / (lb.w * 1.08), v.h / (lb.h * 1.08))); };
  const z = zoom<HTMLDivElement, unknown>().scaleExtent([0.2, 5]).translateExtent([[0, 0], [m.W, m.H]]).on("zoom", (e) => {
    tf = e.transform; world.style.transform = `translate(${tf.x}px,${tf.y}px) scale(${tf.k})`;
    world.style.setProperty("--ls", String(Math.min(2.2, Math.max(0.3, (isMobile() ? 0.8 : 0.85) / tf.k))));
  });
  const sel = select(view); sel.call(z).on("dblclick.zoom", null);
  const fit = (animate = false) => {
    const v = visible(), k = fitK();
    const t = zoomIdentity.translate(v.w / 2 - lb.cx * k, v.h / 2 - lb.cy * k).scale(k);
    (animate ? sel.transition().duration(450) as any : sel).call(z.transform as any, t);
  };
  z.scaleExtent([coverK(), 5]);
  fit();
  const by = (f: number) => sel.transition().duration(250).call(z.scaleBy as any, f);
  const [bi, bo, bf] = zbox.querySelectorAll("button");
  bi.onclick = () => by(1.5); bo.onclick = () => by(1 / 1.5); bf.onclick = () => fit(true);
  addEventListener("resize", () => { z.scaleExtent([coverK(), 5]); });

  // ---- highlight layer
  const ring = (t: Tile, cls: string) => {
    let r = m.radiusOf(t); const N = r.length; r = r.map((_, k) => (r[(k + N - 2) % N] + r[(k + N - 1) % N] + r[k] + r[(k + 1) % N] + r[(k + 2) % N]) / 5);
    const P = r.map((d, k) => [t.c.x + Math.cos((k / N) * 6.283) * (d - 2), t.c.y + Math.sin((k / N) * 6.283) * (d - 2)]);
    let d = ""; for (let k = 0; k < N; k++) { const a = P[k], b = P[(k + 1) % N]; d += (k ? "L" : "M") + a[0].toFixed(1) + "," + a[1].toFixed(1) + (k === N - 1 ? "L" + b[0].toFixed(1) + "," + b[1].toFixed(1) + "Z" : ""); }
    const p = document.createElementNS(svgNS, "path"); p.setAttribute("d", d); p.setAttribute("class", "ring " + cls); p.setAttribute("vector-effect", "non-scaling-stroke"); return p;
  };
  const route = (a: string, b: string, cls: string) => {
    const rd = m.roads.find((r) => r.a === a && r.b === b)!;
    const p = document.createElementNS(svgNS, "polyline"); p.setAttribute("points", rd.pts.map((q) => q.x.toFixed(1) + "," + q.y.toFixed(1)).join(" ")); p.setAttribute("class", "route " + cls); p.setAttribute("vector-effect", "non-scaling-stroke"); return p;
  };
  const hovG = document.createElementNS(svgNS, "g"), selG = document.createElementNS(svgNS, "g"); svg.append(hovG, selG);
  let hov: Tile | null = null, cur: Tile | null = null;

  const tileAtEvent = (e: { clientX: number; clientY: number }) => {
    const r = view.getBoundingClientRect();
    const wx = (e.clientX - r.left - tf.x) / tf.k + m.minX, wy = (e.clientY - r.top - tf.y) / tf.k + m.minY;
    const o = m.ownerAt(wx, wy); const t = o >= 0 ? m.tiles[o] : null; return t && t.topic ? t : null;
  };
  view.addEventListener("pointermove", (e) => {
    if (e.buttons) return;
    const t = tileAtEvent(e); if (t === hov) return;
    hov = t; hovG.replaceChildren(); labels.forEach((l) => l.classList.remove("hov"));
    if (t && t !== cur) { hovG.append(ring(t, "hov")); labels.get(t.topic!.id)!.classList.add("hov"); }
    view.style.cursor = t ? "pointer" : "";
  });
  view.addEventListener("click", (e) => { const t = tileAtEvent(e); t ? select_(t) : close(); });

  function select_(t: Tile, focus = true) {
    cur = t; const tp = t.topic!;
    hovG.replaceChildren(); selG.replaceChildren(); selG.append(ring(t, "sel"));
    for (const p of tp.prereqs) selG.append(route(p, tp.id, ""));
    for (const d of dependents.get(tp.id) ?? []) selG.append(route(tp.id, d.id, "out"));
    labels.forEach((l, id) => l.classList.toggle("sel", id === tp.id));
    const c = courseOf(tp.course);
    const li = (o: Topic, dir: string) => `<li><button data-id="${o.id}" class="${o.mastery < 0.5 && dir === "in" ? "dim" : ""}"><span>${dir === "in" ? (o.mastery >= 0.5 ? "✔" : "⚑") : "➜"}</span>${esc(o.title)}</button></li>`;
    const pre = tp.prereqs.map((p) => byId.get(p)!), post = dependents.get(tp.id) ?? [];
    panel.innerHTML = `<button class="close" aria-label="Close">✕</button>
      <span class="chip" style="--c:${courseCol(tp.course)}">${esc(c.title)}</span>
      <h2>${esc(tp.title)}</h2><div class="tier">${tierName(tp, t.state)}, mastery ${Math.round(tp.mastery * 100)}%</div>
      <div class="bar"><b style="width:${tp.mastery * 100}%"></b></div>
      <h3>Roads in (prerequisites)</h3>${pre.length ? `<ul>${pre.map((o) => li(o, "in")).join("")}</ul>` : `<div class="none">A starting point, no prerequisites.</div>`}
      <h3>Roads out (unlocks)</h3>${post.length ? `<ul>${post.map((o) => li(o, "out")).join("")}</ul>` : `<div class="none">Nothing builds on this yet.</div>`}
      <h3>Levels ${tp.levelsDone}/${tp.levels}</h3><div class="pips">${Array.from({ length: tp.levels }, (_, k) => `<div class="pip ${k < tp.levelsDone ? "on" : ""}">${k + 1}</div>`).join("")}</div>`;
    (panel.querySelector(".close") as HTMLElement).onclick = close;
    panel.querySelectorAll<HTMLElement>("li button").forEach((b) => (b.onclick = () => select_(m.byTopic.get(b.dataset.id!)!)));
    panel.classList.add("open"); panel.scrollTop = 0;
    if (focus) focusOn(t);
  }
  function focusOn(t: Tile) {
    const v = visible(), k = Math.max(tf.k, 0.9);
    const tr = zoomIdentity.translate(v.w / 2 - (t.c.x - m.minX) * k, v.h / 2 - (t.c.y - m.minY) * k).scale(k);
    sel.transition().duration(450).call(z.transform as any, tr);
  }
  function close() {
    cur = null; selG.replaceChildren(); panel.classList.remove("open"); labels.forEach((l) => l.classList.remove("sel"));
  }
  addEventListener("keydown", (e) => e.key === "Escape" && close());
  (window as any).__map = { select: (id: string) => select_(m.byTopic.get(id)!), fit, zoomTo: (k: number, id?: string) => {
    const t = id ? m.byTopic.get(id)! : null, v = visible(), cx = t ? t.c.x - m.minX : m.W / 2, cy = t ? t.c.y - m.minY : m.H / 2;
    sel.call(z.transform as any, zoomIdentity.translate(v.w / 2 - cx * k, v.h / 2 - cy * k).scale(k));
  } };
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
