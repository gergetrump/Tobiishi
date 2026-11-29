# Map Component Translator

Use this file as a prompt for the agent that has access to your local island generator. Give it access to both the generator and the Tobiishi checkout. The generator may keep its current rendering technology.

## Task for the implementation agent

Inspect the local generator and Tobiishi before editing. Integrate the generator as the visual renderer for the signed-in study map. Deliver working React/TypeScript integration code in this repo, along with any source assets and dependencies it actually needs. Keep the standalone prototype pages available as design references. Start from a feature branch based on the latest branch containing this handoff, following `AGENTS.md` for the eventual PR.

The app uses one URL. The top bar, account menu, and app panels already work. Preserve those flows and replace the temporary island silhouettes and topic tiles. If the generator currently draws an entire standalone page, extract its renderer into an element that can mount inside the existing map region. Keep camera and drawing state in the renderer. Keep authentication, requests, selection state, uploads, progress writes, and overlays in the React app.

## Code to inspect

| Existing code | What it owns |
| --- | --- |
| [Workspace in App.tsx](frontend/src/App.tsx) | Top bar, profile onboarding, create/join overlays, Escape and focus handling. |
| [Groups.tsx](frontend/src/features/groups/Groups.tsx) | Group list, selected island ID, empty/loading/error views, and callbacks that open group overlays. Replace the `map-islands` overview markup here. |
| [IslandView.tsx](frontend/src/features/groups/IslandView.tsx) | Configuration and roster loading, temporary `island-zoom`/topic route, island action icons, level view, minimap and badge dialog. Replace the map drawing here while retaining the existing controls and data flows. |
| [GroupConfiguration.tsx](frontend/src/features/groups/GroupConfiguration.tsx) and [GroupMembers.tsx](frontend/src/features/groups/GroupMembers.tsx) | Configuration and member data types. |
| [landing.css](frontend/src/landing.css) | The full-width `map-layout` and `map-water`, overlay stacking, and temporary drawing styles. Remove obsolete rendering CSS once the replacement is wired. |
| [Authenticated API helper](frontend/src/api/client.ts) | Same-origin requests with the existing Cognito session. |

## Translate generator inputs to app data

The props below describe the boundary. Adapt naming to the existing generator if that keeps the integration simpler.

```ts
type Island = { id: string; name: string };
type Topic = { id: string; name: string };
type MemberMarker = {
  id: string;
  name: string;
  avatarUrl: string;
  topicId: string | null; // null means the island's arrival area
};

type MapInput = {
  islands: readonly Island[];
  selectedIslandId: string | null;
  topics: readonly Topic[]; // selected island only, in saved order
  members: readonly MemberMarker[]; // selected island only
  interactive: boolean;
  onIslandSelect: (id: string) => void;
  onTopicSelect: (id: string) => void;
  onMemberSelect: (id: string) => void;
};
```

- Use `GET /api/groups` for the signed-in user's islands. Each group exposes `id`, `name`, and `owner_sub`. Key layout and callbacks by the group ID. Keep island placement stable if the input is unchanged.
- Read `GET /api/groups/{group_id}/configuration` for the focused island. Its `topics` array contains stable IDs in the owner's saved order. Place each topic label in the center of one projected hex tile. Draw exactly the consecutive links `topics[i].id → topics[i + 1].id`. Reordering a topic updates the path. Other terrain tiles may be decorative.
- The paginated `GET /api/groups/{group_id}/members?after=…` returns `{ members, next_cursor }`. Member rows contain `id`, `display_name`, `picture`, `is_owner`, and `last_topic_id`. Fetch all pages through the app. Use the existing fallback avatar when the picture is absent. Cluster multiple members sharing a topic so each avatar remains individually selectable. Place members with no current `last_topic_id` in the arrival area.
- Use the existing badge dialog when a marker is selected. It fetches `GET /api/groups/{group_id}/members/{user_sub}/progress` and renders one slot per configured topic based on `completed_topic_ids`. Keep unearned slots visible. The existing **Mark complete** action calls `PUT /api/groups/{group_id}/topics/{topic_id}/completion` for the signed-in user and refreshes positions. Keep both progress requests outside the renderer.

## Interaction requirements

1. **Overview.** Fill the available area below the top bar. Render one island per group over the water and retain the app's empty-state create/join prompt. Resize with the container on desktop and mobile.
2. **Island.** Selecting an island animates the camera toward its geometry and reveals its isometric hex tiles and ordered topic path. **All islands** restores the overview. Keep **Group details**, cog, chest, and **+** actions connected to their existing app callbacks.
3. **Level.** Activating a topic uses the existing full-page level content on the same URL. Provide a bottom-right map thumbnail or renderer snapshot that returns to the same focused island and camera when activated. Preserve Escape and focus restoration.
4. **Overlays.** Keep the map visible beneath profile, create/join, configuration, materials, and badge overlays. Disable map input while an app panel or badge dialog is active. Keep avatar activation independent from topic activation.
5. **Input and lifecycle.** Support pointer, touch, and keyboard activation. For a canvas or WebGL renderer, provide equivalent accessible DOM controls for islands, topics and avatars, and retain visible focus. Respect reduced motion. Use container bounds for resize and remove listeners, observers, animation frames and renderer resources on unmount. Keep CSS and assets scoped to the map.

## Acceptance checks

- Run the frontend build from the repo root with `npm ci --prefix frontend` and `npm run build --prefix frontend` on Node 22.
- On a signed-in test environment, check a user with no groups, then with two groups. Open an island with at least three topics and verify the ordered path, zoom, topic selection, and return from the minimap. Reorder or remove a topic and verify the map follows the saved configuration.
- With two accounts in one group, complete a topic and reopen the island from the second account. Verify the avatar position, the badge overlay's earned and unearned slots, the arrival area, and Escape behavior.
- Check mobile touch, keyboard-only navigation, and resizing with an overlay open. Confirm app navigation stays on the root URL. Record results and any assets or dependencies added in the work log.
