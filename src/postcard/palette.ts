/**
 * Colours for the postcard (D63). Octave bands use one ordered ramp, dark teal (lowest band) to
 * light amber (highest), with lightness rising at every step, so the order can be read without
 * hue. Bands are also encoded by position (lowest at the bottom) and named in the legend and the
 * readout: colour is never the only channel.
 */
export const BAND_RAMP = ['#123f3c', '#1d6660', '#2f8c80', '#6aa88a', '#b3b56e', '#e0a743', '#f5d08a'] as const

export const POSTCARD_COLORS = {
  background: '#fbf8f3',
  ink: '#1c1917',
  muted: '#57534e',
  grid: '#d6d3d1',
  /** Column outline: ≥ 3:1 against the background, so light bands keep a visible edge. */
  outline: '#78716c',
  /** Clipping and interruption marks. */
  warning: '#9a3412',
  speech: '#1c1917',
  hatch: '#78716c',
  selection: '#0f766e',
} as const

/** Ramp colour for band b of n (n may be smaller than the ramp: fewer bands at low sample rates). */
export function bandColor(b: number): string {
  return BAND_RAMP[Math.min(Math.max(b, 0), BAND_RAMP.length - 1)]
}
