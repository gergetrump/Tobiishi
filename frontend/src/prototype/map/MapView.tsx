import type { Island, LevelProgress, ProgressByLevel } from "../api";
import { layoutIsland } from "./layout";

/* The map renderer. Contract (keep it when swapping in a different look):
 *   props in:  the island and per-level progress
 *   events out: onOpen(levelId) when a level is chosen
 * Nothing else in the app depends on how the map is drawn. */
export interface MapViewProps {
  island: Island;
  progress: ProgressByLevel;
  /** Level ids that can be started now (all prerequisites done). */
  available: Set<string>;
  onOpen: (levelId: string) => void;
}

const R_OUT = 40;
const R_IN = 28;
const arc = (r: number) => 2 * Math.PI * r;

function Ring({ r, fraction, className }: { r: number; fraction: number; className: string }) {
  if (fraction <= 0) return null; // a zero-length dash with round caps would still paint a dot
  const c = arc(r);
  return <circle className={className} r={r} strokeDasharray={`${c * Math.min(1, Math.max(0, fraction))} ${c}`} transform="rotate(-90)" />;
}

function statusOf(p: LevelProgress | undefined, open: boolean) {
  if (p?.done) return "done";
  if (p && (p.answered > 0 || p.reading > 0)) return "started";
  return open ? "open" : "locked";
}

export default function MapView({ island, progress, available, onOpen }: MapViewProps) {
  const layout = layoutIsland(island);
  return (
    <svg className="map" viewBox={`0 0 ${layout.width} ${layout.height}`} role="group" aria-label={`${island.title}: levels`}>
      <g className="paths">
        {layout.paths.map(({ from, to }) => {
          const mx = (from.x + to.x) / 2;
          return <path key={`${from.level.id}-${to.level.id}`} d={`M${from.x} ${from.y} C${mx} ${from.y} ${mx} ${to.y} ${to.x} ${to.y}`} />;
        })}
      </g>
      {layout.placed.map(({ level, x, y }) => {
        const p = progress[level.id];
        const status = statusOf(p, available.has(level.id));
        const questions = p && p.total ? p.answered / p.total : 0;
        return (
          <g
            key={level.id}
            className={`town ${level.kind} ${status}`}
            transform={`translate(${x} ${y})`}
            role="link"
            tabIndex={0}
            aria-label={`${level.title}, ${level.kind} level, ${status}`}
            onClick={() => onOpen(level.id)}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(level.id); } }}
          >
            <circle className="plate" r={R_OUT + 8} />
            <circle className="track" r={R_OUT} />
            <circle className="track" r={R_IN} />
            <Ring r={R_OUT} fraction={p?.reading ?? 0} className="ring reading" />
            <Ring r={R_IN} fraction={questions} className="ring questions" />
            {level.kind === "exercise" ? <path className="glyph" d="M-9 -12 V12 M-9 -12 H11 L5 -5 L11 2 H-9" /> : <circle className="glyph-dot" r="7" />}
            <text className="label" y={R_OUT + 34}>{level.title}</text>
            <text className="sub" y={R_OUT + 54}>{level.plannedMin} min · {level.kind}</text>
          </g>
        );
      })}
    </svg>
  );
}
