/** Name under which the capture processor is registered in the AudioWorkletGlobalScope. */
export const CAPTURE_PROCESSOR_NAME = 'clearaid-capture'

/**
 * Samples per batch posted from the worklet to the main thread.
 * 2,048 samples = 16 render quanta of 128; about 46 ms at 44.1 kHz and 43 ms at 48 kHz.
 */
export const BATCH_SIZE = 2048
