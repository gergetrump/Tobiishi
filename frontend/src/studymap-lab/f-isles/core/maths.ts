export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));
export const lerp = (a: number, b: number, t: number) => (1 - t) * a + t * b;
export const smoothstep = (v: number, min: number, max: number) => {
  const x = clamp((v - min) / (max - min), 0, 1);
  return x * x * (3 - 2 * x);
};
