/* Slot owned by the onboarding-forms lane: the steps a signed-in user goes through before the map
 * (profile → upload → join or create a group). Placeholder: the existing profile completion view. */
import { useEffect, useState } from "react";
import AccountDetails from "../../AccountDetails";
import type { Claims } from "../../auth/amplify";
import type { MapApi } from "../../map";
import Profile from "../../Profile";

export interface OnboardingFlowProps {
  /** ID token payload of the signed-in user (`sub`, `email`, `email_verified`). */
  claims: Claims;
  /** Data layer: `getProfile`/`putProfile`, `uploadMaterial`, `createGroup`, `acceptInvite`, `listGroups`. */
  api: MapApi;
  /** True when the user arrived with an invite link; the copy and the next step change. */
  hasInvite: boolean;
  /** Call once the profile is complete (a display name is saved); the shell then shows the map. */
  onDone(): void;
}

export default function OnboardingFlow({ claims, api, hasInvite, onDone }: OnboardingFlowProps) {
  // Skip the form when the saved profile already has a display name; on any failure show the form, which reports it.
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    let active = true;
    api.getProfile()
      .then(profile => { if (active && profile.displayName.trim()) onDone(); })
      .catch(() => undefined)
      .finally(() => { if (active) setChecked(true); });
    return () => { active = false; };
  }, [api]);

  return (
    <div className="map-layout">
      <div className="workspace-overlay">
        <div className="workspace-panel" role="region" aria-label="Your profile">
          <AccountDetails claims={claims} />
          {checked
            ? <Profile onLoad={complete => { if (complete) onDone(); }} hasInvite={hasInvite} />
            : <p role="status">Loading profile…</p>}
        </div>
      </div>
    </div>
  );
}
