import { useEffect, useState, type FormEvent } from "react";
import { api } from "./api/client";
import placeholder from "./assets/default-avatar.png";

type ProfileDocument = { revision: number; document: Record<string, unknown> };
const profilePath = "/me/documents/profile";

function stringField(value: unknown): string {
  return typeof value === "string" ? value : "";
}

async function resizePicture(file: File): Promise<string> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error("Choose a JPEG, PNG, or WebP image of up to 10 MiB.");
  }
  const image = await createImageBitmap(file);
  try {
    const side = Math.min(image.width, image.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("This browser could not resize the photo.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, 256, 256);
    context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 256, 256);
    return canvas.toDataURL("image/jpeg", 0.8);
  } finally {
    image.close();
  }
}

export default function Profile({ onLoad, onSave, hasInvite }: {
  onLoad: (complete: boolean) => void;
  onSave: () => void;
  hasInvite: boolean;
}) {
  const [saved, setSaved] = useState<ProfileDocument>();
  const [draft, setDraft] = useState({ displayName: "", bio: "", picture: "" });
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function load(profile: ProfileDocument) {
    setSaved(profile);
    setDraft({
      displayName: stringField(profile.document.displayName),
      bio: stringField(profile.document.bio),
      picture: stringField(profile.document.picture),
    });
  }

  async function refresh() {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const profile = await api<ProfileDocument>(profilePath);
      load(profile);
      onLoad(Boolean(stringField(profile.document.displayName).trim()));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { void refresh(); }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!saved || !draft.displayName.trim()) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const document = { ...saved.document, ...draft, displayName: draft.displayName.trim() };
      load(await api<ProfileDocument>(profilePath, "PUT", { revision: saved.revision, document }));
      onSave();
      setNotice("Profile saved.");
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const incomplete = saved && !stringField(saved.document.displayName).trim();

  return (
    <section aria-labelledby="profile-title">
      <h2 id="profile-title">{incomplete ? "Complete your profile" : "Your profile"}</h2>
      {incomplete && <p>{hasInvite ? "Save a display name to join your invited study group." : "Enter a display name to continue."} Bio and photo are optional.</p>}
      {saved && (
        <form className="auth-form" onSubmit={save}>
          <label>Display name
            <input required value={draft.displayName} maxLength={120} onChange={event => setDraft({ ...draft, displayName: event.target.value })} />
          </label>
          <label>Bio
            <textarea value={draft.bio} maxLength={1000} onChange={event => setDraft({ ...draft, bio: event.target.value })} />
          </label>
          <img src={draft.picture.startsWith("data:image/jpeg;base64,") ? draft.picture : placeholder}
            alt={draft.picture ? "Your profile photo" : "Default profile photo"} width="96" height="96" />
          <label>Profile picture
            <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={async event => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              setBusy(true);
              setNotice("");
              setError("");
              try {
                const picture = await resizePicture(file);
                setDraft(previous => ({ ...previous, picture }));
              } catch (failure) {
                setError((failure as Error).message || "Could not read that photo.");
              } finally {
                setBusy(false);
              }
            }} />
          </label>
          {draft.picture && <button type="button" disabled={busy} onClick={() => setDraft({ ...draft, picture: "" })}>Remove picture</button>}
          <button disabled={busy || !draft.displayName.trim()}>{incomplete ? (hasInvite ? "Save and join study group" : "Save and continue") : "Save profile"}</button>
        </form>
      )}
      {busy && !saved && <p role="status">Loading profile…</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      <button type="button" disabled={busy} onClick={() => void refresh()}>Reload saved profile</button>
    </section>
  );
}
