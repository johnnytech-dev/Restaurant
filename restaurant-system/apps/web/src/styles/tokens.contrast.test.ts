/**
 * WCAG AA contrast for every text token pair the UI uses (4.5:1, or 3:1 for large text),
 * 3:1 for focus outlines and selected borders, and globals.css kept in sync with tokens.ts.
 * Runs before `npm run build` (see package.json), so a failing pair fails the build.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { colors, textPairs, uiPairs } from './tokens';

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(fg: string, bg: string): number {
  const [a, b] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

describe('contrast helper', () => {
  it('matches known WCAG values', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 1);
    expect(contrast('#767676', '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(contrast('#777777', '#FFFFFF')).toBeLessThan(4.5);
  });
});

describe('text token pairs meet WCAG AA', () => {
  for (const pair of textPairs) {
    const ratio = contrast(pair.fg, pair.bg);
    const min = pair.large ? 3 : 4.5;
    it(`${pair.label}: ${ratio.toFixed(2)}:1 ${pair.exempt ? `(exempt: ${pair.exempt})` : `>= ${min}`}`, () => {
      if (pair.exempt) return;
      expect(ratio).toBeGreaterThanOrEqual(min);
    });
  }
});

describe('UI boundaries meet 3:1', () => {
  for (const pair of uiPairs) {
    it(pair.label, () => expect(contrast(pair.fg, pair.bg)).toBeGreaterThanOrEqual(3));
  }
});

describe('globals.css mirrors tokens.ts', () => {
  const css = readFileSync(path.resolve(process.cwd(), 'src/styles/globals.css'), 'utf8').toLowerCase();
  const expected: Record<string, string> = {
    ink: colors.ink.DEFAULT,
    'ink-soft': colors.ink.soft,
    'ink-muted': colors.ink.muted,
    page: colors.page,
    surface: colors.surface,
    fill: colors.fill,
    border: colors.border.DEFAULT,
    'border-strong': colors.border.strong,
    ...Object.fromEntries(Object.entries(colors.orange).map(([k, v]) => [`orange-${k}`, v])),
    success: colors.success.DEFAULT,
    'success-bg': colors.success.bg,
    warning: colors.warning.DEFAULT,
    'warning-bg': colors.warning.bg,
    danger: colors.danger.DEFAULT,
    'danger-bg': colors.danger.bg,
    info: colors.info.DEFAULT,
    'info-bg': colors.info.bg,
    disabled: colors.disabled.DEFAULT,
    'disabled-bg': colors.disabled.bg,
  };
  for (const [name, hex] of Object.entries(expected)) {
    it(`--color-${name} = ${hex}`, () => expect(css).toContain(`--color-${name}: ${hex.toLowerCase()};`));
  }
});
