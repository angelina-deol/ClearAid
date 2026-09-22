/**
 * Capture processor: runs on the real-time audio rendering thread.
 *
 * Its only job is to copy each 128-sample render quantum into a batch and post
 * full batches to the main thread. It must not allocate per call, block, or do analysis.
 *
 * Loaded with `?worker&url` (see capture.ts) so Vite compiles it and inlines its imports.
 * Type-checked by tsconfig.worklet.json, which provides the worklet global scope.
 */
import type { WorkletToMainMessage } from '../types/messages.ts'
import { BATCH_SIZE, CAPTURE_PROCESSOR_NAME } from './constants.ts'
import { SampleBatcher } from './sampleBatcher.ts'

class CaptureProcessor extends AudioWorkletProcessor {
  private readonly batcher: SampleBatcher

  constructor() {
    super()
    this.batcher = new SampleBatcher(BATCH_SIZE, (samples, startSample) => {
      const message: WorkletToMainMessage = { type: 'batch', startSample, samples }
      // Not transferred: postMessage copies (structured clone) the samples synchronously,
      // so the batcher can reuse its buffer straight away. M2 replaces this with
      // transferred, pooled buffers (open question O2).
      this.port.postMessage(message)
    })
  }

  process(inputs: Float32Array[][]): boolean {
    // The node is created with channelCount 1 / 'explicit', so Web Audio downmixes to mono
    // before process() runs. An input with no channels means no active source yet.
    const mono = inputs[0]?.[0]
    if (mono !== undefined) {
      this.batcher.push(mono)
    }
    // Keep the processor alive; it is torn down when the node is disconnected and the context closes.
    return true
  }
}

registerProcessor(CAPTURE_PROCESSOR_NAME, CaptureProcessor)
