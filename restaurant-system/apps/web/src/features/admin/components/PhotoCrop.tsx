/**
 * Crop-to-4:3 step for dish photos. Drag (or use the arrow keys) to move the photo, slide to zoom.
 * The browser then draws the crop at 960x720 and 480x360 and encodes WebP, which the server checks
 * and stores (sharp could not be installed for server-side resizing).
 */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Button } from '@/components/ui';
import { Modal } from './AdminUi';

export const CROP_SIZES = { large: [960, 720], small: [480, 360] } as const;
const ASPECT = 4 / 3;

export interface Crop {
  /** Zoom: 1 = the photo just covers the 4:3 frame. */
  zoom: number;
  /** Centre of the crop in the photo, 0..1 on each axis. */
  cx: number;
  cy: number;
}

/** The source rectangle (in photo pixels) for a crop, kept inside the photo. Exported for tests. */
export function cropRect(width: number, height: number, crop: Crop): { sx: number; sy: number; sw: number; sh: number } {
  // Largest 4:3 rectangle that fits the photo, then shrink by zoom.
  let sw = Math.min(width, height * ASPECT);
  let sh = sw / ASPECT;
  sw /= crop.zoom;
  sh /= crop.zoom;
  const sx = Math.min(Math.max(crop.cx * width - sw / 2, 0), width - sw);
  const sy = Math.min(Math.max(crop.cy * height - sh / 2, 0), height - sh);
  return { sx, sy, sw, sh };
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function render(img: HTMLImageElement, crop: Crop, [w, h]: readonly [number, number]): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  const { sx, sy, sw, sh } = cropRect(img.naturalWidth, img.naturalHeight, crop);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, w, h);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/webp', 0.86));
}

/** Both sizes as base64 WebP, or null when this browser can't encode WebP. */
export async function cropToWebp(img: HTMLImageElement, crop: Crop): Promise<{ large: string; small: string } | null> {
  const [large, small] = await Promise.all([render(img, crop, CROP_SIZES.large), render(img, crop, CROP_SIZES.small)]);
  if (!large || !small || large.type !== 'image/webp' || small.type !== 'image/webp') return null;
  return { large: await toBase64(large), small: await toBase64(small) };
}

export function PhotoCrop({ file, onCancel, onDone }: { file: File | null; onCancel: () => void; onDone: (img: HTMLImageElement, crop: Crop) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, cx: 0.5, cy: 0.5 });
  const drag = useRef<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setImg(null);
    setCrop({ zoom: 1, cx: 0.5, cy: 0.5 });
    if (!file) return;
    const next = URL.createObjectURL(file);
    setUrl(next);
    const image = new Image();
    image.onload = () => setImg(image);
    image.src = next;
    return () => URL.revokeObjectURL(next);
  }, [file]);

  const rect = img ? cropRect(img.naturalWidth, img.naturalHeight, crop) : null;
  const move = (dx: number, dy: number) => setCrop((c) => ({ ...c, cx: Math.min(1, Math.max(0, c.cx + dx)), cy: Math.min(1, Math.max(0, c.cy + dy)) }));

  function onPointerDown(e: PointerEvent) {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, cx: crop.cx, cy: crop.cy };
  }
  function onPointerMove(e: PointerEvent) {
    if (!drag.current || !img || !rect || !frame.current) return;
    const scale = rect.sw / frame.current.clientWidth; // photo px per screen px
    const dx = ((drag.current.x - e.clientX) * scale) / img.naturalWidth;
    const dy = ((drag.current.y - e.clientY) * scale) / img.naturalHeight;
    setCrop((c) => ({ ...c, cx: Math.min(1, Math.max(0, drag.current!.cx + dx)), cy: Math.min(1, Math.max(0, drag.current!.cy + dy)) }));
  }
  function onKey(e: KeyboardEvent) {
    const step = e.shiftKey ? 0.1 : 0.02;
    const keys: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (keys[e.key]) {
      e.preventDefault();
      move(...keys[e.key]);
    }
  }

  return (
    <Modal
      open={file !== null}
      title="Crop the photo"
      description="Dish photos are shown at 4:3. Drag or use the arrow keys to move, and zoom to frame the dish."
      onClose={onCancel}
      footer={
        <>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button disabled={!img} onClick={() => img && onDone(img, crop)}>
            Use this photo
          </Button>
        </>
      }
    >
      <div
        ref={frame}
        tabIndex={0}
        role="img"
        aria-label="Photo crop area. Use the arrow keys to move the photo."
        onKeyDown={onKey}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        className="relative aspect-[4/3] w-full cursor-move touch-none overflow-hidden rounded border border-border bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
        data-testid="crop-frame"
      >
        {img && rect && url && (
          <img
            src={url}
            alt=""
            draggable={false}
            className="absolute max-w-none select-none"
            style={{
              width: `${(img.naturalWidth / rect.sw) * 100}%`,
              left: `${(-rect.sx / rect.sw) * 100}%`,
              top: `${(-rect.sy / rect.sh) * 100}%`,
            }}
          />
        )}
        <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3" aria-hidden="true">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} className="border border-white/30" />
          ))}
        </div>
      </div>
      <label className="mt-4 block text-sm font-medium text-ink">
        Zoom
        <input type="range" min={1} max={3} step={0.05} value={crop.zoom} onChange={(e) => setCrop((c) => ({ ...c, zoom: Number(e.target.value) }))} className="mt-2 block w-full accent-orange-600" />
      </label>
    </Modal>
  );
}
