// Procedural comic-ink drawing primitives (top-down). All coordinates are world units.
export type Ctx = CanvasRenderingContext2D;
export type R = () => number;
export const INK = "#1b1612";

const circ = (c: Ctx, x: number, y: number, r: number) => { c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); };

export type TreePal = { dark: string; mid: string; light: string; hi: string; outline: string };
export const GREEN: TreePal = { dark: "#2d5520", mid: "#4a7a2b", light: "#7fa63f", hi: "#b4d062", outline: "#17210f" };
export const GREEN2: TreePal = { dark: "#2a5222", mid: "#46802f", light: "#86ad45", hi: "#c0d86a", outline: "#17210f" };
export const DARKF: TreePal = { dark: "#16301f", mid: "#26492e", light: "#3b6a3f", hi: "#5d8a55", outline: "#0b140c" };

export function tree(c: Ctx, x: number, y: number, r: number, rand: R, pal: TreePal) {
  const n = 6 + Math.floor(rand() * 3);
  const parts: [number, number, number][] = [[x, y, r * 0.62]];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283 + rand() * 0.6, d = r * (0.38 + rand() * 0.2);
    parts.push([x + Math.cos(a) * d, y + Math.sin(a) * d * 0.92, r * (0.42 + rand() * 0.14)]);
  }
  // shadow
  c.fillStyle = "rgba(15,25,8,.32)";
  for (const [px, py, pr] of parts) circ(c, px + r * 0.22, py + r * 0.3, pr);
  c.fillStyle = pal.outline;
  for (const [px, py, pr] of parts) circ(c, px, py, pr + 1.7);
  c.fillStyle = pal.dark;
  for (const [px, py, pr] of parts) circ(c, px, py, pr);
  c.fillStyle = pal.mid;
  for (const [px, py, pr] of parts) circ(c, px - pr * 0.16, py - pr * 0.2, pr * 0.78);
  c.fillStyle = pal.light;
  for (const [px, py, pr] of parts) circ(c, px - pr * 0.3, py - pr * 0.38, pr * 0.46);
  c.fillStyle = pal.hi;
  for (const [px, py, pr] of parts) if (rand() < 0.7) circ(c, px - pr * 0.4, py - pr * 0.5, pr * 0.2);
  // leaf dabs and ink crinkles
  c.strokeStyle = pal.outline; c.lineWidth = 0.9; c.globalAlpha = 0.55;
  for (let i = 0; i < 9; i++) {
    const a = rand() * 6.283, d = rand() * r * 0.8, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
    c.beginPath(); c.arc(px, py, 1.6 + rand() * 1.8, 0.3, 2.7); c.stroke();
  }
  c.globalAlpha = 1;
  c.fillStyle = pal.hi;
  for (let i = 0; i < 6; i++) circ(c, x - r * 0.5 + rand() * r * 0.7, y - r * 0.55 + rand() * r * 0.6, 0.9 + rand() * 0.9);
}

export function bush(c: Ctx, x: number, y: number, r: number, rand: R) {
  c.fillStyle = "rgba(15,25,8,.3)"; circ(c, x + 2, y + 3, r);
  c.fillStyle = "#17210f"; circ(c, x, y, r + 1.3);
  c.fillStyle = "#4a7a2b"; circ(c, x, y, r);
  c.fillStyle = "#86ad45"; circ(c, x - r * 0.3, y - r * 0.3, r * 0.55);
  c.fillStyle = "#c0d86a"; circ(c, x - r * 0.45, y - r * 0.45, r * 0.2 + rand() * 0.3);
}

export const ROOF = {
  dark: ["#a64524", "#9c3f22", "#b34b27"],
  light: ["#d2663a", "#cf5f32", "#d9703f"],
};

export function roof(c: Ctx, x: number, y: number, w: number, h: number, ang: number, rand: R, opts: { chimney?: boolean; dormer?: boolean } = {}) {
  const wallH = h * 0.2;
  const v = Math.floor(rand() * 3);
  c.save(); c.translate(x, y); c.rotate(ang);
  // cast shadow
  c.fillStyle = "rgba(20,15,5,.3)"; c.fillRect(-w / 2 + 3, -h / 2 + 5, w + 2, h + wallH);
  // wall strip (south)
  c.fillStyle = INK; c.fillRect(-w / 2 - 1.5, h / 2 - 3, w + 3, wallH + 3.5);
  c.fillStyle = "#7a5a3a"; c.fillRect(-w / 2, h / 2 - 1.5, w, wallH + 1);
  c.strokeStyle = "#4a3320"; c.lineWidth = 1;
  for (let px = -w / 2 + 3; px < w / 2; px += 5) { c.beginPath(); c.moveTo(px, h / 2); c.lineTo(px, h / 2 + wallH); c.stroke(); }
  c.fillStyle = "#e0d6bd"; if (rand() < 0.6) c.fillRect(-w * 0.18, h / 2, w * 0.14, wallH - 1); // window/door
  // roof outline
  c.fillStyle = "#3a1a10"; c.fillRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4);
  // slopes
  c.fillStyle = ROOF.dark[v]; c.fillRect(-w / 2, -h / 2, w, h / 2);
  c.fillStyle = ROOF.light[v]; c.fillRect(-w / 2, 0, w, h / 2);
  // highlight sheen on lower slope
  const g = c.createLinearGradient(-w / 2, 0, w / 2, 0); g.addColorStop(0, "rgba(255,200,140,.28)"); g.addColorStop(1, "rgba(0,0,0,.12)");
  c.fillStyle = g; c.fillRect(-w / 2, 0, w, h / 2);
  // tile rows + staggered ticks
  c.strokeStyle = "rgba(58,26,16,.5)"; c.lineWidth = 0.8;
  const step = 3.6; let row = 0;
  for (let py = -h / 2 + step; py < h / 2 - 0.5; py += step, row++) {
    if (Math.abs(py) < 1.5) continue;
    c.beginPath(); c.moveTo(-w / 2, py); c.lineTo(w / 2, py); c.stroke();
    for (let px = -w / 2 + (row % 2) * 3; px < w / 2; px += 6) { c.beginPath(); c.moveTo(px, py); c.lineTo(px, py - step); c.stroke(); }
  }
  // ridge
  c.strokeStyle = "#3a1a10"; c.lineWidth = 3.6; c.beginPath(); c.moveTo(-w / 2, 0); c.lineTo(w / 2, 0); c.stroke();
  c.strokeStyle = "#ec9a62"; c.lineWidth = 1.8; c.beginPath(); c.moveTo(-w / 2 + 1, 0); c.lineTo(w / 2 - 1, 0); c.stroke();
  // end gable darkening
  c.fillStyle = "rgba(40,15,8,.28)"; c.fillRect(w / 2 - 3, -h / 2, 3, h);
  if (opts.dormer) {
    const dx = (rand() - 0.5) * w * 0.4, dw = Math.min(11, w * 0.28);
    c.fillStyle = "#3a1a10"; c.fillRect(dx - dw / 2 - 1.5, h * 0.08 - 1.5, dw + 3, h * 0.34 + 3);
    c.fillStyle = "#c9582f"; c.fillRect(dx - dw / 2, h * 0.08, dw, h * 0.34);
    c.fillStyle = "#e0d6bd"; c.fillRect(dx - 2, h * 0.2, 4, h * 0.14); c.strokeStyle = "#6a2c16"; c.lineWidth = 1; c.beginPath(); c.moveTo(dx - dw / 2, h * 0.08); c.lineTo(dx + dw / 2, h * 0.08); c.stroke();
  }
  if (opts.chimney) {
    const cx = w * (0.15 + rand() * 0.2), cy = -h * 0.2;
    c.fillStyle = INK; c.fillRect(cx - 4.2, cy - 4.2, 8.4, 8.4);
    c.fillStyle = "#8a847a"; c.fillRect(cx - 3, cy - 3, 6, 6);
    c.fillStyle = "#2a2622"; c.fillRect(cx - 1.6, cy - 1.6, 3.2, 3.2);
  }
  c.restore();
}

export function tower(c: Ctx, x: number, y: number, r: number, rand: R) {
  c.fillStyle = "rgba(20,15,5,.32)"; circ(c, x + 5, y + 7, r + 2);
  c.fillStyle = INK; circ(c, x, y, r + 2);
  c.fillStyle = "#7d8279"; circ(c, x, y, r);
  c.fillStyle = "#9da198"; circ(c, x - r * 0.22, y - r * 0.22, r * 0.78);
  c.strokeStyle = "rgba(40,40,35,.5)"; c.lineWidth = 0.8;
  for (let a = 0; a < 6.283; a += 0.5) for (const rr of [0.82, 0.95]) {
    c.beginPath(); c.arc(x, y, r * rr, a, a + 0.28); c.stroke();
  }
  c.fillStyle = "#2a2622"; for (const a of [0.9, 2.6, 4.4]) { c.save(); c.translate(x + Math.cos(a) * r * 0.85, y + Math.sin(a) * r * 0.85); c.rotate(a); c.fillRect(-1.5, -2.2, 3, 4.4); c.restore(); }
  // conical roof (wedges)
  const rr = r * 0.56, n = 10;
  c.fillStyle = "#3a1a10"; circ(c, x, y, rr + 1.8);
  for (let i = 0; i < n; i++) {
    c.fillStyle = i % 2 ? "#b24a28" : "#d2663a"; c.beginPath(); c.moveTo(x, y);
    c.arc(x, y, rr, (i / n) * 6.283, ((i + 1) / n) * 6.283); c.closePath(); c.fill();
  }
  c.fillStyle = "rgba(255,210,160,.25)"; c.beginPath(); c.moveTo(x, y); c.arc(x, y, rr, 3.6, 4.6); c.fill();
  c.strokeStyle = "#3a1a10"; c.lineWidth = 0.9;
  for (let i = 0; i < n; i++) { c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos((i / n) * 6.283) * rr, y + Math.sin((i / n) * 6.283) * rr); c.stroke(); }
  c.fillStyle = INK; circ(c, x, y, 3); c.fillStyle = "#e8b25c"; circ(c, x - 0.5, y - 0.5, 1.9);
  void rand;
}

export function crate(c: Ctx, x: number, y: number, s: number, rand: R) {
  c.save(); c.translate(x, y); c.rotate((rand() - 0.5) * 0.8);
  c.fillStyle = "rgba(20,15,5,.3)"; c.fillRect(-s / 2 + 1.5, -s / 2 + 2, s, s);
  c.fillStyle = INK; c.fillRect(-s / 2 - 1, -s / 2 - 1, s + 2, s + 2);
  c.fillStyle = "#a07a48"; c.fillRect(-s / 2, -s / 2, s, s);
  c.strokeStyle = "#5a4025"; c.lineWidth = 0.8; c.beginPath(); c.moveTo(-s / 2, 0); c.lineTo(s / 2, 0); c.moveTo(0, -s / 2); c.lineTo(0, s / 2); c.stroke();
  c.restore();
}
export function barrel(c: Ctx, x: number, y: number, r: number) {
  c.fillStyle = "rgba(20,15,5,.3)"; circ(c, x + 1.5, y + 2, r);
  c.fillStyle = INK; circ(c, x, y, r + 1.2); c.fillStyle = "#8a5a30"; circ(c, x, y, r);
  c.fillStyle = "#b07a44"; circ(c, x - 0.6, y - 0.6, r * 0.6); c.strokeStyle = "#4a2d15"; c.lineWidth = 0.7;
  c.beginPath(); c.arc(x, y, r * 0.55, 0, 7); c.stroke();
}

export function field(c: Ctx, x: number, y: number, w: number, h: number, ang: number, crop: number, rand: R) {
  c.save(); c.translate(x, y); c.rotate(ang);
  c.fillStyle = INK; c.fillRect(-w / 2 - 1.6, -h / 2 - 1.6, w + 3.2, h + 3.2);
  c.fillStyle = "#8a6a3a"; c.fillRect(-w / 2, -h / 2, w, h);
  for (let py = -h / 2 + 2; py < h / 2; py += 4.5) {
    c.fillStyle = crop > 0 ? (rand() < 0.5 ? "#7aa03a" : "#8fb046") : "#6e5128"; c.fillRect(-w / 2 + 0.5, py, w - 1, 2.4);
    c.fillStyle = "#a88552"; c.fillRect(-w / 2 + 0.5, py + 2.4, w - 1, 1);
  }
  c.strokeStyle = "#5a4020"; c.lineWidth = 1; // fence posts
  for (let px = -w / 2; px <= w / 2; px += 7) { c.beginPath(); c.moveTo(px, -h / 2 - 1); c.lineTo(px, -h / 2 + 1); c.stroke(); }
  c.restore();
}

export function rock(c: Ctx, x: number, y: number, r: number, rand: R) {
  const n = 7, pts: [number, number][] = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * 6.283, rr = r * (0.75 + rand() * 0.35); pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.85]); }
  const path = () => { c.beginPath(); pts.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py))); c.closePath(); };
  c.fillStyle = "rgba(10,20,30,.28)"; c.save(); c.translate(1.5, 2.5); path(); c.fill(); c.restore();
  path(); c.fillStyle = "#8b8a82"; c.fill(); c.strokeStyle = "#23201c"; c.lineWidth = 1.5; c.lineJoin = "round"; c.stroke();
  c.fillStyle = "#b9b8ae"; c.beginPath(); c.arc(x - r * 0.25, y - r * 0.25, r * 0.55, 0, 7); c.fill();
  c.fillStyle = "#dcdbd0"; c.beginPath(); c.arc(x - r * 0.35, y - r * 0.38, r * 0.2, 0, 7); c.fill();
}

export function cobble(c: Ctx, x: number, y: number, rand: R, s = 1) {
  const rx = (2.1 + rand() * 1.5) * s, ry = (1.7 + rand() * 1.1) * s;
  c.fillStyle = rand() < 0.5 ? "#d6ccae" : "#c4b890";
  c.strokeStyle = "rgba(75,60,38,.62)"; c.lineWidth = 0.65;
  c.beginPath(); c.ellipse(x, y, rx, ry, rand() * 3, 0, 7); c.fill(); c.stroke();
}

export function lantern(c: Ctx, x: number, y: number) {
  c.fillStyle = "rgba(20,15,5,.3)"; c.beginPath(); c.ellipse(x + 3, y + 3, 4, 2, 0, 0, 7); c.fill();
  c.strokeStyle = INK; c.lineWidth = 3.4; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - 14); c.stroke();
  c.strokeStyle = "#6a4a2a"; c.lineWidth = 1.6; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - 14); c.stroke();
  c.fillStyle = INK; c.fillRect(x - 4.2, y - 21, 8.4, 9.4);
  c.fillStyle = "#ffd36a"; c.fillRect(x - 3, y - 19.8, 6, 7); c.fillStyle = "#fff3b8"; c.fillRect(x - 1.4, y - 18.4, 2.8, 4);
}
