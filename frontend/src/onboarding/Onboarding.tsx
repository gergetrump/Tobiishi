/* Onboarding over the hex hero: profile (name and picture), existing PDFs, then a study group (create or join).
 * Returning users who already have a name and a group go straight to the map. Reloading resumes at the first
 * incomplete step, because progress is read from the saved profile and the user's groups. */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Claims } from "../auth/amplify";
import { useHero } from "../hero/HeroBackdrop";
import { HeroCard } from "../hero/HeroCard";
import type { MapApi, MapProfile, StudyGroup } from "../map";
import { transitions } from "../shell/transitions";
import { CourseStep } from "./CourseStep";
import { clearInviteFromUrl } from "./invite";
import { MaterialsStep } from "./MaterialsStep";
import { ProfileStep } from "./ProfileStep";
import "./onboarding.css";

export interface OnboardingProps {
  claims: Claims;
  api: MapApi;
  hasInvite: boolean;
  /** Called once the user is ready for the map. `clearInvite`: an invitation in the address bar was used or dropped. */
  onDone(result?: { clearInvite?: boolean }): void;
  onSignOut?(): void;
  busy?: boolean;
}

type Step = 1 | 2 | 3;
type Load =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "flow"; profile: MapProfile; group?: StudyGroup };

const titles: Record<Step, string> = { 1: "Your profile", 2: "Your materials", 3: "Your course" };
const skipKey = (claims: Claims) => `tobiishi.onboarding.skipped.${String(claims.sub ?? "")}`;
const wasSkipped = (claims: Claims) => { try { return localStorage.getItem(skipKey(claims)) === "1"; } catch { return false; } };

export default function Onboarding({ claims, api, hasInvite, onDone, onSignOut, busy: signingOut }: OnboardingProps) {
  const hero = useHero();
  const { handle, grown, setGrown, active, activate } = hero;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [step, setStep] = useState<Step>(1);
  const [files, setFiles] = useState<File[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [courseReady, setCourseReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const escapeCourse = useRef<() => void>(() => {});
  const leaving = useRef(false);
  // The card goes as soon as the hand-over starts, so the islands sink and the cover comes in on a clear screen.
  const [left, setLeft] = useState(false);
  const heroActive = useRef(active);
  heroActive.current = active;
  const latestHandle = useRef(handle);
  latestHandle.current = handle;

  /** Hand over to the map: the hero scene (if one is showing) leaves through the animation hook first. */
  const toMap = useCallback(async (result?: { clearInvite?: boolean }) => {
    if (leaving.current) return;
    leaving.current = true;
    setLeft(true);
    if (heroActive.current) {
      await transitions.heroToMap(latestHandle.current);
      hero.release();
    }
    if (result?.clearInvite) clearInviteFromUrl();
    onDone(result);
  }, [hero, onDone]);

  // Read progress: is the profile saved, does a group exist?
  useEffect(() => {
    let current = true;
    setLoad({ status: "loading" });
    Promise.all([api.getProfile(), api.listGroups()])
      .then(([profile, groups]) => {
        if (!current) return;
        const named = Boolean(profile.displayName.trim());
        if (named && (groups.length > 0 || wasSkipped(claims))) { void toMap(); return; }
        setStep(named ? 2 : 1);
        setLoad({ status: "flow", profile, group: groups[0] });
      })
      .catch(failure => { if (current) setLoad({ status: "error", message: (failure as Error).message || "We couldn’t load your account." }); });
    return () => { current = false; };
  }, [api, attempt]);

  // An incomplete account needs the scene: mount it, and grow it into the backdrop unless a card already did.
  const needsHero = load.status === "flow" || load.status === "error";
  useEffect(() => { if (needsHero) activate(); }, [needsHero, activate]);
  useEffect(() => {
    if (!needsHero || !handle || grown) return;
    let current = true;
    // Not before the scene has finished its own first reveal: growing straight after mount lets the late reveal
    // bring the two hex labels back on top of the grown island.
    const timer = setTimeout(() => {
      handle.growInto("signup").then(() => { if (current) setGrown("signup"); });
    }, 1600);
    return () => { current = false; clearTimeout(timer); };
  }, [needsHero, handle, grown, setGrown]);

  async function saveProfile(displayName: string, picture: string) {
    if (load.status !== "flow" || saving) return;
    setSaving(true);
    setSaveError("");
    try {
      // Read just before writing: the save replaces the whole document, so other fields (e.g. a bio) must survive.
      let saved: MapProfile;
      try {
        saved = await api.putProfile({ ...(await api.getProfile()), displayName, picture });
      } catch (failure) {
        if (!/changed/i.test((failure as Error).message)) throw failure;
        saved = await api.putProfile({ ...(await api.getProfile()), displayName, picture });
      }
      setLoad({ ...load, profile: saved });
      if (load.group) void toMap(); else setStep(2);
    } catch (failure) {
      setSaveError((failure as Error).message || "We couldn’t save your profile. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  function skipCourse() {
    try { localStorage.setItem(skipKey(claims), "1"); } catch { /* the next sign-in just asks again */ }
    void toMap();
  }

  if (left || leaving.current) return null;
  if (load.status === "loading") return <p className="hero-loading" role="status">Loading your account…</p>;
  if (!handle || !grown) return <p className="hero-loading" role="status">Setting up your space…</p>;

  const signOut = onSignOut && (
    <div className="hero-actions ob-foot">
      <small>Signed in as {String(claims.email ?? "your account")}.</small>
      <button type="button" className="hero-btn link" disabled={signingOut} onClick={onSignOut}>Sign out</button>
    </div>
  );

  if (load.status === "error") {
    return (
      <HeroCard title="We couldn’t load your account" titleId="onboarding-title" focusKey="error">
        <p className="hero-msg error" role="alert">{load.message}</p>
        <div className="hero-actions">
          <button type="button" className="hero-btn primary" onClick={() => setAttempt(count => count + 1)}>Try again</button>
        </div>
        {signOut}
      </HeroCard>
    );
  }

  const cardKey = `${step}${step === 3 && courseReady ? "-uploading" : ""}`;
  return (
    <HeroCard title={titles[step]} titleId="onboarding-title" focusKey={cardKey} focusFirstField={step === 1}
      eyebrow={`${step} of 3`}
      onEscape={step === 2 ? () => setStep(1) : step === 3 ? () => escapeCourse.current() : undefined}>
      {step === 1 && (
        <ProfileStep initialName={load.profile.displayName} initialPicture={load.profile.picture}
          busy={saving} error={saveError} onSave={saveProfile} />
      )}
      {step === 2 && <MaterialsStep files={files} onChange={setFiles} onNext={() => setStep(3)} onBack={() => setStep(1)} />}
      {step === 3 && (
        <CourseStep api={api} files={files} escapeRef={escapeCourse} onGroupReady={() => setCourseReady(true)}
          onBack={() => setStep(2)} onSkip={skipCourse}
          onFinish={(_group, usedInvite) => void toMap(usedInvite || hasInvite ? { clearInvite: true } : undefined)} />
      )}
      {signOut}
    </HeroCard>
  );
}
