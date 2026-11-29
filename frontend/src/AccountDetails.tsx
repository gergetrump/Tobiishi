type Claims = Record<string, unknown>;

export default function AccountDetails({ claims }: { claims: Claims }) {
  const identity = typeof claims.email === "string" ? claims.email : String(claims.sub ?? "");

  return (
    <div className="workspace-heading">
      <div>
        <h1 id="landing-title" tabIndex={-1}>Your study space</h1>
        <p>{identity}</p>
      </div>
      <span className="status-chip">{claims.email_verified === true ? "Email verified" : "Email unverified"}</span>
    </div>
  );
}
