/**
 * Called with a full batch. Ownership of `samples` passes to the handler: the batcher never
 * writes to it again until it comes back through release().
 * `droppedSamples` is the running total of samples dropped because no buffer was free.
 */
export type BatchHandler = (samples: Float32Array, startSample: number, droppedSamples: number) => void

/**
 * Collects variable-size blocks of samples into fixed-size batches, using a fixed pool of
 * buffers (D39).
 *
 * Runs on the audio rendering thread inside process(), so push() never allocates: every buffer
 * is allocated in the constructor, and samples are copied with a plain loop (subarray() would
 * allocate a view object on every call).
 *
 * Ownership: a full batch is handed to the handler, which transfers it to the main thread.
 * The main thread returns it with release() once it has copied the samples out. If every buffer
 * is out, incoming samples are DROPPED (newest data) and counted. Dropping the newest data is the
 * only possible policy: the buffers holding older data belong to the main thread at that point.
 * The stream index keeps advancing while dropping, so the next batch's startSample jumps by
 * exactly the number of samples dropped, and the consumer sees the gap.
 *
 * Contains no Web Audio APIs so it can be unit-tested in Node.
 */
export class SampleBatcher {
  readonly batchSize: number
  readonly poolSize: number
  private readonly onBatch: BatchHandler
  /** Free buffers, used as a stack. Its capacity never exceeds poolSize, so push() does not grow it. */
  private readonly free: Float32Array[] = []
  /** The batch being filled, or null if none was free when the last one was handed off. */
  private current: Float32Array | null = null
  private fill = 0
  private batchStart = 0
  /** Index of the next sample to arrive, counting dropped samples too. */
  private streamIndex = 0
  private dropped = 0
  /** Buffers handed off and not yet released. */
  private outstanding = 0

  constructor(batchSize: number, poolSize: number, onBatch: BatchHandler) {
    if (!Number.isInteger(batchSize) || batchSize <= 0) {
      throw new RangeError(`batchSize must be a positive integer, got ${batchSize}`)
    }
    if (!Number.isInteger(poolSize) || poolSize < 1) {
      throw new RangeError(`poolSize must be a positive integer, got ${poolSize}`)
    }
    this.batchSize = batchSize
    this.poolSize = poolSize
    this.onBatch = onBatch
    for (let i = 0; i < poolSize; i++) this.free.push(new Float32Array(batchSize))
  }

  /** Total samples received so far, including dropped ones and those in a partial batch. */
  get samplesReceived(): number {
    return this.streamIndex
  }

  /** Total samples dropped because no buffer was free. */
  get droppedSamples(): number {
    return this.dropped
  }

  /** Buffers currently owned by the consumer. */
  get inFlight(): number {
    return this.outstanding
  }

  push(block: Float32Array): void {
    let offset = 0
    while (offset < block.length) {
      if (this.current === null) {
        const next = this.free.pop()
        if (next === undefined) {
          // Pool exhausted: drop the rest of this block.
          const lost = block.length - offset
          this.dropped += lost
          this.streamIndex += lost
          return
        }
        this.current = next
        this.fill = 0
        this.batchStart = this.streamIndex
      }
      const batch = this.current
      const count = Math.min(block.length - offset, this.batchSize - this.fill)
      for (let i = 0; i < count; i++) {
        batch[this.fill + i] = block[offset + i]
      }
      this.fill += count
      offset += count
      this.streamIndex += count
      if (this.fill === this.batchSize) {
        this.current = null
        this.outstanding += 1
        this.onBatch(batch, this.batchStart, this.dropped)
      }
    }
  }

  /**
   * Returns a buffer from the consumer. A transferred buffer arrives as a new object, so identity
   * cannot be checked; instead the size and the number of outstanding buffers must match.
   * Returns false (and ignores the buffer) if it does not belong to this pool.
   */
  release(buffer: Float32Array): boolean {
    if (buffer.length !== this.batchSize || this.outstanding === 0) return false
    this.outstanding -= 1
    this.free.push(buffer)
    return true
  }
}
