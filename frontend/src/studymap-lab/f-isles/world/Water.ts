import * as THREE from "three/webgpu";
import {
  Fn, Loop, atan, color, cos, float, fract, fwidth, mix, positionWorld, screenUV, sin, smoothstep, texture, uniform,
  uniformArray, vec2, vec3, viewportTexture,
} from "three/tsl";
import { hashBlur } from "three/addons/tsl/display/hashBlur.js";
import type { Ctx } from "../context";
import { MAX_DIST, type LandField } from "./LandField";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { TILE_BOTTOM, WATER_Y } from "../constants";

/** Tunables (uniforms, editable at runtime through `water.params`). */
const PARAMS = {
  /** Shore ripples: distance between two rings (world units) and how fast they drift outward (units / s). */
  rippleSpacing: 2.3,
  rippleDrift: 0.28,
  /** Stroke width at its thickest, in world units. */
  rippleWidth: 0.16,
  /** Rings fade out between these two distances from the coast (world units). */
  rippleFadeStart: 1.8,
  rippleFadeEnd: 7.5,
  /** Perlin frequency (arc length ~ 1 / frequency) and the value below which a ring has no stroke at all. */
  noiseFrequency: 0.028,
  noiseOffset: 0.345,
  noiseCut: 0.36,
  /** Width of the solid foam hugging the tiles (world units from the coast). */
  shoreFoam: 0.14,
  /** Hash blur radius of the submerged scenery, in screen UV units. */
  blur: 0.011,
  /** Shore closeness below which the sea is not blurred at all (cliffs cannot show through that far out). */
  blurMinShore: 0.55,
  /** How strongly foam lines darken the water just beside them (depth cue), 0..1. */
  lineShade: 0.2,
  /** Opacity of the fake blob shadow under boats (stays when real shadows are off). */
  boatBlob: 0.7,
  /** How much of the lighter-than-sea part of the submerged cliffs shows through (darker parts always do). */
  cliffGlow: 0.5,
  /** Exponent on the darker-than-sea part (the deep, bluish base of the cliffs). */
  cliffDark: 1.6,
  /** Share of the day-cycle fog the sea takes (keeps the far sea blue instead of lilac). */
  fogAmount: 0.55,
};

/** Boats drawn by the shader (rings, V wake, foam ring, blob shadow). */
export const MAX_SHIPS = 16;
const HULL_HALF = new THREE.Vector2(0.95, 0.5);

/**
 * Sea surface: one plane that follows the focus. At quality 0 it shows the scene below it (cliffs, seabed) blurred
 * through the surface; the seabed is a second plane under it. Crisp white strokes are drawn on top:
 * ripples drifting outward from every coast and rings plus a V wake around every boat.
 */
export class Water {
  /** Sea near the coasts (blurs what is below); `openSea` is everything farther out (plain colour). */
  mesh: THREE.Mesh;
  openSea: THREE.Mesh;
  seabed: THREE.Mesh;
  material!: DefaultMaterial;
  openMaterial!: DefaultMaterial;
  params = Object.fromEntries(Object.entries(PARAMS).map(([k, v]) => [k, uniform(v)])) as Record<keyof typeof PARAMS, any>;
  /** One entry per boat: x, z, heading, strength (0 = unused). Ships writes them every frame. */
  readonly ships = Array.from({ length: MAX_SHIPS }, () => new THREE.Vector4(0, 0, 0, 0));
  /** Plane edge = optimalArea.radius * coverage, at least minSize. */
  coverage = 2.5;
  minSize = 120;

  private shipUniform = uniformArray(this.ships, "vec4");

  constructor(private ctx: Ctx, private landField: LandField) {
    const plane = new THREE.PlaneGeometry(1, 1, 1, 1).rotateX(-Math.PI / 2);
    const surface = () => {
      const m = new THREE.Mesh(plane);
      m.position.y = WATER_Y;
      m.renderOrder = 1;
      m.receiveShadow = true;
      m.frustumCulled = false;
      ctx.scene.add(m);
      return m;
    };
    this.mesh = surface();
    this.openSea = surface();

    this.seabed = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 1, 1).rotateX(-Math.PI / 2), this.seabedMaterial());
    this.seabed.position.y = TILE_BOTTOM;
    this.seabed.renderOrder = -1;
    this.seabed.frustumCulled = false;
    ctx.scene.add(this.seabed);

    const build = (level: number) => {
      this.material?.dispose();
      this.openMaterial?.dispose();
      this.material = this.surfaceMaterial("coast");
      this.openMaterial = this.surfaceMaterial(level === 0 ? "open" : "mobile");
      this.mesh.material = this.material;
      this.openSea.material = this.openMaterial;
      this.mesh.visible = this.seabed.visible = level === 0;
    };
    build(ctx.quality.level);
    ctx.quality.events.on("change", build);

    ctx.ticker.events.on("tick", () => this.update(), 11);
    this.update();
  }

  /** Sea colour by shore closeness b: deep blue far out, lighter blue near the coast. */
  private seaColor(b: any) {
    const deep = color("#144f8c");
    const mid = color("#2879b8");
    const shallow = color("#3f9fc8");
    return mix(mix(deep, mid, smoothstep(0.0, 0.55, b)), shallow, smoothstep(0.55, 0.97, b));
  }

  private fogged(c: any) {
    return mix(c, this.ctx.fog.color, this.ctx.fog.strength.mul(this.params.fogAmount));
  }

  /**
   * Day-cycle light as a multiplier for the sea: its hue (softened toward white) at a brightness capped near 1.2, so
   * the strong blue night light does not clip the sea to pure blue.
   */
  private get light() {
    const { colorUniform, intensityUniform } = this.ctx.lighting;
    const peak = colorUniform.r.max(colorUniform.g).max(colorUniform.b).max(0.001);
    const hue = (mix as any)(vec3(1), colorUniform.div(peak), 0.7);
    return hue.mul(colorUniform.mul(intensityUniform).length().clamp(0.3, 1.2));
  }

  /**
   * Flat deep-blue seabed (lit, no fog). It is only seen through the surface, shifted by parallax, so it carries no
   * shore gradient; the water adds that back analytically and keeps only what differs from the flat seabed.
   */
  private seabedMaterial() {
    const { ctx } = this;
    const material = new DefaultMaterial(ctx, {
      colorNode: this.seaColor(float(0)).mul(this.light),
      alphaTest: 0,
      hasCoreShadows: false,
      hasDropShadows: false,
      hasFog: false,
      hasWater: false,
      hasLight: false,
    });
    return material;
  }

  private surfaceMaterial(mode: "coast" | "open" | "mobile") {
    const { ctx } = this;
    const p = this.params;
    const field = this.landField.node(positionWorld.xz);
    const b = field.b;
    const t = ctx.ticker.elapsedUniform;
    const px = vec2(fwidth(positionWorld.x), fwidth(positionWorld.z)).length(); // world units per pixel

    /** Crisp stroke centred at fract = 0.5: x = unwrapped phase, w = width (fract units), aa = softness. */
    const stroke = (phase: any, w: any, aa: any) => {
      const c = fract(phase).sub(0.5);
      const core = float(1).sub(smoothstep(w.mul(0.5).sub(aa), w.mul(0.5).add(aa), c.abs()));
      // darker water just on the shore side of the stroke gives it some depth
      const k = c.add(w.mul(0.4)).div(w.mul(1.8).add(aa.mul(2)));
      const shade = smoothstep(0, 0.3, k).mul(float(1).sub(smoothstep(0.3, 1, k)));
      return { core, shade };
    };

    // Shore ripples: the source formula (fract of shore distance + time, per-ring perlin offset), with
    // low-frequency noise so the rings are long smooth arcs that taper at both ends.
    const ripples = Fn(() => {
      const d = float(1).sub(b).mul(MAX_DIST);
      const phase = d.div(p.rippleSpacing).sub(t.mul(p.rippleDrift).div(p.rippleSpacing));
      const ringIndex = phase.floor();
      const n = texture(ctx.noises.perlin, positionWorld.xz.add(ringIndex.div(p.noiseOffset)).mul(p.noiseFrequency)).r;
      const body = smoothstep(p.noiseCut, p.noiseCut.add(0.3), n); // 0 at the arc ends, 1 in the middle
      const fade = float(1).sub(smoothstep(p.rippleFadeStart, p.rippleFadeEnd, d)).mul(smoothstep(0.25, 1.0, d));
      const w = p.rippleWidth.div(p.rippleSpacing).mul(body.mul(0.75).add(0.25)).mul(fade.mul(0.5).add(0.5));
      const s = stroke(phase, w, px.div(p.rippleSpacing).mul(0.8));
      const vis = body.mul(fade);
      return vec2(s.core.mul(vis), s.shade.mul(vis));
    })();

    // Boats: hull foam ring, expanding ring arcs, V wake, blob shadow. x = foam, y = depth shade, z = blob.
    const boats = Fn(() => {
      const foam = float(0).toVar();
      const shade = float(0).toVar();
      const blob = float(0).toVar();
      const sunAway = ctx.lighting.directionUniform.xz.negate();
      const aa = px.mul(0.8);
      Loop({ start: 0, end: MAX_SHIPS, type: "int" } as any, ({ i }: any) => {
        const ship: any = this.shipUniform.element(i);
        const rel = positionWorld.xz.sub(ship.xy);
        const ch = cos(ship.z), sh = sin(ship.z);
        const toLocal = (v: any) => vec2(v.x.mul(ch).sub(v.y.mul(sh)), v.x.mul(sh).add(v.y.mul(ch)));
        const l = toLocal(rel);
        const on = ship.w;
        const e = vec2(l.x.div(HULL_HALF.x), l.y.div(HULL_HALF.y)).length();

        // foam ring hugging the hull at the waterline (plus its shaded halo)
        const ringD = e.sub(1.12).abs();
        const ring = float(1).sub(smoothstep(0.022, aa.mul(1.6).add(0.05), ringD));
        const halo = float(1).sub(smoothstep(0.05, 0.4, e.sub(1.25).abs()));

        // expanding ring arcs, drifting outward and fading
        const ph: any = e.mul(0.95).sub(t.mul(0.2));
        const ang = atan(l.y, l.x);
        const gate = smoothstep(-0.2, 0.55, sin(ang.mul(2).add(ph.floor().mul(2.3)).add(1.0)));
        const env = float(1).sub(smoothstep(1.3, 4.6, e)).mul(smoothstep(1.2, 1.6, e));
        const rg = stroke(ph, float(0.075), aa.mul(0.8));

        // V wake: two arms trailing from the stern, each with an inner echo
        const back = l.x.negate().sub(0.45);
        const v = l.y.abs().sub(back.mul(0.5)).sub(0.2);
        const wakeLen = smoothstep(0.0, 0.5, back).mul(float(1).sub(smoothstep(0.6, 4.2, back)));
        const wph: any = back.sub(l.y.mul(l.y).mul(0.55)).div(0.7).sub(t.mul(0.1));
        const wGate = smoothstep(-0.3, 0.6, sin(l.y.mul(1.7).add(wph.floor().mul(2.1))));
        const inside = smoothstep(0.1, 0.5, back).mul(float(1).sub(smoothstep(-0.3, 0.1, l.y.abs().sub(back.mul(0.5)).sub(0.1))));
        const arm = float(1).sub(smoothstep(0.012, aa.mul(1.2).add(0.035), v.abs())).mul(float(1).sub(smoothstep(0.5, 3.6, back)).mul(0.7).add(0.3));
        const echo = stroke(wph, float(0.07), aa.div(0.7)).core.mul(inside).mul(wGate);
        const wake = max2(arm.mul(0.95), echo.mul(0.8)).mul(wakeLen);

        foam.assign(max2(foam, max2(ring, max2(rg.core.mul(gate).mul(env).mul(0.9), wake)).mul(on)));
        shade.assign(max2(shade, max2(halo.mul(0.7), rg.shade.mul(gate).mul(env)).mul(on)));

        // blob shadow, pushed away from the sun
        const off = toLocal(sunAway.mul(0.35));
        const e2 = vec2(l.x.sub(off.x).div(1.05), l.y.sub(off.y).div(0.58)).length();
        blob.assign(max2(blob, float(1).sub(smoothstep(0.3, 1.15, e2)).mul(on)));
      });
      return vec3(foam, shade, blob);
    })();

    // Surface colour
    const shore = float(1).sub(smoothstep(p.shoreFoam.mul(0.6), p.shoreFoam, float(1).sub(b).mul(MAX_DIST)));
    const foamMask = max2(max2((ripples as any).x, shore), (boats as any).x).clamp(0, 1);
    const shadeMask = max2((ripples as any).y, (boats as any).y).mul(float(1).sub(foamMask)).mul(p.lineShade);

    const lit = this.light;
    const fogged = (c: any) => this.fogged(c);
    const foamColor = fogged(color("#f7fbff").mul((mix as any)(vec3(1), lit.div(lit.r.max(lit.g).max(lit.b).max(0.001)), 0.5)));

    const analytic = fogged(this.seaColor(b).mul(lit));
    let base: any;
    if (mode === "coast") {
      // The scene already drawn (cliffs, flat seabed) seen through the surface, frosted. Only its difference
      // from the flat seabed is kept, added to the analytic sea colour. Discarding the open sea here (it has its
      // own mesh) keeps the blur taps for the pixels where a cliff can actually show through.
      base = Fn(() => {
        b.lessThan(p.blurMinShore).discard();
        const blurred = hashBlur(viewportTexture(screenUV), p.blur, { repeats: 10 }).rgb;
        // relative to the flat seabed so the result does not depend on the light strength (day or night)
        const ratio = blurred.div(this.seaColor(float(0)).mul(lit).add(0.02));
        // darker than the flat seabed (deep cliff) shows fully, lighter (sunlit tan near the surface) only partly
        const dark = ratio.min(1).pow(p.cliffDark);
        const glow = ratio.sub(1).clamp(0, 1.5).mul(p.cliffGlow).add(1);
        return analytic.mul(dark).mul(glow);
      })();
    } else {
      base = Fn(() => {
        if (mode === "open") b.greaterThan(p.blurMinShore).discard();
        return analytic;
      })();
    }
    const shadowTint = ctx.lighting.shadowColor;
    base = base.mul(mix(vec3(1), shadowTint.mul(1.1), (boats as any).z.mul(p.boatBlob)));
    base = base.mul(float(1).sub(shadeMask));
    const surface = mix(base, foamColor, foamMask);

    // Mobile fallback: no seabed, so let the submerged cliffs show through the sea near the coast
    const alpha = mode !== "mobile" ? float(1) : mix(float(1), float(0.8), smoothstep(0.02, 0.3, b).mul(float(1).sub(foamMask)));

    return new DefaultMaterial(ctx, {
      colorNode: surface,
      alphaNode: alpha,
      transparent: true,
      depthWrite: false,
      alphaTest: 0,
      hasCoreShadows: false,
      hasDropShadows: true,
      hasFog: false,
      hasWater: false,
      hasLight: false,
    });
  }

  update() {
    const area = this.ctx.optimalArea;
    const size = Math.max(this.minSize, area.radius * this.coverage);
    for (const m of [this.mesh, this.openSea, this.seabed]) {
      m.position.x = area.center.x;
      m.position.z = area.center.z;
      m.scale.setScalar(size);
    }
  }
}

const max2 = (a: any, b: any) => (typeof a === "number" ? float(a) : a).max(b);
