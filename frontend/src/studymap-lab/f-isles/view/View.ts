import * as THREE from "three/webgpu";
import type { Ctx } from "../context";
import type { MapData } from "../data/types";
import { Events } from "../core/Events";

/**
 * Fixed-angle map camera. A focus point on the ground is the only thing that moves: dragging grabs the ground
 * under the pointer (so it follows the cursor exactly), release keeps a little inertia, the wheel / pinch / buttons
 * change a zoom ratio (0 = close, 1 = whole map).
 */
export class View {
  readonly events = new Events();

  /** Spherical camera angles: polar (from straight down) and azimuth. */
  phi = 0.3 * Math.PI;
  theta = 0.25 * Math.PI;
  minRadius = 16;
  maxRadius = 190;

  /** Zoom ratio, eased towards `zoomTarget`. */
  zoom = 0.7;
  zoomTarget = 0.7;
  private focusTarget = new THREE.Vector3();
  private velocity = new THREE.Vector3();
  private bounds: MapData["bounds"];
  /** Pointer and wheel input moves the camera (off for a non-interactive map). */
  enabled = true;
  /** Camera moves jump instead of easing (reduced motion). */
  instant = false;

  dragging = false;
  /** Pointer travelled further than a tap while down. */
  moved = false;
  private pointers = new Map<number, { x: number; y: number }>();
  private grab = new THREE.Vector3();
  private pinchStart = 0;
  private pinchZoom = 0;
  private downAt = { x: 0, y: 0 };
  private lastRefreshRadius = 0;

  private ray = new THREE.Raycaster();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private tmp = new THREE.Vector3();
  private ndc = new THREE.Vector2();

  constructor(private ctx: Ctx, map: MapData) {
    this.bounds = map.bounds;
    const b = map.bounds;
    ctx.focus.set((b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2);
    this.focusTarget.copy(ctx.focus);

    const el = ctx.canvas;
    el.style.touchAction = "none";
    el.addEventListener("pointerdown", this.onDown);
    el.addEventListener("pointermove", this.onMove);
    el.addEventListener("pointerup", this.onUp);
    el.addEventListener("pointercancel", this.onUp);
    el.addEventListener("wheel", this.onWheel, { passive: false });

    ctx.ticker.events.on("tick", () => this.update(), 7);
    ctx.viewport.events.on("change", () => this.place(), 2);
    this.place();
  }

  /** The map changed size: new limits for the focus point. The camera stays where it is. */
  setBounds(bounds: MapData["bounds"]) {
    this.bounds = bounds;
  }

  /** Zoom ratio at which a ground circle of `radius` world units fills most of the view. */
  zoomForRadius(radius: number) {
    const aspect = this.ctx.camera.aspect;
    const portrait = aspect < 1 ? Math.pow(aspect, -0.5) : 1;
    const fit = Math.min(1, aspect) * Math.tan(THREE.MathUtils.degToRad(this.ctx.camera.fov / 2));
    const distance = (radius / Math.max(fit, 0.05)) * 1.15;
    return THREE.MathUtils.clamp(Math.log(distance / (this.minRadius * portrait)) / Math.log(this.maxRadius / this.minRadius), 0, 1);
  }

  dispose() {
    const el = this.ctx.canvas;
    el.removeEventListener("pointerdown", this.onDown);
    el.removeEventListener("pointermove", this.onMove);
    el.removeEventListener("pointerup", this.onUp);
    el.removeEventListener("pointercancel", this.onUp);
    el.removeEventListener("wheel", this.onWheel);
  }

  /** Camera distance for the current zoom: exponential, so each wheel step feels the same everywhere. */
  get radius() {
    const aspect = this.ctx.camera.aspect;
    const portrait = aspect < 1 ? Math.pow(aspect, -0.5) : 1;
    return this.minRadius * Math.pow(this.maxRadius / this.minRadius, this.zoom) * portrait;
  }

  zoomBy(delta: number) {
    this.zoomTarget = THREE.MathUtils.clamp(this.zoomTarget + delta, 0, 1);
  }

  /** Ease the focus to a world position (and optionally a zoom). */
  flyTo(x: number, z: number, zoom?: number) {
    this.focusTarget.set(x, 0, z);
    this.velocity.set(0, 0, 0);
    if (zoom !== undefined) this.zoomTarget = THREE.MathUtils.clamp(zoom, 0, 1);
    if (this.instant) {
      this.ctx.focus.copy(this.focusTarget);
      this.zoom = this.zoomTarget;
      this.place();
    }
  }

  /** Point on the plane y = `y` under a pointer position, or null. */
  worldAt(clientX: number, clientY: number, y = 0, out = new THREE.Vector3()): THREE.Vector3 | null {
    const r = this.ctx.canvas.getBoundingClientRect();
    this.ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.ctx.camera);
    this.plane.constant = -y;
    return this.ray.ray.intersectPlane(this.plane, out);
  }


  private onDown = (e: PointerEvent) => {
    if (!this.enabled) return;
    this.ctx.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.velocity.set(0, 0, 0);
    if (this.pointers.size === 1) {
      this.downAt = { x: e.clientX, y: e.clientY };
      this.moved = false;
      this.dragging = true;
      this.worldAt(e.clientX, e.clientY, 0, this.grab);
    } else if (this.pointers.size === 2) {
      this.pinchStart = this.pinchDistance();
      this.pinchZoom = this.zoomTarget;
      this.moved = true;
    }
  };

  private onMove = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX;
    p.y = e.clientY;

    if (this.pointers.size >= 2) {
      const d = this.pinchDistance();
      if (this.pinchStart > 0 && d > 0) this.zoomTarget = THREE.MathUtils.clamp(this.pinchZoom - Math.log2(d / this.pinchStart) * 0.25, 0, 1);
      return;
    }
    if (!this.dragging) return;
    if (!this.moved && Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > 5) this.moved = true;
    if (!this.moved) return;

    const now = this.worldAt(e.clientX, e.clientY, 0, this.tmp);
    if (!now) return;
    const dx = this.grab.x - now.x;
    const dz = this.grab.z - now.z;
    this.ctx.focus.x += dx;
    this.ctx.focus.z += dz;
    this.focusTarget.copy(this.ctx.focus);
    this.clamp(this.ctx.focus);
    this.clamp(this.focusTarget);
    this.velocity.set(dx, 0, dz).divideScalar(Math.max(this.ctx.ticker.delta, 1 / 120)).multiplyScalar(0.6).add(this.velocity.multiplyScalar(0.4));
    this.place();
    this.worldAt(e.clientX, e.clientY, 0, this.grab);
  };

  private onUp = (e: PointerEvent) => {
    if (!this.pointers.delete(e.pointerId)) return;
    if (this.pointers.size === 0) {
      this.dragging = false;
      if (!this.moved) this.velocity.set(0, 0, 0);
    } else {
      // continue as a one-finger drag from the remaining pointer
      const [rest] = this.pointers.values();
      this.pinchStart = 0;
      this.worldAt(rest.x, rest.y, 0, this.grab);
      this.moved = true;
      this.dragging = true;
    }
    this.events.trigger("pointerup", [e]);
  };

  private onWheel = (e: WheelEvent) => {
    if (!this.enabled) return;
    e.preventDefault();
    // pinch gestures on a trackpad arrive as ctrl+wheel with small deltas
    const k = e.ctrlKey ? 0.01 : 0.0012;
    const unit = e.deltaMode === 1 ? 16 : 1;
    this.zoomBy(e.deltaY * unit * k);
  };

  private pinchDistance() {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private clamp(v: THREE.Vector3) {
    const b = this.bounds;
    v.x = THREE.MathUtils.clamp(v.x, b.minX, b.maxX);
    v.z = THREE.MathUtils.clamp(v.z, b.minZ, b.maxZ);
  }

  private update() {
    const dt = this.ctx.ticker.delta;
    const { focus } = this.ctx;

    this.zoom += (this.zoomTarget - this.zoom) * Math.min(1, dt * 8);

    if (!this.dragging) {
      // inertia
      this.focusTarget.addScaledVector(this.velocity, dt);
      this.velocity.multiplyScalar(Math.exp(-dt * 4));
      if (this.velocity.lengthSq() < 0.01) this.velocity.set(0, 0, 0);
      this.clamp(this.focusTarget);
      focus.lerp(this.focusTarget, Math.min(1, dt * 10));
    }
    this.place();
  }

  /** Position the camera and refresh the visible-area numbers used by shadows, fog and water. */
  place() {
    const { camera, focus, optimalArea } = this.ctx;
    camera.position.setFromSphericalCoords(this.radius, this.phi, this.theta).add(focus);
    camera.lookAt(focus);
    camera.updateMatrixWorld();

    const at = (x: number, y: number) => {
      this.ndc.set(x, y);
      this.ray.setFromCamera(this.ndc, camera);
      return this.ray.ray.intersectPlane(this.plane.set(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()) ?? focus.clone();
    };
    const tl = at(-1, 1), tr = at(1, 1), bl = at(-1, -1), br = at(1, -1);
    optimalArea.center.copy(tl).add(tr).add(bl).add(br).multiplyScalar(0.25);
    optimalArea.radius = Math.max(optimalArea.center.distanceTo(tl), optimalArea.center.distanceTo(tr), optimalArea.center.distanceTo(bl), optimalArea.center.distanceTo(br));
    optimalArea.near = camera.position.distanceTo(at(0, -1));
    optimalArea.far = camera.position.distanceTo(at(0, 1));

    if (Math.abs(optimalArea.radius - this.lastRefreshRadius) > this.lastRefreshRadius * 0.03) {
      this.lastRefreshRadius = optimalArea.radius;
      this.ctx.lighting.refreshArea();
      this.events.trigger("areaChange");
    }
  }
}
