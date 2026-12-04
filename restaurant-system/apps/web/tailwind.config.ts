import type { Config } from 'tailwindcss';
import { colors, fontSize, motion, radius, shadow } from './src/styles/tokens';

/**
 * Studio Cafe theme, built from src/styles/tokens.ts (the single source of truth).
 * Rule: text on orange is always ink, never white.
 *
 * Legacy names are kept as aliases so existing screens keep working while they move to the
 * new names: `muted` = ink-muted, `danger-50/600` = danger bg/text, `rounded` = button radius.
 */
const ms = (n: number) => `${n}ms`;

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  // Every hover: style applies only on devices that can hover (no sticky hover on touch screens).
  future: { hoverOnlyWhenSupported: true },
  theme: {
    extend: {
      colors: {
        ink: colors.ink,
        white: colors.page,
        page: colors.page,
        surface: colors.surface,
        fill: colors.fill,
        border: colors.border,
        muted: colors.ink.muted,
        orange: colors.orange,
        success: colors.success,
        warning: colors.warning,
        info: colors.info,
        danger: { ...colors.danger, 50: colors.danger.bg, 600: colors.danger.DEFAULT },
        disabled: colors.disabled,
        // Kitchen display theme (CSS variables, see globals.css).
        k: { bg: 'var(--k-bg)', surface: 'var(--k-surface)', card: 'var(--k-card)', border: 'var(--k-border)', text: 'var(--k-text)', soft: 'var(--k-soft)' },
      },
      fontFamily: {
        // Serif: brand name, desktop hero titles, "Order complete", the receipt total.
        serif: ['"Playfair Display"', '"Iowan Old Style"', 'Georgia', '"Times New Roman"', 'serif'],
        sans: ['Inter', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', '"Helvetica Neue"', 'Arial', 'sans-serif'],
      },
      fontSize: fontSize as unknown as Record<string, [string, Record<string, string>]>,
      borderRadius: {
        DEFAULT: radius.button,
        brand: radius.button,
        input: radius.input,
        chip: radius.input,
        button: radius.button,
        card: radius.card,
        sheet: radius.sheet,
      },
      boxShadow: {
        sm: shadow.sm,
        DEFAULT: shadow.sm,
        md: shadow.md,
        lg: shadow.lg,
        // Focus ring: 3px orange at 35% opacity.
        focus: `0 0 0 3px rgba(255, 178, 107, 0.35)`,
      },
      borderWidth: {
        // Legacy: the old heavy 1.5px outline is now a 1px hairline everywhere.
        1.5: '1px',
      },
      maxWidth: { auth: '420px' },
      minHeight: { tap: '44px' },
      minWidth: { tap: '44px' },
      transitionDuration: {
        DEFAULT: ms(motion.fast),
        fast: ms(motion.fast),
        base: ms(motion.base),
        slow: ms(motion.slow),
      },
      transitionTimingFunction: {
        DEFAULT: motion.ease,
        brand: motion.ease,
      },
      keyframes: {
        shimmer: {
          '0%': { transform: 'translateX(-100%)' },
          '60%, 100%': { transform: 'translateX(100%)' },
        },
        skeleton: {
          '0%': { backgroundPosition: '100% 0' },
          '100%': { backgroundPosition: '-100% 0' },
        },
        pop: {
          '0%': { transform: 'scale(0.6)', opacity: '0' },
          '70%': { transform: 'scale(1.08)', opacity: '1' },
          '100%': { transform: 'scale(1)', opacity: '1' },
        },
      },
      animation: {
        shimmer: `shimmer 3.2s ${motion.ease} infinite`,
        skeleton: 'skeleton 1.4s linear infinite',
        pop: `pop ${ms(motion.fast)} ${motion.ease} both`,
      },
    },
  },
  plugins: [],
} satisfies Config;
