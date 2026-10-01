/**
 * Percentile of the most recent `windowSize` values, updated one value at a time.
 * Used for the adaptive noise floor (D47): the rolling L90 of frame levels.
 *
 * Nearest-rank definition: the p-th percentile of n values is the value at rank ceil(p/100 · n)
 * (1-based) in ascending order. It is always one of the actual values, never an interpolation.
 *
 * Implementation: a ring buffer remembers arrival order (to know which value leaves the window)
 * and a sorted array answers the query. Insert and remove use binary search plus splice, O(W)
 * per value for a window of W; with W ≈ 470 that is a few hundred element moves per frame,
 * far below the per-frame budget, and simpler to verify than an indexable skip list or two heaps.
 */
export class RollingPercentile {
  readonly windowSize: number
  readonly percentile: number
  private readonly ring: Float64Array
  private readonly sorted: number[] = []
  private next = 0

  constructor(windowSize: number, percentile: number) {
    if (!Number.isInteger(windowSize) || windowSize < 1) {
      throw new RangeError(`windowSize must be a positive integer, got ${windowSize}`)
    }
    if (!(percentile > 0 && percentile <= 100)) {
      throw new RangeError(`percentile must be in (0, 100], got ${percentile}`)
    }
    this.windowSize = windowSize
    this.percentile = percentile
    this.ring = new Float64Array(windowSize)
  }

  /** Values currently in the window. */
  get count(): number {
    return this.sorted.length
  }

  add(value: number): void {
    if (Number.isNaN(value)) throw new RangeError('RollingPercentile cannot hold NaN')
    if (this.sorted.length === this.windowSize) {
      // The slot about to be overwritten holds the oldest value.
      const oldest = this.ring[this.next]
      this.sorted.splice(lowerBound(this.sorted, oldest), 1)
    }
    this.ring[this.next] = value
    this.next = (this.next + 1) % this.windowSize
    this.sorted.splice(lowerBound(this.sorted, value), 0, value)
  }

  /** Nearest-rank percentile of the window, or null when it is empty. */
  value(): number | null {
    const n = this.sorted.length
    if (n === 0) return null
    const rank = Math.max(1, Math.ceil((this.percentile * n) / 100))
    return this.sorted[rank - 1]
  }

  clear(): void {
    this.sorted.length = 0
    this.next = 0
  }
}

/** First index i with sorted[i] >= value (sorted.length if none). */
function lowerBound(sorted: number[], value: number): number {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (sorted[mid] < value) lo = mid + 1
    else hi = mid
  }
  return lo
}
