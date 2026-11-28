type Claims = Record<string, unknown>;

export default function AccountDetails({ claims }: { claims: Claims }) {
  const identity = typeof claims.email === "string" ? claims.email : String(claims.sub ?? "");
  const groupClaim = claims["cognito:groups"];
  const groups = Array.isArray(groupClaim)
    ? groupClaim.filter((group): group is string => typeof group === "string")
    : [];

  return (
    <>
      <h1 id="landing-title">Your study space</h1>
      <p>Signed in as <strong>{identity}</strong>.</p>
      <dl className="account-details">
        <div>
          <dt>Email verification</dt>
          <dd>{claims.email_verified === true ? "Verified" : "Unverified"}</dd>
        </div>
        <div>
          <dt>Cognito groups</dt>
          <dd>{groups.length ? (
            <ul>{groups.map((group) => <li key={group}>{group}</li>)}</ul>
          ) : "No groups assigned"}</dd>
        </div>
      </dl>
    </>
  );
}
