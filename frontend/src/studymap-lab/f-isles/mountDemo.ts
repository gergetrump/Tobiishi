import { mountMap } from "./mount";
import type { LevelStatus, MapHandle, MapInput, MapIsland, MapTopic } from "./mountTypes";

/* Demo of the mountable map with mock data: buttons exercise update(), the camera calls and destroy / remount. */

const topic = (id: string, title: string, status: LevelStatus, kind: MapTopic["kind"] = "topic"): MapTopic => ({
  id, title, kind, status,
  progress: status === "done" ? { reading: 1, answered: 8, total: 8, firstTry: 6, done: true }
    : status === "generated" ? { reading: 0.4, answered: 2, total: 8, firstTry: 2, done: false } : undefined,
});

const initial = (): MapInput => ({
  seed: 11,
  selectedIslandId: "la",
  islands: [
    { id: "la", title: "Linear Algebra", topics: [
      topic("vec", "Vectors & Spaces", "done"), topic("mat", "Matrices as Maps", "done"), topic("mat-x", "Practice: Linear Maps", "generated", "exercise"),
      topic("det", "Determinants", "generated"), topic("eig", "Eigenvalues", "known"), topic("orth", "Orthogonality", "known"),
      topic("svd", "Singular Values", "fogged"), topic("pca", "Principal Components", "fogged"),
    ] },
    { id: "prob", title: "Probability", topics: [
      topic("ev", "Events & Counting", "done"), topic("cond", "Conditional Probability", "generated"), topic("cond-x", "Practice: Counting", "known", "exercise"),
      topic("bayes", "Bayes' Rule", "known"), topic("rv", "Random Variables", "fogged"), topic("exp", "Expectation", "fogged"), topic("lim", "Limit Theorems", "fogged"),
    ] },
    { id: "opt", title: "Optimisation", topics: [
      topic("cvx", "Convex Sets", "generated"), topic("gd", "Gradient Descent", "generated"), topic("gd-x", "Practice: Step Sizes", "known", "exercise"),
      topic("step", "Step Sizes", "known"), topic("mom", "Momentum", "fogged"), topic("dual", "Duality", "fogged"),
    ] },
  ],
  members: [
    { id: "u1", name: "Mara", islandId: "la", topicId: "mat", completedTopicIds: ["vec", "mat"] },
    { id: "u2", name: "Jonas", islandId: "la", topicId: "mat", completedTopicIds: ["vec"] },
    { id: "u1", name: "Mara", islandId: "prob", topicId: "ev", completedTopicIds: ["ev"] },
    { id: "u3", name: "Lea", islandId: "opt", topicId: null, completedTopicIds: [] },
  ],
});

const CSS = `
html,body{margin:0;height:100%;background:#14161a;font:13px/1.4 system-ui,sans-serif;color:#2b2118}
#map{position:fixed;inset:0}
#panel{position:fixed;left:12px;top:12px;z-index:5;width:min(300px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow-y:auto;box-sizing:border-box;
  padding:10px 12px;border-radius:12px;background:#fbf4e6;box-shadow:0 6px 20px rgba(15,25,55,.35)}
#panel h1{margin:0 0 6px;font-size:14px}
#panel .row{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}
#panel button,#panel select{font:inherit;padding:5px 9px;border-radius:8px;border:1px solid #cbb994;background:#fff8ee;color:inherit;cursor:pointer;max-width:100%}
#panel button:disabled{opacity:.5;cursor:default}
#log{margin:0;max-height:120px;overflow-y:auto;font:11px/1.35 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;color:#5a4a3a}
#tag{position:fixed;z-index:4;pointer-events:none;padding:2px 8px;border-radius:8px;background:#2b2118;color:#fff8ee;font-size:12px;white-space:nowrap;transform:translate(-50%,-140%)}
#tag[hidden]{display:none}
`;

async function main() {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.append(style);
  const el = document.getElementById("map")!;
  const panel = document.createElement("div");
  panel.id = "panel";
  panel.innerHTML =
    '<h1>mountMap demo</h1>' +
    '<div class="row"><select data-island aria-label="Island"></select></div>' +
    '<div class="row"><button data-a="add">Add topic</button><button data-a="remove">Remove topic</button><button data-a="unfog">Unfog next topic</button><button data-a="advance">Advance status</button></div>' +
    '<div class="row"><button data-a="addIsland">Add island</button><button data-a="removeIsland">Remove island</button><button data-a="move">Move member</button></div>' +
    '<div class="row"><button data-a="fly">flyToIsland</button><button data-a="topic">flyToTopic</button><button data-a="member">flyToMember</button><button data-a="all">frameAll</button></div>' +
    '<div class="row"><button data-a="drag">setDragTarget</button><button data-a="interactive">Toggle interactive</button><button data-a="remount">destroy + remount</button></div>' +
    '<pre id="log" aria-live="polite"></pre>';
  const tag = document.createElement("div");
  tag.id = "tag";
  tag.hidden = true;
  document.body.append(panel, tag);
  const select = panel.querySelector<HTMLSelectElement>("[data-island]")!;
  const logEl = panel.querySelector<HTMLElement>("#log")!;
  const log = (text: string) => { logEl.textContent = `${text}\n${logEl.textContent ?? ""}`.slice(0, 1500); };

  let input = initial();
  let handle!: MapHandle;
  let hovered: { memberId: string; islandId?: string } | null = null;
  let counter = 0;
  let dragOn = false;

  const fillSelect = () => {
    const keep = select.value;
    select.replaceChildren(...input.islands.map((i) => new Option(i.title, i.id)));
    if (input.islands.some((i) => i.id === keep)) select.value = keep;
  };
  const island = (): MapIsland | undefined => input.islands.find((i) => i.id === select.value);
  /** Replace one island with a changed copy and push the new input into the map. */
  const change = (id: string, fn: (i: MapIsland) => MapIsland) => {
    input = { ...input, islands: input.islands.map((i) => (i.id === id ? fn(i) : i)) };
    const t0 = performance.now();
    handle.update(input);
    void handle.settled?.().then(() => log(`update applied in ${Math.round(performance.now() - t0)} ms`));
  };

  const mount = async () => {
    const t0 = performance.now();
    handle = await mountMap(el, input, { keyboard: true });
    log(`mounted in ${Math.round(performance.now() - t0)} ms`);
    handle.on((e) => {
      log(JSON.stringify(e));
      if (e.type === "memberHover") hovered = e.memberId ? { memberId: e.memberId, islandId: e.islandId } : null;
      if (e.type === "islandSelect") select.value = e.islandId;
    });
    (window as any).__map = handle;
  };

  // a host-side tag that follows the hovered pin through projectToScreen
  const follow = () => {
    const p = hovered && handle ? handle.projectToScreen("member", hovered.memberId, hovered.islandId) : null;
    tag.hidden = !p || !p.visible;
    if (p && hovered) {
      const r = el.getBoundingClientRect();
      tag.style.left = `${r.left + p.x}px`;
      tag.style.top = `${r.top + p.y}px`;
      tag.textContent = input.members.find((m) => m.id === hovered!.memberId)?.name ?? hovered.memberId;
    }
    requestAnimationFrame(follow);
  };

  const next: Record<LevelStatus, LevelStatus> = { fogged: "known", known: "generated", generated: "done", done: "done" };
  const actions: Record<string, () => void | Promise<void>> = {
    add: () => { const i = island(); if (i) change(i.id, (x) => ({ ...x, topics: [...x.topics, topic(`new${++counter}`, `New topic ${counter}`, "known")] })); },
    remove: () => { const i = island(); if (i) change(i.id, (x) => ({ ...x, topics: x.topics.slice(0, -1) })); },
    unfog: () => {
      const i = island();
      const k = i?.topics.findIndex((t) => t.status === "fogged") ?? -1;
      if (i && k >= 0) change(i.id, (x) => ({ ...x, topics: x.topics.map((t, n) => (n === k ? topic(t.id, t.title, "known", t.kind) : t)) }));
      else log("no fogged topic on this island");
    },
    advance: () => {
      const i = island();
      const k = i?.topics.findIndex((t) => t.status === "known" || t.status === "generated") ?? -1;
      if (i && k >= 0) change(i.id, (x) => ({ ...x, topics: x.topics.map((t, n) => (n === k ? topic(t.id, t.title, next[t.status], t.kind) : t)) }));
    },
    addIsland: () => {
      const id = `isl${++counter}`;
      input = { ...input, islands: [...input.islands, { id, title: `Course ${counter}`, topics: [topic("a", "First topic", "generated"), topic("b", "Second topic", "known"), topic("c", "Third topic", "fogged")] }] };
      handle.update(input);
      fillSelect();
      select.value = id;
    },
    removeIsland: () => {
      const id = select.value;
      input = { ...input, islands: input.islands.filter((i) => i.id !== id), members: input.members.filter((m) => m.islandId !== id) };
      handle.update(input);
      fillSelect();
    },
    move: () => {
      const m = input.members[0];
      const topics = input.islands.find((i) => i.id === m?.islandId)?.topics ?? [];
      if (!m || !topics.length) return;
      const at = topics.findIndex((t) => t.id === m.topicId);
      input = { ...input, members: [{ ...m, topicId: topics[(at + 1) % topics.length].id }, ...input.members.slice(1)] };
      handle.update(input);
    },
    fly: () => handle.flyToIsland(select.value),
    topic: () => { const i = island(); if (i?.topics.length) handle.flyToTopic(i.id, i.topics[i.topics.length - 1].id); },
    member: () => { const m = input.members[0]; if (m) handle.flyToMember(m.id, m.islandId); },
    all: () => handle.frameAll(),
    drag: () => { dragOn = !dragOn; handle.setDragTarget(dragOn ? select.value : null); },
    interactive: () => { input = { ...input, interactive: input.interactive === false }; handle.update(input); },
    remount: async () => {
      handle.destroy();
      log(`destroyed; children left in #map: ${el.childElementCount}`);
      hovered = null;
      await mount();
    },
  };
  panel.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest("button")?.dataset.a;
    if (a) void actions[a]?.();
  });

  // HTML5 drag & drop targeting: the island under the dragged file rises
  el.addEventListener("dragover", (e) => { e.preventDefault(); handle.setDragTarget(handle.islandAtPoint(e.clientX, e.clientY)); });
  el.addEventListener("dragleave", () => handle.setDragTarget(null));
  el.addEventListener("drop", (e) => { e.preventDefault(); log(`dropped on ${handle.islandAtPoint(e.clientX, e.clientY)}`); handle.setDragTarget(null); });

  fillSelect();
  await mount();
  follow();
}

void main();
