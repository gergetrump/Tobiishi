/* Map-native "Discover" mode: the map shows small public islands (see `discover.ts`) and this layer puts a card with
 * the name, the member count and Join or Leave next to each. Cards follow their island while the camera moves. */
import { useEffect, useRef, useState } from "react";
import type { MapApi } from "../../map";
import type { MapHandle } from "../../map/contract";
import { discoverIslandId, type DiscoverGroup } from "../discover";
import GroupControls from "../views/GroupControls";

export interface DiscoverLayerProps {
  handle: MapHandle;
  api: MapApi;
  groups: DiscoverGroup[];
  /** A join or leave succeeded. */
  onChanged(groupId: string, joined: boolean): void;
  /** Leave the mode; `joinedId` is the group to show on the map afterwards, if one was joined. */
  onBack(): void;
}

function Card({ handle, api, group, onChanged, busy, onBusy }: {
  handle: MapHandle; api: MapApi; group: DiscoverGroup; busy: boolean;
  onChanged(groupId: string, joined: boolean): void; onBusy(busy: boolean): void;
}) {
  const el = useRef<HTMLElement>(null);
  useEffect(() => {
    let frame = 0;
    const place = () => {
      frame = requestAnimationFrame(place);
      const node = el.current;
      const layer = node?.parentElement;
      if (!node || !layer) return;
      const point = handle.projectToScreen("island", discoverIslandId(group.id));
      node.style.visibility = point ? "visible" : "hidden"; // off screen: the card sticks to the nearest edge, so Join stays reachable
      if (!point) return;
      const w = node.offsetWidth, h = node.offsetHeight;
      const left = Math.min(Math.max(point.x - w / 2, 8), Math.max(8, layer.clientWidth - w - 8));
      const top = Math.min(Math.max(point.y + 18, 64), Math.max(64, layer.clientHeight - h - 8));
      node.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, [handle, group.id]);

  return (
    <section ref={el} className="dl-card" data-interactive aria-label={group.name} title={group.description ?? undefined} style={{ visibility: "hidden" }}>
      <h2 className="dl-name">{group.name}</h2>
      {group.memberCount !== null && <p className="dl-meta">{group.memberCount} {group.memberCount === 1 ? "member" : "members"}</p>}
      <GroupControls api={api} groupId={group.id} joined={group.joined} disabled={busy} onBusy={onBusy} onChanged={onChanged} />
    </section>
  );
}

export default function DiscoverLayer({ handle, api, groups, onChanged, onBack }: DiscoverLayerProps) {
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div className="dl-bar" data-interactive>
        <button type="button" onClick={onBack}>Back to my islands</button>
        <p className="dl-hint">Open study groups. Join one to add its island to your map.</p>
      </div>
      {groups.map(group => (
        <Card key={group.id} handle={handle} api={api} group={group} busy={busy} onBusy={setBusy} onChanged={onChanged} />
      ))}
    </>
  );
}
