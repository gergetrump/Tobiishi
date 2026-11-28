import * as THREE from "three/webgpu";
import {
  Fn, Loop, atan, color, cos, float, fract, max, positionWorld, screenUV, select, sin, smoothstep, step, texture, uniform,
  uniformArray, vec2, vec4, viewportTexture,
} from "three/tsl";
import { hashBlur } from "three/addons/tsl/display/hashBlur.js";
import type { Ctx } from "../context";
import type { LandField } from "./LandField";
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

  /** Ripple rings per unit of shore closeness, noise scale (1 / world units) and offset, shore line threshold, blur. */
  params = {
    rippleFrequency: uniform(4),
    /** Value the ripple term must reach to draw foam: higher = fewer, thinner rings. */
    rippleEdge: uniform(1.32),
    noiseFrequency: uniform(0.16),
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
    });
    const base = surface.outputNode as any;

    const blurred = Fn(() => {
      const blur = hashBlur(viewportTexture(screenUV), p.blur, { repeats: uniform(12) });
      return select((base as any).a.lessThan(0.5), vec4(blur.rgb, 1), vec4((base as any).rgb, 1));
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

  /** 1 where the surface is foam (shore line and ripples), 0 where it is see-through. */
  private mask() {
    const { ctx, land } = this;
    const p = this.params;
    return Fn(() => {
      const b = land.node(positionWorld.xz).b;
      const time = ctx.wind.localTime.mul(0.5);

      const rippleIndex = b.add(time).mul(p.rippleFrequency).floor();
      const noise = texture(ctx.noises.perlin, positionWorld.xz.add(rippleIndex.div(p.noiseOffset)).mul(p.noiseFrequency)).r;

      // rings thicken towards the coast and vanish out at sea
      const ripples = b.add(time).mul(p.rippleFrequency).mod(1)
        .sub(b.remap(0, 1, -0.3, 1).oneMinus())
        .add(noise);
      const ring = step(p.rippleEdge, ripples);

      const shore = step(p.shoreEdge, b);
      return max(max(ring, shore), this.boatRings());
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
