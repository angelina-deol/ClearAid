import { formatPercent } from '../utils/format.ts'
import type { Column } from './columns.ts'

/**
 * Text for the soundscape: the readout of a selected column, its short live announcement, and
 * the per-minute text alternative (PRD §6.2). Pure, so the words are tested like the numbers.
 */

/** Seconds as m:ss, or m:ss.ss when not whole (the partial final second). */
export function formatClock(seconds: number): string {
  // Round to hundredths first, then split: rounding the fraction alone turns 6.997 into "6.100".
  const centis = Math.round(seconds * 100)
  const whole = Math.floor(centis / 100)
  const fraction = centis % 100
  const m = Math.floor(whole / 60)
  const ss = String(whole % 60).padStart(2, '0')
  return fraction === 0 ? `${m}:${ss}` : `${m}:${ss}.${String(fraction).padStart(2, '0')}`
}

export function formatBandHz(hz: number): string {
  return hz >= 1000 ? `${hz / 1000} kHz` : `${hz} Hz`
}

export function formatRange(column: Pick<Column, 'startSeconds' | 'endSeconds'>): string {
  return `${formatClock(column.startSeconds)}–${formatClock(column.endSeconds)}`
}

const formatLevel = (db: number | null) => (db === null ? 'not measured' : db < -90 ? 'below −90 dBFS' : `${db.toFixed(1)} dBFS`)

/** Bands by share, largest first, e.g. "500 Hz 41%, 1 kHz 30%, 250 Hz 12%". */
export function topBands(shares: (number | null)[] | null, centers: readonly number[], count = 3): string | null {
  if (shares === null) return null
  const ranked = shares
    .map((share, b) => ({ share, hz: centers[b] }))
    .filter((x): x is { share: number; hz: number } => x.share !== null && x.share > 0)
    .sort((a, b) => b.share - a.share || a.hz - b.hz)
    .slice(0, count)
  if (ranked.length === 0) return null
  return ranked.map((x) => `${formatBandHz(x.hz)} ${formatPercent(x.share)}`).join(', ')
}

/** Quality notes in words; empty when nothing went wrong. */
export function qualityNotes(column: Column, sampleRate: number): string[] {
  const q = column.quality
  const notes: string[] = []
  if (column.frames === 0) notes.push('no audio was received')
  else if (q.gapSamples > 0) notes.push(`${Math.round((q.gapSamples / sampleRate) * 1000)} ms of audio lost (position within the second not recorded)`)
  if (q.clippedFrames > 0) notes.push(`clipping in ${q.clippedFrames} of ${column.frames} frames (level may be underestimated)`)
  if (q.interruptedSegments > 0) notes.push('the audio was interrupted here')
  if (q.partial) notes.push('the recording ended part way through this second')
  return notes
}

export interface ColumnDescription {
  heading: string
  rows: { name: string; value: string }[]
  /** One sentence for the live region. */
  announcement: string
}

export function describeColumn(column: Column, centers: readonly number[], sampleRate: number, totalColumns: number): ColumnDescription {
  const range = formatRange(column)
  const span = column.segmentCount > 1 ? ` (${column.segmentCount} seconds combined)` : ''
  const bands = topBands(column.bandShares, centers)
  const speech = column.speechFraction === null ? 'not estimated' : formatPercent(column.speechFraction)
  const notes = qualityNotes(column, sampleRate)
  const rows = [
    { name: 'Level (average)', value: formatLevel(column.leqDbfs) },
    { name: 'Strongest frequency bands', value: bands ?? 'not measured' },
    { name: 'Speech-like activity', value: speech },
    { name: 'Capture quality', value: notes.length === 0 ? 'no problems detected' : notes.join('; ') },
  ]
  const announcement = [
    `${range}${span}, column ${column.index + 1} of ${totalColumns}`,
    `level ${formatLevel(column.leqDbfs)}`,
    bands === null ? 'bands not measured' : `strongest ${bands.split(',')[0]}`,
    `speech-like ${speech}`,
    ...notes,
  ].join('. ')
  return { heading: `${range}${span}`, rows, announcement: `${announcement}.` }
}

export interface MinuteRow {
  range: string
  level: string
  bands: string
  speech: string
  quality: string
}

/** The text alternative: one row per minute (the last may be shorter). Columns must be 60 s bins. */
export function minuteRows(columns: readonly Column[], centers: readonly number[], sampleRate: number): MinuteRow[] {
  return columns.map((c) => {
    const notes = qualityNotes(c, sampleRate)
    return {
      range: formatRange(c),
      level: formatLevel(c.leqDbfs),
      bands: topBands(c.bandShares, centers, 2) ?? 'not measured',
      speech: c.speechFraction === null ? 'not estimated' : formatPercent(c.speechFraction),
      quality: notes.length === 0 ? 'no problems detected' : notes.join('; '),
    }
  })
}

/** Session-level speech-like sentence for the postcard (D61). "Analysed": undecided frames are excluded. */
export function speechSentence(fraction: number | null): string {
  return fraction === null
    ? 'Speech-like activity could not be estimated for this session.'
    : `Speech-like activity was detected in about ${formatPercent(fraction)} of the analysed audio.`
}
