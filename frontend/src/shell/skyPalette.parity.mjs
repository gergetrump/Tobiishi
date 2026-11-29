// Fails (exit 1) when skyPalette.ts drifts from the map's DayCycles.ts, and prints the contrast of body ink on the
// glow. Run from the frontend folder: node src/shell/skyPalette.parity.mjs
import { readFileSync } from "node:fs";
import { SKY_PRESETS, SKY_KEYFRAMES, skyPalette, contrast } from "./skyPalette.ts";

const src = readFileSync(new URL("../studymap-lab/f-isles/core/DayCycles.ts", import.meta.url), "utf8");
let bad = 0;
for (const [name, p] of Object.entries(SKY_PRESETS)) {
  const line = src.split("\n").find(l => new RegExp(`^\\s*${name}:\\s*\\{`).test(l)) ?? "";
  const a = line.match(/fogColorA:\s*c\("(#[0-9a-f]{6})"\)/i)?.[1], b = line.match(/fogColorB:\s*c\("(#[0-9a-f]{6})"\)/i)?.[1];
  if (a !== p.a || b !== p.b) { bad++; console.error(`preset ${name}: engine ${a}/${b}, copy ${p.a}/${p.b}`); }
}
const stops = [...src.matchAll(/properties:\s*p\.(\w+),\s*stop:\s*([\d.]+)/g)].map(m => `${m[1]}@${Number(m[2])}`).join();
const mine = SKY_KEYFRAMES.map(k => `${k.preset}@${k.stop}`).join();
if (stops !== mine) { bad++; console.error(`keyframes: engine ${stops}, copy ${mine}`); }
if (!/super\(ticker,\s*4 \* 60\)/.test(src)) { bad++; console.error("loop duration is no longer 4 * 60 s"); }

// Contrast of ink against the glow colours: named phases and the worst case over the whole loop.
let worst = { light: 99, dark: 99 };
for (const scheme of ["light", "dark"]) {
  const row = [];
  for (const ph of [0.05, 0.25, 0.45, 0.8]) {
    const s = skyPalette(ph, scheme);
    row.push(`${ph}: ${Math.min(contrast(s.ink, s.glowA), contrast(s.ink, s.glowB)).toFixed(2)}`);
  }
  for (let i = 0; i < 2400; i++) {
    const s = skyPalette(i / 2400, scheme);
    worst[scheme] = Math.min(worst[scheme], contrast(s.ink, s.glowA), contrast(s.ink, s.glowB), contrast(s.ink, s.base));
  }
  console.log(`${scheme}: ${row.join("  ")}  worst over loop ${worst[scheme].toFixed(2)}`);
  if (worst[scheme] < 4.5) { bad++; console.error(`${scheme}: contrast below AA 4.5:1`); }
}
console.log(bad ? "FAIL" : "ok: skyPalette matches DayCycles.ts");
process.exit(bad ? 1 : 0);
