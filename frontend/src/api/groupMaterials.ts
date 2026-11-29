// Direct-to-S3 upload of a group material (PDF up to 50 MiB), shared by the materials panel and the map API.
import { api } from "./client";

export const maxUploadSize = 50 * 1024 * 1024;
export type MaterialKind = "lecture" | "exercise" | "exam";
export type SignedUpload = { url: string; fields: Record<string, string> };
export type UploadProgress = { label: string; percent?: number };

export function fileError(file: File): string {
  if (file.size > maxUploadSize) {
    return `${file.name} is ${(file.size / 1024 / 1024).toFixed(1)} MiB. The upload limit is 50 MiB.`;
  }
  return file.size ? "" : "Choose a nonempty PDF.";
}

export function uploadToS3(ticket: SignedUpload, file: File, progress: (state: UploadProgress) => void) {
  return new Promise<void>((resolve, reject) => {
    const form = new FormData();
    for (const [key, value] of Object.entries(ticket.fields)) form.append(key, value);
    form.append("file", file);

    const request = new XMLHttpRequest();
    request.open("POST", ticket.url);
    request.timeout = 15 * 60 * 1000;
    request.upload.onprogress = event => {
      const percent = event.lengthComputable ? Math.min(100, Math.floor(event.loaded / event.total * 100)) : undefined;
      progress({ label: "Uploading to S3…", percent });
    };
    request.upload.onload = () => progress({ label: "Waiting for S3 to confirm the upload…" });
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        resolve();
      } else if (request.status === 413 || request.responseText.includes("<Code>EntityTooLarge</Code>")) {
        reject(new Error("S3 rejected the file size. Choose a PDF of 50 MiB or less."));
      } else {
        reject(new Error(`S3 couldn’t accept the upload (HTTP ${request.status}). Try again.`));
      }
    };
    request.onerror = () => reject(new Error("The upload connection failed. Try again."));
    request.ontimeout = () => reject(new Error("The upload timed out. Try again on a faster connection."));
    request.send(form);
  });
}

/** Prepare, upload and finalize one material. Reuse `requestId` when retrying the same file. Returns the material ID. */
export async function uploadGroupMaterial(groupId: string, file: File, kind: MaterialKind, requestId: string,
  progress: (state: UploadProgress) => void, request: typeof api = api): Promise<string> {
  const problem = fileError(file);
  if (problem) throw new Error(problem);
  const path = `/groups/${groupId}/materials`;
  progress({ label: "Preparing upload…" });
  const { id, upload } = await request<{ id: string; upload: SignedUpload | null }>(`${path}/uploads`, "POST", {
    request_id: requestId, filename: file.name, kind, size_bytes: file.size,
  });
  if (upload) {
    progress({ label: "Uploading to S3…", percent: 0 });
    await uploadToS3(upload, file, progress);
  }
  progress({ label: "Verifying file and adding it to the explorer…" });
  await request(`${path}/uploads/${id}/complete`, "POST");
  return id;
}
