/**
 * Studio Cafe design tokens: the single source of truth.
 * tailwind.config.ts builds the Tailwind theme from this file, globals.css mirrors it as CSS
 * variables, and tokens.contrast.test.ts checks every text pair against WCAG AA (it runs before
 * every build, so a failing pair fails the build).
 *
 * Rules: orange is the single accent, used with restraint. Text on orange is always ink.
 * Orange text on white is orange-800 (orange-700 only for large text and icons, 3:1).
 */

export const colors = {
  ink: { DEFAULT: '#141414', soft: '#4A4A4A', muted: '#767676' },
  page: '#FFFFFF',
  surface: '#FAF7F3', // warm surface: summaries, receipts, page bands
  fill: '#F4EFE9', // subtle fill: segmented controls, skeletons, disabled
  border: { DEFAULT: '#ECE6DF', strong: '#D9D0C6' },
  orange: {
    50: '#FFF5EB',
    100: '#FFE9D4',
    200: '#FFD6AE',
    400: '#FFC17F',
    500: '#FFB26B', // primary
    600: '#F28C38',
    700: '#C2630F',
    800: '#8F4708',
  },
  success: { DEFAULT: '#1F7A4D', bg: '#E8F5EE' },
  warning: { DEFAULT: '#9A5B00', bg: '#FFF4DB' },
  danger: { DEFAULT: '#B3261E', bg: '#FDECEA' },
  info: { DEFAULT: '#2F5D8A', bg: '#E8F0F8' },
  disabled: { DEFAULT: '#9A948D', bg: '#F4EFE9' },
} as const;

/**
 * Kitchen display only (the ONLY dark styling in the product). Read from 1-2 meters.
 * Exposed as CSS variables (--k-*) switched by .kitchen-dark / .kitchen-light on the kitchen screen.
 */
export const kitchen = {
  dark: { bg: '#141414', surface: '#1C1A18', card: '#24211E', border: '#3A3531', text: '#F7F1EA', soft: '#CFC6BB' },
  light: { bg: '#FAF7F3', surface: '#FFFFFF', card: '#FFFFFF', border: '#ECE6DF', text: '#141414', soft: '#4A4A4A' },
} as const;

/** Fluid type scale: [font-size, { lineHeight }]. Sizes interpolate between 375px and 1440px viewports. */
export const fontSize = {
  display: ['clamp(1.75rem, 1.35rem + 1.69vw, 2.5rem)', { lineHeight: '1.15' }], // 28-40
  h1: ['clamp(1.5rem, 1.37rem + 0.56vw, 1.875rem)', { lineHeight: '1.2' }], // 24-30
  h2: ['clamp(1.25rem, 1.16rem + 0.38vw, 1.5rem)', { lineHeight: '1.25' }], // 20-24
  h3: ['clamp(1.0625rem, 1.04rem + 0.09vw, 1.125rem)', { lineHeight: '1.3' }], // 17-18
  body: ['clamp(0.9375rem, 0.92rem + 0.09vw, 1rem)', { lineHeight: '1.5' }], // 15-16
  small: ['clamp(0.8125rem, 0.79rem + 0.09vw, 0.875rem)', { lineHeight: '1.45' }], // 13-14
  eyebrow: ['0.75rem', { lineHeight: '1.3', letterSpacing: '0.06em' }], // 12, uppercase labels only
} as const;

/** Radius: inputs and chips 8, buttons 12, cards 16, sheets and modals 20, badges full. */
export const radius = { input: '8px', button: '12px', card: '16px', sheet: '20px' } as const;

/** Warm shadows (brown-tinted, never grey-blue). */
export const shadow = {
  sm: '0 1px 2px rgba(20, 14, 8, 0.06)',
  md: '0 4px 12px rgba(20, 14, 8, 0.08)',
  lg: '0 12px 32px rgba(20, 14, 8, 0.12)',
} as const;

/** Motion: 150ms hover and press, 250ms panels and cards, 350ms sheets and drawers. */
export const motion = {
  fast: 150,
  base: 250,
  slow: 350,
  ease: 'cubic-bezier(0.22, 1, 0.36, 1)',
  /** Same curve for Framer Motion. */
  easeArray: [0.22, 1, 0.36, 1] as [number, number, number, number],
} as const;

/** Text/background pairs the UI uses. The contrast test checks each one. */
export const textPairs: { fg: string; bg: string; label: string; large?: boolean; exempt?: string }[] = [
  { label: 'ink on page', fg: colors.ink.DEFAULT, bg: colors.page },
  { label: 'ink on surface', fg: colors.ink.DEFAULT, bg: colors.surface },
  { label: 'ink on fill', fg: colors.ink.DEFAULT, bg: colors.fill },
  { label: 'ink-soft on page', fg: colors.ink.soft, bg: colors.page },
  { label: 'ink-soft on surface', fg: colors.ink.soft, bg: colors.surface },
  { label: 'ink-soft on fill', fg: colors.ink.soft, bg: colors.fill },
  { label: 'ink-muted on page', fg: colors.ink.muted, bg: colors.page },
  { label: 'ink on orange-500 (primary button)', fg: colors.ink.DEFAULT, bg: colors.orange[500] },
  { label: 'ink on orange-400 (button hover)', fg: colors.ink.DEFAULT, bg: colors.orange[400] },
  { label: 'ink on orange-600 (button pressed)', fg: colors.ink.DEFAULT, bg: colors.orange[600] },
  { label: 'ink on orange-50 (selected card)', fg: colors.ink.DEFAULT, bg: colors.orange[50] },
  { label: 'ink on orange-100 (chips)', fg: colors.ink.DEFAULT, bg: colors.orange[100] },
  { label: 'orange-800 text on page', fg: colors.orange[800], bg: colors.page },
  { label: 'orange-800 text on orange-50', fg: colors.orange[800], bg: colors.orange[50] },
  { label: 'orange-700 large text / icons on page', fg: colors.orange[700], bg: colors.page, large: true },
  { label: 'white on ink (cart bar)', fg: colors.page, bg: colors.ink.DEFAULT },
  { label: 'orange-500 on ink (cart bar accents)', fg: colors.orange[500], bg: colors.ink.DEFAULT },
  { label: 'success', fg: colors.success.DEFAULT, bg: colors.success.bg },
  { label: 'warning', fg: colors.warning.DEFAULT, bg: colors.warning.bg },
  { label: 'danger', fg: colors.danger.DEFAULT, bg: colors.danger.bg },
  { label: 'danger on page', fg: colors.danger.DEFAULT, bg: colors.page },
  { label: 'info', fg: colors.info.DEFAULT, bg: colors.info.bg },
  { label: 'disabled', fg: colors.disabled.DEFAULT, bg: colors.disabled.bg, exempt: 'WCAG 1.4.3 exempts inactive UI components' },
  // Kitchen display, both themes
  ...(['dark', 'light'] as const).flatMap((mode) => [
    { label: `kitchen ${mode}: text on card`, fg: kitchen[mode].text, bg: kitchen[mode].card },
    { label: `kitchen ${mode}: text on page`, fg: kitchen[mode].text, bg: kitchen[mode].bg },
    { label: `kitchen ${mode}: soft text on card`, fg: kitchen[mode].soft, bg: kitchen[mode].card },
    { label: `kitchen ${mode}: soft text on header`, fg: kitchen[mode].soft, bg: kitchen[mode].surface },
  ]),
  { label: 'kitchen: ink on orange-500 note block', fg: colors.ink.DEFAULT, bg: colors.orange[500] },
  { label: 'white on danger (offline banner)', fg: colors.page, bg: colors.danger.DEFAULT },
];

/** UI boundaries that need 3:1 (WCAG 1.4.11): focus outlines and selected borders. */
export const uiPairs: { fg: string; bg: string; label: string }[] = [
  { label: 'focus outline (ink) on page', fg: colors.ink.DEFAULT, bg: colors.page },
  { label: 'focus outline (ink) on surface', fg: colors.ink.DEFAULT, bg: colors.surface },
  { label: 'input border-strong + ink focus border on page', fg: colors.ink.DEFAULT, bg: colors.page },
];
