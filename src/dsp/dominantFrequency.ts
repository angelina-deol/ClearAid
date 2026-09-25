/**
 * Dominant frequency, reported only when a clear spectral peak exists (D31).
 *
 * In broadband noise or babble the tallest bin is essentially random, so reporting it would be a
 * fabricated measurement. A peak is reported only if:
 *   - the frame level, and the peak bin's own power, are above `minLevelDbfs` (not near silence),
 *   - the peak bin's power is at least `minProminenceDb` above the median bin power, and
 *   - the peak is a local maximum (not the skirt of a peak outside the search range).
 *
 * The peak is refined between bins by fitting a parabola through the log power of the peak bin
 * and its two neighbours; the vertex gives a fractional bin offset in [−0.5, 0.5].
 */
export interface DominantFrequencyOptions {
  minProminenceDb: number
  minLevelDbfs: number
  /** Bins below this are ignored, so DC offset and its window leakage never win. */
  minFrequencyHz: number
}

export const DEFAULT_DOMINANT_FREQUENCY_OPTIONS: DominantFrequencyOptions = {
  minProminenceDb: 15,
  minLevelDbfs: -80,
  minFrequencyHz: 50,
}

const POWER_FLOOR = 1e-30 // avoids log10(0)

export class DominantFrequencyDetector {
  private readonly binHz: number
  private readonly firstBin: number
  /** Last searchable bin (Nyquist excluded, so the peak always has a right neighbour). */
  private readonly lastBin: number
  private readonly options: DominantFrequencyOptions
  private readonly scratch: Float64Array

  constructor(
    fftSize: number,
    sampleRate: number,
    options: DominantFrequencyOptions = DEFAULT_DOMINANT_FREQUENCY_OPTIONS,
  ) {
    this.binHz = sampleRate / fftSize
    this.firstBin = Math.max(1, Math.ceil(options.minFrequencyHz / this.binHz))
    this.lastBin = fftSize / 2 - 1
    if (this.lastBin < this.firstBin) throw new RangeError('FFT too small for the search range')
    this.options = options
    this.scratch = new Float64Array(this.lastBin - this.firstBin + 1)
  }

  /** `power` is a one-sided power spectrum (length N/2 + 1). Returns Hz, or null if no clear peak. */
  detect(power: Float64Array, frameLevelDbfs: number): number | null {
    if (frameLevelDbfs <= this.options.minLevelDbfs) return null

    let peakBin = this.firstBin
    for (let k = this.firstBin; k <= this.lastBin; k++) {
      this.scratch[k - this.firstBin] = power[k]
      if (power[k] > power[peakBin]) peakBin = k
    }
    const peakPower = power[peakBin]
    // The peak itself must be audible, not just the frame: a loud DC offset passes the frame-level
    // gate while every searched bin holds only rounding noise (~1e-35), where some noise bin is
    // always "prominent" relative to the median of the others.
    if (!(peakPower > 0) || 10 * Math.log10(peakPower) <= this.options.minLevelDbfs) return null
    // The peak must be a true local maximum. At the edge of the search range, the tallest
    // searched bin can just be the skirt of a stronger peak below minFrequencyHz.
    if (power[peakBin - 1] > peakPower || power[peakBin + 1] > peakPower) return null

    // Median of the searched bins (sorting a reused scratch array: no allocation).
    this.scratch.sort()
    const mid = this.scratch.length >> 1
    const median =
      this.scratch.length % 2 === 1
        ? this.scratch[mid]
        : (this.scratch[mid - 1] + this.scratch[mid]) / 2
    const prominenceDb = median > 0 ? 10 * Math.log10(peakPower / median) : Infinity
    if (prominenceDb < this.options.minProminenceDb) return null

    const db = (k: number) => 10 * Math.log10(Math.max(power[k], POWER_FLOOR))
    const left = db(peakBin - 1)
    const centre = db(peakBin)
    const right = db(peakBin + 1)
    const denominator = left - 2 * centre + right
    let offset = denominator === 0 ? 0 : (0.5 * (left - right)) / denominator
    offset = Math.max(-0.5, Math.min(0.5, offset))
    return (peakBin + offset) * this.binHz
  }
}
