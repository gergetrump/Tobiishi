/* Keeps an absolutely positioned element next to a topic on the map while the camera moves. Writes the transform
 * directly every frame (no React render per frame) and clamps the element inside the layer. */
import { useEffect, type RefObject } from "react";
import type { MapHandle } from "../../../map/contract";

/** Distance between the topic point and the element (CSS px), roughly the height of the building and its badge. */
const gap = 44;
const edge = 12;
/** Height of the top control row (16 px edge + 40 px controls + a small gap), matching --map-edge / --map-ctl-size. */
const topControls = 64;

export function useTopicAnchor(
  handle: MapHandle,
  target: { islandId: string; topicId: string } | null,
  element: RefObject<HTMLElement | null>,
  /** "above": a card above the topic, flipped below when there is no room; "center": centred on the topic. */
  placement: "above" | "center",
): void {
  const islandId = target?.islandId;
  const topicId = target?.topicId;

  useEffect(() => {
    if (!islandId || !topicId) return;
    let frame = 0;
    const place = () => {
      frame = requestAnimationFrame(place);
      const el = element.current;
      const layer = el?.parentElement;
      if (!el || !layer) return;
      const point = handle.projectToScreen("topic", topicId, islandId);
      const width = layer.clientWidth;
      const height = layer.clientHeight;
      if (placement === "center") {
        el.style.visibility = point?.visible ? "visible" : "hidden";
        if (point) el.style.transform = `translate(${point.x}px, ${point.y}px) translate(-50%, -50%)`;
        return;
      }
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      // Off screen or unknown: keep the card where the topic would be, clamped to the nearest edge.
      const x = point?.x ?? width / 2;
      const y = point?.y ?? height / 2;
      // Keep clear of the top row (cog, job chips, zoom buttons); on a narrow screen also of the second zoom button.
      const minTop = width < w + 2 * topControls ? 2 * topControls - edge + 4 : topControls;
      let top = y - gap - h;
      if (top < minTop) top = Math.min(y + gap / 2, height - edge - h);
      const left = Math.min(Math.max(x - w / 2, edge), Math.max(edge, width - edge - w));
      el.style.transform = `translate(${Math.round(left)}px, ${Math.round(Math.max(minTop, top))}px)`;
      el.dataset.offscreen = point?.visible ? "false" : "true";
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [handle, islandId, topicId, element, placement]);
}
