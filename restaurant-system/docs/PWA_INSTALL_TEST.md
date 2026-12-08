# Installable app (PWA): how to test it

The web app can be installed from Chrome on Android and desktop (and Edge), and added to the
home screen from Safari on iPhone and iPad. Production URL: https://restaurant-zeta-coral.vercel.app

## What is in place

| Piece | Where |
| --- | --- |
| Manifest (name, `start_url` `/menu?source=pwa`, standalone, icons, shortcuts) | `apps/web/public/manifest.webmanifest` |
| Icons: favicon.ico, favicon-32, apple-touch-icon (180), 192, 512, maskable 512 | `apps/web/public/` (regenerate with `node apps/web/scripts/make-brand.mjs`) |
| Install meta tags (Apple and Android) | `apps/web/index.html` |
| Service worker (hand-written; Workbox couldn't be installed from npm here) | `apps/web/src/pwa/sw.ts`, rules in `src/pwa/swRoutes.ts`, built by `apps/web/pwa.plugin.ts` |
| Offline page | `apps/web/public/offline.html` and `offline.css` |
| Install button (footer, admin account menu) | `src/components/pwa/InstallPrompt.tsx`, `src/hooks/useInstallPrompt.ts` |
| Menu card "Install Studio Cafe for faster ordering" | `src/pwa/InstallCard.tsx` |
| Headers (manifest type, sw.js no-cache, CSP) | `vercel.json` |
| Automated checks | `apps/web/e2e/pwa.spec.ts` (Playwright project `pwa`), unit tests in `src/features/part3.test.tsx` |

The brand name comes from `packages/shared/src/brand.ts` (`BRAND.name`, and `BRAND.appName` for the
home-screen label). `npm run lint` fails if the manifest and brand.ts disagree.

## What is cached, and what never is

- **App shell** (index.html, JS, CSS, icons, manifest, offline page): precached when the worker installs.
- **Menu photos**: stale-while-revalidate, up to 80.
- **Google Fonts**: stale-while-revalidate, up to 20.
- **Public API data** (`/api/menu/...`, `/api/restaurant`, `/api/ratings/summary`): network first, with a
  4-second timeout, then the cached copy. Up to 40.
- **Never cached**: `/api/auth`, `/api/cart`, `/api/orders`, `/api/payments`, `/api/admin`, `/api/kitchen`,
  `/api/users`, `/api/contact`, any API path not on the public list, receipt links with `?token=`,
  every non-GET request, any request with an `Authorization` header, and any response with
  `Set-Cookie`, `Cache-Control: private` or `no-store`.
- **Page loads** get the static app shell (the same file for every route, no customer data). Navigations to
  `/api/...` or to a file (`/something.pdf`) are never answered with the shell. If the shell isn't cached
  and the network is down, the branded offline page appears with a **Try again** button.

## Updates

A new deploy is picked up on the next visit (and every 30 minutes while the app is open). The
customer sees **"New version available"** with **Refresh**. Nothing reloads by itself: the new version
takes over only when they tap Refresh.

## Automated checks

```bash
cd restaurant-system/apps/web
npx vitest run src/features/part3.test.tsx     # caching rules, install card
npx playwright test --project=pwa              # manifest, icon sizes, Chrome installability, service worker,
                                               # offline page, private routes never served from a cache
```

The installability test asks Chrome itself (DevTools protocol `Page.getInstallabilityErrors`) and
expects no errors. It replaces the old Lighthouse "PWA" category, which Lighthouse removed in version 12.

## Manual test on the live site

### Desktop Chrome or Edge

1. Open https://restaurant-zeta-coral.vercel.app/menu in a normal (not incognito) window.
2. DevTools (F12) → **Application**:
   - **Manifest**: name "Studio Cafe", start URL `/menu?source=pwa`, three icons (the maskable one is
     shown in the safe-zone preview), shortcuts Menu, My orders and Cart. There should be no errors.
   - **Service workers**: `/sw.js` is "activated and is running".
   - **Cache storage**: `studio-cafe-precache-…` holds the app files; there are no `/api/cart`,
     `/api/orders` or `/api/payments` entries in any cache.
3. Install it with the install icon in the address bar, or with **Install app** in the page footer.
4. The app opens in its own window on `/menu`. The footer no longer shows "Install app".
5. Right-click the app icon (taskbar or dock): it lists Menu, My orders and Cart.

### Android (Chrome)

1. Open https://restaurant-zeta-coral.vercel.app/menu.
2. On the second visit (or after the first order), a card says **"Install Studio Cafe for faster
   ordering"**. Tap **Add to home screen**, then **Install**. The footer's **Install app** button does the same at any time.
3. Open the app from the home screen: full screen with no address bar, an orange status bar, and the cup icon.
4. Long-press the icon: the Menu, My orders and Cart shortcuts appear.
5. Scan a table QR code (`/menu?table=04`): it opens in the installed app.
6. Turn on airplane mode and reopen the app: the menu still shows, with the "You're offline" banner.
   Placing an order needs the network.

### iPhone and iPad (Safari)

1. Open https://restaurant-zeta-coral.vercel.app/menu in Safari.
2. The card, or **Install app** in the footer, says: "Tap Share, then Add to Home Screen". Follow those steps.
3. Open **Studio Cafe** from the home screen: full screen, titled "Studio Cafe". Screens without their own back
   arrow show one at the top left, because iOS has no browser back button there.

### Dismissing the card

Tap **×** (Not now) on the card. It stays hidden for 30 days on that device. To test again, clear
`studio-cafe.installDismissedAt` in DevTools → Application → Local storage.

## Notes

- `orientation` is `portrait-primary`, as specified. Chrome may lock an installed kitchen tablet to
  portrait. If the kitchen screen is used as an installed app in landscape, change it to `"any"`.
- Analytics events (only with consent and an analytics provider set): `pwa_install_prompted`,
  `pwa_installed` and `pwa_install_dismissed`, each with `source` (card, footer or account).
- There are no store screenshots in the manifest yet. Add them (`"screenshots"`) once real ones exist;
  Chrome then shows a richer install dialog.
