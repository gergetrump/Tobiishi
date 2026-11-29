/* The solid cream card that carries a form over the hero scene, placed from the scene's `formArea()`. The heading
 * takes focus when the card appears or `focusKey` changes (a new step or screen), unless `focusFirstField` applies. */
import { useEffect, useRef, type ReactNode } from "react";
import { useFormArea } from "./HeroBackdrop";
import "./heroCard.css";

export function HeroCard({ title, titleId, focusKey, focusFirstField = false, onEscape, eyebrow, children }: {
  title: string;
  titleId: string;
  /** Changes when the card shows something new; the heading is focused then (and on first show unless `focusFirstField`). */
  focusKey: string;
  /** On first show focus the first form field instead of the heading. */
  focusFirstField?: boolean;
  onEscape?: () => void;
  /** Small line above the heading, e.g. the step indicator. */
  eyebrow?: ReactNode;
  children: ReactNode;
}) {
  const area = useFormArea();
  const card = useRef<HTMLElement>(null);
  const first = useRef(true);

  useEffect(() => {
    const isFirst = first.current;
    first.current = false;
    const field = card.current?.querySelector<HTMLElement>("input:not([type=hidden]):not([disabled]), textarea:not([disabled])");
    if (isFirst && focusFirstField && field) field.focus();
    else card.current?.querySelector<HTMLElement>(`#${titleId}`)?.focus();
  }, [focusKey]);

  return (
    <div className="hero-card-host" style={{ left: area.x, top: area.y, width: area.width, height: area.height }}>
      <section ref={card} className="hero-card" aria-labelledby={titleId}
        onKeyDown={event => {
          if (event.key === "Escape" && onEscape && !event.defaultPrevented && !event.nativeEvent.isComposing) {
            event.preventDefault();
            onEscape();
          }
        }}>
        {eyebrow && <p className="hero-card-eyebrow">{eyebrow}</p>}
        <h2 id={titleId} tabIndex={-1} className="hero-card-title">{title}</h2>
        {children}
      </section>
    </div>
  );
}
