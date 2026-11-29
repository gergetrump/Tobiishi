import * as THREE from "three/webgpu";

/**
 * A ribbon along `points`: two vertices per point (the vertex shader pushes them apart sideways), with the
 * direction to the next point and the 0..1 ratio along the line as attributes.
 */
export class LineGeometry extends THREE.BufferGeometry {
  constructor(points: THREE.Vector3[] = []) {
    super();
    const count = points.length;
    const positions = new Float32Array(count * 6);
    const directions = new Float32Array(count * 6);
    const ratios = new Float32Array(count * 2);
    const indices = new Uint16Array((count - 1) * 6);
    const direction = new THREE.Vector3();

    for (let i = 0; i < count; i++) {
      const i2 = i * 2;
      const i6 = i * 6;
      const point = points[i];
      direction.copy(points[Math.min(i + 1, count - 1)]).sub(point).normalize();
      for (let k = 0; k < 2; k++) {
        point.toArray(positions, i6 + k * 3);
        direction.toArray(directions, i6 + k * 3);
        ratios[i2 + k] = i / (count - 1);
      }
      if (i < count - 1) indices.set([i2 + 2, i2, i2 + 1, i2 + 1, i2 + 3, i2 + 2], i * 6);
    }

    this.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    this.setAttribute("direction", new THREE.Float32BufferAttribute(directions, 3));
    this.setAttribute("ratio", new THREE.Float32BufferAttribute(ratios, 1));
    this.setIndex(new THREE.Uint16BufferAttribute(indices, 1));
  }
}

/** The wavy ribbon of a wind streak: a Catmull-Rom curve through alternating handles, along +z. */
export function windLinePoints(length = 10, handlesCount = 4, amplitude = 1, divisions = 30) {
  const half = length / 2;
  const span = length / (handlesCount - 1);
  const handles: THREE.Vector3[] = [];
  for (let i = 0; i < handlesCount; i++) handles.push(new THREE.Vector3(0, (i % 2) - 0.5 * amplitude, -half + i * span));
  return new THREE.CatmullRomCurve3(handles).getPoints(divisions);
}
