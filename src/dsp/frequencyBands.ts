/**
 * Octave bands centred on audiogram frequencies, 125 Hz … 8 kHz.
 * Edges are fc/√2 and fc·√2, so each band is one octave wide and adjacent bands touch.
 *
 * Membership (D35): an FFT bin belongs to a band if its centre frequency k·fs/N is in [low, high).
 * DC (bin 0) is never included. Energy below 88 Hz or above 11.3 kHz belongs to no band.
 * A band whose upper edge exceeds the Nyquist frequency (fs/2) is unavailable: for example the
 * 8 kHz band at a 16 kHz sample rate.
 */
export const OCTAVE_CENTERS_HZ = [125, 250, 500, 1000, 2000, 4000, 8000] as const

export interface FrequencyBand {
  centerHz: number
  lowHz: number
  highHz: number
  available: boolean
  /** First FFT bin in the band (inclusive). Meaningless when unavailable. */
  firstBin: number
  /** One past the last FFT bin in the band (exclusive). */
  endBin: number
}

export function octaveBands(sampleRate: number, fftSize: number): FrequencyBand[] {
  if (!(sampleRate > 0) || !Number.isInteger(fftSize) || fftSize < 2) {
    throw new RangeError('sampleRate must be positive and fftSize an integer >= 2')
  }
  const binHz = sampleRate / fftSize
  const nyquist = sampleRate / 2
  const lastBin = fftSize / 2
  return OCTAVE_CENTERS_HZ.map((centerHz) => {
    const lowHz = centerHz / Math.SQRT2
    const highHz = centerHz * Math.SQRT2
    const firstBin = Math.max(1, Math.ceil(lowHz / binHz))
    // Smallest k with k·binHz >= highHz is excluded.
    const endBin = Math.min(lastBin + 1, Math.ceil(highHz / binHz))
    const available = highHz <= nyquist && endBin > firstBin
    return { centerHz, lowHz, highHz, available, firstBin, endBin }
  })
}

/** Sums one-sided power over each band. Unavailable bands are null. */
export function bandPowers(power: Float64Array, bands: FrequencyBand[]): (number | null)[] {
  return bands.map((band) => {
    if (!band.available) return null
    let sum = 0
    for (let k = band.firstBin; k < band.endBin; k++) sum += power[k]
    return sum
  })
}

/**
 * Each available band's share of the total power in all available bands (shares sum to 1).
 * Returns null when there is no power at all (silence), because shares are undefined then.
 */
export function bandShares(powers: (number | null)[]): (number | null)[] | null {
  let total = 0
  for (const p of powers) if (p !== null) total += p
  if (!(total > 0)) return null
  return powers.map((p) => (p === null ? null : p / total))
}
