/**
 * Every message that crosses a thread boundary is declared here, so both sides
 * of a MessagePort agree on the shape at compile time.
 */

/** A full batch of mono samples from the capture worklet. */
export interface BatchMessage {
  type: 'batch'
  /**
   * Index of samples[0] in the stream of samples the worklet has received since it started.
   * Consecutive batches satisfy next.startSample === prev.startSample + prev.samples.length;
   * a jump means samples were lost between them.
   */
  startSample: number
  samples: Float32Array
}

/** Messages the capture worklet sends to the main thread. */
export type WorkletToMainMessage = BatchMessage
