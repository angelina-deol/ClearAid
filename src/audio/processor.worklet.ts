/**
 * Capture processor: runs on the real-time audio rendering thread.
 *
 * Its only job is to copy each 128-sample render quantum into a pooled batch, transfer full
 * batches to the main thread, and take buffers back when the main thread releases them.
 * It must not allocate per call, block, or do analysis.
 *
 * Loaded with `?worker&url` (see capture.ts) so Vite compiles it and inlines its imports.
 * Type-checked by tsconfig.worklet.json, which provides the worklet global scope.
 */
import type { BatchMessage, MainToWorkletMessage } from '../types/messages.ts'
import { BATCH_POOL_SIZE, BATCH_SIZE, CAPTURE_PROCESSOR_NAME } from './constants.ts'
import { SampleBatcher } from './sampleBatcher.ts'

const EMPTY = new Float32Array(0)

class CaptureProcessor extends AudioWorkletProcessor {
  private readonly batcher: SampleBatcher

  constructor() {
    super()
    // Reused for every post, so sending a batch allocates nothing on this side. postMessage
    // serializes the object synchronously, so mutating it afterwards is safe.
    const message: BatchMessage = { type: 'batch', startSample: 0, samples: EMPTY, droppedSamples: 0 }
    const transfer: Transferable[] = [EMPTY.buffer]

    this.batcher = new SampleBatcher(BATCH_SIZE, BATCH_POOL_SIZE, (samples, startSample, dropped) => {
      message.startSample = startSample
      message.samples = samples
      message.droppedSamples = dropped
      // Transfer, not copy: the buffer moves to the main thread and is detached here.
      transfer[0] = samples.buffer as ArrayBuffer
      this.port.postMessage(message, transfer)
      message.samples = EMPTY
    })

    this.port.onmessage = (event: MessageEvent<MainToWorkletMessage>) => {
      const data = event.data
      switch (data.type) {
        case 'release':
          this.batcher.release(data.samples)
          break
      }
    }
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
