import { mountHero, type HeroHandle, type HeroTarget } from "./mountHero";

/*
 * Demo page (hero.html): the hero scene with a placeholder card where the real forms will go.
 * Query: ?reduced=1 forces reduced motion, ?t=0.45 pins the time of day, ?long=1 uses long labels,
 * ?remount=1 mounts, destroys and mounts again (stress test for cleanup).
 */

const q = new URLSearchParams(location.search);
const host = document.getElementById("hero")!;

const log = document.createElement("pre");
log.setAttribute("aria-live", "polite");
log.style.cssText =
  "position:fixed;left:8px;bottom:8px;margin:0;max-width:min(320px,calc(100vw - 16px));max-height:30vh;overflow:auto;padding:6px 10px;" +
  "font:11px/1.4 ui-monospace,monospace;color:#f4f6f8;background:rgba(10,30,50,.55);border-radius:8px;z-index:3;pointer-events:none";
document.body.append(log);
const note = (s: string) => {
  log.textContent = `${(log.textContent ?? "").split("\n").slice(-7).join("\n")}\n${s}`.trim();
  console.info("[hero]", s);
};

const card = document.createElement("section");
card.setAttribute("aria-labelledby", "hero-card-title");
card.hidden = true;
card.style.cssText =
  "position:fixed;z-index:2;box-sizing:border-box;padding:24px;overflow:auto;background:#fbf4e6;color:#5a3d22;border-radius:18px;" +
  "box-shadow:0 18px 50px rgba(10,30,60,.35);font:16px/1.5 Georgia,serif;opacity:0;transform:translateY(12px);transition:opacity .35s,transform .35s";
card.innerHTML =
  '<h2 id="hero-card-title" tabindex="-1" style="margin:0 0 8px;font-size:28px;outline:none"></h2>' +
  '<p style="margin:0 0 16px">The form goes here. This card sits in <code>formArea()</code> and follows resizes.</p>' +
  '<p data-long style="margin:0 0 16px"></p>' +
  '<button type="button" data-back style="font:inherit;padding:10px 18px;border-radius:12px;border:2px solid #5a3d22;background:#fff;color:#5a3d22;cursor:pointer">Back</button>';
document.body.append(card);
const cardTitle = card.querySelector<HTMLHeadingElement>("h2")!;
const back = card.querySelector<HTMLButtonElement>("[data-back]")!;
if (q.get("long")) card.querySelector<HTMLElement>("[data-long]")!.textContent = "A long paragraph to stress the card. ".repeat(30);

let hero: HeroHandle | null = null;
let chosen: HeroTarget | null = null;

const placeCard = () => {
  if (!hero || card.hidden) return;
  const r = hero.formArea();
  const box = host.getBoundingClientRect();
  Object.assign(card.style, { left: `${box.left + r.x}px`, top: `${box.top + r.y}px`, width: `${r.width}px`, maxHeight: `${r.height}px` });
};
addEventListener("resize", placeCard);
new ResizeObserver(placeCard).observe(host);

async function mount() {
  const labels = q.get("long") ? { login: "Log in with your university account", signup: "Sign up for a brand new study group" } : undefined;
  const t0 = performance.now();
  const h = await mountHero(host, {
    reducedMotion: q.get("reduced") ? true : undefined,
    timeOfDay: q.get("t") !== null ? Number(q.get("t")) : undefined,
    labels,
  });
  note(`mounted in ${Math.round(performance.now() - t0)} ms`);
  h.on(async (e) => {
    note(JSON.stringify(e));
    if (e.type !== "choose" || chosen) return;
    chosen = e.target;
    await h.growInto(e.target);
    if (hero !== h || chosen !== e.target) return;
    cardTitle.textContent = e.target === "login" ? "Log in" : "Sign up";
    card.hidden = false;
    placeCard();
    requestAnimationFrame(() => { card.style.opacity = "1"; card.style.transform = "none"; });
    cardTitle.focus();
  });
  return h;
}

back.addEventListener("click", async () => {
  if (!hero || !chosen) return;
  const was = chosen;
  card.style.opacity = "0";
  card.style.transform = "translateY(12px)";
  await new Promise((r) => setTimeout(r, 200));
  card.hidden = true;
  await hero.shrinkBack();
  chosen = null;
  note("shrunk back");
  // keyboard users land on the hex they came from
  host.querySelectorAll<HTMLButtonElement>("button.tbh-hex")[was === "login" ? 0 : 1]?.focus();
});

async function main() {
  if (q.get("remount")) {
    const first = await mount();
    first.destroy();
    note("first mount destroyed");
  }
  hero = await mount();
  (window as any).__hero = hero;
}

main().catch((e) => {
  note(`mount failed: ${e?.message ?? e}`);
  console.error(e);
});
