import { useEffect, useMemo, useState } from "react";
import { api, type Island, type ProgressByLevel } from "../api";
import MapView from "./MapView";

const lessonUrl = (lessonId: string) => `/prototype-lesson.html?lesson=${encodeURIComponent(lessonId)}`;

export default function StudyMapPage() {
  const [island, setIsland] = useState<Island>();
  const [progress, setProgress] = useState<ProgressByLevel>({});
  const [error, setError] = useState("");

  useEffect(() => {
    // Progress is re-read when the page is shown again (back button, other tab) so rings stay current.
    const load = () => api.getProgress().then(setProgress).catch(() => setError("Could not load progress."));
    api.getIsland().then(setIsland).catch(() => setError("Could not load the island."));
    void load();
    const onShow = () => void load();
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onShow);
    return () => { window.removeEventListener("pageshow", onShow); document.removeEventListener("visibilitychange", onShow); };
  }, []);

  const available = useMemo(
    () => new Set((island?.levels ?? []).filter((l) => l.requires.every((id) => progress[id]?.done)).map((l) => l.id)),
    [island, progress],
  );
  const next = island?.levels.find((l) => !progress[l.id]?.done && available.has(l.id));
  const open = (levelId: string) => {
    const level = island?.levels.find((l) => l.id === levelId);
    if (level) window.location.assign(lessonUrl(level.lessonId));
  };

  return (
    <main className="page">
      <header className="bar">
        <div>
          <h1>{island?.title ?? "Study map"}</h1>
          <p>{island?.subtitle ?? ""}</p>
        </div>
        <ul className="legend" aria-label="Legend">
          <li><i className="sw reading" />reading</li>
          <li><i className="sw questions" />questions</li>
        </ul>
      </header>
      {error ? <p role="alert" className="error">{error}</p> : null}
      <section className="stage" aria-label="Island map">
        {island ? <MapView island={island} progress={progress} available={available} onOpen={open} /> : <p className="loading">Loading the island…</p>}
      </section>
      {next ? (
        <footer className="dock">
          <span>Next up</span>
          <b>{next.title}</b>
          <a className="go" href={lessonUrl(next.lessonId)}>Continue</a>
        </footer>
      ) : null}
    </main>
  );
}
