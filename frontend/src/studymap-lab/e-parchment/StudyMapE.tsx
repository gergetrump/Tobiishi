import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { zoom as d3zoom, zoomIdentity, type ZoomBehavior } from "d3-zoom";
import { select } from "d3-selection";
import { COURSES } from "../core/data";
import {
  S, W, H, seaTop, frame, nodes, roads, regions, decor, seaWaves, ships, serpent, tornPath, nodeById, byId, stateById, leadsTo, courseTitle, landPts, river, type Node,
} from "./scene";
import {
  INK, Hut, Houses, Village, Castle, Cathedral, Sketch, Tree, Forest, Mountains, Tuft, Ship, Serpent, CompassRose, Flourish, CenterOrnament,
  PropCompass, PropMagnifier, PropBooks, PropQuill,
} from "./art";

const COURSE_COL: Record<string, string> = { ml: "#b2c06a", prob: "#e0c277", la: "#9cc29a" };
const STATE_WORD = { mastered: "Mastered", learning: "In progress", frontier: "Ready to start", locked: "Unknown territory" } as const;
const INNER = 84;
const params = new URLSearchParams(location.search);
const TITLE = (params.get("title") || "Study Map").toUpperCase();

/* ---------- defs: paper, coast, ink filters ---------- */
const Defs = memo(function Defs() {
  const F = { filterUnits: "userSpaceOnUse" as const, x: 0, y: 0, width: W, height: H };
  const region = (id: string, col: string) => (
    <filter key={id} id={`reg-${id}`} {...F} colorInterpolationFilters="sRGB">
      <feGaussianBlur in="SourceAlpha" stdDeviation={S * 0.3} result="b" />
      <feComponentTransfer in="b" result="t"><feFuncA type="linear" slope="14" intercept="-6" /></feComponentTransfer>
      <feTurbulence type="fractalNoise" baseFrequency="0.011" numOctaves="3" seed="4" result="n" />
      <feDisplacementMap in="t" in2="n" scale={S * 1.1} xChannelSelector="R" yChannelSelector="G" result="shape" />
      <feFlood floodColor={col} result="c" />
      <feComposite in="c" in2="shape" operator="in" result="fill" />
      <feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="4" seed="12" result="m" />
      <feColorMatrix in="m" type="matrix" values="0 0 0 0 .28  0 0 0 0 .3  0 0 0 0 .1  1.4 0 0 0 -.45" result="mott" />
      <feComposite in="mott" in2="shape" operator="in" result="mottIn" />
      <feMorphology in="shape" operator="erode" radius="3.5" result="e1" />
      <feComposite in="shape" in2="e1" operator="out" result="ringA" />
      <feFlood floodColor="#3d2814" floodOpacity=".8" result="ink" />
      <feComposite in="ink" in2="ringA" operator="in" result="ring" />
      <feMorphology in="shape" operator="erode" radius="26" result="e2" />
      <feMorphology in="shape" operator="erode" radius="28" result="e3" />
      <feComposite in="e2" in2="e3" operator="out" result="c1" />
      <feMorphology in="shape" operator="erode" radius="52" result="e4" />
      <feMorphology in="shape" operator="erode" radius="54" result="e5" />
      <feComposite in="e4" in2="e5" operator="out" result="c2" />
      <feMerge result="cont0"><feMergeNode in="c1" /><feMergeNode in="c2" /></feMerge>
      <feColorMatrix in="cont0" type="matrix" values="0 0 0 0 .3  0 0 0 0 .2  0 0 0 0 .08  0 0 0 .28 0" result="cont" />
      <feMorphology in="shape" operator="erode" radius="10" result="e6" />
      <feGaussianBlur in="e6" stdDeviation="9" result="e6b" />
      <feComposite in="shape" in2="e6b" operator="out" result="edgeShade0" />
      <feColorMatrix in="edgeShade0" type="matrix" values="0 0 0 0 .35  0 0 0 0 .3  0 0 0 0 .1  0 0 0 .32 0" result="edgeShade" />
      <feMerge><feMergeNode in="fill" /><feMergeNode in="mottIn" /><feMergeNode in="edgeShade" /><feMergeNode in="cont" /><feMergeNode in="ring" /></feMerge>
    </filter>
  );
  return (
    <defs>
      <filter id="paper" {...F}>
        <feTurbulence type="fractalNoise" baseFrequency="0.04" numOctaves="5" seed="8" result="n" />
        <feDiffuseLighting in="n" lightingColor="#fff3d0" surfaceScale="1.6" result="l"><feDistantLight azimuth="45" elevation="68" /></feDiffuseLighting>
        <feTurbulence type="fractalNoise" baseFrequency="0.0035" numOctaves="3" seed="3" result="n2" />
        <feColorMatrix in="n2" type="matrix" values="0 0 0 0 .6  0 0 0 0 .4  0 0 0 0 .15  0 0 0 1.5 -.55" result="blot" />
        <feMerge result="p"><feMergeNode in="l" /><feMergeNode in="blot" /></feMerge>
        <feComposite in="p" in2="SourceAlpha" operator="in" />
      </filter>
      <filter id="grain" {...F}>
        <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="5" />
        <feColorMatrix type="matrix" values="0 0 0 0 .35  0 0 0 0 .25  0 0 0 0 .1  0 0 0 -1.1 .75" />
      </filter>
      <filter id="blur30" {...F}><feGaussianBlur stdDeviation="30" /></filter>
      <filter id="blur10" {...F}><feGaussianBlur stdDeviation="9" /></filter>
      <filter id="seaF" {...F}>
        <feTurbulence type="fractalNoise" baseFrequency="0.012" numOctaves="3" seed="21" result="n" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale="70" xChannelSelector="R" yChannelSelector="G" result="d" />
        <feGaussianBlur in="d" stdDeviation="2.5" />
      </filter>
      {COURSES.map((c) => region(c.id, COURSE_COL[c.id]))}
      <filter id="halo" {...F}>
        <feGaussianBlur in="SourceAlpha" stdDeviation={S * 0.32} result="b" />
        <feComponentTransfer in="b" result="t"><feFuncA type="linear" slope="14" intercept="-6" /></feComponentTransfer>
        <feTurbulence type="fractalNoise" baseFrequency="0.011" numOctaves="3" seed="4" result="n" />
        <feDisplacementMap in="t" in2="n" scale={S * 1.1} xChannelSelector="R" yChannelSelector="G" result="shape" />
        <feFlood floodColor="#b9d3c9" floodOpacity=".8" result="c" />
        <feComposite in="c" in2="shape" operator="in" result="fill" />
        <feMorphology in="shape" operator="dilate" radius="9" result="d1" />
        <feComposite in="d1" in2="shape" operator="out" result="r1" />
        <feMorphology in="shape" operator="dilate" radius="22" result="d2" />
        <feMorphology in="shape" operator="dilate" radius="19" result="d2b" />
        <feComposite in="d2" in2="d2b" operator="out" result="r2" />
        <feMerge result="rr"><feMergeNode in="r1" /><feMergeNode in="r2" /></feMerge>
        <feColorMatrix in="rr" type="matrix" values="0 0 0 0 .95  0 0 0 0 .98  0 0 0 0 .98  0 0 0 .55 0" result="ripple" />
        <feMerge><feMergeNode in="fill" /><feMergeNode in="ripple" /></feMerge>
      </filter>
      <filter id="wob" {...F}>
        <feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="7" result="n" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale="4.5" xChannelSelector="R" yChannelSelector="G" />
      </filter>
      <filter id="fog" {...F}>
        <feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="3" seed="9" result="n" />
        <feDisplacementMap in="SourceGraphic" in2="n" scale="34" xChannelSelector="R" yChannelSelector="G" result="d" />
        <feGaussianBlur in="d" stdDeviation="9" />
      </filter>
      <filter id="glow" {...F}><feGaussianBlur stdDeviation="4.5" /></filter>
      <radialGradient id="vig" cx=".5" cy=".5" r=".75">
        <stop offset=".55" stopColor="#6b4a1e" stopOpacity="0" /><stop offset="1" stopColor="#5a3a14" stopOpacity=".5" />
      </radialGradient>
      <linearGradient id="foldV" x1="0" x2="1"><stop offset="0" stopColor="#000" stopOpacity="0" /><stop offset=".5" stopColor="#3a2410" stopOpacity=".22" /><stop offset="1" stopColor="#fff" stopOpacity=".18" /></linearGradient>
      <clipPath id="sheetClip"><path d={tornPath} /></clipPath>
      <clipPath id="innerClip"><rect x={frame.inner[0]} y={frame.inner[1]} width={frame.inner[2] - frame.inner[0]} height={frame.inner[3] - frame.inner[1]} /></clipPath>
    </defs>
  );
});

/* ---------- static terrain ---------- */
const CourseLabel = ({ r, rot }: { r: (typeof regions)[number]; rot: number }) => {
  const txt = r.title.toUpperCase();
  const fs = Math.max(26, Math.min(40, (r.width * 0.75) / (txt.length * 0.82)));
  return (
    <text x={r.lx} y={r.ly - S * 0.1} textAnchor="middle" transform={`rotate(${rot} ${r.lx} ${r.ly})`} fontFamily="'IM Fell English SC', 'Cinzel', serif" fontSize={fs}
      letterSpacing={fs * 0.28} fill="#2b3a44" opacity={0.7} style={{ mixBlendMode: "multiply", pointerEvents: "none" }}>{txt}</text>
  );
};

const Terrain = memo(function Terrain() {
  const [fx0, fy0, fx1, fy1] = frame.outer, [ix0, iy0, ix1, iy1] = frame.inner;
  const corners = [[fx0, fy0, 0], [fx1, fy0, 90], [fx1, fy1, 180], [fx0, fy1, 270]] as const;
  const tb = TITLE.length, tfs = Math.max(26, Math.min(66, 400 / (tb * 0.78))), tw = Math.min(W * 0.34, tb * tfs * 0.82 + 40), cx = W / 2, cyT = INNER_BAND();
  return (
    <>
      <path d={tornPath} fill="#e7d3a1" filter="url(#paper)" />
      <g clipPath="url(#sheetClip)">
        {/* stains */}
        <g filter="url(#blur30)" opacity=".28" style={{ mixBlendMode: "multiply" }}>
          <ellipse cx={W * 0.2} cy={H * 0.16} rx={150} ry={70} fill="#8a5a22" /><ellipse cx={W * 0.82} cy={H * 0.78} rx={190} ry={90} fill="#8a5a22" />
          <ellipse cx={W * 0.12} cy={H * 0.7} rx={80} ry={130} fill="#7a4a1a" /><ellipse cx={W * 0.7} cy={H * 0.1} rx={110} ry={50} fill="#9a6a2a" />
        </g>
        <g clipPath="url(#innerClip)">
          {/* sea */}
          <rect x={ix0 - 60} y={seaTop} width={ix1 - ix0 + 120} height={iy1 - seaTop + 60} fill="#76a5b0" opacity=".9" filter="url(#seaF)" style={{ mixBlendMode: "multiply" }} />
          <g fill="none" stroke="#2f5d74" strokeWidth={1.4} strokeLinecap="round" opacity=".5">
            {seaWaves.map((w, i) => <path key={i} d={`M${w.x} ${w.y} q5 -5 10 0 t10 0 ${i % 3 === 0 ? "t10 0" : ""}`} />)}
          </g>
          <g filter="url(#halo)">{landPts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={S * 1.18} />)}</g>
          {regions.map((r) => (
            <g key={r.id} filter={`url(#reg-${r.id})`}>{r.pts.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={S * 1.14} />)}</g>
          ))}
          {regions.map((r) => <CourseLabel key={r.id} r={r} rot={r.rot} />)}
          <g fill="none" strokeLinecap="round" filter="url(#wob)">
            <path d={river.d} stroke="#4a2f1a" strokeWidth={22} opacity=".5" />
            <path d={river.d} stroke="#7fb0c0" strokeWidth={16} />
            <path d={river.d} stroke="#f4f8f4" strokeWidth={2} strokeDasharray="14 20" opacity=".8" />
          </g>
          <g transform={`translate(${river.bridge.x},${river.bridge.y}) scale(1.5)`}>
            <path d="M-30 4 q15 -18 30 0 q15 -18 30 0 v-8 h-60z" fill="#d8c79c" stroke={INK} strokeWidth={1.4} />
            <path d="M-30 -6 h60 M-30 -2 h60" stroke={INK} strokeWidth={0.8} />
          </g>
          {/* sea life */}
          {ships.map((s, i) => <g key={i} transform={`translate(${s.x},${s.y})`}><Ship s={s.s} flip={s.flip} /></g>)}
          <g transform={`translate(${serpent.x},${serpent.y})`}><Serpent /><text y={26} textAnchor="middle" fontFamily="'IM Fell English', serif" fontStyle="italic" fontSize={17} fill={INK} opacity=".7">Here be dragons</text></g>
          <g transform={`translate(${W - 300},${H - 200})`}><CompassRose r={92} /></g>
          {/* decor */}
          {decor.map((d, i) => (
            <g key={i} transform={`translate(${d.x},${d.y})`}>
              {d.kind === "forest" ? <Forest n={d.n} seed={d.seed} spread={34} /> : d.kind === "mountain" ? <Mountains seed={d.seed} /> : d.kind === "tree" ? <Tree s={0.9} round={d.seed === 1} /> : <g><Tuft /><g transform="translate(14,4)"><Tuft s={0.8} /></g></g>}
            </g>
          ))}
        </g>
        {/* title band decorations */}
        <g transform={`translate(${INNER + 150},${cyT + 6})`}><CompassRose r={64} /></g>
        <g transform={`translate(${cx},${cyT})`}>
          <path d={`M${-tw / 2 - 50} -46 q20 46 0 92 q18 -6 50 0 h${tw} q32 -6 50 0 q-20 -46 0 -92 q-18 6 -50 0 h${-tw} q-32 6 -50 0z`} fill="#efdfb4" fillOpacity=".7" stroke={INK} strokeWidth={2} />
          <path d={`M${-tw / 2 - 30} -38 h${tw + 60} M${-tw / 2 - 30} 38 h${tw + 60}`} stroke={INK} strokeWidth={0.8} />
          <text y={tfs * 0.3 - 4} textAnchor="middle" fontFamily="Cinzel, 'IM Fell English SC', serif" fontWeight={700} fontSize={tfs} letterSpacing={tfs * 0.12} fill="#3b2614"
            textLength={Math.min(tw, tb * tfs * 0.8)} lengthAdjust="spacingAndGlyphs">{TITLE}</text>
          <text y={38 + 16} textAnchor="middle" fontFamily="'IM Fell English', serif" fontStyle="italic" fontSize={19} fill="#4a2f1a">charted course island of knowledge</text>
        </g>
        <ScaleBar x={W - INNER - 360} y={cyT + 10} />
        {/* frame */}
        <g fill="none" stroke={INK}>
          <rect x={fx0} y={fy0} width={fx1 - fx0} height={fy1 - fy0} strokeWidth={5} />
          <rect x={ix0} y={iy0} width={ix1 - ix0} height={iy1 - iy0} strokeWidth={1.6} />
          <rect x={fx0 + 7} y={fy0 + 7} width={fx1 - fx0 - 14} height={fy1 - fy0 - 14} strokeWidth={1} strokeDasharray="1.5 7" strokeLinecap="round" />
        </g>
        {corners.map(([x, y, a]) => <g key={a} transform={`translate(${x},${y}) rotate(${a})`}><Flourish /></g>)}
        <g transform={`translate(${W / 2},${fy1 - 2})`}><CenterOrnament /></g>
        <g transform={`translate(${W / 2},${fy0 + 2}) scale(1,-1)`} opacity={0}><CenterOrnament /></g>
        <rect x={0} y={0} width={W} height={H} filter="url(#grain)" opacity=".4" style={{ mixBlendMode: "multiply", pointerEvents: "none" }} />
        <rect x={0} y={0} width={W} height={H} fill="#c8913a" opacity=".14" style={{ mixBlendMode: "multiply", pointerEvents: "none" }} />
        <rect x={0} y={0} width={W} height={H} fill="url(#vig)" style={{ pointerEvents: "none" }} />
        <rect x={W * 0.5 - 10} y={0} width={20} height={H} fill="url(#foldV)" opacity=".5" style={{ pointerEvents: "none" }} />
        <rect x={0} y={H * 0.42 - 8} width={W} height={16} fill="#3a2410" opacity=".07" style={{ pointerEvents: "none" }} />
        <path d={tornPath} fill="none" stroke="#7a5326" strokeWidth={46} opacity=".5" filter="url(#blur10)" style={{ pointerEvents: "none" }} />
        <path d={tornPath} fill="none" stroke="#c9a566" strokeWidth={2.5} opacity=".7" style={{ pointerEvents: "none" }} />
      </g>
    </>
  );
});
function INNER_BAND() { return 84 + 78; }
const ScaleBar = ({ x, y }: { x: number; y: number }) => (
  <g transform={`translate(${x},${y})`} fontFamily="'IM Fell English SC', serif" fill={INK}>
    {[0, 1, 2, 3, 4].map((i) => <rect key={i} x={i * 56} y={0} width={56} height={9} fill={i % 2 ? "#f2e6c4" : INK} stroke={INK} strokeWidth={1.2} />)}
    {[0, 1, 2, 3, 4, 5].map((i) => <text key={i} x={i * 56} y={28} textAnchor="middle" fontSize={15}>{i * 5}</text>)}
    <text x={140} y={52} textAnchor="middle" fontSize={16} letterSpacing={3}>LEAGUES OF LEARNING</text>
  </g>
);

/* ---------- interactive layers ---------- */
const Landmark = ({ n }: { n: Node }) => {
  const m = n.topic.mastery;
  if (n.state === "locked") return <Sketch kind={n.i % 2 ? "castle" : "hut"} o={0.55} />;
  if (n.state === "frontier") return <g><Sketch kind="hut" o={0.8} /></g>;
  if (m < 0.3) return <Hut i={n.i} />;
  if (m < 0.6) return <Houses i={n.i} />;
  if (m < 0.85) return <Village i={n.i} />;
  return n.i % 2 ? <Castle i={n.i} /> : <Cathedral i={n.i} />;
};
const dragons = new Set(["ml-em", "ml-bp"]);

const Fogs = memo(function Fogs() {
  return (
    <g style={{ pointerEvents: "none" }}>
      {nodes.filter((n) => n.state === "locked").map((n) => (
        <g key={n.topic.id}>
          <g filter="url(#fog)"><circle cx={n.x} cy={n.y + 4} r={S * 0.95} fill="#e4d4a8" opacity=".92" /><circle cx={n.x + 14} cy={n.y - 8} r={S * 0.6} fill="#c9b88a" opacity=".5" /></g>
          <path d={`M${n.x - 40} ${n.y + 28} l20 -8 M${n.x - 28} ${n.y + 34} l26 -10 M${n.x + 14} ${n.y + 28} l24 -9`} stroke={INK} strokeWidth={0.8} opacity=".35" />
        </g>
      ))}
    </g>
  );
});

const Roads = memo(function Roads({ active }: { active: string | null }) {
  const hot = roads.filter((r) => active && (r.a.topic.id === active || r.b.topic.id === active));
  return (
    <g fill="none" strokeLinecap="round" style={{ pointerEvents: "none" }}>
      <g filter="url(#wob)">
        {roads.map((r, i) => <path key={i} d={r.d} stroke="#f0e2b6" strokeWidth={6} opacity=".55" />)}
        {roads.map((r, i) => <path key={i} d={r.d} stroke={INK} strokeWidth={r.locked ? 1.4 : 2.3} strokeDasharray={r.locked ? "2 7" : "9 6"} opacity={r.locked ? 0.4 : 0.85} />)}
      </g>
      <g>
        {roads.filter((r) => r.rec).map((r, i) => <path key={i} d={r.d} stroke="#4fdcf0" strokeWidth={18} opacity=".95" filter="url(#glow)" />)}
        {roads.filter((r) => r.rec).map((r, i) => <path key={i} d={r.d} stroke="#effeff" strokeWidth={3.2} className="flow" strokeDasharray="16 9" />)}
      </g>
      {hot.map((r, i) => <path key={i} d={r.d} stroke="#e6b422" strokeWidth={4} opacity=".95" strokeDasharray="1 7" />)}
    </g>
  );
});

const Topics = memo(function Topics({ selected, onPick, onHover }: { selected: string | null; onPick: (id: string) => void; onHover: (id: string | null) => void }) {
  const sorted = useMemo(() => [...nodes].sort((a, b) => a.y - b.y), []);
  return (
    <g>
      {sorted.map((n) => {
        const t = n.topic, sel = selected === t.id, locked = n.state === "locked";
        return (
          <g key={t.id} className={`topic ${n.state}${sel ? " sel" : ""}`} data-topic={t.id} tabIndex={0} role="button" aria-label={`${t.title}, ${STATE_WORD[n.state]}`}
            transform={`translate(${n.x},${n.y})`} onClick={() => onPick(t.id)} onMouseEnter={() => onHover(t.id)} onMouseLeave={() => onHover(null)}
            onFocus={() => onHover(t.id)} onBlur={() => onHover(null)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(t.id); } }}>
            <circle r={S * 0.92} fill="transparent" />
            <circle className="hl" r={S * 0.86} fill="#fff4cf" opacity={0} />
            {n.state === "frontier" && <circle className="pulse" r={S * 0.7} fill="none" stroke="#4fdcf0" strokeWidth={2.4} strokeDasharray="3 5" />}
            {sel && <circle className="selring" r={S * 0.9} fill="none" stroke="#b8860b" strokeWidth={3.2} strokeDasharray="10 6" />}
            <g className="icon" transform={`translate(0,22) scale(${n.state === "mastered" ? 0.66 : 0.8})`}><Landmark n={n} /></g>
            {dragons.has(t.id) && <text y={-S * 0.55} textAnchor="middle" fontFamily="'IM Fell English', serif" fontStyle="italic" fontSize={13} fill={INK} opacity=".7">here be dragons</text>}
            <text className="lbl" y={S * 0.62} textAnchor="middle" opacity={locked ? 0.75 : 1}>{t.title}</text>
            <g transform={`translate(${-(t.levels - 1) * 5},${S * 0.62 + 12})`}>
              {Array.from({ length: t.levels }, (_, i) => <circle key={i} cx={i * 10} r={3.2} fill={i < t.levelsDone ? "#a8372a" : "none"} stroke={INK} strokeWidth={1} opacity={locked ? 0.4 : 0.9} />)}
            </g>
          </g>
        );
      })}
    </g>
  );
});

/* ---------- panel ---------- */
function Panel({ id, onClose, onPick }: { id: string; onClose: () => void; onPick: (id: string) => void }) {
  const t = byId.get(id)!, st = stateById.get(id)!;
  const chip = (o: typeof t) => <button key={o.id} className={`chip ${stateById.get(o.id)}`} onClick={() => onPick(o.id)}>{o.title}</button>;
  return (
    <aside className="panel" aria-live="polite">
      <button className="x" onClick={onClose} aria-label="Close">×</button>
      <div className="kicker">{courseTitle.get(t.course)} · {STATE_WORD[st]}</div>
      <h2>{t.title}</h2>
      <div className="bar"><i style={{ width: `${Math.round(t.mastery * 100)}%` }} /></div>
      <div className="small">{Math.round(t.mastery * 100)}% mastery</div>
      <h3>Requires</h3>
      <div className="chips">{t.prereqs.length ? t.prereqs.map((p) => chip(byId.get(p)!)) : <span className="small">Nothing, a good place to begin.</span>}</div>
      <h3>Leads to</h3>
      <div className="chips">{leadsTo(id).length ? leadsTo(id).map(chip) : <span className="small">The edge of the known map.</span>}</div>
      <h3>Levels</h3>
      <ol className="levels">{Array.from({ length: t.levels }, (_, i) => <li key={i} className={i < t.levelsDone ? "done" : ""}><span>{i < t.levelsDone ? "✓" : i + 1}</span>Level {i + 1}</li>)}</ol>
    </aside>
  );
}

/* ---------- app ---------- */
export function StudyMapE() {
  const stage = useRef<HTMLDivElement>(null), pan = useRef<HTMLDivElement>(null);
  const zb = useRef<ZoomBehavior<HTMLDivElement, unknown>>(undefined);
  const [flat, setFlat] = useState(params.get("flat") === "1");
  const [selected, setSelected] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);

  const fit = useCallback((f: boolean, animate = true) => {
    const el = stage.current!, vw = el.clientWidth, vh = el.clientHeight;
    const narrow = vw < 720;
    const k = f ? Math.min((vw * 0.97) / W, (vh * 0.97) / H) : Math.min((vw * (narrow ? 0.88 : 0.74)) / W, (vh * (narrow ? 0.9 : 0.74)) / (H * 0.74));
    const dy = f ? 0 : narrow ? -vh * 0.12 : -vh * 0.03;
    const tr = zoomIdentity.translate((vw - W * k) / 2, (vh - H * k) / 2 + dy).scale(k);
    const s = select(el);
    (animate ? s.transition().duration(700) : s).call(zb.current!.transform as never, tr);
  }, []);

  useEffect(() => {
    const el = stage.current!;
    const z = d3zoom<HTMLDivElement, unknown>().scaleExtent([0.08, 5]).on("zoom", (e) => {
      const t = e.transform; pan.current!.style.transform = `translate(${t.x}px,${t.y}px) scale(${t.k})`;
    });
    zb.current = z;
    select(el).call(z).on("dblclick.zoom", null);
    fit(flat, false);
    const onR = () => fit(flat, false);
    window.addEventListener("resize", onR);
    return () => { window.removeEventListener("resize", onR); select(el).on(".zoom", null); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => { const f = !flat; setFlat(f); fit(f); };
  const zoomBy = (m: number) => select(stage.current!).transition().duration(300).call(zb.current!.scaleBy as never, m);

  const pick = useCallback((id: string) => {
    setSelected(id);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = stage.current!, node = el.querySelector(`[data-topic="${id}"] .icon`) as SVGGraphicsElement | null;
      if (!node) return;
      const r = node.getBoundingClientRect(), s = el.getBoundingClientRect();
      const narrow = s.width < 720, panelH = narrow ? Math.min(s.height * 0.42, 340) : 0, panelW = narrow ? 0 : 360;
      const tx = s.left + (s.width - panelW) / 2, ty = s.top + (s.height - panelH) / 2;
      const k = (el as any).__zoom?.k ?? 1;
      select(el).transition().duration(500).call(zb.current!.translateBy as never, (tx - (r.left + r.width / 2)) / k, (ty - (r.top + r.height / 2)) / k);
    }));
  }, []);

  return (
    <div className={`app${flat ? " flat" : ""}`}>
      <div className="stage" ref={stage} onClick={(e) => { if ((e.target as Element).closest(".topic") == null && (e.target as Element).closest(".panel") == null) { /* keep selection on bg click */ } }}>
        <div className="pan" ref={pan} style={{ width: W, height: H }}>
          <div className="tilt" style={{ width: W, height: H }}>
            <div className="desk" style={{ left: -3000, top: -5000, width: W + 6000, height: H + 5000 + 1500 }} />
            <div className="prop" style={{ left: 40, top: -250, transform: "rotate(-14deg)" }}><PropCompass size={230} /></div>
            <div className="prop" style={{ left: W - 360, top: -300, transform: "rotate(6deg)" }}><PropBooks w={380} /></div>
            <div className="prop" style={{ left: W - 420, top: -60, transform: "rotate(12deg)" }}><PropQuill w={420} /></div>
            <div className="prop" style={{ left: 30, top: H - 40, transform: "rotate(-24deg)" }}><PropMagnifier size={330} /></div>
            <div className="prop" style={{ left: W - 300, top: H + 20, transform: "rotate(160deg)" }}><PropCompass size={180} /></div>
            <div className="sheetShadow" />
            <svg className="sheet" width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
              <Defs />
              <Terrain />
              <g clipPath="url(#innerClip)">
                <Roads active={hover ?? selected} />
                <Fogs />
                <Topics selected={selected} onPick={pick} onHover={setHover} />
              </g>
            </svg>
          </div>
        </div>
      </div>
      <div className="vignette" />
      <div className="ui">
        <button onClick={toggle}>{flat ? "Tilted view" : "Flat view"}</button>
        <button onClick={() => zoomBy(1.4)} aria-label="Zoom in">+</button>
        <button onClick={() => zoomBy(1 / 1.4)} aria-label="Zoom out">−</button>
        <button onClick={() => fit(flat)}>Fit</button>
      </div>
      {selected && <Panel id={selected} onClose={() => setSelected(null)} onPick={pick} />}
    </div>
  );
}
void nodeById;
