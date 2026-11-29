/* Slot owned by the onboarding-forms lane: the steps a signed-in user goes through before the map
 * (profile, existing PDFs, then create or join a study group), drawn over the hex hero. The implementation lives
 * in `src/onboarding/`. */
import type { Claims } from "../../auth/amplify";
import type { MapApi } from "../../map";
import Onboarding from "../../onboarding/Onboarding";

export interface OnboardingFlowProps {
  /** ID token payload of the signed-in user (`sub`, `email`, `email_verified`). */
  claims: Claims;
  /** Data layer: `getProfile`/`putProfile`, `uploadMaterial`, `createGroup`, `acceptInvite`, `listGroups`. */
  api: MapApi;
  /** True when the user arrived with an invite link; the join step is pre-filled. */
  hasInvite: boolean;
  /** Call once the user is ready for the map. `clearInvite` is set when an invitation in the address bar was used or
   * dropped, so the shell must not open the join screen for it. */
  onDone(result?: { clearInvite?: boolean }): void;
  /** Sign-out control inside the card, and whether a sign-out request is running. */
  onSignOut?(): void;
  busy?: boolean;
}

export default function OnboardingFlow(props: OnboardingFlowProps) {
  return <Onboarding {...props} />;
}
