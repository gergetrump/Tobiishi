import * as THREE from "three/webgpu";
import { Fn, color, float, max, positionWorld, screenUV, select, step, texture, uniform, vec4, viewportTexture } from "three/tsl";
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
    rippleEdge: uniform(1.2),
    noiseFrequency: uniform(0.1),
    noiseOffset: uniform(0.345),
    shoreEdge: uniform(0.985),
    blur: uniform(0.01),
  };
  /** One entry per boat: x, z, heading, strength. Reserved for the boat wake. */
  readonly ships = Array.from({ length: MAX_SHIPS }, () => new THREE.Vector4(0, 0, 0, 0));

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
      return max(ring, shore);
    })();
  }

  update() {
    const area = this.ctx.optimalArea;
    this.mesh.position.x = area.center.x;
    this.mesh.position.z = area.center.z;
    this.mesh.scale.setScalar(Math.max(120, area.radius * 2.5));
  }
}
