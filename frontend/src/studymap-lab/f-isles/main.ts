import type { Ctx } from "./context";
import { NOTES } from "./data/exampleMap";
import { demoInput } from "./data/demoInput";
import { mountWithEngine } from "./mount";
import { mountMapControls, readParams } from "./ui/MapControls";

/*
 * Standalone demo page (studymap-f.html): the generated sample archipelago mounted through the same module the app
 * uses, plus the debug bar and the generator panel. `?courses=…&seed=…&p=…&fog=…` are read from the query string.
 */

function buildHud(ctx: Ctx) {
  const box = document.createElement("div");
  // Temporary debug bar: day-time slider along the bottom edge
  box.style.cssText =
    "position:fixed;left:50%;bottom:12px;transform:translateX(-50%);width:min(560px,calc(100vw - 24px));padding:8px 14px;box-sizing:border-box;" +
    "font:12px/1.4 system-ui,sans-serif;color:#e8e8ea;background:rgba(20,22,26,.72);border-radius:12px;" +
    "display:flex;flex-direction:column;gap:6px;user-select:none;z-index:5";
  box.innerHTML =
    '<div style="display:flex;align-items:center;gap:12px"><span style="white-space:nowrap">&#9728; <b data-t style="display:inline-block;min-width:3ch">0.00</b></span>' +
    '<input data-slider type="range" min="0" max="1" step="0.001" value="0" style="flex:1;min-width:0;margin:0" aria-label="Time of day" />' +
    '<label style="white-space:nowrap"><input data-auto type="checkbox" checked /> auto</label>' +
    '<span data-fps style="white-space:nowrap;min-width:6ch;text-align:right">-- fps</span></div>' +
    '<details data-weather style="font-size:11px"><summary style="cursor:pointer;white-space:nowrap">weather <b data-wsum style="font-weight:400;opacity:.7"></b></summary>' +
    '<div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px 10px;margin-top:6px">' +
    ["rain", "snow", "wind", "lightning"].map((n) => `<label style="min-width:0">${n}<input data-w="${n}" type="range" min="0" max="1" step="0.01" value="0" style="width:100%;margin:0" aria-label="${n}" /></label>`).join("") +
    '</div><label style="display:block;margin-top:6px;white-space:nowrap"><input data-wauto type="checkbox" checked /> weather auto</label></details>';
  document.body.append(box);

  const slider = box.querySelector<HTMLInputElement>("[data-slider]")!;
  const auto = box.querySelector<HTMLInputElement>("[data-auto]")!;
  const label = box.querySelector<HTMLElement>("[data-t]")!;
  const fps = box.querySelector<HTMLElement>("[data-fps]")!;

  const apply = () => ctx.dayCycles.pin(auto.checked ? null : Number(slider.value));
  slider.addEventListener("input", () => { auto.checked = false; apply(); });
  auto.addEventListener("change", apply);

  const pinned = new URLSearchParams(location.search).get("t");
  if (pinned !== null) {
    slider.value = pinned;
    auto.checked = false;
    apply();
  }

  // Weather debug: sliders pin a property, "weather auto" releases everything
  const wAuto = box.querySelector<HTMLInputElement>("[data-wauto]")!;
  const wSum = box.querySelector<HTMLElement>("[data-wsum]")!;
  const wSliders = [...box.querySelectorAll<HTMLInputElement>("[data-w]")];
  const weather = ctx.weather;
  const applyWeather = () => {
    for (const s of wSliders) {
      const v = wAuto.checked ? null : Number(s.value);
      if (s.dataset.w === "lightning") weather.lightningOverride = v;
      else if (v === null) weather.setOverride(s.dataset.w as "rain", null);
      else weather.setOverride(s.dataset.w as "rain", v);
    }
    if (wAuto.checked) weather.override.strength = 0;
  };
  for (const s of wSliders) s.addEventListener("input", () => { wAuto.checked = false; applyWeather(); });
  wAuto.addEventListener("change", applyWeather);
  const q = new URLSearchParams(location.search);
  for (const s of wSliders) {
    const v = q.get(s.dataset.w!);
    if (v !== null && v !== "" && !Number.isNaN(Number(v))) { s.value = v; wAuto.checked = false; }
  }
  if (!wAuto.checked) {
    // Only pin what the URL asked for; the other sliders stay automatic
    for (const s of wSliders) {
      const v = q.get(s.dataset.w!);
      if (v === null || v === "") continue;
      if (s.dataset.w === "lightning") weather.lightningOverride = Number(v);
      else weather.setOverride(s.dataset.w as "rain", Number(v));
    }
    box.querySelector<HTMLDetailsElement>("[data-weather]")!.open = true;
  }

  let last = performance.now(), frames = 0;
  ctx.ticker.events.on("tick", () => {
    if (auto.checked) slider.value = String(ctx.dayCycles.progress);
    label.textContent = ctx.dayCycles.progress.toFixed(2);
    frames++;
    const now = performance.now();
    if (now - last >= 500) {
      fps.textContent = `${Math.round((frames * 1000) / (now - last))} fps`;
      frames = 0;
      if (wAuto.checked) {
        for (const s of wSliders) s.value = String(s.dataset.w === "lightning" ? 0 : Math.max(0, weather[s.dataset.w as "rain"].value));
      }
      wSum.textContent = `rain ${weather.rain.value.toFixed(2)} wind ${weather.wind.value.toFixed(2)} ${weather.temperature.value.toFixed(0)}\u00b0`;
      last = now;
    }
  }, 20);
  return box;
}

async function main() {
  const params = readParams();
  const { handle, engine } = await mountWithEngine(document.getElementById("app")!, demoInput(params), { audio: true, keyboard: true, notes: NOTES });
  handle.on((e) => { if (e.type === "topicOpen") console.info("open level", e.topicId); });

  const hud = buildHud(engine.ctx);
  // Course count and seed regenerate (reload); progress and fog go through the map's update()
  const controls = mountMapControls(params, {
    courseTitles: demoInput(params).islands.map((i) => i.title),
    onProgress: (pct) => { params.progressPct = pct; handle.update(demoInput(params)); },
    onFog: (pct) => { params.fogPct = pct; handle.update(demoInput(params)); },
  });
  engine.onDestroy(() => { hud.remove(); controls.remove(); });
  (window as any).__world = { handle, engine, ctx: engine.ctx, ui: engine.ui, ...engine.world };
}

void main();
