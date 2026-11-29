import "./studybook.css";
import IslandPreview from "../../shell/views/IslandPreview";

/** Top-left "Back to map" control: a glass tile showing the group's seeded island (static SVG, no WebGL). */
export default function IslandTileButton({ groupId, onBack, label = "Back to map", shortLabel = "Map" }: {
  groupId: string;
  onBack: () => void;
  label?: string;
  /** Shown instead of `label` on narrow screens (<= 800px). */
  shortLabel?: string;
}) {
  return (
    <button type="button" className="sb-tile" aria-label={label} onClick={onBack}>
      <span className="sb-tile-art"><IslandPreview seed={groupId} /></span>
      <span className="sb-tile-label"><span className="sb-tile-arrow" aria-hidden="true">←</span>
        <span className="sb-tile-long" aria-hidden="true">{label}</span><span className="sb-tile-short" aria-hidden="true">{shortLabel}</span>
      </span>
    </button>
  );
}
