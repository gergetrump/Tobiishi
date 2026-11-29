/* The signed-out screen: the hex hero (front hex = sign in, hex behind = create an account). Choosing a hex grows the
 * scene into a calm backdrop and shows the matching card from `formArea()`; Back shrinks it again. */
import { useEffect, useRef } from "react";
import type { HeroTarget } from "../hero/mountHero";
import { useHero } from "../hero/HeroBackdrop";
import type { Screen } from "./amplify";
import { AuthCard, type AuthCardProps } from "./AuthCard";

type Props = Omit<AuthCardProps, "onBack">;

/** The hex a screen belongs to; screens such as "verify" stay on whichever hex is grown. */
const targetOf = (screen: Screen): HeroTarget | null => screen === "signup" ? "signup" : screen === "login" ? "login" : null;

export function HeroAuth(props: Props) {
  const { screen, go } = props;
  const hero = useHero();
  const { handle, failed, grown, setGrown, activate } = hero;
  const picking = useRef(false);

  useEffect(() => { activate(); }, [activate]);

  // A hex was chosen: show its screen, bounce and grow, then the card appears.
  useEffect(() => {
    if (!handle) return;
    return handle.on(event => {
      if (event.type !== "choose" || picking.current || grown) return;
      picking.current = true;
      go(event.target);
      handle.growInto(event.target)
        .then(() => setGrown(event.target))
        .finally(() => { picking.current = false; });
    });
  }, [handle, grown, go, setGrown]);

  // Switching between sign in and create an account inside the card moves the grown island to the other hex.
  useEffect(() => {
    const wanted = targetOf(screen);
    if (!handle || !grown || !wanted || wanted === grown) return;
    let current = true;
    handle.growInto(wanted).then(() => { if (current) setGrown(wanted); });
    return () => { current = false; };
  }, [handle, screen, grown, setGrown]);

  async function back() {
    if (!handle) return;
    const was = grown;
    setGrown(null);
    go("login");
    await handle.shrinkBack();
    // Keyboard users land on the hex they came from, unless they already moved focus during the shrink.
    const active = document.activeElement;
    if (active && active !== document.body) return;
    document.querySelectorAll<HTMLButtonElement>("button.tbh-hex")[was === "signup" ? 1 : 0]?.focus();
  }

  if (!handle) return <p className="hero-loading" role="status">Loading…</p>;
  // Without the scene there are no hexes to pick: show the card straight away.
  if (!failed && !grown) {
    // Messages such as "You’re signed out." or "Your session expired." have no card to live in yet.
    const message = props.error || props.notice;
    return message ? <p className="hero-loading hero-notice" role={props.error ? "alert" : "status"}>{message}</p> : null;
  }
  return <AuthCard {...props} onBack={failed ? undefined : back} />;
}
