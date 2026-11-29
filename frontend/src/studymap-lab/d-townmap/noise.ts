// Tiny seeded 2D simplex noise (public-domain algorithm by Stefan Gustavson), returns -1..1.
// Vendored because the shared Vite server's dependency optimizer was stuck on the simplex-noise import.
const G = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
export function createNoise2D(rand: () => number) {
  const p = new Uint8Array(256); for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  const perm = new Uint8Array(512); for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const F2 = 0.5 * (Math.sqrt(3) - 1), G2 = (3 - Math.sqrt(3)) / 6;
  return (x: number, y: number) => {
    const s = (x + y) * F2, i = Math.floor(x + s), j = Math.floor(y + s), t = (i + j) * G2;
    const x0 = x - (i - t), y0 = y - (j - t), i1 = x0 > y0 ? 1 : 0, j1 = x0 > y0 ? 0 : 1;
    const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2, x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
    const ii = i & 255, jj = j & 255; let n = 0;
    const c = (xx: number, yy: number, gi: number) => { const t0 = 0.5 - xx * xx - yy * yy; if (t0 < 0) return 0; const g = G[gi & 7]; return t0 * t0 * t0 * t0 * (g[0] * xx + g[1] * yy); };
    n += c(x0, y0, perm[ii + perm[jj]]); n += c(x1, y1, perm[ii + i1 + perm[jj + j1]]); n += c(x2, y2, perm[ii + 1 + perm[jj + 1]]);
    return 70 * n;
  };
}
