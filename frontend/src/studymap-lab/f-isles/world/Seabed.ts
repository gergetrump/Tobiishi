import * as THREE from "three/webgpu";
import { color, float, mix, positionWorld, smoothstep } from "three/tsl";
import type { Ctx } from "../context";
import { DefaultMaterial } from "../material/DefaultMaterial";
import { SEABED_Y } from "../constants";
import type { LandField } from "./LandField";

/**
 * The ground under the sea: one plane following the camera, coloured by distance to the coast (sandy at the shore,
 * teal in the shallows, deep blue far out). It receives the tile and boat shadows, and the blurred water surface
 * shows it from above.
 */
export class Seabed {
  readonly mesh: THREE.Mesh;

  constructor(private ctx: Ctx, land: LandField) {
    // closeness to the coast: 1 on land, 0 far out
    const b = land.node(positionWorld.xz).b;
    const idx = float(1).sub(b);
    const sand = color("#e4b27a");
    const shallow = color("#4fc3c8");
    const mid = color("#2d86bf");
    const deep = color("#14477f");
    const gradient = mix(
      mix(mix(sand, shallow, smoothstep(0.05, 0.2, idx)), mid, smoothstep(0.2, 0.5, idx)),
      deep,
      smoothstep(0.5, 0.95, idx),
    );

    const material = new DefaultMaterial(ctx, {
      colorNode: gradient,
      hasCoreShadows: false,
      hasDropShadows: true,
      hasFog: true,
      mistAmount: 0.5,
      alphaTest: 0,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 1, 1).rotateX(-Math.PI / 2), material);
    this.mesh.position.y = SEABED_Y;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    ctx.scene.add(this.mesh);

    ctx.ticker.events.on("tick", () => this.update(), 11);
    this.update();
  }

  update() {
    const area = this.ctx.optimalArea;
    this.mesh.position.x = area.center.x;
    this.mesh.position.z = area.center.z;
    this.mesh.scale.setScalar(Math.max(120, area.radius * 2.5));
  }
}
