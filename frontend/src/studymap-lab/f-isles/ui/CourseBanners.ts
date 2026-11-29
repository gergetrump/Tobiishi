import * as THREE from "three/webgpu";
import type { Ctx } from "../context";
import type { MapData } from "../data/types";
import type { View } from "../view/View";

/** Banner size in world units and its canvas resolution. */
const W = 20;
const H = 6.5;
const PX = 1400;
const FLOAT_ABOVE = 6;
const SHOW_BELOW_ZOOM = 1.01;
/** Member pin heads stand this high above the island at zoom 0 and 1 (Pins.ts: HEAD_Y x scale, hovered), and
 * their DOM avatars reach `PIN_CLEAR_PX` screen pixels above the head; the banner floats above both. */
const PIN_HEAD_NEAR = 1.3 * 0.9 * 1.22;
const PIN_HEAD_FAR = 1.3 * 3.2 * 1.22;
const PIN_CLEAR_PX = 70;
const FONT = (px: number) => `700 ${px}px "Amatic SC", "Bradley Hand", "Segoe Print", "Marker Felt", cursive`;

/** Curved ribbon with curled end tabs and the title written along its wave in dark brown. */
function drawBanner(title: string, index: number) {
  const w = PX, h = Math.round((PX * H) / W);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d")!;
  const x0 = w * 0.07, x1 = w * 0.93, bh = h * 0.34;
  const wave = (x: number) => h * 0.5 + Math.sin(((x - x0) / (x1 - x0)) * Math.PI * 2 + index * 0.7) * h * 0.07 + ((x - x0) / (x1 - x0) - 0.5) * h * 0.1;
  const slope = (x: number) => (wave(x + 2) - wave(x - 2)) / 4;
  // end tabs, a little darker and behind the band
  g.fillStyle = "#a68b66";
  for (const side of [0, 1]) {
    const x = side ? x1 : x0, d = side ? 1 : -1, y = wave(x);
    g.beginPath();
    g.moveTo(x, y - bh / 2 + bh * 0.12);
    g.lineTo(x + d * w * 0.045, y - bh / 2 + bh * 0.05);
    g.lineTo(x + d * w * 0.03, y);
    g.lineTo(x + d * w * 0.045, y + bh / 2 + bh * 0.2);
    g.lineTo(x, y + bh / 2 + bh * 0.1);
    g.closePath();
    g.fill();
  }
  // band
  g.beginPath();
  for (let x = x0; x <= x1; x += 4) g[x === x0 ? "moveTo" : "lineTo"](x, wave(x) - bh / 2);
  for (let x = x1; x >= x0; x -= 4) g.lineTo(x, wave(x) + bh / 2);
  g.closePath();
  const grad = g.createLinearGradient(0, h * 0.2, 0, h * 0.8);
  grad.addColorStop(0, "#e3d0ae"); grad.addColorStop(1, "#cfb690");
  g.fillStyle = grad;
  g.fill();
  g.lineWidth = 5; g.strokeStyle = "rgba(90,65,35,0.5)"; g.stroke();
  // text along the wave, each glyph rotated to the slope, widely spaced like the sketch
  // shrink a long title down to a size that stays legible at default zoom, then cut it with an ellipsis
  let size = Math.floor(bh * 1.0);
  const minSize = Math.floor(bh * 0.5);
  const room = (x1 - x0) * 0.86;
  const track = () => size * 0.08;
  const measure = (text: string) => { g.font = FONT(size); return [...text].reduce((a, ch) => a + g.measureText(ch).width + track(), 0) - track(); };
  while (measure(title) > room && size > minSize) size -= 4;
  let chars = [...title.trim()];
  if (measure(title) > room) {
    while (chars.length > 1 && measure(chars.join("").trimEnd() + "…") > room) chars.pop();
    chars = [...(chars.join("").trimEnd() + "…")];
  }
  title = chars.join("");
  const total = measure(title);
  let x = w / 2 - total / 2;
  g.textAlign = "left"; g.textBaseline = "middle";
  // darker ink, plus a same-colour stroke to thicken the thin display face, over a light halo
  g.fillStyle = "#2a190b"; g.strokeStyle = "#2a190b"; g.lineJoin = "round";
  g.lineWidth = Math.max(3, size * 0.045);
  g.shadowColor = "rgba(255,248,232,0.85)"; g.shadowBlur = 10;
  for (const ch of title) {
    const cw = g.measureText(ch).width;
    g.save();
    g.translate(x + cw / 2, wave(x + cw / 2));
    g.rotate(Math.atan(slope(x + cw / 2)));
    g.textAlign = "center";
    g.strokeText(ch, 0, 0);
    g.fillText(ch, 0, 0);
    g.restore();
    x += cw + track();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

interface Banner { mesh: THREE.Mesh; base: THREE.Vector3; top: number; phase: number; sig: string }

/** One ribbon banner floating above each course island, facing the camera, with the course title. */
export class CourseBanners {
  private root = new THREE.Group();
  private items: Banner[] = [];
  private geometry = new THREE.PlaneGeometry(W, H);
  private tick = () => this.update();

  constructor(private ctx: Ctx, private world: { view: View }) {
    ctx.scene.add(this.root);
    ctx.ticker.events.on("tick", this.tick, 32);
  }

  /** Make the banners match `map`; a banner whose title and place did not change is kept. */
  build(map: MapData) {
    const old = this.items;
    this.items = [];
    (map.courses ?? []).forEach((course, i) => {
      let x = 0, z = 0, top = 0, n = 0;
      for (const id of course.levelIds) {
        const t = map.tiles[map.levelTile.get(id) ?? -1];
        if (!t) continue;
        x += t.x; z += t.z; n++; top = Math.max(top, t.height);
      }
      if (!n && course.at) { x = course.at.x; z = course.at.z; top = course.at.top; n = 1; }
      if (!n) return;
      const sig = `${course.title}|${i}|${(x / n).toFixed(2)}|${(z / n).toFixed(2)}|${top}`;
      const kept = old.find((b) => b.sig === sig);
      if (kept) { old.splice(old.indexOf(kept), 1); this.items.push(kept); return; }
      const material = new THREE.MeshBasicMaterial({ map: drawBanner(course.title, i), transparent: true, alphaTest: 0.05, side: THREE.DoubleSide, toneMapped: false });
      const mesh = new THREE.Mesh(this.geometry, material);
      mesh.renderOrder = 5;
      const base = new THREE.Vector3(x / n, top + FLOAT_ABOVE + H / 2, z / n);
      mesh.position.copy(base);
      this.root.add(mesh);
      this.items.push({ mesh, base, top, phase: i * 1.7, sig });
    });
    this.drop(old);
  }

  private update() {
    const { view } = this.world;
    const { camera, viewport } = this.ctx;
    const t = performance.now() / 1000;
    this.root.visible = view.zoom < SHOW_BELOW_ZOOM;
    // world units per screen pixel, measured vertically at the focus distance (the camera looks down at `phi`)
    const perPx = (2 * view.radius * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / Math.max(1, viewport.height) / Math.sin(view.phi);
    const head = THREE.MathUtils.lerp(PIN_HEAD_NEAR, PIN_HEAD_FAR, view.zoom);
    for (const b of this.items) {
      // keep the ribbon clear of the avatar pins: never lower than FLOAT_ABOVE, higher when zoomed out
      const bottom = b.top + Math.max(FLOAT_ABOVE, head + PIN_CLEAR_PX * perPx);
      b.mesh.rotation.set(0, view.theta, Math.sin(t * 0.8 + b.phase) * 0.012);
      b.mesh.position.y = bottom + H / 2 + Math.sin(t * 0.6 + b.phase) * 0.08;
    }
  }

  dispose() {
    this.drop(this.items);
    this.items = [];
  }

  private drop(list: Banner[]) {
    for (const b of list) {
      this.root.remove(b.mesh);
      (b.mesh.material as THREE.MeshBasicMaterial).map?.dispose();
      (b.mesh.material as THREE.Material).dispose();
    }
  }
}
