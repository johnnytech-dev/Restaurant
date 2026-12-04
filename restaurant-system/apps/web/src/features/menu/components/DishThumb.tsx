import { Beef, CakeSlice, CupSoda, Salad, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/cn';
import { resolveImageUrl } from '@/lib/imageUrl';
import { MENU_IMAGE_PREVIEWS } from '../menuImagePreviews';

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  starters: Salad,
  mains: Beef,
  drinks: CupSoda,
  dessert: CakeSlice,
};

/** Bundled photos come in 480w and 960w: /images/menu/<slug>-960.webp. */
/** Bundled photos and admin uploads (local /api/uploads/menu/<uuid>-960.webp or a CDN URL) come in pairs. */
const BUNDLED = /^((?:https?:\/\/[^/]+)?\/(?:[^?#]*\/)?menu\/[a-z0-9-]+)-(480|960)\.webp$/;

interface DishThumbProps {
  name: string;
  imageUrl: string | null;
  category: string;
  className?: string;
  iconClassName?: string;
  /** Classes for the <img> itself (e.g. a hover zoom driven by a parent group). */
  imgClassName?: string;
  /** `sizes` hint for the browser's srcset choice. */
  sizes?: string;
  /** Above-the-fold image (the LCP element): load eagerly at high priority and show it without the fade. */
  priority?: boolean;
}

/**
 * Dish photo with a blur-up preview, srcset, explicit dimensions (no layout shift) and lazy
 * loading. When there is no photo, or it fails to load, shows a soft orange tile with the
 * category's line icon, never a broken image. Size and aspect come from className.
 */
export function DishThumb({ name, imageUrl, category, className, iconClassName, imgClassName, sizes = '(min-width: 640px) 360px, 112px', priority = false }: DishThumbProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const src = failed ? null : resolveImageUrl(imageUrl);
  const bundled = src ? BUNDLED.exec(src) : null;
  const preview = bundled ? MENU_IMAGE_PREVIEWS[bundled[1]] : undefined;
  const Icon = CATEGORY_ICONS[category] ?? UtensilsCrossed;

  return (
    <div
      className={cn(
        'relative isolate overflow-hidden rounded-card bg-gradient-to-br from-orange-100 to-orange-50',
        // Subtle inner border so light photos don't bleed into white cards.
        'after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-inset after:ring-ink/5',
        className,
      )}
      style={preview && !loaded ? { backgroundImage: `url(${preview})`, backgroundSize: 'cover', backgroundPosition: 'center' } : undefined}
    >
      {src ? (
        <img
          src={src}
          srcSet={bundled ? `${bundled[1]}-480.webp 480w, ${bundled[1]}-960.webp 960w` : undefined}
          sizes={bundled ? sizes : undefined}
          alt={name}
          width={960}
          height={720}
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          // React 18 warns on the camelCase prop; the lowercase attribute is passed through as-is.
          {...({ fetchpriority: priority ? 'high' : 'auto' } as Record<string, string>)}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={cn(
            'h-full w-full object-cover transition-[opacity,filter,transform] duration-slow ease-brand',
            loaded || priority ? 'opacity-100 blur-0' : preview ? 'opacity-0 blur-md' : 'opacity-0',
            imgClassName,
          )}
        />
      ) : (
        <div aria-hidden="true" className="flex h-full w-full items-center justify-center text-orange-700">
          <Icon className={cn('h-7 w-7', iconClassName)} strokeWidth={1.5} />
        </div>
      )}
    </div>
  );
}
