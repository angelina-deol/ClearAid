import type { Segment } from '../types/session.ts'

/**
 * Turning one-second segments into postcard columns (D62).
 *
 * Up to MAX_COLUMNS segments, each column is exactly one segment (PRD §6.1). Longer sessions
 * group consecutive segments into bins of `binSeconds` so every column stays visible and
 * selectable. Bins are combined like the session aggregates (M3):
 * - level: energy average weighted by frames (Leq of a bin = mean frame power, exact);
 * - band shares: weighted by each segment's unclipped energy, frames × 10^(Leq/10) (approximate:
 *   segments store shares and Leq, not band powers, so a segment with clipped frames is weighted
 *   by its whole-segment level);
 * - speech-like fraction: weighted by frames (approximate: segments do not store how many frames
 *   were decided; they differ only in warm-up and after gaps);
 * - quality: counts are summed, so nothing in a bin is hidden by its neighbours.
 * Values that cannot be measured stay null, never 0.
 */
export const MAX_COLUMNS = 240

export interface ColumnQuality {
  /** Samples in the column's time range missing from the stream. */
  gapSamples: number
  durationSamples: number
  clippedFrames: number
  /** Segments in the column in which an interruption happened. */
  interruptedSegments: number
  /** The column contains the final, shorter-than-one-second segment. */
  partial: boolean
}

export interface Column {
  index: number
  firstSegment: number
  /** Number of one-second segments in the column (1 unless binned). */
  segmentCount: number
  startSeconds: number
  endSeconds: number
  frames: number
  leqDbfs: number | null
  bandShares: (number | null)[] | null
  speechFraction: number | null
  quality: ColumnQuality
}

/** Seconds per column: 1 up to MAX_COLUMNS segments, otherwise the smallest bin that fits. */
export function binSecondsFor(segmentCount: number, maxColumns = MAX_COLUMNS): number {
  return Math.max(1, Math.ceil(segmentCount / maxColumns))
}

const power = (db: number) => 10 ** (db / 10)

function combine(index: number, group: readonly Segment[], sampleRate: number): Column {
  const first = group[0]
  const last = group[group.length - 1]
  let frames = 0
  let energy = 0
  let bandWeight = 0
  let bandSums: number[] | null = null
  let bandAvailable: boolean[] | null = null
  let speechFrames = 0
  let speechSum = 0
  const quality: ColumnQuality = { gapSamples: 0, durationSamples: 0, clippedFrames: 0, interruptedSegments: 0, partial: false }

  for (const s of group) {
    frames += s.frames
    if (s.leqDbfs !== null) energy += s.frames * power(s.leqDbfs)
    if (s.bandShares !== null && s.leqDbfs !== null) {
      const w = (s.frames - s.quality.clippedFrames) * power(s.leqDbfs)
      if (w > 0) {
        bandSums ??= new Array<number>(s.bandShares.length).fill(0)
        bandAvailable ??= new Array<boolean>(s.bandShares.length).fill(false)
        s.bandShares.forEach((share, b) => {
          if (share === null || bandSums === null || bandAvailable === null) return
          bandSums[b] += w * share
          bandAvailable[b] = true
        })
        bandWeight += w
      }
    }
    if (s.speechFraction !== null && s.frames > 0) {
      speechFrames += s.frames
      speechSum += s.frames * s.speechFraction
    }
    quality.gapSamples += s.quality.gapSamples
    quality.durationSamples += s.durationSamples
    quality.clippedFrames += s.quality.clippedFrames
    if (s.quality.interrupted) quality.interruptedSegments += 1
    if (s.quality.partial) quality.partial = true
  }

  const available = bandAvailable
  const shares =
    bandSums !== null && available !== null && bandWeight > 0
      ? bandSums.map((sum, b) => (available[b] ? sum / bandWeight : null))
      : null

  return {
    index,
    firstSegment: first.index,
    segmentCount: group.length,
    startSeconds: first.startSample / sampleRate,
    endSeconds: (last.startSample + last.durationSamples) / sampleRate,
    frames,
    // Segment levels are floored at −120 dBFS (M1), so any frame gives energy > 0.
    leqDbfs: frames > 0 && energy > 0 ? 10 * Math.log10(energy / frames) : null,
    bandShares: group.length === 1 ? first.bandShares : shares,
    speechFraction: speechFrames > 0 ? speechSum / speechFrames : null,
    quality,
  }
}

/** Columns for a session's segments, `binSeconds` segments per column (the last may hold fewer). */
export function buildColumns(segments: readonly Segment[], sampleRate: number, binSeconds = binSecondsFor(segments.length)): Column[] {
  const columns: Column[] = []
  for (let i = 0; i < segments.length; i += binSeconds) {
    const group = segments.slice(i, i + binSeconds)
    const column = combine(columns.length, group, sampleRate)
    // A single segment keeps its own Leq exactly (no round trip through power and log).
    if (group.length === 1) column.leqDbfs = group[0].leqDbfs
    columns.push(column)
  }
  return columns
}
