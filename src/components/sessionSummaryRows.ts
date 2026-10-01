import type { SessionSummary } from '../types/session.ts'
import {
  formatDb,
  formatDbfs,
  formatDuration,
  formatHz,
  formatPercent,
} from '../utils/format.ts'

export interface SummaryRow {
  name: string
  /** Stable key for tests and automated checks. */
  metric: string
  value: string
}

/**
 * The session summary as text rows (PRD §6 F4), in two groups. Pure, so the wording and the
 * handling of missing values are testable without a browser. Unknown values show as a dash or a
 * short explanation, never as 0.
 */
export function sessionSummaryRows(s: SessionSummary): { sound: SummaryRow[]; quality: SummaryRow[] } {
  const ms = (v: number) => `${Math.round(v).toLocaleString('en-US')} ms`
  const lastSegmentSeconds = s.streamSeconds - Math.max(0, s.segments - 1)

  const sound: SummaryRow[] = [
    { name: 'Average level (Leq)', metric: 'leq', value: formatDbfs(s.leqDbfs) },
    { name: 'Peak', metric: 'peak', value: formatDbfs(s.peakDbfs) },
    {
      name: 'Level exceeded 10% / 50% / 90% of the time',
      metric: 'percentiles',
      value:
        s.l10Dbfs === null
          ? '—'
          : `${s.l10Dbfs.toFixed(1)} / ${(s.l50Dbfs as number).toFixed(1)} / ${(s.l90Dbfs as number).toFixed(1)} dBFS`,
    },
    { name: 'Level variation (L10 − L90)', metric: 'variation', value: formatDb(s.levelVariationDb) },
    { name: 'Background (L90, estimate)', metric: 'background', value: formatDbfs(s.l90Dbfs) },
    { name: 'Speech-like activity', metric: 'speech', value: formatPercent(s.speechFraction) },
    {
      name: 'Clear tone present',
      metric: 'tonal',
      value:
        s.tonalFraction === null
          ? '—'
          : s.dominantBandHz === null
            ? `${formatPercent(s.tonalFraction)} of the time`
            : `${formatPercent(s.tonalFraction)} of the time, mostly in the ${formatHz(s.dominantBandHz)} band`,
    },
  ]

  const quality: SummaryRow[] = [
    { name: 'Duration', metric: 'duration', value: s.wallClockMs === null ? '—' : formatDuration(s.wallClockMs / 1000) },
    { name: 'Audio analysed', metric: 'received', value: formatDuration(s.receivedSeconds) },
    {
      name: 'Audio lost',
      metric: 'lost',
      value: s.quality.gaps === 0 ? 'None' : `${ms(s.quality.lostMs)} in ${s.quality.gaps} ${s.quality.gaps === 1 ? 'gap' : 'gaps'}`,
    },
    {
      name: 'Interruptions',
      metric: 'interruptions',
      value:
        s.quality.interruptions.length === 0
          ? 'None'
          : `${s.quality.interruptions.length}, ${ms(s.quality.interruptedMs)} in total`,
    },
    {
      name: 'Clipping',
      metric: 'clipping',
      value:
        s.quality.clippedFrameFraction === null
          ? '—'
          : s.quality.clippedFrames === 0
            ? 'None'
            : `${formatPercent(s.quality.clippedFrameFraction)} of frames (levels may be underestimated)`,
    },
    {
      name: 'One-second segments',
      metric: 'segments',
      value: s.partialFinalSegment
        ? `${s.segments} (the last is partial: ${lastSegmentSeconds.toFixed(2)} s)`
        : String(s.segments),
    },
  ]

  return { sound, quality }
}
