/** Analysis frame length in samples (D7). Must be a power of two for the radix-2 FFT. */
export const FRAME_SIZE = 2048

/** Samples between the starts of consecutive frames: 50% overlap (D7). */
export const HOP_SIZE = 1024

/** Level reported for silence instead of -Infinity dBFS (D6). */
export const DBFS_FLOOR = -120
