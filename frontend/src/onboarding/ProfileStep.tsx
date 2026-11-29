/* Step 1: display name and an optional profile picture. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import placeholder from "../assets/default-avatar.png";
import { AvatarCropper } from "./AvatarCropper";
import { cropToDataUrl, loadPicture, type Crop } from "./avatar";

export const maxNameLength = 120;

export function ProfileStep({ initialName, initialPicture, busy, error, onSave }: {
  initialName: string;
  /** Saved picture (JPEG data URL) or "". */
  initialPicture: string;
  busy: boolean;
  error: string;
  onSave(displayName: string, picture: string): void;
}) {
  const [name, setName] = useState(initialName);
  const [picture, setPicture] = useState(initialPicture);
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [pictureProblem, setPictureProblem] = useState("");
  const [imageKey, setImageKey] = useState(0);
  const [reading, setReading] = useState(false);
  const crop = useRef<Crop>({ zoom: 1, cx: 0, cy: 0 });
  const fileInput = useRef<HTMLInputElement>(null);
  const trimmed = name.trim();

  useEffect(() => () => image?.close(), [image]);

  async function choose(file: File | undefined) {
    if (!file) return;
    setPictureProblem("");
    setReading(true);
    try {
      setImage(await loadPicture(file));
      setImageKey(key => key + 1);
    } catch (failure) {
      setPictureProblem((failure as Error).message);
    } finally {
      setReading(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !trimmed) return;
    let finalPicture = picture;
    if (image) {
      try { finalPicture = cropToDataUrl(image, crop.current); }
      catch (failure) { setPictureProblem((failure as Error).message); return; }
    }
    onSave(trimmed, finalPicture);
  }

  return (
    <form className="hero-form" onSubmit={submit} noValidate>
      <p className="hero-card-lead">Tell your study group who you are.</p>
      <label>
        Display name
        <input value={name} maxLength={maxNameLength} autoComplete="nickname" required aria-required="true"
          aria-invalid={!trimmed && name.length > 0} disabled={busy}
          onChange={event => setName(event.target.value)} />
      </label>
      <div className="ob-photo">
        <p className="ob-label">Profile picture <small>(optional)</small></p>
        {image ? (
          <>
            <AvatarCropper key={imageKey} image={image}
              onCrop={next => { crop.current = next; }} />
            <button type="button" className="hero-btn link" disabled={busy} onClick={() => setImage(null)}>Cancel the new photo</button>
          </>
        ) : (
          <div className="ob-photo-row">
            <img src={picture.startsWith("data:image/jpeg;base64,") ? picture : placeholder} width={72} height={72}
              alt={picture ? "Your profile photo" : "No photo yet: your initials or a default picture will be used"} />
            <div className="ob-photo-buttons">
              <button type="button" className="hero-btn" disabled={busy || reading} onClick={() => fileInput.current?.click()}>
                {picture ? "Choose another photo" : "Choose a photo"}
              </button>
              {picture && <button type="button" className="hero-btn link" disabled={busy} onClick={() => setPicture("")}>Remove photo</button>}
            </div>
          </div>
        )}
        <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" hidden tabIndex={-1}
          onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; void choose(file); }} />
        {!image && !picture && <small>No photo? Your initials will be used.</small>}
        {reading && <p className="hero-msg busy" role="status">Reading the photo…</p>}
        {pictureProblem && <p className="hero-msg error" role="alert">{pictureProblem}</p>}
      </div>
      <button type="submit" className="hero-btn primary" disabled={busy || !trimmed}>
        {busy ? "Saving…" : image || picture ? "Save and continue" : "Continue without a photo"}
      </button>
      <div aria-live="polite">{error && <p className="hero-msg error" role="alert">{error}</p>}</div>
    </form>
  );
}
