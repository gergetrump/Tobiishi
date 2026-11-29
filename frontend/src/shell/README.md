# App shell

The signed-in app around the hex map. `App.tsx` composes `auth/AuthFlow` (Cognito screens, session) with `AppShell`.

## Files

| File | Purpose | Owner |
| --- | --- | --- |
| `../auth/amplify.ts` | Amplify setup, titles, error table, `sessionClaims` | shell |
| `../auth/AuthFlow.tsx` | Session and the sign-in logic; the screens are cards over the hero (`AuthCard`, `HeroAuth`); renders the signed-in app | shell |
| `../auth/authClient.ts` | `AuthClient` seam (Amplify by default; dev-only mock `mockAuthClient.ts` for `?mock=1&auth=1`) | forms lane |
| `AppShell.tsx` | Onboarding gate, map, pages over the map, Escape and focus return | shell |
| `MapScreen.tsx` | Mounts `mountMap` full-viewport, feeds it from the session API (`createMapApi({ subject })`, built once per signed-in user in `AppShell`), loading / error / empty states, renders the slots | shell |
| `transitions.ts` | Animation hooks between screens (instant defaults) | shell |
| `transitions.impl.ts`, `transitionCover.ts` | The installed transitions: landing scene to map, settings dip, unfog pop, `tobiishi:unfog` listener | transitions lane |
| `useMapEvents.ts` | `useMapEvents(handle, cb, types?)`: the map's event bus for slots | shell |
| `theme.css` | `--map-*` tokens (cream card look of the map UI) for everything drawn over the map | shared, add tokens only |
| `shell.css` | Shell layout | shell |
| `views/SettingsView.tsx` | Page behind the cog: profile, study groups, sign-out | shell |
| `slots/EdgeUi.tsx` | Controls on the screen edges (placeholder: settings cog) | edge-ui lane |
| `slots/AvatarLayer.tsx` | Member pins, tags, hover cards | avatars lane |
| `slots/DropZoneLayer.tsx` | Drag PDFs onto an island to add them to that course (scrim, island label, upload tray); files in `slots/dropzone/` | drop-zone lane |
| `slots/MaterialPicker.tsx` | "Add files" control with the course's materials, for settings: `<MaterialPicker api={api} islands={input.islands} islandId?={id} />` | drop-zone lane |
| `slots/GenerationLayer.tsx` | "Generate" on `known` topics, job progress | generation lane |
| `slots/OnboardingFlow.tsx` | Steps before the map over the hero: profile, PDFs, create or join a group (`../onboarding/`) | onboarding-forms lane |

## Slot contract

```ts
EdgeUi({ handle: MapHandle, input: MapInput, onOpenSettings(): void })
AvatarLayer({ handle: MapHandle, input: MapInput, api: MapApi })
DropZoneLayer({ handle: MapHandle, input: MapInput, api: MapApi })
GenerationLayer({ handle: MapHandle, input: MapInput, api: MapApi })
OnboardingFlow({ claims: Claims, api: MapApi, hasInvite: boolean, onDone(result?: { clearInvite?: boolean }): void, onSignOut?(): void, busy?: boolean })
```

- `MapScreen` renders the four map slots only once the map is mounted, inside `.shell-layers` (`position: absolute; inset: 0; pointer-events: none`). Buttons, links and form controls inside it get `pointer-events: auto`; mark any other element that needs the pointer with `data-interactive`. The engine's own zoom buttons sit top right and its topic card bottom left; the cog is top left.
- `handle` is replaced when the map remounts (e.g. after the last island is left and a new one appears); depend on it in effects. Subscribe to events with `useMapEvents`, never keep a handle in module state.
- `input` is the data currently shown. Change data only through `api`; the API's `subscribe` delivers the new `MapInput` and `MapScreen` calls `handle.update()`. Do not call `handle.update()` from a slot.
- `OnboardingFlow` calls `onDone()` once the user has a name and a group (or skipped the group step); until then the shell shows only the onboarding. Returning users with both skip it. `?mock=1&auth=1` (dev builds) runs the sign-in and onboarding screens against an in-memory auth mock: confirm and reset code `123456`.
- Pages over the map (settings, profile, study groups) are opened by the shell. Escape or "Back to map" returns to the map and focuses the element that opened the page.

## Rules for parallel lanes

Each lane edits only its own slot file(s) and new files it adds next to them (e.g. `slots/edge-ui/…`). Changes to `AppShell.tsx`, `MapScreen.tsx`, the slot props or `src/map/*` go through the shell owner, so the lanes merge without conflicts. Add new tokens to `theme.css` at the end, with a lane prefix comment.

## Running without a backend

`?mock=1` (dev builds only; production builds ignore it and do not contain the mock) uses the offline mock map API. Without `VITE_COGNITO_*` it also opens the shell with a local mock user (no sign-in). The existing profile and study-group screens still call the real backend and show "Sign in again to continue." in that mode. `?mock=1&mockReset=1` starts from the mock seed; mock changes persist in localStorage.
