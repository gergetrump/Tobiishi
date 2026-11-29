import * as THREE from "three/webgpu";
import { Ctx } from "./context";
import { worldSteps, type World } from "./world/World";
import { applyFog, generateMap, progressForMap } from "./data/generateMap";
import { mountMapControls, readParams } from "./ui/MapControls";
import { loadMarkerFont } from "./ui/LevelMarkers";
import { View } from "./view/View";
import { Intro } from "./world/Intro";
import { Ui } from "./ui/Ui";
import { Ships } from "./world/Ships";
import { AudioSystem } from "./audio/Audio";
import { Decor } from "./world/Decor";
import { Grass } from "./world/Grass";
import { RainLines } from "./world/RainLines";
import { WindLines } from "./world/WindLines";
import { Leaves } from "./world/Leaves";
import { Lightnings } from "./world/Lightnings";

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
}

/**
 * While the scene is built only the loading ring is drawn: new meshes go to layer 1, which the camera does not see.
 * Their shaders then compile together in one parallel `compileAsync` (the browser links programs on several threads)
 * instead of one by one, synchronously, inside whichever loading frame first draws them.
 */
function hideNewMeshes(ctx: Ctx, keep: THREE.Object3D, hidden: THREE.Object3D[]) {
  ctx.scene.traverse((o) => {
    if (o === keep || !(o as THREE.Mesh).isMesh || o.layers.mask !== 1) return;
    o.layers.set(1);
    hidden.push(o);
  });
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

async function main() {
  (THREE.Node as any).captureStackTrace = true;
  const canvas = document.createElement("canvas");
  document.getElementById("app")!.append(canvas);
  const ctx = await Ctx.create(canvas);

  // Show the loading ring first: it needs only the camera, which the view places.
  const params = readParams();
  const map = generateMap(params);
  ctx.mist.setHexRegion(map.tiles, map.fogZones);
  const view = new View(ctx, map);
  ctx.lighting.refreshArea();
  ctx.lighting.update();
  const intro = new Intro(ctx);
  await frame();

  const hidden: THREE.Object3D[] = [];
  const hide = () => hideNewMeshes(ctx, intro.ringObject, hidden);
  const steps = worldSteps(ctx, map, view);
  let world: World;
  for (;;) {
    const r = steps.next();
    if (r.done) { world = r.value; break; }
    hide();
    intro.set(r.value * 0.6);
    await frame();
  }

  const decor = new Decor(ctx, world);
  hide();
  intro.set(0.65);
  await frame();
  const grass = new Grass(ctx, world);
  await loadMarkerFont();
  const ui = new Ui(ctx, world);
  ui.onOpen = (id) => console.info("open level", id);
  hide();
  intro.set(0.7);
  await frame();
  const ships = new Ships(ctx, world);
  const rainLines = new RainLines(ctx);
  const windLines = new WindLines(ctx);
  const leaves = new Leaves(ctx, world.land);
  const lightnings = new Lightnings(ctx);
  world.picking.ships = ships;
  world.picking.events.on("shipTap", (i: number) => { const n = ships.shipNote(i); if (n) ui.showNote(n, () => ships.positionOf(i)); });
  const audio = new AudioSystem(ctx);
  ui.onMuteToggle = () => { audio.toggleMuted(); return audio.muted; };
  ui.onSound = (kind) => audio.playUi(kind);
  hide();
  intro.set(0.85);
  await frame();

  // Compile every shader in parallel (with a camera that sees the hidden layer), then show the scene
  const compileCamera = ctx.camera.clone();
  compileCamera.layers.enableAll();
  await ctx.renderer.compileAsync(ctx.scene, compileCamera);
  for (const o of hidden) o.layers.set(0);
  // Shadows only pay off up close; far out the fog and the small size hide them
  ctx.ticker.events.on("tick", () => { ctx.lighting.light.castShadow = view.zoom < 0.95; }, 14);
  buildHud(ctx);
  // Course count and seed regenerate (reload); progress only updates rings, cards and unlocks
  mountMapControls(params, {
    courseTitles: map.courses!.map((c) => c.title),
    onProgress: (pct) => ui.setProgress(progressForMap(map, pct)),
    onFog: (pct) => {
      applyFog(map, pct);
      ctx.mist.setHexRegion(map.tiles, map.fogZones);
      ui.rebuild(world);
    },
  });
  (window as any).__world = { ctx, ui, ships, audio, decor, grass, rainLines, windLines, leaves, lightnings, ...world };
  const done = intro.reveal(view);
  setTimeout(() => ui.show(), 1800);
  await done;
}

main();
