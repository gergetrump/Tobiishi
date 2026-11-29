/* The sign-in screens as one card: the same fields, labels, buttons and messages as before, laid out for the hero. */
import type { FormEvent } from "react";
import { HeroCard } from "../hero/HeroCard";
import { minimumPasswordLength, titles, type Screen } from "./amplify";

export interface AuthCardProps {
  screen: Screen;
  email: string;
  setEmail(value: string): void;
  busy: boolean;
  error: string;
  notice: string;
  hasInvite: boolean;
  onSubmit(event: FormEvent<HTMLFormElement>): void;
  go(next: Screen, message?: string): void;
  onResend(): void;
  /** Back to the two hexes; only offered on the first screens (sign in, create an account). */
  onBack?: () => void;
}

export function AuthCard({ screen, email, setEmail, busy, error, notice, hasInvite, onSubmit, go, onResend, onBack }: AuthCardProps) {
  const needsCode = screen === "verify" || screen === "reset";
  const newPassword = screen === "signup" || screen === "reset" || screen === "temporary";
  const needsPassword = screen === "login" || newPassword;
  const first = screen === "login" || screen === "signup";

  return (
    <HeroCard title={titles[screen]} titleId="auth-card-title" focusKey={screen} focusFirstField
      onEscape={first ? onBack : () => go("login")}>
      {!hasInvite && screen === "login" && <p>Pick up where you left off with your study group.</p>}
      {hasInvite && first && <p>Sign in or create an account to join the study group you were invited to.</p>}
      <form key={screen} className="hero-form" onSubmit={onSubmit}>
        <label>
          Email address
          <input type="email" name="email" autoComplete="username" required
            value={email} onChange={event => setEmail(event.target.value)}
            readOnly={needsCode || screen === "temporary"} disabled={busy} />
        </label>
        {needsCode && (
          <label>
            Email code
            <input name="code" inputMode="numeric" autoComplete="one-time-code" required disabled={busy} />
          </label>
        )}
        {needsPassword && (
          <label>
            {newPassword ? "New password" : "Password"}
            <input type="password" name="password" required disabled={busy}
              autoComplete={newPassword ? "new-password" : "current-password"}
              minLength={newPassword ? minimumPasswordLength : undefined}
              aria-describedby={newPassword ? "password-help" : undefined} />
          </label>
        )}
        {newPassword && <small id="password-help">Use at least {minimumPasswordLength} characters.</small>}
        <button type="submit" className="hero-btn primary" disabled={busy}>
          {screen === "verify" ? "Verify email" : screen === "forgot" ? "Send reset code" : newPassword && screen !== "signup" ? "Save new password" : titles[screen]}
        </button>
      </form>
      <div className="hero-actions">
        {screen === "login" ? (
          <>
            <button type="button" className="hero-btn" disabled={busy} onClick={() => go("signup")}>Create an account</button>
            <button type="button" className="hero-btn" disabled={busy} onClick={() => go("forgot")}>Forgot password?</button>
          </>
        ) : (
          <button type="button" className="hero-btn" disabled={busy} onClick={() => go("login")}>Back to sign in</button>
        )}
        {screen === "verify" && (
          <button type="button" className="hero-btn" disabled={busy} onClick={onResend}>Resend verification code</button>
        )}
        {screen === "reset" && (
          <button type="button" className="hero-btn" disabled={busy} onClick={() => go("forgot")}>Request a new reset code</button>
        )}
      </div>
      {onBack && first && (
        <div className="hero-actions">
          <button type="button" className="hero-btn link" disabled={busy} onClick={onBack}>Back to the islands</button>
        </div>
      )}
      <div aria-live="polite">
        {error && <p className="hero-msg error" role="alert">{error}</p>}
        {notice && <p className="hero-msg notice" role="status">{notice}</p>}
        {busy && <p className="hero-msg busy" role="status">Working…</p>}
      </div>
    </HeroCard>
  );
}
