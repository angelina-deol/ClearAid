/** Called with a full batch. The array is reused afterwards: copy it before returning if you keep it. */
export type BatchHandler = (samples: Float32Array, startSample: number) => void

/**
 * Collects variable-size blocks of samples into fixed-size batches.
 *
 * Runs on the audio rendering thread inside process(), so push() never allocates:
 * the batch is allocated once and samples are copied with a plain loop
 * (subarray() would allocate a view object on every call).
 *
 * Contains no Web Audio APIs so it can be unit-tested in Node.
 */
export class SampleBatcher {
  private readonly batch: Float32Array
  private readonly onBatch: BatchHandler
  private fill = 0
  private batchStart = 0

  constructor(batchSize: number, onBatch: BatchHandler) {
    if (!Number.isInteger(batchSize) || batchSize <= 0) {
      throw new RangeError(`batchSize must be a positive integer, got ${batchSize}`)
    }
    this.batch = new Float32Array(batchSize)
    this.onBatch = onBatch
  }

  /** Total samples received so far, including those still waiting in a partial batch. */
  get samplesReceived(): number {
    return this.batchStart + this.fill
  }

  push(block: Float32Array): void {
    const capacity = this.batch.length
    let offset = 0
    // A block can straddle a batch boundary when its length does not divide the batch size.
    while (offset < block.length) {
      const count = Math.min(block.length - offset, capacity - this.fill)
      for (let i = 0; i < count; i++) {
        this.batch[this.fill + i] = block[offset + i]
      }
      this.fill += count
      offset += count
      if (this.fill === capacity) {
        this.onBatch(this.batch, this.batchStart)
        this.batchStart += capacity
        this.fill = 0
      }
    }
  }
}
