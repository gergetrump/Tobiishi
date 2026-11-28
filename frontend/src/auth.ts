import { InMemoryWebStorage, UserManager, WebStorageStateStore } from "oidc-client-ts";

const authority = import.meta.env.VITE_COGNITO_AUTHORITY;
const clientId = import.meta.env.VITE_COGNITO_CLIENT_ID;
const domain = import.meta.env.VITE_COGNITO_DOMAIN;
const landingUrl = new URL("/", window.location.origin).href;

export const auth = authority && clientId && domain
  ? new UserManager({
      authority,
      client_id: clientId,
      redirect_uri: landingUrl,
      response_type: "code",
      scope: "openid email",
      automaticSilentRenew: false,
      monitorSession: false,
      stateStore: new WebStorageStateStore({ store: window.sessionStorage }),
      userStore: new WebStorageStateStore({ store: new InMemoryWebStorage() }),
    })
  : null;

export async function signOut() {
  if (!auth) return;

  await auth.removeUser();
  const url = new URL("/logout", domain);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("logout_uri", landingUrl);
  window.location.assign(url);
}
