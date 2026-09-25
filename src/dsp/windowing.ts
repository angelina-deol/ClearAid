/**
 * Periodic Hann window (D27): w[n] = 0.5 · (1 − cos(2πn / N)), n = 0 … N−1.
 *
 * "Periodic" divides by N (not N − 1, the symmetric form used for filter design). It is one
 * period of a raised cosine, so copies shifted by N/2 sum to exactly 1 (constant overlap-add),
 * and its sums have exact closed forms:
 *   Σ w[n]  = N / 2     → coherent gain 0.5 (a sine's peak is halved, about −6.02 dB)
 *   Σ w[n]² = 3N / 8    → equivalent noise bandwidth 1.5 bins
 */
export function hannWindow(size: number): Float64Array {
  if (!Number.isInteger(size) || size < 2) {
    throw new RangeError(`window size must be an integer >= 2, got ${size}`)
  }
  const w = new Float64Array(size)
  for (let n = 0; n < size; n++) {
    w[n] = 0.5 * (1 - Math.cos((2 * Math.PI * n) / size))
  }
  return w
}

/** Σ w[n]. Used to correct peak (amplitude) readings. */
export function windowSum(window: Float64Array): number {
  let sum = 0
  for (let n = 0; n < window.length; n++) sum += window[n]
  return sum
}

/** Σ w[n]². Used to correct power (energy) sums. */
export function windowPowerSum(window: Float64Array): number {
  let sum = 0
  for (let n = 0; n < window.length; n++) sum += window[n] * window[n]
  return sum
}

/** out[n] = input[n] · window[n]. All three must have the same length. */
export function applyWindow(input: Float32Array, window: Float64Array, out: Float64Array): void {
  if (input.length !== window.length || out.length !== window.length) {
    throw new RangeError('input, window and output must have the same length')
  }
  for (let n = 0; n < window.length; n++) out[n] = input[n] * window[n]
}
