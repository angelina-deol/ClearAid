/**
 * Fixed-capacity FIFO ring of samples.
 *
 * - Full vs empty: tracked with an explicit `size` counter. With only read/write indices,
 *   "read === write" would be ambiguous (it holds both when empty and when full).
 * - Overflow policy: overwrite the oldest samples and count them (`overwritten`), so data loss
 *   is visible rather than silent. For live analysis the newest audio matters most.
 * - Copies use at most two contiguous TypedArray.set() calls (before and after the wrap point).
 *
 * Runs on the main thread or a worker, not the audio thread, so subarray views are acceptable.
 */
export class CircularBuffer {
  private readonly data: Float32Array
  private readIndex = 0
  private count = 0
  private overwrittenTotal = 0

  constructor(capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError(`capacity must be a positive integer, got ${capacity}`)
    }
    this.data = new Float32Array(capacity)
  }

  get capacity(): number {
    return this.data.length
  }

  /** Samples currently stored and readable. */
  get size(): number {
    return this.count
  }

  /** Total samples lost to overflow since creation. */
  get overwritten(): number {
    return this.overwrittenTotal
  }

  /** Appends samples. If they do not fit, the oldest stored samples are overwritten. */
  write(samples: Float32Array): void {
    const capacity = this.data.length
    const n = samples.length
    if (n === 0) return

    if (n >= capacity) {
      // Only the newest `capacity` samples can survive.
      this.overwrittenTotal += this.count + (n - capacity)
      this.data.set(samples.subarray(n - capacity))
      this.readIndex = 0
      this.count = capacity
      return
    }

    const overflow = this.count + n - capacity
    if (overflow > 0) {
      this.readIndex = (this.readIndex + overflow) % capacity
      this.count -= overflow
      this.overwrittenTotal += overflow
    }

    const writeIndex = (this.readIndex + this.count) % capacity
    const first = Math.min(n, capacity - writeIndex)
    this.data.set(samples.subarray(0, first), writeIndex)
    if (first < n) this.data.set(samples.subarray(first), 0)
    this.count += n
  }

  /** Copies the oldest `count` samples into dest[0..count) without removing them. */
  peek(dest: Float32Array, count: number = dest.length): void {
    if (!Number.isInteger(count) || count < 0 || count > this.count || count > dest.length) {
      throw new RangeError(
        `cannot peek ${count} samples (stored ${this.count}, destination ${dest.length})`,
      )
    }
    const capacity = this.data.length
    const first = Math.min(count, capacity - this.readIndex)
    dest.set(this.data.subarray(this.readIndex, this.readIndex + first), 0)
    if (first < count) dest.set(this.data.subarray(0, count - first), first)
  }

  /** Removes the oldest `count` samples. */
  discard(count: number): void {
    if (!Number.isInteger(count) || count < 0 || count > this.count) {
      throw new RangeError(`cannot discard ${count} samples (stored ${this.count})`)
    }
    this.readIndex = (this.readIndex + count) % this.data.length
    this.count -= count
  }

  /** Removes everything. The overwritten counter is kept. */
  clear(): void {
    this.readIndex = 0
    this.count = 0
  }
}
