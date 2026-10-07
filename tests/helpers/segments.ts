import type { Segment } from '../../src/types/session.ts'

/** The postcard tests use the octave bands of a 48 kHz session (all 7 available). */
export const BAND_CENTERS = [125, 250, 500, 1000, 2000, 4000, 8000]
export const FS = 48_000

/** A complete one-second segment with plain defaults; override what a test is about. */
export function segment(index: number, over: Partial<Omit<Segment, 'quality'>> & { quality?: Partial<Segment['quality']> } = {}): Segment {
  const { quality, ...rest } = over
  return {
    index,
    startSample: index * FS,
    durationSamples: FS,
    frames: 46,
    leqDbfs: -30,
    peakDbfs: -20,
    bandShares: [0.1, 0.2, 0.3, 0.2, 0.1, 0.05, 0.05],
    speechFraction: 0.5,
    dominantHz: 500,
    tonalFraction: 0,
    ...rest,
    quality: { partial: false, gapSamples: 0, clippedFrames: 0, interrupted: false, ...quality },
  }
}

/**
 * Six seconds covering every state the postcard must draw explicitly:
 * 0 normal · 1 all audio lost · 2 some audio lost and an interruption · 3 clipping in some frames
 * · 4 every frame clipped (no band estimate) and no speech estimate · 5 partial final 0.25 s, quieter than −90 dBFS.
 */
export function everyStateSegments(): Segment[] {
  return [
    segment(0, { leqDbfs: -20, speechFraction: 0.8 }),
    segment(1, { frames: 0, leqDbfs: null, peakDbfs: null, bandShares: null, speechFraction: null, dominantHz: null, tonalFraction: null, quality: { gapSamples: FS } }),
    segment(2, { frames: 30, leqDbfs: -40, speechFraction: 0, quality: { gapSamples: 16_000, interrupted: true } }),
    segment(3, { leqDbfs: -3, peakDbfs: 0, quality: { clippedFrames: 5 } }),
    segment(4, { leqDbfs: -1, peakDbfs: 0, bandShares: null, speechFraction: null, quality: { clippedFrames: 46 } }),
    segment(5, { durationSamples: 12_000, frames: 11, leqDbfs: -100, peakDbfs: -95, speechFraction: 0.2, quality: { partial: true } }),
  ]
}
