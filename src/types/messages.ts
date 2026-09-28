/**
 * Every message that crosses a thread boundary is declared here, so both sides
 * of a MessagePort agree on the shape at compile time.
 */

/**
 * A full batch of mono samples from the capture worklet. `samples` is TRANSFERRED: the worklet
 * no longer owns it, and the main thread must send it back with a ReleaseMessage (D39).
 */
export interface BatchMessage {
  type: 'batch'
  /**
   * Index of samples[0] in the stream of samples the worklet has received since it started,
   * counting dropped samples. Consecutive batches satisfy
   * next.startSample === prev.startSample + prev.samples.length unless samples were dropped.
   */
  startSample: number
  samples: Float32Array
  /** Running total of samples the worklet dropped because every pooled buffer was in use. */
  droppedSamples: number
}

/** Returns a batch buffer to the worklet's pool once its samples have been copied out. */
export interface ReleaseMessage {
  type: 'release'
  samples: Float32Array
}

/** Messages the capture worklet sends to the main thread. */
export type WorkletToMainMessage = BatchMessage

/** Messages the main thread sends to the capture worklet. */
export type MainToWorkletMessage = ReleaseMessage
