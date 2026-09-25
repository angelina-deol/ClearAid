import { CircularBuffer } from './circularBuffer.ts'

/** Called with each complete frame. The array is reused for the next frame: copy it to keep it. */
export type FrameHandler = (frame: Float32Array, startSample: number) => void

/**
 * Cuts a stream of sample batches into overlapping fixed-size frames.
 *
 * Each frame is tagged with the stream index of its first sample, so later stages can place it
 * in time (for example, in one-second segments by its centre sample).
 *
 * Gap policy (D34): batches carry `startSample`. If a batch does not continue exactly where the
 * previous one ended, the stream is discontinuous (samples were dropped). The partial frame is
 * discarded and framing restarts, so no frame ever splices audio from both sides of a gap; a
 * splice is a step discontinuity that would show up as false broadband energy in the FFT.
 */
export class Framer {
  readonly frameSize: number
  readonly hopSize: number
  private readonly buffer: CircularBuffer
  private readonly frame: Float32Array
  private readonly onFrame: FrameHandler
  /** Stream index of the oldest buffered sample. */
  private bufferStart = 0
  /** Stream index the next batch must start at to be continuous; null before the first batch. */
  private expectedNext: number | null = null
  private gaps = 0
  private gapSamplesTotal = 0
  private discardedTotal = 0

  constructor(frameSize: number, hopSize: number, onFrame: FrameHandler, capacity = frameSize * 4) {
    if (!Number.isInteger(frameSize) || frameSize <= 0) {
      throw new RangeError(`frameSize must be a positive integer, got ${frameSize}`)
    }
    if (!Number.isInteger(hopSize) || hopSize <= 0 || hopSize > frameSize) {
      throw new RangeError(`hopSize must be an integer in 1..frameSize, got ${hopSize}`)
    }
    if (!Number.isInteger(capacity) || capacity < frameSize) {
      throw new RangeError(`capacity must be an integer >= frameSize, got ${capacity}`)
    }
    this.frameSize = frameSize
    this.hopSize = hopSize
    this.buffer = new CircularBuffer(capacity)
    this.frame = new Float32Array(frameSize)
    this.onFrame = onFrame
  }

  /** Number of discontinuities seen. */
  get gapCount(): number {
    return this.gaps
  }

  /** Samples missing from the stream (sum of forward jumps in startSample). */
  get gapSamples(): number {
    return this.gapSamplesTotal
  }

  /** Received samples thrown away because a gap interrupted their frame. */
  get discardedSamples(): number {
    return this.discardedTotal
  }

  push(samples: Float32Array, startSample: number): void {
    if (this.expectedNext === null) {
      this.bufferStart = startSample
    } else if (startSample !== this.expectedNext) {
      this.gaps += 1
      if (startSample > this.expectedNext) this.gapSamplesTotal += startSample - this.expectedNext
      this.discardedTotal += this.buffer.size
      this.buffer.clear()
      this.bufferStart = startSample
    }
    this.expectedNext = startSample + samples.length

    // Write in pieces that always fit, draining frames in between, so the ring never
    // overflows even when one batch is larger than its capacity.
    let offset = 0
    while (offset < samples.length) {
      const space = this.buffer.capacity - this.buffer.size
      const end = Math.min(samples.length, offset + space)
      this.buffer.write(samples.subarray(offset, end))
      offset = end
      this.drain()
    }
  }

  /** Forgets buffered samples and stream position, e.g. at the start of a new session. */
  reset(): void {
    this.buffer.clear()
    this.expectedNext = null
    this.bufferStart = 0
  }

  private drain(): void {
    while (this.buffer.size >= this.frameSize) {
      this.buffer.peek(this.frame, this.frameSize)
      this.onFrame(this.frame, this.bufferStart)
      this.buffer.discard(this.hopSize)
      this.bufferStart += this.hopSize
    }
  }
}
