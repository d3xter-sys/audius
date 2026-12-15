export const BRAND = {
  name: 'AUDIUS',
  tagline: 'Music, uninterrupted.',
} as const;

/** Restrained palette: charcoal for neutral surfaces, one muted accent, one muted alert tone. */
export const COLORS = {
  neutral: 0x2b2d31,
  accent: 0x8fa89b,
  paused: 0x8a8f98,
  alert: 0xb5594f,
} as const;

/** Footer text is just the detail; embeds carry no brand line. */
export function footerWith(detail: string): string {
  return detail;
}

/** Thin separator used between inline facts. */
export const SEP = ' · ';
