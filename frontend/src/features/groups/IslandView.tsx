import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { api } from "../../api/client";
import placeholder from "../../assets/default-avatar.png";
import type { Member, MemberPage } from "./GroupMembers";
import LessonQuiz from "./LessonQuiz";
import { LessonTutor, useLessonInsights } from "./LessonTutor";
import { LessonMath, MathText } from "./LessonMath";
import type { Configuration, Topic } from "./GroupConfiguration";

const LessonSource = lazy(() => import("./LessonSource"));

type Level = Topic;
const sampleLevel: Level = { id: "sample", name: "Sample level" };

function citedPages(citations: string[]) {
  const pages = new Set<number>();
  for (const citation of citations) {
    for (const entry of citation.split(",")) {
      const range = entry.trim().match(/^(\d+)(?:\s*[–-]\s*(\d+))?$/);
      if (!range) continue;
      const first = Number(range[1]);
      const end = Number(range[2] || range[1]);
      if (!Number.isSafeInteger(first) || !Number.isSafeInteger(end) || first < 1) continue;
      const last = Math.min(end, first + 99);
      for (let page = first; page <= last; page++) pages.add(page);
    }
  }
  return [...pages].sort((left, right) => left - right);
}

function memberName(member: Member) {
  return member.display_name?.trim() || "Study group member";
}

function MemberAvatar({ member, onClick }: { member: Member; onClick: () => void }) {
  return (
    <button type="button" className="secondary member-marker" aria-label={`View badges for ${memberName(member)}`}
      title={memberName(member)} onClick={onClick}>
      <img src={member.picture?.startsWith("data:image/jpeg;base64,") ? member.picture : placeholder} alt="" />
    </button>
  );
}

function BadgeDialog({ member, groupId, levels, onClose }: {
  member: Member;
  groupId: string;
  levels: Level[];
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [completed, setCompleted] = useState<string[]>();
  const [error, setError] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    api<{ completed_topic_ids: string[] }>(`/groups/${groupId}/members/${member.id}/progress`)
      .then(result => { if (active) setCompleted(result.completed_topic_ids); })
      .catch(failure => { if (active) setError((failure as Error).message); });
    return () => { active = false; };
  }, [groupId, member.id]);

  return (
    <dialog ref={dialog} className="badge-dialog" aria-labelledby="badge-title" onClose={onClose}
      onCancel={event => event.stopPropagation()} onKeyDown={event => {
        if (event.key === "Escape") event.stopPropagation();
      }}>
      <div className="panel-controls">
        <button type="button" className="secondary" onClick={() => dialog.current?.close()}>Close</button>
      </div>
      <h2 id="badge-title">{memberName(member)}’s badges</h2>
      {error ? <p role="alert">{error}</p> : !completed ? <p role="status">Loading badges…</p> : (
        <>
          <p>{completed.filter(id => levels.some(item => item.id === id)).length} of {levels.length} earned</p>
          <ol className="badge-slots">
            {levels.map(item => {
              const earned = completed.includes(item.id);
              return (
                <li key={item.id} className={earned ? "earned" : undefined}>
                  <span className="badge-slot-symbol" aria-hidden="true">{earned ? "✓" : "○"}</span>
                  <span>{item.name}</span>
                  <small>{earned ? "Earned" : "Not yet earned"}</small>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </dialog>
  );
}

export default function IslandView({ groupId, name, subject, configurationVersion, onBack, onDetails, onMaterials, onUpload, onConfigure }: {
  groupId: string;
  name: string;
  subject: string;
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
  const insights = useLessonInsights(groupId, level?.lesson ? level.id : undefined);
  const [sourcePages, setSourcePages] = useState<number[]>([]);
  const sourceTrigger = useRef<HTMLButtonElement>(null);
  const [members, setMembers] = useState<Member[]>();
  const [selectedMember, setSelectedMember] = useState<Member>();
  const [progressError, setProgressError] = useState("");
  const [completionBusy, setCompletionBusy] = useState(false);
  const islandTitle = useRef<HTMLHeadingElement>(null);
  const levelTitle = useRef<HTMLHeadingElement>(null);
  const lastLevel = useRef<HTMLButtonElement>(null);
  const topics = configuration?.topics ?? [];
  const levels = topics.length ? topics : [sampleLevel];
  const waitingMembers = members?.filter(member => !topics.some(topic => topic.id === member.last_topic_id));

  async function loadMembers() {
    const result: Member[] = [];
    let cursor: string | null = null;
    do {
      const query: string = cursor ? `?after=${encodeURIComponent(cursor)}` : "";
      const page: MemberPage = await api<MemberPage>(`/groups/${groupId}/members${query}`);
      result.push(...page.members);
      cursor = page.next_cursor;
    } while (cursor);
    return result;
  }

  async function markComplete(topic: Level) {
    setCompletionBusy(true);
    setProgressError("");
    try {
      await api(`/groups/${groupId}/topics/${topic.id}/completion`, "PUT");
      setMembers(await loadMembers());
      closeLevel();
    } catch (failure) {
      setProgressError((failure as Error).message);
    } finally {
      setCompletionBusy(false);
    }
  }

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
    let active = true;
    loadMembers()
      .then(result => { if (active) setMembers(result); })
      .catch(failure => { if (active) setProgressError((failure as Error).message); });
    return () => { active = false; };
  }, [groupId, configurationVersion]);

  useEffect(() => {
    if (level) levelTitle.current?.focus();
    else if (lastLevel.current) lastLevel.current.focus();
  }, [level]);

  function showSource(pages: number[], trigger: HTMLButtonElement) {
    sourceTrigger.current = trigger;
    setSourcePages(pages);
  }

  function closeSource() {
    setSourcePages([]);
    sourceTrigger.current?.focus();
  }

  function closeLevel() {
    setSourcePages([]);
    setLevel(undefined);
  }

  const sourceId = level?.lesson?.sourceMaterialId;
  const chapterPage = level?.lesson?.sourcePage;
  const sourceOpen = Boolean(sourceId && sourcePages.length);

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
            {progressError && !level && <p role="alert">{progressError}</p>}
            {waitingMembers && waitingMembers.length > 0 && (
              <div className="island-arrivals">
                <span>Yet to complete a topic</span>
                <div className="member-markers">
                  {waitingMembers.map(member => (
                    <MemberAvatar key={member.id} member={member} onClick={() => setSelectedMember(member)} />
                  ))}
                </div>
              </div>
            )}
            {error ? <p role="alert">{error}</p> : !configuration ? <p role="status">Loading island…</p> : (
              <>
                {levels[0] === sampleLevel && <p>Configure topics for this group to replace the sample level.</p>}
                <div className="island-route">
                  <ol className="island-levels" aria-label="Island topics in course order">
                    {levels.map((item, index) => (
                      <li key={item.id}>
                        <button type="button" className="topic-tile" onClick={event => {
                          lastLevel.current = event.currentTarget;
                          setLevel(item);
                        }}>
                          <span className="topic-tile-number" aria-hidden="true">{index + 1}</span>
                          <span>{item.name}</span>
                        </button>
                        <div className="member-markers">
                          {members?.filter(member => item.id === member.last_topic_id).map(member => (
                            <MemberAvatar key={member.id} member={member} onClick={() => setSelectedMember(member)} />
                          ))}
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      {level && (
        <section className="level-view" aria-labelledby="level-title" onKeyDown={event => {
          if (event.key !== "Escape" || event.defaultPrevented || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (sourceOpen) closeSource();
          else closeLevel();
        }}>
          <div className={sourceOpen ? "level-spread has-source" : "level-spread"}>
            <article className="level-reading">
              <p className="section-label">{name}</p>
              <h1 id="level-title" ref={levelTitle} tabIndex={-1}>
                {sourceId && chapterPage ? (
                  <button type="button" className="source-heading" title="Preview chapter source"
                    onClick={event => {
                    const pages = citedPages(level.lesson?.sections.map(section => section.pages) ?? []);
                    showSource(pages.length ? pages : [chapterPage], event.currentTarget);
                  }}>{level.name}</button>
                ) : level.name}
              </h1>
              {level.lesson ? (
                <div className="source-lesson">
                  <p className="lesson-intro">{level.lesson.summary}</p>
                  {insights.error && <p role="alert">Saved AI notes could not load. {insights.error}</p>}
                  <nav className="lesson-outline" aria-label="Lesson outline">
                    <ol>
                      {level.lesson.sections.map((section, index) => (
                        <li key={section.title}>
                          <button type="button" className="secondary" onClick={() => {
                            const block = document.getElementById(`lesson-section-${index}`);
                            block?.focus({ preventScroll: true });
                            block?.scrollIntoView({ block: "start" });
                          }}>{section.title}</button>
                        </li>
                      ))}
                    </ol>
                  </nav>
                  {level.lesson.sections.map((section, index) => (
                    <section className="lesson-block" key={section.title} id={`lesson-section-${index}`} tabIndex={-1}>
                      <h2>{sourceId && section.sourcePage ? (
                        <button type="button" className="source-heading" title="Preview this section’s source"
                          onClick={event => {
                            const pages = citedPages([section.pages]);
                            showSource(pages.length ? pages : [section.sourcePage!], event.currentTarget);
                          }}>{section.title}</button>
                      ) : section.title}</h2>
                      <p className="lesson-source">Lecture notes · pp. {section.pages}</p>
                      <LessonTutor section={section.title} equation={section.equation} ask={insights.ask}
                        notes={insights.notes.filter(note => note.section === section.title)}>
                        <p><MathText text={section.body} /></p>
                        {section.equation && <LessonMath latex={section.equation} display />}
                        <p className="lesson-takeaway"><MathText text={section.takeaway} /></p>
                      </LessonTutor>
                    </section>
                  ))}
                  {level.lesson.questions?.length ? (
                    <LessonQuiz key={level.id} questions={level.lesson.questions} />
                  ) : <section className="lesson-block lesson-check" aria-label="Self-check">
                    <h2>Self-check</h2>
                    <p>{level.lesson.check.question}</p>
                    <details>
                      <summary>Reveal answer</summary>
                      <p>{level.lesson.check.answer}</p>
                    </details>
                  </section>}
                </div>
              ) : <p>Level content will appear here when the study engine is connected.</p>}
              {level !== sampleLevel && members?.some(member => member.id === subject) && (
                <button type="button" disabled={completionBusy} onClick={() => void markComplete(level)}>
                  {completionBusy ? "Saving…" : "Mark complete"}
                </button>
              )}
              {progressError && <p role="alert">{progressError}</p>}
            </article>
            {sourceId && sourcePages.length > 0 && (
              <Suspense fallback={<p role="status">Loading source viewer…</p>}>
                <LessonSource groupId={groupId} materialId={sourceId} pages={sourcePages} onClose={closeSource} />
              </Suspense>
            )}
          </div>
          <button type="button" className="secondary level-minimap" onClick={closeLevel}>
            <span className="island-land" aria-hidden="true"><span /></span>
            <span>Back to island</span>
          </button>
        </section>
      )}
      {selectedMember && <BadgeDialog key={selectedMember.id} member={selectedMember} groupId={groupId}
        levels={topics} onClose={() => setSelectedMember(undefined)} />}
    </>
  );
}
