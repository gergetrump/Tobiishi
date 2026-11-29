/* Presentational pieces of the avatar layer: the round face, the hover popover and the tag card. */
import { useEffect, useState } from "react";
import type { MapTopic } from "../../../map/contract";
import { hueOf, initials, type PinModel } from "./model";

export function Face({ pin, size }: { pin: PinModel; size: number }) {
  const url = pin.member.avatarUrl;
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [url]);
  const style = { width: size, height: size, fontSize: size * 0.4 };
  if (url && !failed) {
    return <img className="av-face-img" src={url} alt="" draggable={false} style={style} onError={() => setFailed(true)} />;
  }
  return (
    <span className="av-face-init" aria-hidden="true" style={{ ...style, background: `hsl(${hueOf(pin.member.id)} 42% 44%)` }}>
      {initials(pin.member.name)}
    </span>
  );
}

function Glyph({ kind }: { kind: MapTopic["kind"] }) {
  return kind === "exercise" ? (
    <svg className="av-glyph" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 13l1-4 7-7 3 3-7 7z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>
  ) : (
    <svg className="av-glyph" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8l6-5 6 5v6H2zM6.5 14v-4h3v4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /></svg>
  );
}

export function BuildingList({ topics, className }: { topics: MapTopic[]; className?: string }) {
  if (topics.length === 0) return <p className="av-muted">No buildings completed yet.</p>;
  return (
    <ul className={className ?? "av-list"}>
      {topics.map(topic => (
        <li key={topic.id}><Glyph kind={topic.kind} /><span>{topic.title}</span></li>
      ))}
    </ul>
  );
}

/** Hover / focus popover: which buildings (badges) the member has completed. Not interactive. */
/** "43% through the 3 available chapters", or nothing while no chapter can be read yet. */
export function readingLine(pin: PinModel): string | null {
  if (pin.readingPercent === null) return null;
  return `${pin.readingPercent}% through the ${pin.available === 1 ? "available chapter" : `${pin.available} available chapters`}`;
}

function PartialList({ pin }: { pin: PinModel }) {
  if (pin.partial.length === 0) return null;
  const shown = pin.partial.slice(0, 3);
  return (
    <ul className="av-list av-partial" aria-label="Chapters in progress">
      {shown.map(({ topic, percent }) => (
        <li key={topic.id}><Glyph kind={topic.kind} /><span>{topic.title} · {percent}%</span></li>
      ))}
      {pin.partial.length > shown.length && <li className="av-muted"><span>and {pin.partial.length - shown.length} more in progress</span></li>}
    </ul>
  );
}

export function BadgePopover({ pin }: { pin: PinModel }) {
  const reading = readingLine(pin);
  return (
    <div className="av-pop" data-av-float role="tooltip">
      <strong className="av-pop-name">{pin.member.name}</strong>
      <span className="av-pop-count">{pin.done.length} of {pin.total} buildings completed</span>
      {reading && <span className="av-pop-count">{reading}</span>}
      <PartialList pin={pin} />
      <BuildingList topics={pin.done} />
    </div>
  );
}

export interface TagCardProps {
  pin: PinModel;
  you: boolean;
  onClose(): void;
  onGo(): void;
}

/** Click card: progress, last building reached, completed buildings and a jump to the map. */
export function TagCard({ pin, you, onClose, onGo }: TagCardProps) {
  const lastText = pin.last ? pin.last.title : "Just arrived, no building yet";
  return (
    <section className="av-card" data-av-float data-interactive role="dialog" aria-label={`${pin.member.name}, progress`}>
      <header className="av-card-head">
        <Face pin={pin} size={44} />
        <div className="av-card-who">
          <strong className="av-card-name">{pin.member.name}</strong>
          <span className="av-muted">{you ? "You · " : ""}{pin.islandTitle}</span>
        </div>
        <button type="button" className="av-x" aria-label="Close" onClick={onClose}>&times;</button>
      </header>
      {pin.total === 0 ? (
        <p className="av-muted">No buildings on this island yet.</p>
      ) : (
        <>
          <p className="av-pct"><strong>{pin.percent}%</strong> of this course <span className="av-muted">({pin.done.length} of {pin.total} buildings)</span></p>
          <div className="av-bar" role="progressbar" aria-label="Course completion" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pin.percent}>
            <span style={{ width: `${pin.percent}%` }} />
          </div>
        </>
      )}
      {readingLine(pin) && <p className="av-pct"><strong>{pin.readingPercent}%</strong> <span className="av-muted">through the {pin.available === 1 ? "available chapter" : `${pin.available} available chapters`}</span></p>}
      <PartialList pin={pin} />
      <p className="av-last"><span className="av-muted">Last building reached</span><br />{lastText}</p>
      <h3 className="av-sub">Completed buildings</h3>
      <BuildingList topics={pin.done} className="av-list av-list-scroll" />
      <button type="button" className="av-go" onClick={onGo}>{pin.last ? "Go to building" : "Find on map"}</button>
    </section>
  );
}
