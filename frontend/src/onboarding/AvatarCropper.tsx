/* Square crop of a chosen photo: drag (or arrow keys) to move, slider (or + and -) to zoom. */
import { useEffect, useRef, useState } from "react";
import { clampCrop, cropSide, drawCrop, type Crop } from "./avatar";

const previewSize = 168;

export function AvatarCropper({ image, onCrop }: { image: ImageBitmap; onCrop(crop: Crop): void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [crop, setCrop] = useState<Crop>(() => ({ zoom: 1, cx: image.width / 2, cy: image.height / 2 }));
  const drag = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    if (canvas.current) drawCrop(canvas.current, image, crop, previewSize);
    onCrop(crop);
  }, [image, crop]);

  const update = (next: Crop) => setCrop(clampCrop(image, next));
  const step = () => cropSide(image, crop.zoom) / 20;

  return (
    <div className="ob-crop">
      <canvas ref={canvas} width={previewSize} height={previewSize} tabIndex={0} role="img"
        aria-label="Photo crop. Drag, or use the arrow keys, to move the photo. Plus and minus zoom."
        style={{ width: previewSize, height: previewSize }}
        onPointerDown={event => { drag.current = { x: event.clientX, y: event.clientY }; event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerMove={event => {
          if (!drag.current) return;
          const unit = cropSide(image, crop.zoom) / previewSize;
          update({ ...crop, cx: crop.cx - (event.clientX - drag.current.x) * unit, cy: crop.cy - (event.clientY - drag.current.y) * unit });
          drag.current = { x: event.clientX, y: event.clientY };
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onKeyDown={event => {
          const move: Record<string, [number, number]> = {
            ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
          };
          if (move[event.key]) {
            event.preventDefault();
            update({ ...crop, cx: crop.cx + move[event.key][0] * step(), cy: crop.cy + move[event.key][1] * step() });
          } else if (event.key === "+" || event.key === "=") update({ ...crop, zoom: Math.min(4, crop.zoom + 0.2) });
          else if (event.key === "-") update({ ...crop, zoom: Math.max(1, crop.zoom - 0.2) });
        }} />
      <label className="ob-zoom">
        Zoom
        <input type="range" min="1" max="4" step="0.05" value={crop.zoom}
          onChange={event => update({ ...crop, zoom: Number(event.target.value) })} />
      </label>
    </div>
  );
}
