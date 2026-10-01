import { DBFS_FLOOR } from '../dsp/constants.ts'

/** Histogram bins per dB: a resolution of 0.1 dB (D49), far finer than any meaningful level difference. */
const BINS_PER_DB = 10
export const HISTOGRAM_RESOLUTION_DB = 1 / BINS_PER_DB

/**
 * Counts frame levels on a fixed dB grid, so session percentiles (L10, L50, L90) cost constant
 * memory however long the session runs (D49). An hour at 48 kHz is about 169,000 frames; the
 * histogram stays at 1,201 counters.
 *
 * Bin i stands for the level DBFS_FLOOR + i · resolution and collects values within half a step
 * of it, so a reported percentile is within 0.05 dB of the exact nearest-rank value.
 * Levels outside [DBFS_FLOOR, 0] are clamped to the end bins (a float input above full scale can
 * exceed 0 dBFS).
 */
export class LevelHistogram {
  private readonly counts: Uint32Array
  private total = 0

  constructor() {
    this.counts = new Uint32Array(-DBFS_FLOOR * BINS_PER_DB + 1)
  }

  get count(): number {
    return this.total
  }

  add(levelDbfs: number): void {
    if (Number.isNaN(levelDbfs)) throw new RangeError('LevelHistogram cannot hold NaN')
    const raw = Math.round((levelDbfs - DBFS_FLOOR) * BINS_PER_DB)
    const bin = Math.min(this.counts.length - 1, Math.max(0, raw))
    this.counts[bin] += 1
    this.total += 1
  }

  /**
   * Nearest-rank p-th percentile (see RollingPercentile) on the 0.1 dB grid; null when empty.
   * Computed in whole steps, (−1200 + i) / 10, so −40 dB is exactly −40 rather than −40.00000000000001.
   * "LN" in acoustics is the level exceeded N% of the time, which is percentile(100 − N):
   * L90 = percentile(10), L10 = percentile(90).
   */
  percentile(p: number): number | null {
    if (!(p > 0 && p <= 100)) throw new RangeError(`percentile must be in (0, 100], got ${p}`)
    if (this.total === 0) return null
    const rank = Math.max(1, Math.ceil((p * this.total) / 100))
    let cumulative = 0
    for (let i = 0; i < this.counts.length; i++) {
      cumulative += this.counts[i]
      if (cumulative >= rank) return (DBFS_FLOOR * BINS_PER_DB + i) / BINS_PER_DB
    }
    return 0 // unreachable: the counts add up to total
  }
}
