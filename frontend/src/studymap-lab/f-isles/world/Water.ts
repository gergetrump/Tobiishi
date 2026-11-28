import * as THREE from "three/webgpu";
import {
  Fn, Loop, atan, color, cos, float, fract, fwidth, max, mix, positionWorld, screenUV, select, sin, smoothstep, step, texture, uniform,
  uniformArray, vec2, vec4, viewportTexture,
} from "three/tsl";
import { hashBlur } from "three/addons/tsl/display/hashBlur.js";
import type { Ctx } from "../context";
import type { LandField } from "./LandField";
import { waterWeather } from "./waterWeather";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { WATER_Y } from "../constants";

/** Boats the water can mark (their wake is added on top of the surface; see Ships). */
export const MAX_SHIPS = 16;

/**
 * Sea surface: one transparent plane following the camera. Where its mask is set (shore line and ripples) it draws
 * lit white foam that also casts shadows; everywhere else it shows the scene under it (tile sides, seabed and their
 * shadows) blurred. Quality 1 skips the blur and shows the plain surface colour.
 */
export class Water {
  readonly mesh: THREE.Mesh;
  material: DefaultMaterial;

  /**
   * Coastal strokes: rings per unit of sea distance (0 at the coast, 1 far out), how fast they travel in towards the
   * land, thickness (fraction of a ring), noise scale for arc length, and the shore foam line threshold.
   */
  params = {
    rippleFrequency: uniform(7),
    rippleSpeed: uniform(0.6),
    rippleWidth: uniform(0.12),
    noiseFrequency: uniform(0.07),
    noiseOffset: uniform(0.345),
    shoreEdge: uniform(0.985),
    blur: uniform(0.01),
  };
  /** One entry per boat: x, z, heading, strength. Reserved for the boat wake. */
  readonly ships = Array.from({ length: MAX_SHIPS }, () => new THREE.Vector4(0, 0, 0, 0));
  private shipUniform = uniformArray(this.ships, "vec4");

  constructor(private ctx: Ctx, private land: LandField) {
    const p = this.params;
    const mask = this.mask();

    const surface = new DefaultMaterial(ctx, {
      colorNode: color(0xffffff),
      alphaNode: mask,
      alphaTest: 0,
      transparent: true,
      depthWrite: false,
      hasCoreShadows: false,
      hasDropShadows: true,
      hasFog: true,
      mistAmount: 0.5,
    });
    const base = surface.outputNode as any;

    const blurred = Fn(() => {
      const blur = hashBlur(viewportTexture(screenUV), p.blur, { repeats: uniform(12) });
      // soft edge so thin strokes are anti-aliased instead of stair-stepped
      return vec4(mix(blur.rgb, (base as any).rgb, smoothstep(0.3, 0.7, (base as any).a)), 1);
    })();

    const apply = (level: number) => {
      surface.outputNode = level === 0 ? blurred : base;
      surface.needsUpdate = true;
    };
    apply(ctx.quality.level);
    ctx.quality.events.on("change", apply);

    // Only the foam casts shadows, so they land on the seabed as thin lines
    (surface as any).maskShadowNode = mask.greaterThan(0.5);
    this.material = surface;

    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 1, 1).rotateX(-Math.PI / 2), surface);
    this.mesh.position.y = WATER_Y;
    this.mesh.renderOrder = 1;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    ctx.scene.add(this.mesh);

    ctx.ticker.events.on("tick", () => this.update(), 11);
    this.update();
  }

  /** 1 where the surface is foam (shore line and strokes), 0 where it is see-through. */
  private mask() {
    const { ctx, land } = this;
    const p = this.params;
    return Fn(() => {
      const b = land.node(positionWorld.xz).b;
      const sea = float(1).sub(b); // 0 at the coast, 1 far out

      // Rings travel in towards the land: the phase grows with time, so a fixed phase sits closer to the coast later
      const phase = sea.mul(p.rippleFrequency).add(ctx.wind.localTime.mul(p.rippleSpeed));
      const index = phase.floor();
      const noise = texture(ctx.noises.perlin, positionWorld.xz.add(index.div(p.noiseOffset)).mul(p.noiseFrequency)).r;

      // long arcs: the stroke is only as thick as the noise allows, so both ends taper to nothing
      const body = smoothstep(0.4, 0.72, noise);
      const reach = float(1).sub(smoothstep(0.3, 0.62, sea)); // strokes die out away from the coast
      const width = p.rippleWidth.mul(body).mul(reach.mul(0.7).add(0.3));
      const edge = fract(phase).sub(0.5).abs();
      const aa = fwidth(phase).mul(0.75);
      const ring = float(1).sub(smoothstep(width.mul(0.5).sub(aa), width.mul(0.5).add(aa), edge)).mul(step(0.01, width)).mul(reach);

      const shore = step(p.shoreEdge, b);
      // rain splashes and ice from the weather
      const weather = waterWeather(ctx);
      // ice only exists when it freezes (its formula divides by the ice ratio)
      const ice = select(weather.iceRatio.greaterThan(0.0001), weather.iceNode(positionWorld.xz, b), float(0));
      const rainAndIce = max(weather.splashesNode(positionWorld.xz), ice);
      return max(max(max(ring, shore), this.boatRings()), rainAndIce);
    })();
  }

  /**
   * Gentle ripple rings around each boat: thin broken arcs that drift outward and fade, plus a small ring hugging the
   * hull. (No wake behind the boat, only shapes around it.)
   */
  private boatRings() {
    const { ctx } = this;
    const t = ctx.ticker.elapsedUniform;
    const foam = float(0).toVar();
    Loop({ start: 0, end: MAX_SHIPS, type: "int" } as any, ({ i }: any) => {
      const ship: any = this.shipUniform.element(i);
      const rel = positionWorld.xz.sub(ship.xy);
      const ch = cos(ship.z), sh = sin(ship.z);
      const l = vec2(rel.x.mul(ch).sub(rel.y.mul(sh)), rel.x.mul(sh).add(rel.y.mul(ch)));
      // distance in units of the hull (a little longer than wide)
      const e = vec2(l.x.div(1.15), l.y.div(0.75)).length();

      // small ring hugging the hull at the waterline
      const hull = step(1.0, e).mul(step(e, 1.08));

      // expanding thin arcs
      const phase = e.mul(0.8).sub(t.mul(0.22));
      const index = phase.floor();
      const angle = atan(l.y, l.x);
      const arcs = step(0.3, sin(angle.mul(2).add(index.mul(2.3)).add(1)));
      const fade = float(1).sub(smoothstep(1.4, 3.4, e));
      const ring = step(fract(phase), float(0.12).mul(fade)).mul(step(1.5, e)).mul(arcs);

      foam.assign(max(foam, max(hull, ring).mul(step(0.5, ship.w))));
    });
    return foam;
  }

  update() {
    const area = this.ctx.optimalArea;
    this.mesh.position.x = area.center.x;
    this.mesh.position.z = area.center.z;
    this.mesh.scale.setScalar(Math.max(120, area.radius * 2.5));
  }
}
