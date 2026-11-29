import { useEffect, useRef, useState } from "react";
import { api } from "../../api/client";
import type { Configuration } from "./GroupConfiguration";

type Level = { id: string; name: string };
const sampleLevel: Level = { id: "sample", name: "Sample level" };

export default function IslandView({ groupId, name, configurationVersion, onBack, onDetails, onMaterials, onUpload, onConfigure }: {
  groupId: string;
  name: string;
  configurationVersion: number;
  onBack: () => void;
  onDetails: () => void;
  onMaterials: () => void;
  onUpload: () => void;
  onConfigure: () => void;
}) {
  const [configuration, setConfiguration] = useState<Configuration>();
  const [error, setError] = useState("");
  const [level, setLevel] = useState<Level>();
  const islandTitle = useRef<HTMLHeadingElement>(null);
  const levelTitle = useRef<HTMLHeadingElement>(null);
  const lastLevel = useRef<HTMLButtonElement>(null);
  const levels = configuration?.topics.length ? configuration.topics : [sampleLevel];

  useEffect(() => { islandTitle.current?.focus(); }, []);

  useEffect(() => {
    let active = true;
    api<Configuration>(`/groups/${groupId}/configuration`)
      .then(result => {
        if (!active) return;
        setConfiguration(result);
        setError("");
      })
      .catch(failure => { if (active) setError((failure as Error).message); });
    return () => { active = false; };
  }, [groupId, configurationVersion]);

  useEffect(() => {
    if (level) levelTitle.current?.focus();
    else if (lastLevel.current) lastLevel.current.focus();
  }, [level]);

  return (
    <>
      <div className="island-focus" inert={Boolean(level)}>
        <div className="island-toolbar">
          <button type="button" className="secondary" onClick={onBack}>All islands</button>
          <div className="island-tools" role="group" aria-label="Island actions">
            <button type="button" className="secondary island-action" aria-label="Group configuration"
              title="Group configuration" onClick={onConfigure}>
              <span aria-hidden="true">⚙</span>
            </button>
            <button type="button" className="secondary island-action" aria-label="File storage"
              title="File storage" onClick={onMaterials}>
              <span className="chest-icon" aria-hidden="true" />
            </button>
            <button type="button" className="secondary island-action" aria-label="Upload a file"
              title="Upload a file" onClick={onUpload}>
              <span aria-hidden="true">+</span>
            </button>
          </div>
        </div>
        <div className="island-zoom">
          <div className="island-focus-content">
            <h1 ref={islandTitle} tabIndex={-1}>{name}</h1>
            <button type="button" className="secondary" onClick={onDetails}>Group details</button>
            {configuration?.description && <p>{configuration.description}</p>}
            {error ? <p role="alert">{error}</p> : !configuration ? <p role="status">Loading island…</p> : (
              <>
                {levels[0] === sampleLevel && <p>Configure topics for this group to replace the sample level.</p>}
                <ul className="island-levels" aria-label="Island levels">
                  {levels.map(item => (
                    <li key={item.id}>
                      <button type="button" className="secondary" onClick={event => {
                        lastLevel.current = event.currentTarget;
                        setLevel(item);
                      }}>{item.name}</button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      </div>
      {level && (
        <section className="level-view" aria-labelledby="level-title" onKeyDown={event => {
          if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
          event.preventDefault();
          setLevel(undefined);
        }}>
          <article className="level-reading">
            <p className="section-label">{name}</p>
            <h1 id="level-title" ref={levelTitle} tabIndex={-1}>{level.name}</h1>
            <p>Level content will appear here when the study engine is connected.</p>
          </article>
          <button type="button" className="secondary level-minimap" onClick={() => setLevel(undefined)}>
            <span className="island-land" aria-hidden="true" />
            <span>Back to island</span>
          </button>
        </section>
      )}
    </>
  );
}
