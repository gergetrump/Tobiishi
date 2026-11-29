/*
 * Demo page (transitions.html) for the screen transitions with mock data: landing scene -> map (rising entrance),
 * settings page dip, unfog, island and topic add/remove. Query: ?skipHero=1 mounts the map at once (with ?rise=1 it
 * still rises), ?reduced=1 forces reduced motion in the engine, ?webgl=1 hides WebGPU so three.js uses WebGL2 (in the page's head).
 * `window.__frames` collects frame times (ms) for measurements; `window.__demo` exposes the actions.
 */
import { mountHero, type HeroHandle } from "../hero/mountHero";
import { mountMap } from "../studymap-lab/f-isles/mount";
import type { LevelStatus, MapHandle, MapInput, MapTopic } from "../studymap-lab/f-isles/mountTypes";
import { UNFOG_EVENT } from "./transitions.impl";
import { transitions } from "./transitions";

const q = new URLSearchParams(location.search);

const reduced = q.has("reduced") ? true : undefined;

const topic = (id: string, title: string, status: LevelStatus, kind: MapTopic["kind"] = "topic"): MapTopic => ({ id, title, kind, status });
let input: MapInput = {
  seed: 11,
  selectedIslandId: "la",
  islands: [
    { id: "la", title: "Linear Algebra", topics: [
      topic("vec", "Vectors", "done"), topic("mat", "Matrices", "generated"), topic("det", "Determinants", "known"),
      topic("eig", "Eigenvalues", "known"), topic("svd", "Singular Values", "fogged"), topic("pca", "Principal Components", "fogged"),
    ] },
    { id: "prob", title: "Probability", topics: [
      topic("ev", "Events", "done"), topic("cond", "Conditional Probability", "known"), topic("bayes", "Bayes' Rule", "known"), topic("rv", "Random Variables", "fogged"),
    ] },
  ],
  members: [{ id: "u1", name: "Mara", islandId: "la", topicId: "vec", completedTopicIds: ["vec"] }],
};

const CSS = `
html,body{margin:0;height:100%;overflow:hidden;background:#2d86bf;font:13px/1.4 system-ui,sans-serif;color:#2b2118}
#stage{position:fixed;inset:0}
#panel{position:fixed;right:12px;bottom:12px;z-index:70;width:min(300px,calc(100vw - 24px));max-height:45vh;overflow-y:auto;box-sizing:border-box;
  padding:8px 10px;border-radius:12px;background:#fbf4e6;box-shadow:0 6px 20px rgba(15,25,55,.35)}
#panel .row{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:6px}
#panel button{font:inherit;padding:4px 8px;border-radius:8px;border:1px solid #cbb994;background:#fff8ee;color:inherit;cursor:pointer}
#log{margin:0;max-height:90px;overflow-y:auto;font:11px/1.35 ui-monospace,monospace;white-space:pre-wrap;color:#5a4a3a}
#settings{position:fixed;inset:0;z-index:10;display:grid;place-items:center;background:rgba(30,40,50,.25)}
#settings[hidden]{display:none}
#settings section{width:min(420px,calc(100vw - 32px));padding:24px;border-radius:16px;background:#fbf4e6;box-shadow:0 18px 50px rgba(10,30,60,.35)}
`;

const style = document.createElement("style");
style.textContent = CSS;
document.head.append(style);
const stage = document.createElement("div");
stage.id = "stage";
const settings = document.createElement("div");
settings.id = "settings";
settings.hidden = true;
settings.innerHTML = '<section><h2 style="margin:0 0 8px">Settings</h2><p>The map dips under this page.</p><button type="button" data-a="closeSettings">Back to map</button></section>';
const panel = document.createElement("div");
panel.id = "panel";
panel.innerHTML =
  '<div class="row"><button data-a="enter">Finish onboarding</button><button data-a="openSettings">Settings</button><button data-a="stress">Settings x10</button></div>' +
  '<div class="row"><button data-a="unfog">Unfog next</button><button data-a="unfog2">Unfog two</button><button data-a="unfogFogged">Unfog fogged</button><button data-a="addTopic">Add topic</button><button data-a="removeTopic">Remove topic</button></div>' +
  '<div class="row"><button data-a="addIsland">Add island</button><button data-a="removeIsland">Remove island</button><button data-a="remount">Remount</button></div>' +
  '<pre id="log" aria-live="polite"></pre>';
document.body.append(stage, settings, panel);
const logEl = panel.querySelector<HTMLElement>("#log")!;
const log = (s: string) => { logEl.textContent = `${s}\n${logEl.textContent ?? ""}`.slice(0, 1200); console.info("[transitions]", s); };

// frame times for measurements
const frames: number[] = [];
(window as any).__frames = frames;
let last = performance.now();
const tick = (now: number) => { frames.push(Math.round((now - last) * 10) / 10); last = now; if (frames.length > 20000) frames.splice(0, 10000); requestAnimationFrame(tick); };
requestAnimationFrame(tick);

let hero: HeroHandle | null = null;
let handle: MapHandle | null = null;
let detach = () => {};
let counter = 0;

async function mountTheMap() {
  const t0 = performance.now();
  const opts = { ...transitions.mapMountOptions(), reducedMotion: reduced, keyboard: true };
  if (q.has("rise")) opts.entrance = "rise";
  handle = await mountMap(stage, input, opts);
  log(`map mounted in ${Math.round(performance.now() - t0)} ms (${opts.entrance ?? "reveal"})`);
  (window as any).__mountedAt = frames.length;
  detach = transitions.mapMounted(handle);
  (window as any).__map = handle;
}

const update = (next: MapInput) => {
  input = next;
  const t0 = performance.now();
  handle?.update(input);
  void handle?.settled?.().then(() => log(`update applied in ${Math.round(performance.now() - t0)} ms`));
};

const unfogNext = (only?: LevelStatus) => {
  for (const island of input.islands) {
    const t = island.topics.find((x) => (only ? x.status === only : x.status === "known" || x.status === "fogged"));
    if (!t) continue;
    update({ ...input, islands: input.islands.map((i) => (i.id === island.id ? { ...i, topics: i.topics.map((x) => (x.id === t.id ? { ...x, status: "generated" } : x)) } : i)) });
    window.dispatchEvent(new CustomEvent(UNFOG_EVENT, { detail: { islandId: island.id, topicId: t.id } }));
    log(`unfog ${island.id}/${t.id}`);
    return;
  }
  log("nothing left to unfog");
};

const actions: Record<string, () => unknown> = {
  async enter() {
    if (!hero) return;
    const h = hero;
    hero = null;
    const t0 = performance.now();
    await transitions.heroToMap(h);
    log(`hero gone after ${Math.round(performance.now() - t0)} ms`);
    await mountTheMap();
  },
  openSettings() {
    settings.hidden = false;
    void transitions.mapToSettings(handle).then(() => log("dip done"));
    settings.querySelector("button")!.focus();
  },
  closeSettings() {
    settings.hidden = true;
    void transitions.settingsToMap(handle).then(() => log("rise done"));
  },
  async stress() {
    for (let i = 0; i < 10; i++) {
      actions.openSettings();
      await new Promise((r) => setTimeout(r, 60 + Math.random() * 80));
      actions.closeSettings();
      await new Promise((r) => setTimeout(r, 60 + Math.random() * 80));
    }
    log("stress done");
  },
  unfog: () => unfogNext(),
  unfogFogged: () => unfogNext("fogged"),
  unfog2() { unfogNext(); unfogNext(); },
  addTopic() {
    const id = `t${++counter}`;
    update({ ...input, islands: input.islands.map((i, n) => (n === 0 ? { ...i, topics: [...i.topics, topic(id, `New topic ${counter}`, "known")] } : i)) });
  },
  removeTopic() {
    update({ ...input, islands: input.islands.map((i, n) => (n === 0 ? { ...i, topics: i.topics.slice(0, -1) } : i)) });
  },
  addIsland() {
    const id = `isl${++counter}`;
    update({ ...input, islands: [...input.islands, { id, title: `Course ${counter}`, topics: [topic("a", "First", "generated"), topic("b", "Second", "known"), topic("c", "Third", "fogged")] }] });
  },
  removeIsland() {
    if (input.islands.length < 2) return;
    const gone = input.islands[input.islands.length - 1].id;
    update({ ...input, islands: input.islands.slice(0, -1), members: input.members.filter((m) => m.islandId !== gone) });
  },
  async remount() {
    if (!handle) return; // a mount is still running
    detach();
    handle?.destroy();
    handle = null;
    await mountTheMap();
  },
};
(window as any).__demo = actions;
document.addEventListener("click", (e) => {
  const a = (e.target as HTMLElement).closest("button")?.dataset.a;
  if (a) void actions[a]?.();
});

async function start() {
  if (q.has("skipHero")) { await mountTheMap(); return; }
  const t0 = performance.now();
  hero = await mountHero(stage, { reducedMotion: reduced });
  log(`hero mounted in ${Math.round(performance.now() - t0)} ms`);
  hero.on((e) => { if (e.type === "choose") void hero?.growInto(e.target); });
}
void start();
