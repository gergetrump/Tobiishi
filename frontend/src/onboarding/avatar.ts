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

/** Decoding needs about 4 bytes per pixel, so a small file can still be huge in memory (a 20000 x 20000 PNG needs
 * 1.6 GB). Larger images are refused before they are decoded. */
export const maxPicturePixels = 40_000_000;
const headerBytes = 512 * 1024;

/** Width and height read from a JPEG, PNG or WebP header, or null when they cannot be found. No decoding. */
export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const ascii = (at: number, text: string) => text.length + at <= b.length && [...text].every((c, i) => b[at + i] === c.charCodeAt(0));
  if (b.length >= 24 && ascii(1, "PNG")) return { width: view.getUint32(16), height: view.getUint32(20) };
  if (b.length >= 30 && ascii(0, "RIFF") && ascii(8, "WEBP")) {
    if (ascii(12, "VP8X")) return { width: 1 + (b[24] | b[25] << 8 | b[26] << 16), height: 1 + (b[27] | b[28] << 8 | b[29] << 16) };
    if (ascii(12, "VP8L")) {
      const bits = view.getUint32(21, true);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
    }
    if (ascii(12, "VP8 ")) return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    return null;
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let at = 2;
    while (at + 9 < b.length) {
      if (b[at] !== 0xff) { at++; continue; }
      const marker = b[at + 1];
      if (marker === 0xff) { at++; continue; }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { at += 2; continue; }
      const length = view.getUint16(at + 2);
      // Start-of-frame markers (not DHT, JPG, DAC) carry the size.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
      }
      at += 2 + length;
    }
  }
  return null;
}

/** Decode a chosen image; rejects with a message a person can act on (broken, unsupported or huge files). */
export async function loadPicture(file: File): Promise<ImageBitmap> {
  const problem = pictureError(file);
  if (problem) throw new Error(problem);
  const size = imageSize(new Uint8Array(await file.slice(0, headerBytes).arrayBuffer()));
  if (size && size.width * size.height > maxPicturePixels) {
    throw new Error(`That image is too large (${size.width} x ${size.height} pixels). Choose one under ${maxPicturePixels / 1_000_000} megapixels.`);
  }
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
