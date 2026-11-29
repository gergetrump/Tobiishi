import { Topic, TileState, COURSES } from "../core/data";

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e;
};

export function makeUI(root: HTMLElement, byId: Map<string, Topic>, dependents: Map<string, Topic[]>, onPick: (id: string | null) => void) {
  const hud = h("div", "hud"); hud.append(h("h1", undefined, "Study map"));
  const lg = h("div", "legend");
  for (const c of COURSES) { const s = h("span"); const i = h("i"); i.style.background = `hsl(${c.hue} 38% 62%)`; s.append(i, c.title); lg.append(s); }
  hud.append(lg);
  const hint = h("div", "hint", "drag: pan   right-drag / two fingers: rotate   wheel / pinch: zoom   click a tile");
  const panel = h("aside", "panel"); panel.setAttribute("aria-live", "polite");
  const vig = h("div", "vignette");
  root.append(vig, hud, hint, panel);

  const chip = (t: Topic) => { const b = h("button", "chip", t.title); b.onclick = () => onPick(t.id); return b; };
  const list = (title: string, ts: Topic[]) => {
    const f = document.createDocumentFragment(); f.append(h("h3", undefined, title));
    if (!ts.length) f.append(h("div", "none", "none")); else { const c = h("div", "chips"); ts.forEach((t) => c.append(chip(t))); f.append(c); }
    return f;
  };
  const stateText: Record<TileState, string> = { mastered: "Mastered", learning: "In progress", frontier: "Ready to start", locked: "Locked: finish prerequisites first" };

  return {
    show(t: Topic, st: TileState) {
      panel.replaceChildren();
      const x = h("button", "close", "×"); x.setAttribute("aria-label", "Close"); x.onclick = () => onPick(null);
      const course = COURSES.find((c) => c.id === t.course)?.title ?? t.course;
      panel.append(x, h("h2", undefined, t.title), h("div", "sub", `${course} · ${stateText[st]}`));
      const bar = h("div", "bar"), fill = h("b"); fill.style.width = `${Math.round(t.mastery * 100)}%`; bar.append(fill);
      panel.append(bar, h("div", "sub", `${Math.round(t.mastery * 100)}% mastery`));
      panel.append(list("Prerequisites", t.prereqs.map((p) => byId.get(p)!).filter(Boolean)), list("Unlocks", dependents.get(t.id) ?? []));
      panel.append(h("h3", undefined, `Levels ${t.levelsDone}/${t.levels}`));
      const lv = h("div", "levels"); for (let i = 0; i < t.levels; i++) lv.append(h("div", "lv" + (i < t.levelsDone ? " done" : ""), String(i + 1)));
      panel.append(lv); panel.classList.add("open");
    },
    hide() { panel.classList.remove("open"); },
  };
}

export function makeLabels(root: HTMLElement, topics: Topic[]) {
  const els = new Map<string, HTMLElement>();
  for (const t of topics) { const e = h("div", "label", t.title); root.append(e); els.set(t.id, e); }
  return els;
}
