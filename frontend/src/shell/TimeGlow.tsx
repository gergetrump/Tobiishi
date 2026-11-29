import { useEffect, useRef, useState, type RefObject } from "react";
import "./timeGlow.css";
import { rgbCss, skyPalette, skyPhase, type Rgb, type Scheme } from "./skyPalette";

const FRAME_MS = 50; // ~20 fps
const RENDER_SCALE = 0.5; // canvas pixels per CSS pixel: the glow is soft, so half resolution is plenty

const VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

// Two radial washes (A top left, B bottom right) over a flat base; low-frequency value noise bends them slowly.
const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uA, uB, uBase;
out vec4 o;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float asp = uRes.x / uRes.y;
  vec2 q = vec2(uv.x * asp, uv.y);
  float n = vn(q * 1.4 + vec2(uTime * 0.03, -uTime * 0.02)) - 0.5;
  vec2 ca = vec2(0.25 * asp + 0.08 * sin(uTime * 0.07), 0.82);
  vec2 cb = vec2(0.8 * asp + 0.08 * cos(uTime * 0.06), 0.12);
  float wa = smoothstep(1.0, 0.0, distance(q, ca) + n * 0.55);
  float wb = smoothstep(1.0, 0.0, distance(q, cb) + n * 0.55);
  vec3 c = mix(uBase, uA, wa * 0.95);
  c = mix(c, uB, wb * 0.95);
  c += (h(gl_FragCoord.xy + uTime) - 0.5) / 255.0; // dither against banding
  o = vec4(c, 1.0);
}`;

/** The reader's colour scheme: `prefers-color-scheme`, overridden by a `data-theme="light|dark"` attribute on the
 * element passed as `anchor` (or an ancestor of it) or on <html>. */
export function useColorScheme(anchor?: RefObject<Element | null>): Scheme {
  const read = (): Scheme => {
    const el = anchor?.current?.closest("[data-theme]") ?? document.documentElement;
    const theme = el.getAttribute("data-theme");
    if (theme === "light" || theme === "dark") return theme;
    const root = document.documentElement.getAttribute("data-theme");
    if (root === "light" || root === "dark") return root;
    return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  };
  const [scheme, setScheme] = useState<Scheme>(read);
  useEffect(() => {
    const update = () => setScheme(read());
    const mq = matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", update);
    const observer = new MutationObserver(update);
    const opts = { attributes: true, attributeFilter: ["data-theme"] };
    observer.observe(document.documentElement, opts);
    const owner = anchor?.current?.closest("[data-theme]");
    if (owner) observer.observe(owner, opts);
    update();
    return () => { mq.removeEventListener("change", update); observer.disconnect(); };
  }, []);
  return scheme;
}

const triple = (c: Rgb): [number, number, number] => [c[0] / 255, c[1] / 255, c[2] / 255];

/**
 * Soft sky glow behind the reader, in step with the map's day loop (240 s). Layered CSS gradients are the base;
 * a tiny WebGL2 shader (one fullscreen triangle, ~20 fps, half resolution) adds gentle motion on top and is
 * skipped when WebGL2 is missing. Paused while the tab is hidden; one static frame under reduced motion.
 * Place it inside the `.studybook` root, before the content.
 */
export default function TimeGlow({ phase, onFrameMs }: {
  /** Pin the day phase 0..1 (tests); by default the map's live phase, or `?t=`. */
  phase?: number;
  /** Debug: report the duration of each shader frame (forces a GPU sync, so leave it out in production). */
  onFrameMs?: (ms: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const scheme = useColorScheme(host);
  const schemeRef = useRef(scheme);
  schemeRef.current = scheme;
  const refresh = useRef<() => void>(() => {});
  const probe = useRef(onFrameMs);
  probe.current = onFrameMs;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    const current = () => skyPalette(phase ?? skyPhase(), schemeRef.current);
    const applyVars = () => {
      const p = current();
      el.style.setProperty("--tg-a", rgbCss(p.glowA));
      el.style.setProperty("--tg-b", rgbCss(p.glowB));
      el.style.setProperty("--tg-base", rgbCss(p.base));
    };

    // Optional shader layer. The canvas is created here, not in JSX, so a remount gets a fresh context.
    let gl: WebGL2RenderingContext | null = null;
    let canvas: HTMLCanvasElement | null = null;
    let uni: Record<string, WebGLUniformLocation | null> = {};
    try {
      canvas = document.createElement("canvas");
      canvas.className = "tg-canvas";
      canvas.setAttribute("aria-hidden", "true");
      gl = canvas.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "low-power" });
      if (gl) {
        const compile = (type: number, src: string) => {
          const s = gl!.createShader(type)!;
          gl!.shaderSource(s, src);
          gl!.compileShader(s);
          if (!gl!.getShaderParameter(s, gl!.COMPILE_STATUS)) throw new Error(gl!.getShaderInfoLog(s) ?? "shader");
          return s;
        };
        const prog = gl.createProgram()!;
        gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
        gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
        gl.linkProgram(prog);
        if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("link");
        gl.useProgram(prog);
        uni = Object.fromEntries(["uRes", "uTime", "uA", "uB", "uBase"].map(n => [n, gl!.getUniformLocation(prog, n)]));
        el.appendChild(canvas);
      }
    } catch {
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
      gl = null;
      canvas = null;
    }
    el.classList.toggle("has-gl", Boolean(gl));

    const resize = () => {
      if (!gl || !canvas) return;
      const w = Math.max(2, Math.round(el.clientWidth * RENDER_SCALE)), h = Math.max(2, Math.round(el.clientHeight * RENDER_SCALE));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; gl.viewport(0, 0, w, h); }
    };
    const t0 = performance.now();
    const draw = () => {
      if (!gl || !canvas) { applyVars(); return; }
      const start = performance.now();
      resize();
      const p = current();
      gl.uniform2f(uni.uRes, canvas.width, canvas.height);
      gl.uniform1f(uni.uTime, reduce.matches ? 0 : (performance.now() - t0) / 1000);
      gl.uniform3fv(uni.uA, triple(p.glowA));
      gl.uniform3fv(uni.uB, triple(p.glowB));
      gl.uniform3fv(uni.uBase, triple(p.base));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (probe.current) { gl.finish(); probe.current(performance.now() - start); }
    };
    refresh.current = draw;

    let raf = 0, last = 0, timer = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      if (now - last < FRAME_MS) return;
      last = now;
      draw();
    };
    const stop = () => { cancelAnimationFrame(raf); clearInterval(timer); raf = 0; timer = 0; };
    const start = () => {
      stop();
      applyVars();
      draw();
      if (document.hidden || reduce.matches) return; // one static frame
      if (gl) raf = requestAnimationFrame(tick);
      else timer = window.setInterval(applyVars, 1000); // CSS gradients: about once per second
    };
    const onVisibility = () => start();
    start();
    document.addEventListener("visibilitychange", onVisibility);
    reduce.addEventListener("change", start);
    const ro = new ResizeObserver(() => { if (gl && (document.hidden || reduce.matches)) draw(); });
    ro.observe(el);

    return () => {
      stop();
      ro.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      reduce.removeEventListener("change", start);
      refresh.current = () => {};
      canvas?.remove();
      gl?.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [phase]);

  useEffect(() => { refresh.current(); }, [scheme]);

  return <div ref={host} className="tg-root" data-scheme={scheme} aria-hidden="true" />;
}
