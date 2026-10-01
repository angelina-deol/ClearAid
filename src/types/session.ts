import type { Interruption } from '../analysis/interruptionDetector.ts'

/**
 * Version of the feature algorithms that produce segments and session summaries (PRD §7).
 * Increment it whenever a change would give different numbers for the same audio, so stored
 * sessions (M4) and exports (M6) say which algorithm produced them.
 */
export const FEATURE_ALGORITHM_VERSION = 1

export interface SegmentQuality {
  /** The final segment, shorter than one second; see durationSamples. */
  partial: boolean
  /** Samples of this segment missing from the stream (worklet drops). */
  gapSamples: number
  /** Frames in this segment that contained clipping. */
  clippedFrames: number
  /** An interruption (audio not produced, D51) happened in this segment. */
  interrupted: boolean
}

/**
 * One second of the session timeline (PRD §5 F2). Segment k covers stream samples
 * [k · fs, (k + 1) · fs); a frame belongs to the segment containing its centre sample.
 * Values are null when they cannot be measured, never zero.
 */
export interface Segment {
  index: number
  startSample: number
  /** Samples of the stream in this segment: sampleRate, or less for the final partial segment. */
  durationSamples: number
  frames: number
  /** Energy-equivalent level (mean frame power, in dB); null with no frames. */
  leqDbfs: number | null
  peakDbfs: number | null
  /** Share of power per octave band from unclipped frames (D50); null if none or no power. */
  bandShares: (number | null)[] | null
  /** Fraction of frames with a speech-like decision that were speech-like; null if none decided. */
  speechFraction: number | null
  /** Median dominant frequency of unclipped frames that had one; null if none did. */
  dominantHz: number | null
  /** Fraction of unclipped frames with a clear dominant frequency; null with no unclipped frames. */
  tonalFraction: number | null
  quality: SegmentQuality
}

export interface SessionQuality {
  /** Audio missing from the stream (worklet drops), in ms. */
  lostMs: number
  gaps: number
  clippedFrames: number
  /** clippedFrames / frames; null with no frames. */
  clippedFrameFraction: number | null
  interruptions: Interruption[]
  interruptedMs: number
}

/** Session-level aggregates (PRD §6 F4). Kept separate from segments (PRD §7). */
export interface SessionSummary {
  featureAlgorithmVersion: number
  sampleRate: number
  /** Wall-clock duration from capture start to stop (ms); null if unknown. */
  wallClockMs: number | null
  /** Length of the sample stream, including lost audio (s). */
  streamSeconds: number
  /** Audio actually received: stream minus lost audio (s). */
  receivedSeconds: number
  frames: number
  segments: number
  partialFinalSegment: boolean
  leqDbfs: number | null
  peakDbfs: number | null
  /** Levels exceeded 10%, 50% and 90% of the time, from frame levels (D49). L90 is the background estimate. */
  l10Dbfs: number | null
  l50Dbfs: number | null
  l90Dbfs: number | null
  /** L10 − L90: how much the level varies. */
  levelVariationDb: number | null
  bandCentersHz: number[]
  bandShares: (number | null)[] | null
  speechFraction: number | null
  tonalFraction: number | null
  /** Octave band containing the most dominant-frequency frames; null if no frame had one. */
  dominantBandHz: number | null
  quality: SessionQuality
}
