/** Display formatting shared by the measurement panels. Unknown values (null) show as a dash, never as 0. */

export const formatDbfs = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)} dBFS`)
export const formatDb = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)} dB`)
export const formatHz = (v: number | null) => (v === null ? '—' : `${Math.round(v).toLocaleString('en-US')} Hz`)
export const formatMs = (v: number | null) => (v === null ? '—' : `${v.toFixed(2)} ms`)
export const formatPercent = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`)
export const formatNumber = (v: number | null, digits: number) => (v === null ? '—' : v.toFixed(digits))

/** Seconds as m:ss (whole seconds, rounded down). */
export function formatDuration(seconds: number | null): string {
  if (seconds === null) return '—'
  const total = Math.floor(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
