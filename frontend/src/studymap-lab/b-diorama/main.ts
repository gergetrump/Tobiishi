import * as THREE from "three";
import { MapControls } from "three/examples/jsm/controls/MapControls.js";
import { COURSES, TOPICS, stateOf, Topic, TileState } from "../core/data";
import { layoutIsland } from "../core/layout";
import { toPixel } from "../core/hex";
import { rng, hashStr } from "../core/rng";
import { makeWater } from "./water";
import { makeFx } from "./fx";
import * as decor from "./decor";
import { makeUI, makeLabels } from "./ui";
import "./style.css";

const CREAM = new THREE.Color(0xf3ecd9);
const root = document.getElementById("app")!;
const byId = new Map(TOPICS.map((t) => [t.id, t]));
const island = layoutIsland(TOPICS);
const dependents = new Map<string, Topic[]>();
for (const t of TOPICS) for (const p of t.prereqs) dependents.set(p, [...(dependents.get(p) ?? []), t]);

// ---------- tiles ----------
type Tile = { i: number; x: number; z: number; base: number; topic?: Topic; state?: TileState; color: THREE.Color; lift: number; vel: number; target: number; decor: number[] };
const tiles: Tile[] = [], tileOf = new Map<string, Tile>();
const FILLER = new THREE.Color(0xe9e3cb), SAND = new THREE.Color(0xe8dab4), LOCK = new THREE.Color(0xbdbab0);
const courseCol = (id: string) => new THREE.Color().setHSL((COURSES.find((c) => c.id === id)?.hue ?? 150) / 360, id === "prob" ? 0.62 : 0.42, id === "prob" ? 0.6 : 0.62);
for (const p of island.placed) {
  const st = stateOf(p.topic, byId); const { x, y } = toPixel(p.hex, 1);
  const base = st === "locked" ? 0.3 : 0.35 + p.topic.mastery * 1.1;
  let c: THREE.Color;
  if (st === "locked") c = LOCK.clone();
  else if (st === "frontier") c = SAND.clone().lerp(courseCol(p.topic.course), 0.25);
  else c = SAND.clone().lerp(courseCol(p.topic.course), 0.45 + 0.55 * p.topic.mastery);
  const t: Tile = { i: tiles.length, x, z: y, base, topic: p.topic, state: st, color: c, lift: 0, vel: 0, target: 0, decor: [] };
  tiles.push(t); tileOf.set(p.topic.id, t);
}
island.filler.forEach((hx, k) => {
  const { x, y } = toPixel(hx, 1); const r = rng(hashStr(`f${k}`))();
  tiles.push({ i: tiles.length, x, z: y, base: 0.2 + r * 0.1, color: FILLER.clone().lerp(new THREE.Color(0xa9c79a), r < 0.45 ? 0.5 : 0), lift: 0, vel: 0, target: 0, decor: [] });
});
const cx = tiles.reduce((s, t) => s + t.x, 0) / tiles.length, cz = tiles.reduce((s, t) => s + t.z, 0) / tiles.length;
const R = Math.max(...tiles.map((t) => Math.hypot(t.x - cx, t.z - cz))) + 1.6;

// ---------- renderer / scene ----------
let renderer: THREE.WebGLRenderer;
try { renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" }); }
catch (e) { root.textContent = "WebGL is not available in this browser."; throw e; }
const ratioFor = (w: number, h: number) => Math.max(1, Math.min(window.devicePixelRatio, 2, Math.sqrt(3.2e6 / Math.max(1, w * h)))); // cap total pixels (GTAO + MSAA cost)
renderer.setPixelRatio(ratioFor(root.clientWidth, root.clientHeight));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
root.append(renderer.domElement);
const scene = new THREE.Scene(); scene.background = CREAM;

const HALF = 10; // ortho half-height at zoom 1
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -100, 200);
const AZ = 0.62, POLAR = 0.9, DIST = 40;
const target0 = new THREE.Vector3(cx, 0.4, cz);
camera.position.set(cx + DIST * Math.sin(POLAR) * Math.sin(AZ), DIST * Math.cos(POLAR), cz + DIST * Math.sin(POLAR) * Math.cos(AZ));
const controls = new MapControls(camera, renderer.domElement);
controls.target.copy(target0); controls.enableDamping = true; controls.dampingFactor = 0.12; controls.screenSpacePanning = false;
controls.minPolarAngle = 0.55; controls.maxPolarAngle = 1.2; controls.zoomToCursor = true; controls.rotateSpeed = 0.6;
let zoom0 = 1;

scene.add(new THREE.HemisphereLight(0xfff6e0, 0xa7b9a8, 1.15));
const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
sun.position.set(cx + 12, 18, cz + 7); sun.target.position.set(cx, 0, cz);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
const sc = sun.shadow.camera; sc.left = -R - 3; sc.right = R + 3; sc.top = R + 3; sc.bottom = -R - 3; sc.near = 1; sc.far = 60;
scene.add(sun, sun.target);

const water = makeWater({ cx, cz, half: R + 7, points: tiles.map((t) => ({ x: t.x, z: t.z })) }, CREAM);
scene.add(water.mesh);
const shadowCatch = new THREE.Mesh(new THREE.PlaneGeometry(R * 3, R * 3).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.16, depthWrite: false }));
shadowCatch.position.set(cx, 0.06, cz); shadowCatch.receiveShadow = true; scene.add(shadowCatch);

const grad = new THREE.DataTexture(new Uint8Array([120, 120, 120, 255, 190, 190, 190, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
grad.minFilter = grad.magFilter = THREE.NearestFilter; grad.needsUpdate = true;
const toon = (vc = false) => new THREE.MeshToonMaterial({ gradientMap: grad, vertexColors: vc });

// tile prisms: pointy-top already (cylinder vertex 0 is on +z)
const hexGeo = new THREE.CylinderGeometry(0.965, 0.965, 1, 6).translate(0, 0.5, 0);
const tileMesh = new THREE.InstancedMesh(hexGeo, toon(), tiles.length);
tileMesh.castShadow = tileMesh.receiveShadow = true; tileMesh.name = "tiles"; scene.add(tileMesh);
const dummy = new THREE.Object3D(), tmpC = new THREE.Color();
const top = (t: Tile) => t.base + t.lift;
const BELOW = 0.3;

// decorations
type Deco = { tile: Tile; kind: "tree" | "house" | "rock"; ox: number; oz: number; s: number; yaw: number; idx: number };
const decos: Deco[] = [];
for (const t of tiles) {
  const r = rng(hashStr(`d${t.i}`)); const add = (kind: Deco["kind"], n: number, rad = 0.55) => {
    for (let k = 0; k < n; k++) { const a = r() * 6.283, d = Math.sqrt(r()) * rad;
      decos.push({ tile: t, kind, ox: Math.cos(a) * d, oz: Math.sin(a) * d, s: 0.8 + r() * 0.5, yaw: r() * 6.283, idx: 0 }); }
  };
  if (!t.topic) { const u = r(); if (u < 0.45) add("tree", 1 + Math.floor(r() * 3)); else if (u < 0.65) add("rock", 1); continue; }
  const m = t.topic.mastery;
  if (t.state === "mastered") { add("tree", 2 + Math.floor(r() * 2)); if (r() < 0.6) add("house", 1, 0.3); }
  else if (t.state === "learning") { if (m > 0.45) add("house", 1, 0.25); add("tree", Math.round(m * 3), 0.6); if (m < 0.4) add("rock", 1); }
  else add("rock", 1 + Math.floor(r() * 2));
}
const protos = { tree: decor.tree(), house: decor.house(), rock: decor.rock() };
const decoMesh = {} as Record<Deco["kind"], THREE.InstancedMesh>;
for (const k of Object.keys(protos) as Deco["kind"][]) {
  const list = decos.filter((d) => d.kind === k); list.forEach((d, i) => { d.idx = i; d.tile.decor.push(decos.indexOf(d)); });
  const m = new THREE.InstancedMesh(protos[k], toon(true), Math.max(1, list.length)); m.count = list.length;
  m.castShadow = m.receiveShadow = true; scene.add(m); decoMesh[k] = m;
  list.forEach((d) => m.setColorAt(d.idx, tmpC.setScalar(0.92 + ((d.yaw * 7) % 1) * 0.16)));
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
}
function placeDeco(d: Deco) {
  const t = d.tile; const lockedDim = t.state === "locked" ? 0.8 : 1;
  dummy.position.set(t.x + d.ox, top(t), t.z + d.oz); dummy.rotation.set(0, d.yaw, 0); dummy.scale.setScalar(d.s * lockedDim); dummy.updateMatrix();
  decoMesh[d.kind].setMatrixAt(d.idx, dummy.matrix); decoMesh[d.kind].instanceMatrix.needsUpdate = true;
}
function placeTile(t: Tile) {
  dummy.position.set(t.x, -BELOW, t.z); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, top(t) + BELOW, 1); dummy.updateMatrix();
  tileMesh.setMatrixAt(t.i, dummy.matrix);
  for (const di of t.decor) placeDeco(decos[di]);
}
let selected: Tile | null = null, hovered: Tile | null = null;
function paint(t: Tile) {
  tmpC.copy(t.color); if (t === selected) tmpC.offsetHSL(0, 0.05, 0.12); else if (t === hovered) tmpC.offsetHSL(0, 0.03, 0.06);
  tileMesh.setColorAt(t.i, tmpC); if (tileMesh.instanceColor) tileMesh.instanceColor.needsUpdate = true;
}
tiles.forEach((t) => { placeTile(t); paint(t); });

// gems on frontier tiles, mist sprites over locked tiles (cf. fog-of-war layer in gunyakov/three-hex-map, idea only)
const gemMat = new THREE.MeshToonMaterial({ gradientMap: grad, vertexColors: true, emissive: 0xf3c969, emissiveIntensity: 0.35 });
const gems = tiles.filter((t) => t.state === "frontier").map((t) => { const m = new THREE.Mesh(decor.gem(), gemMat); m.castShadow = true; scene.add(m); return { t, m }; });
const mc = document.createElement("canvas"); mc.width = mc.height = 64; const g2 = mc.getContext("2d")!;
const rg = g2.createRadialGradient(32, 32, 0, 32, 32, 32); rg.addColorStop(0, "rgba(255,255,255,.9)"); rg.addColorStop(1, "rgba(255,255,255,0)");
g2.fillStyle = rg; g2.fillRect(0, 0, 64, 64);
const mistTex = new THREE.CanvasTexture(mc); mistTex.colorSpace = THREE.SRGBColorSpace;
const mist = tiles.filter((t) => t.state === "locked").flatMap((t) => [0, 1, 2].map((k) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: mistTex, color: 0xeef0ea, transparent: true, opacity: 0.5, depthWrite: false }));
  s.scale.setScalar(1.9 + k * 0.25); scene.add(s); return { t, s, k }; }));

// roads: thin ribbons for prerequisites; y recomputed from tile tops so they follow hover/select lift
const roadCol = new THREE.Color(0xd9c28f);
type RoadVert = { a: Tile; b: Tile; e: number };
const roadVerts: RoadVert[] = []; let roadPos: THREE.BufferAttribute;
function updateRoads() {
  const arr = roadPos.array as Float32Array;
  roadVerts.forEach((v, i) => { arr[i * 3 + 1] = top(v.a) + (top(v.b) - top(v.a)) * v.e + 0.025; });
  roadPos.needsUpdate = true;
}
{
  const pos: number[] = [], idx: number[] = [], col: number[] = [];
  for (const rd of island.roads) {
    const a = tileOf.get(rd.a)!, b = tileOf.get(rd.b)!; const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz), nx = -dz / L, nz = dx / L;
    const faded = b.state === "locked" ? 0.55 : 1; const c = roadCol.clone().lerp(SAND, 1 - faded); const v0 = pos.length / 3; const S = 14;
    for (let k = 0; k <= S; k++) {
      const u = k / S, e = THREE.MathUtils.smoothstep(u, 0.38, 0.62);
      const w = 0.055 * (1 - 0.35 * Math.abs(u - 0.5) * 2);
      for (const sgn of [-1, 1]) { pos.push(a.x + dx * u + nx * w * sgn, 0, a.z + dz * u + nz * w * sgn); col.push(c.r, c.g, c.b); roadVerts.push({ a, b, e }); }
      if (k < S) { const i = v0 + k * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
  }
  const g = new THREE.BufferGeometry(); roadPos = new THREE.Float32BufferAttribute(pos, 3); g.setAttribute("position", roadPos); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); updateRoads(); g.computeVertexNormals(); // normals are needed by the GTAO normal pass
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.receiveShadow = false; m.frustumCulled = false; scene.add(m);
}

// view shift so the selected tile stays above the mobile bottom panel
let shift = 0, shiftTarget = 0;
function applyShift() {
  const w = root.clientWidth, h = root.clientHeight;
  if (Math.abs(shift) < 0.5) { if (camera.view) camera.clearViewOffset(); } else camera.setViewOffset(w, h, 0, shift, w, h);
}
function panelShift() { const p = document.querySelector<HTMLElement>(".panel.open"); return p && matchMedia("(max-width: 640px)").matches ? p.offsetHeight / 2 + 5 : 0; }
let awake = performance.now() + 1000;
function wake() { awake = performance.now() + 700; }
// ---------- UI ----------
const ui = makeUI(document.body, byId, dependents, (id) => select(id ? tileOf.get(id)! : null));
const labels = makeLabels(document.body, TOPICS);
let flyTo: { from: THREE.Vector3; to: THREE.Vector3; t0: number; z0: number; z1: number } | null = null;
function select(t: Tile | null) {
  const prev = selected; selected = t; if (prev) { prev.target = prev === hovered ? 0.14 : 0; paint(prev); }
  if (t?.topic) { t.target = 0.3; paint(t); ui.show(t.topic, t.state!); flyTo = { from: controls.target.clone(), to: new THREE.Vector3(t.x, 0.4, t.z), t0: performance.now(), z0: camera.zoom, z1: matchMedia("(max-width: 640px)").matches ? Math.max(camera.zoom, zoom0 * 1.6) : camera.zoom }; }
  else { selected = null; ui.hide(); }
  requestAnimationFrame(() => { shiftTarget = t?.topic ? panelShift() : 0; wake(); });
  wake();
}

// ---------- interaction ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pick(ev: { clientX: number; clientY: number }): Tile | null {
  const r = renderer.domElement.getBoundingClientRect();
  ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera); const hit = ray.intersectObject(tileMesh)[0];
  return hit && hit.instanceId !== undefined ? tiles[hit.instanceId] : null;
}
let down: { x: number; y: number; t: number } | null = null, hoverQueued: PointerEvent | null = null;
const el = renderer.domElement;
el.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
el.addEventListener("pointerup", (e) => {
  if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6 && performance.now() - down.t < 600) { const t = pick(e); select(t?.topic ? t : null); }
  down = null;
});
el.addEventListener("pointermove", (e) => { if (!down && e.pointerType === "mouse") { hoverQueued = e; wake(); } });
el.addEventListener("pointerleave", () => { hoverQueued = null; setHover(null); });
window.addEventListener("keydown", (e) => { if (e.key === "Escape") select(null); });
function setHover(t: Tile | null) {
  if (t && !t.topic) t = null; if (t === hovered) return;
  const p = hovered; hovered = t; el.style.cursor = t ? "pointer" : "grab";
  if (p) { p.target = p === selected ? 0.3 : 0; paint(p); } if (t) { t.target = t === selected ? 0.3 : 0.14; paint(t); }
}

// ---------- fx / resize ----------
let fx: ReturnType<typeof makeFx> | null = null;
function resize() {
  const w = root.clientWidth, h = root.clientHeight, a = w / h; renderer.setPixelRatio(ratioFor(w, h)); renderer.setSize(w, h, false);
  zoom0 = Math.min(HALF, HALF * a) / (R * 0.95) * (a < 1 ? 0.92 : 1);
  camera.left = -HALF * a; camera.right = HALF * a; camera.top = HALF; camera.bottom = -HALF;
  const first = camera.zoom === 1 && !resize.done; if (first) camera.zoom = zoom0; resize.done = true;
  controls.minZoom = zoom0 * 0.55; controls.maxZoom = zoom0 * 4.5; camera.updateProjectionMatrix();
  if (!fx && !/fx=0/.test(location.search)) { try { fx = makeFx(renderer, scene, camera, CREAM, w, h); fx.hideDuringAO(mist.map((m) => m.s)); } catch (e) { console.warn("postprocessing disabled", e); } } else if (fx) fx.setSize(w, h);
  wake();
}
resize.done = false as boolean;
declare global { interface Window { __sm: unknown } }
new ResizeObserver(resize).observe(root);
resize();

// ---------- loop ----------
let last = 0, prevT = performance.now();
controls.addEventListener("change", wake);
const v3 = new THREE.Vector3(), clampT = new THREE.Vector3();
function frame(now: number) {
  requestAnimationFrame(frame);
  if (document.hidden) { prevT = now; return; }
  const dt = Math.min(0.05, (now - prevT) / 1000); prevT = now;
  if (hoverQueued) { setHover(pick(hoverQueued)); hoverQueued = null; }
  if (flyTo) { const k = Math.min(1, (now - flyTo.t0) / 450), e = k * k * (3 - 2 * k); controls.target.lerpVectors(flyTo.from, flyTo.to, e); camera.zoom = flyTo.z0 + (flyTo.z1 - flyTo.z0) * e; camera.updateProjectionMatrix(); if (k >= 1) flyTo = null; wake(); }
  let moving = false;
  for (const t of tiles) { // spring-ish lift
    const d = t.target - t.lift; if (Math.abs(d) < 0.0005 && Math.abs(t.vel) < 0.001) { if (t.lift !== t.target) { t.lift = t.target; placeTile(t); } continue; }
    t.vel += (d * 220 - t.vel * 15) * dt; t.lift += t.vel * dt; placeTile(t); moving = true;
  }
  if (moving) { tileMesh.instanceMatrix.needsUpdate = true; updateRoads(); wake(); }
  if (Math.abs(shift - shiftTarget) > 0.3) { shift += (shiftTarget - shift) * Math.min(1, dt * 9); applyShift(); wake(); } else if (shift !== shiftTarget) { shift = shiftTarget; applyShift(); }
  if (controls.update()) wake();
  clampT.copy(controls.target).sub(target0); clampT.y = 0; if (clampT.length() > R + 2) { clampT.setLength(R + 2); controls.target.set(target0.x + clampT.x, controls.target.y, target0.z + clampT.z); }
  if (now - last < (now < awake ? 8 : 50)) return; last = now; // full rate while interacting, ~20fps water when idle
  const time = now / 1000; water.uniforms.uTime.value = time;
  for (const { t, m } of gems) { m.position.set(t.x, top(t) + 0.42 + Math.sin(time * 2 + t.i) * 0.04, t.z); m.rotation.y = time * 1.2; }
  for (const { t, s, k } of mist) s.position.set(t.x + Math.sin(time * 0.3 + k * 2.1 + t.i) * 0.22, top(t) + 0.3 + k * 0.12 + Math.sin(time * 0.5 + k) * 0.03, t.z + Math.cos(time * 0.27 + k * 1.7) * 0.22);
  if (fx) { try { fx.composer.render(); } catch (e) { console.warn("postprocessing failed, falling back", e); fx = null; renderer.render(scene, camera); } } else renderer.render(scene, camera);
  // labels (manual projection)
  const w = root.clientWidth, h = root.clientHeight, zoomed = camera.zoom > zoom0 * 1.7;
  for (const t of tiles) { if (!t.topic) continue; const e = labels.get(t.topic.id)!; const show = zoomed || t === hovered || t === selected;
    if (!show) { e.classList.remove("on"); continue; }
    v3.set(t.x, top(t) + 0.55, t.z).project(camera);
    const vis = Math.abs(v3.x) < 1.05 && Math.abs(v3.y) < 1.05; e.classList.toggle("on", vis);
    if (vis) e.style.transform = `translate(${((v3.x + 1) / 2) * w}px, ${((1 - v3.y) / 2) * h}px) translate(-50%,-100%)`; }
}
requestAnimationFrame(frame);
window.__sm = { camera, controls, tiles, select: (id: string) => select(tileOf.get(id)!), hover: (id: string | null) => setHover(id ? tileOf.get(id)! : null) };
