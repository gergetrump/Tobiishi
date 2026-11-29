import * as THREE from "three/webgpu";
import {
  Fn, attribute, vec3, color, float, frontFacing, If, max, mix, normalWorld, positionWorld, step, uniform, vec4, vertexColor, instanceColor,
} from "three/tsl";
import type { Ctx } from "../context";
import { WATER_Y } from "../constants";

/**
 * Shared look of everything that dips into the sea: a crisp foam line where a surface crosses the waterline
 * and a blue, darker tint on the part below it (stronger with depth). Edit at runtime through these uniforms.
 */
export const waterline = {
  /** Foam band height above WATER_Y (world units); 0 turns the line off. */
  foamHeight: uniform(0.06),
  /** Colours: foam line, tint deep below the surface. */
  foamColor: uniform(new THREE.Color("#f6fbff")),
  deepColor: uniform(new THREE.Color("#0a2c5a")),
  /** Depth tint: 1 - exp(-depth * density). */
  tintDensity: uniform(0.6),
};

export interface DefaultMaterialOptions {
  /** Base colour node (default white). Multiplied by the vertex / instance colours when those flags are on. */
  colorNode?: any;
  /** Multiply the base colour by the geometry's `color` attribute. */
  vertexColors?: boolean;
  /** Multiply the base colour by the InstancedMesh per-instance colour. */
  instanceColors?: boolean;
  /** Apply the instance colour to the top face only (geometry attribute `kind` = 0); walls keep their own colour. */
  instanceColorsTopOnly?: boolean;
  normalNode?: any;
  alphaNode?: any;
  /** Extra shadow amount (0..1 node) mixed with the other shadows. */
  shadowNode?: any;
  /** Added after lighting and shadows, before fog (night windows, lanterns). Values above 1 bloom. */
  emissiveNode?: any;
  alphaTest?: number;
  depthWrite?: boolean;
  depthTest?: boolean;
  side?: THREE.Side;
  shadowSide?: THREE.Side;
  transparent?: boolean;
  wireframe?: boolean;
  hasCoreShadows?: boolean;
  hasDropShadows?: boolean;
  hasFog?: boolean;
  hasReveal?: boolean;
  /** Foam line and underwater tint at the waterline (default true). */
  hasWater?: boolean;
  /** Apply the day-cycle light colour (default true). The sea turns it off and lights itself. */
  hasLight?: boolean;
}

/**
 * Stylised lit material: day-cycle tinted light, coloured core and drop shadows (the shadow colour
 * is the base colour times the shadow tint), distance fog and an optional radial reveal.
 */
export class DefaultMaterial extends THREE.MeshLambertNodeMaterial {
  hasCoreShadows: boolean;
  hasDropShadows: boolean;
  hasFog: boolean;
  hasReveal: boolean;

  /** Discards everything beyond `reveal.distance` from the reveal centre and paints a glowing ring at the edge. */
  static revealNode(ctx: Ctx, outputColor: any) {
    return Fn(([col]: any[]) => {
      const distanceToCenter = positionWorld.xz.sub(ctx.reveal.position2Uniform).length();
      distanceToCenter.greaterThan(ctx.reveal.distance).discard();

      const revealMix = distanceToCenter.step(ctx.reveal.distance.sub(ctx.reveal.thickness));
      const revealColor = ctx.reveal.color.mul(ctx.reveal.intensity);
      return mix(col.rgb, revealColor, revealMix);
    })(outputColor);
  }

  constructor(ctx: Ctx, options: DefaultMaterialOptions = {}) {
    super();

    this.depthWrite = options.depthWrite ?? true;
    this.depthTest = options.depthTest ?? true;
    this.side = options.side ?? THREE.FrontSide;
    this.wireframe = options.wireframe ?? false;
    this.transparent = options.transparent ?? false;
    this.shadowSide = options.shadowSide ?? THREE.FrontSide;

    this.hasCoreShadows = options.hasCoreShadows ?? true;
    this.hasDropShadows = options.hasDropShadows ?? true;
    this.hasFog = options.hasFog ?? true;
    this.hasReveal = options.hasReveal ?? true;

    let baseNode = options.colorNode ?? color(0xffffff);
    if (options.vertexColors) baseNode = baseNode.mul(vertexColor().rgb);
    if (options.instanceColors) {
      baseNode = options.instanceColorsTopOnly
        ? baseNode.mul(mix(vec3(1, 1, 1), instanceColor, float(1).sub(attribute("kind", "float"))))
        : baseNode.mul(instanceColor);
    }

    const normalNode = options.normalNode ?? normalWorld;
    const alphaNode = options.alphaNode ?? float(1);
    const shadowNode = options.shadowNode ?? float(0);
    this.alphaTest = options.alphaTest ?? 0.1;

    this.normalNode = normalNode; // avoids a warning on the base material

    // Shadow catcher: take the drop shadow out of the lighting pipeline and keep it as a float
    const caughtShadow = float(1).toVar();
    if (this.hasDropShadows) {
      this.receivedShadowNode = Fn(([shadow]: any[]) => {
        caughtShadow.mulAssign(shadow.r);
        return float(1);
      }) as any;
    }

    const { lighting, fog } = ctx;

    this.outputNode = Fn(() => {
      const baseColor = baseNode.toVar();
      const outputColor = baseNode.toVar();

      // Waterline: blue tint below the surface, white foam line just above it
      if (options.hasWater ?? true) {
        const depth = positionWorld.y.sub(WATER_Y).negate();
        const tint = float(1).sub(depth.mul(waterline.tintDensity).negate().exp()).mul(step(0, depth)).mul(0.92);
        baseColor.assign(mix(baseColor, waterline.deepColor, tint));
        outputColor.assign(mix(outputColor, waterline.deepColor, tint));
        const foam = step(WATER_Y - 0.03, positionWorld.y).mul(step(positionWorld.y, waterline.foamHeight.add(WATER_Y)));
        baseColor.assign(mix(baseColor, waterline.foamColor, foam));
        outputColor.assign(mix(outputColor, waterline.foamColor, foam));
      }

      // Normal orientation for double-sided surfaces
      const normal = normalNode.toVar();
      if (this.side === THREE.DoubleSide || this.side === THREE.BackSide) {
        If(frontFacing.not(), () => { normal.mulAssign(-1); });
      }

      // Light
      if (options.hasLight ?? true) outputColor.mulAssign(lighting.colorUniform.mul(lighting.intensityUniform));

      // Core shadow (faces turned away from the sun)
      let coreShadowMix: any = float(0);
      if (this.hasCoreShadows)
        coreShadowMix = normal.dot(lighting.directionUniform).smoothstep(lighting.coreShadowEdgeHigh, lighting.coreShadowEdgeLow);

      // Drop shadow (cast by other meshes)
      let dropShadowMix: any = float(0);
      if (this.hasDropShadows) dropShadowMix = caughtShadow.oneMinus();

      if (this.hasCoreShadows || this.hasDropShadows) {
        const combined = max(coreShadowMix, dropShadowMix, shadowNode).clamp(0, 1);
        const shadowColor = baseColor.rgb.mul(lighting.shadowColor).rgb;
        outputColor.assign(mix(outputColor, shadowColor, combined));
      }

      if (options.emissiveNode) outputColor.addAssign(options.emissiveNode);

      // Fog
      if (this.hasFog) {
        outputColor.assign(fog.strength.mix(outputColor, fog.color));
        outputColor.assign(ctx.mist.apply(outputColor));
      }

      // Alpha test
      alphaNode.lessThan(this.alphaTest).discard();

      // Reveal
      if (this.hasReveal) outputColor.assign(DefaultMaterial.revealNode(ctx, outputColor));

      return vec4(outputColor, alphaNode);
    })();
  }
}
