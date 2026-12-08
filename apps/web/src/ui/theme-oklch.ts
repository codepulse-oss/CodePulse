import { converter, formatHex, wcagContrast } from 'culori';
import { createAvatar } from '@dicebear/core';
import { shapes } from '@dicebear/collection';

const toOklch = converter('oklch');

export interface GeneratedOklchTheme {
  seed: string;
  mode: 'dark' | 'light';
  vars: Record<string, string>;
  contrastRatio: number;
}

const CUSTOM_OKLCH_KEY = 'codepulse_custom_oklch_theme_v1';

/**
 * Generate a WCAG AA (`contrastRatio >= 4.5:1`) accessible CodePulse palette in OKLCH space
 * from any single seed hex/CSS color using `culori`.
 */
export function generateAccessibleThemeFromSeed(
  seedColor: string,
  mode: 'dark' | 'light' = 'dark'
): GeneratedOklchTheme {
  const parsed = toOklch(seedColor) ?? { mode: 'oklch' as const, l: 0.62, c: 0.16, h: 250 };
  const hue = typeof parsed.h === 'number' && Number.isFinite(parsed.h) ? parsed.h : 250;
  const accentL = mode === 'dark' ? 0.68 : 0.48;
  const accentC = Math.min(0.22, Math.max(0.11, parsed.c || 0.15));

  const bg = formatHex({ mode: 'oklch', l: mode === 'dark' ? 0.15 : 0.97, c: 0.015, h: hue });
  const surface = formatHex({ mode: 'oklch', l: mode === 'dark' ? 0.19 : 0.99, c: 0.016, h: hue });
  const surface2 = formatHex({ mode: 'oklch', l: mode === 'dark' ? 0.24 : 0.94, c: 0.02, h: hue });
  const border = formatHex({ mode: 'oklch', l: mode === 'dark' ? 0.32 : 0.84, c: 0.025, h: hue });
  let textL = mode === 'dark' ? 0.93 : 0.19;
  let text = formatHex({ mode: 'oklch', l: textL, c: 0.01, h: hue });

  // Adaptively tune foreground lightness until strict WCAG AA (>= 4.5:1) is verified against `--surface`
  let ratio = wcagContrast(text, surface);
  let guard = 0;
  while (ratio < 4.55 && guard < 12) {
    textL = mode === 'dark' ? Math.min(0.99, textL + 0.02) : Math.max(0.05, textL - 0.02);
    text = formatHex({ mode: 'oklch', l: textL, c: 0.008, h: hue });
    ratio = wcagContrast(text, surface);
    guard++;
  }

  let mutedL = mode === 'dark' ? 0.72 : 0.41;
  let muted = formatHex({ mode: 'oklch', l: mutedL, c: 0.02, h: hue });
  let mutedGuard = 0;
  while (wcagContrast(muted, surface) < 4.5 && mutedGuard < 10) {
    mutedL = mode === 'dark' ? Math.min(0.9, mutedL + 0.03) : Math.max(0.15, mutedL - 0.03);
    muted = formatHex({ mode: 'oklch', l: mutedL, c: 0.018, h: hue });
    mutedGuard++;
  }

  const accent = formatHex({ mode: 'oklch', l: accentL, c: accentC, h: hue });
  const accentSoft = `${accent}29`;

  return {
    seed: seedColor,
    mode,
    contrastRatio: +ratio.toFixed(2),
    vars: {
      '--bg': bg,
      '--surface': surface,
      '--surface-2': surface2,
      '--border': border,
      '--text': text,
      '--muted': muted,
      '--accent': accent,
      '--accent-soft': accentSoft
    }
  };
}

export function applyGeneratedOklchTheme(theme: GeneratedOklchTheme, persist = true): void {
  const root = document.documentElement;
  for (const [k, v] of Object.entries(theme.vars)) {
    root.style.setProperty(k, v);
  }
  root.setAttribute('data-theme', theme.mode === 'light' ? 'light' : 'obsidian');
  if (persist) {
    try {
      localStorage.setItem(CUSTOM_OKLCH_KEY, JSON.stringify(theme));
    } catch {
      // ignore storage quota errors
    }
  }
}

export function restoreSavedOklchTheme(): GeneratedOklchTheme | null {
  try {
    const raw = localStorage.getItem(CUSTOM_OKLCH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GeneratedOklchTheme;
    if (parsed && parsed.vars) {
      applyGeneratedOklchTheme(parsed, false);
      return parsed;
    }
  } catch {
    // ignore malformed storage
  }
  return null;
}

export function clearSavedOklchTheme(): void {
  const root = document.documentElement;
  for (const prop of ['--bg', '--surface', '--surface-2', '--border', '--text', '--muted', '--accent', '--accent-soft']) {
    root.style.removeProperty(prop);
  }
  try {
    localStorage.removeItem(CUSTOM_OKLCH_KEY);
  } catch {
    // ignore
  }
}

/**
 * Deterministic offline geometric/bot SVG badge for repository rows & scorecards using DiceBear.
 */
export function generateRepoAvatarSvgUri(seed: string): string {
  const avatar = createAvatar(shapes, {
    seed: seed || 'codepulse-workspace',
    size: 28,
    radius: 6
  });
  return avatar.toDataUri();
}
