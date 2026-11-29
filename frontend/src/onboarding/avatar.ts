/* Profile picture handling: validation, a square crop (zoom and position), and a small JPEG data URL for the profile
 * document. The size matches Profile.tsx (256 px, JPEG 0.8), well under the backend's 256 KiB document limit. */

export const pictureSize = 256;
export const maxPictureBytes = 10 * 1024 * 1024;
const types = ["image/jpeg", "image/png", "image/webp"];

export interface Crop {
  /** 1 = the largest centred square; larger zooms in. */
  zoom: number;
  /** Centre of the crop in image pixels. */
  cx: number;
  cy: number;
}

export function pictureError(file: File): string {
  if (!types.includes(file.type) || file.size > maxPictureBytes) return "Choose a JPEG, PNG, or WebP image of up to 10 MiB.";
  return "";
}

/** Decode a chosen image; rejects with a message a person can act on (broken, unsupported or huge files). */
export async function loadPicture(file: File): Promise<ImageBitmap> {
  const problem = pictureError(file);
  if (problem) throw new Error(problem);
  try {
    const bitmap = await createImageBitmap(file);
    if (!bitmap.width || !bitmap.height) { bitmap.close(); throw new Error("empty"); }
    return bitmap;
  } catch {
    throw new Error("That image couldn’t be read. Try a different JPEG, PNG, or WebP photo.");
  }
}

export const cropSide = (image: { width: number; height: number }, zoom: number) => Math.min(image.width, image.height) / zoom;

/** Keep the crop square inside the image. */
export function clampCrop(image: { width: number; height: number }, crop: Crop): Crop {
  const half = cropSide(image, crop.zoom) / 2;
  return {
    zoom: crop.zoom,
    cx: Math.min(image.width - half, Math.max(half, crop.cx)),
    cy: Math.min(image.height - half, Math.max(half, crop.cy)),
  };
}

export function drawCrop(canvas: HTMLCanvasElement, image: ImageBitmap, crop: Crop, size: number) {
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser could not resize the photo.");
  const side = cropSide(image, crop.zoom);
  context.fillStyle = "#fff";
  context.fillRect(0, 0, size, size);
  context.drawImage(image, crop.cx - side / 2, crop.cy - side / 2, side, side, 0, 0, size, size);
}

/** The cropped square as a `data:image/jpeg;base64,…` URL. */
export function cropToDataUrl(image: ImageBitmap, crop: Crop): string {
  const canvas = document.createElement("canvas");
  drawCrop(canvas, image, clampCrop(image, crop), pictureSize);
  for (const quality of [0.8, 0.65, 0.5]) {
    const url = canvas.toDataURL("image/jpeg", quality);
    if (url.length < 120_000) return url;
  }
  return canvas.toDataURL("image/jpeg", 0.4);
}
