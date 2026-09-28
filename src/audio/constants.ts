/** Name under which the capture processor is registered in the AudioWorkletGlobalScope. */
export const CAPTURE_PROCESSOR_NAME = 'clearaid-capture'

/**
 * Samples per batch posted from the worklet to the main thread.
 * 2,048 samples = 16 render quanta of 128; about 46 ms at 44.1 kHz and 43 ms at 48 kHz.
 * Each batch yields exactly two analysis frames at a hop of 1,024.
 */
export const BATCH_SIZE = 2048

/**
 * Batch buffers in the worklet's pool (D39). Normally only one or two are in flight; the rest
 * absorb main-thread stalls: 16 × 2,048 samples ≈ 0.68 s at 48 kHz (0.74 s at 44.1 kHz) before
 * audio is dropped. Memory: 16 × 8 KB = 128 KB.
 */
export const BATCH_POOL_SIZE = 16
