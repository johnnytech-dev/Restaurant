/**
 * Dish photo picker: checks type and size in the browser (the server checks again, by file
 * signature), shows a preview, uploads, and hands back the stored URL for menu_items.image_url.
 */
import { MENU_IMAGE_MAX_BYTES, MENU_IMAGE_TYPES } from '@studio-cafe/shared';
import { ImagePlus, RefreshCw, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Button, Spinner } from '@/components/ui';
import { resolveImageUrl } from '@/lib/imageUrl';
import { adminApi } from '../services/adminApi';
import { errorMessage } from './AdminUi';
import { cropToWebp, PhotoCrop, type Crop } from './PhotoCrop';

export function validateImageFile(file: File): string | null {
  if (!(MENU_IMAGE_TYPES as readonly string[]).includes(file.type)) return 'Choose a JPG, PNG or WebP image.';
  if (file.size > MENU_IMAGE_MAX_BYTES) return `That image is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 5 MB.`;
  return null;
}

export function ImageUpload({ value, onChange, onBusyChange }: { value: string | null; onChange: (url: string | null) => void; onBusyChange?: (busy: boolean) => void }) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** File waiting in the crop step. */
  const [cropping, setCropping] = useState<File | null>(null);

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  /** Validates, then opens the crop step. */
  function choose(file: File | undefined) {
    if (input.current) input.current.value = '';
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setCropping(file);
  }

  /** Cropped: upload 960 + 480 WebP; browsers that can't make WebP upload the original file instead. */
  async function upload(file: File, img: HTMLImageElement, crop: Crop) {
    setCropping(null);
    setBusy(true);
    onBusyChange?.(true);
    try {
      const webp = await cropToWebp(img, crop);
      const { url } = webp ? await adminApi.uploadMenuPhoto(webp.large, webp.small) : await adminApi.uploadMenuImage(file);
      setPreview(webp ? `data:image/webp;base64,${webp.small}` : URL.createObjectURL(file));
      onChange(url);
    } catch (e) {
      setError(errorMessage(e));
      setPreview(null);
    } finally {
      setBusy(false);
      onBusyChange?.(false);
    }
  }

  const shown = preview ?? resolveImageUrl(value);

  return (
    <div>
      <label htmlFor={inputId} className="block text-sm font-medium text-ink">
        Food image
      </label>
      <p className="mt-1 text-sm text-ink-soft">JPG, PNG or WebP, up to 5 MB. You'll crop it to 4:3; it's saved at 960 and 480 pixels wide.</p>
      <div className="mt-2 flex flex-wrap items-center gap-4">
        <div className="relative flex h-28 w-36 items-center justify-center overflow-hidden rounded border border-border bg-surface">
          {shown ? <img src={shown} alt="Dish preview" className="h-full w-full object-cover" /> : <ImagePlus className="h-8 w-8 text-ink-soft" aria-hidden="true" strokeWidth={1.5} />}
          {busy && (
            <div className="absolute inset-0 flex items-center justify-center bg-white/70">
              <Spinner size={22} label="Uploading image" />
            </div>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <input ref={input} id={inputId} type="file" accept={MENU_IMAGE_TYPES.join(',')} className="sr-only" onChange={(e) => choose(e.target.files?.[0])} />
          <Button type="button" variant="outline" className="min-h-[40px]" disabled={busy} leftIcon={value ? <RefreshCw className="h-4 w-4" aria-hidden="true" /> : <ImagePlus className="h-4 w-4" aria-hidden="true" />} onClick={() => input.current?.click()}>
            {value ? 'Replace image' : 'Upload image'}
          </Button>
          {value && (
            <Button
              type="button"
              variant="ghost"
              className="min-h-[40px]"
              disabled={busy}
              leftIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
              onClick={() => {
                setPreview(null);
                onChange(null);
              }}
            >
              Remove image
            </Button>
          )}
        </div>
      </div>
      <PhotoCrop file={cropping} onCancel={() => setCropping(null)} onDone={(img, crop) => cropping && void upload(cropping, img, crop)} />
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger-600">
          {error}
        </p>
      )}
    </div>
  );
}
