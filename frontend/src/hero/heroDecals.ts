import * as THREE from "three/webgpu";
import { Fn, cos, float, max, mix, sin, smoothstep, step, texture, uniform, uv, vec2, vec4 } from "three/tsl";
import type { Ctx } from "../studymap-lab/f-isles/context";
import { WATER_Y } from "../studymap-lab/f-isles/constants";
import { Animator, backIn, elasticOut, pow2in, pow2out } from "../studymap-lab/f-isles/ui/LevelMarkers";

export const TITLE_FONT = '"Fraunces Variable", "Fraunces", Georgia, serif';

/** Wait (briefly) for the title font so the canvases are drawn with the real glyphs. */
export async function loadTitleFont() {
  try {
    await Promise.race([
      Promise.all([document.fonts.load(`800 64px ${TITLE_FONT}`), document.fonts.load(`700 64px ${TITLE_FONT}`)]),
      new Promise((r) => setTimeout(r, 1500)),
    ]);
  } catch { /* the fallback font is used */ }
}

/* ---------- the word mark lying on the water ---------- */

const TITLE_PX = 2048;

/**
 * A word lying flat on the sea, bent along an arc around a point (the front hex), on the side that faces the
 * camera. Canvas text on a square plane; the shader wobbles the lookup a little so it reads as floating on water.
 */
export class WaterTitle {
  readonly mesh: THREE.Mesh;
  /** 0 hidden .. 1 shown. */
  readonly opacity = uniform(0);
  private tex: THREE.CanvasTexture;

  constructor(private ctx: Ctx, text: string, at: { x: number; z: number }, theta: number, inner: number, outer: number) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = TITLE_PX;
    const g = canvas.getContext("2d")!;
    const k = TITLE_PX / (outer * 2); // canvas pixels per world unit
    const size = (outer - inner) * k * 0.82;
    const radius = ((inner + outer) / 2) * k;
    g.font = `800 ${size}px ${TITLE_FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const track = size * 0.06;
    const widths = [...text].map((ch) => g.measureText(ch).width + track);
    const total = widths.reduce((a, b) => a + b, 0) - track;
    // read left to right along the bottom of the circle (canvas +y faces the camera), letter tops towards the centre
    const draw = (fill: string, blur: number, dy: number) => {
      g.save();
      g.fillStyle = fill;
      g.shadowColor = blur ? fill : "transparent";
      g.shadowBlur = blur;
      let run = 0;
      [...text].forEach((ch, i) => {
        const a = Math.PI / 2 + (total / 2 - run - (widths[i] - track) / 2) / radius;
        run += widths[i];
        g.save();
        g.translate(TITLE_PX / 2 + Math.cos(a) * radius, TITLE_PX / 2 + Math.sin(a) * radius + dy);
        g.rotate(a - Math.PI / 2);
        g.fillText(ch, 0, size * 0.04);
        g.restore();
      });
      g.restore();
    };
    // a soft deep-water shadow keeps the white letters readable over foam and shallow water
    draw("rgba(8, 40, 70, 0.45)", size * 0.12, size * 0.05);
    draw("#ffffff", 0, 0);

    const tex = this.tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const t = ctx.ticker.elapsedUniform;
    material.outputNode = Fn(() => {
      const p = uv();
      const wobble = vec2(sin(p.y.mul(46).add(t.mul(1.3))), cos(p.x.mul(41).add(t.mul(1.05)))).mul(0.0016);
      const c = texture(tex, p.add(wobble));
      // a slow glint travelling along the letters
      const glint = smoothstep(0.92, 1, sin(p.x.mul(9).sub(t.mul(0.8)))).mul(0.12);
      return vec4(c.rgb.mul(float(1).add(glint)), c.a.mul(this.opacity));
    })();
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(outer * 2, outer * 2).rotateX(-Math.PI / 2), material);
    this.mesh.position.set(at.x, WATER_Y + 0.02, at.z);
    this.mesh.rotation.y = theta;
    // after the sea surface (renderOrder 1), so the water's blur does not smear the letters
    this.mesh.renderOrder = 2;
    this.mesh.frustumCulled = false;
    ctx.scene.add(this.mesh);
  }

  dispose() {
    this.ctx.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.tex.dispose();
  }
}

/* ---------- labels over the two hexes ---------- */

/*
 * Diamond badge + label banner + enter-key icon, after Bruno Simon's InteractivePoints (folio-2025, MIT,
 * https://github.com/brunosimon/folio-2025), as already ported for the map in ui/LevelMarkers.ts: the same three
 * shaders and the same reveal / conceal / pulse timings and eases.
 */

const LABEL_PX = 160;
const KEY_ICON = "/studymap-lab/f/ui/key-enter.png";
const WHITE = new THREE.Color(1.12, 1.12, 1.12);
const BLACK = new THREE.Color("#000000");

type Phase = "hidden" | "concealed" | "open";

export class HeroLabel {
  readonly group = new THREE.Group();
  /** Width of the whole label (diamond centre to banner end) in group units. */
  readonly width: number;
  private anim = new Animator();
  private a = { th: 0, thick: 0.12, label: 1, key: 0 };
  private u = { th: uniform(0), thick: uniform(0.12), labelOffset: uniform(1) };
  private keyIcon: THREE.Mesh;
  private materials: THREE.Material[] = [];
  private textures: THREE.Texture[] = [];
  private geometries: THREE.BufferGeometry[] = [];
  private phase: Phase = "hidden";

  constructor(text: string) {
    const { u } = this;
    const plane = new THREE.PlaneGeometry(2, 2);
    const strip = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
    this.geometries.push(plane, strip);

    /* banner: black plate, white letters (the texture's red channel is the letter mask) */
    const font = `700 ${LABEL_PX * 0.62}px ${TITLE_FONT}`;
    const padLeft = LABEL_PX * 0.94, padRight = LABEL_PX * 0.3;
    const measure = document.createElement("canvas").getContext("2d")!;
    measure.font = font;
    const width = Math.ceil(measure.measureText(text).width) + padLeft + padRight;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = LABEL_PX;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, width, LABEL_PX);
    g.fillStyle = "#fff";
    g.font = font;
    g.textBaseline = "middle";
    g.fillText(text, padLeft, LABEL_PX * 0.53);
    const labelTex = new THREE.CanvasTexture(canvas);
    labelTex.minFilter = THREE.LinearMipmapLinearFilter;
    labelTex.anisotropy = 4;
    this.textures.push(labelTex);
    const labelMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false });
    labelMaterial.outputNode = Fn(() => {
      const ux = uv().x.sub(u.labelOffset);
      const mask = texture(labelTex, vec2(ux, uv().y)).r;
      ux.greaterThan(1).discard();
      ux.lessThan(0).discard();
      return vec4(mix(BLACK, WHITE, mask), 1);
    })();
    const label = new THREE.Mesh(strip, labelMaterial);
    label.renderOrder = 6;
    label.scale.set((0.75 * width) / LABEL_PX, 0.75, 1);
    label.position.z = -0.01;
    this.width = (0.75 * width) / LABEL_PX;

    /* diamond */
    const diamondMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false });
    diamondMaterial.outputNode = Fn(() => {
      const d = max(uv().x.sub(0.5).abs(), uv().y.sub(0.5).abs()).mul(2);
      const line = step(u.th.sub(d).sub(u.thick.mul(0.5)).abs(), u.thick.mul(0.5));
      d.greaterThan(u.th).discard();
      return vec4(mix(WHITE, BLACK, line), 1);
    })();
    const diamond = new THREE.Mesh(plane, diamondMaterial);
    diamond.renderOrder = 7;
    diamond.rotation.z = Math.PI * 0.25;

    /* enter-key icon, shown while the hex is hovered or focused */
    const key = new THREE.TextureLoader().load(KEY_ICON);
    key.minFilter = key.magFilter = THREE.NearestFilter;
    key.generateMipmaps = false;
    this.textures.push(key);
    const keyMaterial = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false });
    keyMaterial.outputNode = Fn(() => vec4(BLACK, smoothstep(0.3, 0.7, texture(key, uv()).r)))();
    this.keyIcon = new THREE.Mesh(plane, keyMaterial);
    this.keyIcon.renderOrder = 8;
    this.keyIcon.position.z = 0.01;
    this.keyIcon.scale.setScalar(0);

    this.materials.push(labelMaterial, diamondMaterial, keyMaterial);
    this.group.add(label, diamond, this.keyIcon);
    this.group.visible = false;
  }

  /** hidden -> concealed (diamond + banner) -> open (plus the enter key), with Bruno's eases. */
  setPhase(phase: Phase, instant = false) {
    if (phase === this.phase) return;
    const from = this.phase;
    this.phase = phase;
    const an = this.anim, a = this.a;
    if (phase !== "hidden") this.group.visible = true;
    if (instant) {
      Object.assign(a, phase === "hidden" ? { th: 0, label: 1, key: 0 } : { th: phase === "open" ? 0.58 : 0.5, label: 0, key: phase === "open" ? 0.34 : 0 });
      if (phase === "hidden") this.group.visible = false;
      return;
    }
    if (phase === "open") {
      an.to(a, "th", 0.58, 1.5, elasticOut(1.3, 0.4));
      an.to(a, "thick", 0.1, 1.5, elasticOut(1.3, 0.4));
      an.to(a, "label", 0, 0.6, pow2out, 0.1);
      an.to(a, "key", 0.34, 1.5, elasticOut(1.3, 0.8), 0.15);
    } else if (phase === "concealed") {
      const ease = from === "hidden" ? pow2out : backIn(4.5);
      an.to(a, "th", 0.5, 0.6, from === "hidden" ? elasticOut(1.3, 0.4) : ease, 0.1);
      an.to(a, "thick", 0.12, 0.6, ease, 0.1);
      an.to(a, "label", 0, 0.6, pow2out, from === "hidden" ? 0.35 : 0);
      an.to(a, "key", 0, 0.3, pow2in);
    } else {
      an.to(a, "th", 0, 0.6, backIn(4.5), 0.1, () => { if (this.phase === "hidden") this.group.visible = false; });
      an.to(a, "thick", 0.15, 0.6, backIn(4.5), 0.1);
      an.to(a, "label", 1, 0.45, pow2in);
      an.to(a, "key", 0, 0.3, pow2in);
    }
  }

  /** The little bounce Bruno plays when a point is used. */
  pulse() {
    if (this.phase === "hidden") return;
    this.anim.to(this.a, "th", 0.7, 0.1, pow2out, 0, () => this.anim.to(this.a, "th", this.phase === "open" ? 0.58 : 0.5, 1.5, elasticOut(1.3, 0.6)));
  }

  update(dt: number) {
    this.anim.update(dt);
    const { a, u } = this;
    u.th.value = a.th;
    u.thick.value = a.thick;
    u.labelOffset.value = a.label;
    this.keyIcon.scale.setScalar(Math.max(a.key, 0.0001));
  }

  dispose() {
    this.group.removeFromParent();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    for (const g of this.geometries) g.dispose();
  }
}
