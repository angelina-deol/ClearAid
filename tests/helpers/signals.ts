/**
 * Deterministic synthetic signals and independent oracles for DSP tests.
 * Nothing here imports from src/dsp: an oracle that reuses the code under test proves nothing.
 */

/** x[n] = amplitude · sin(2π f n / fs + phase) */
export function sine(
  length: number,
  frequencyHz: number,
  sampleRate: number,
  amplitude = 1,
  phase = 0,
): Float32Array {
  const out = new Float32Array(length)
  for (let n = 0; n < length; n++) {
    out[n] = amplitude * Math.sin((2 * Math.PI * frequencyHz * n) / sampleRate + phase)
  }
  return out
}

/** Frequency of FFT bin k: tests use it to build tones exactly on a bin. */
export function binFrequency(k: number, sampleRate: number, fftSize: number): number {
  return (k * sampleRate) / fftSize
}

/**
 * Mulberry32: a tiny seeded PRNG with uniform output in [0, 1).
 * Same seed → same sequence on every run and machine, so noise tests are reproducible.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Uniform white noise in [−amplitude, amplitude). Its RMS is amplitude/√3. */
export function whiteNoise(length: number, seed: number, amplitude = 1): Float32Array {
  const random = mulberry32(seed)
  const out = new Float32Array(length)
  for (let n = 0; n < length; n++) out[n] = amplitude * (2 * random() - 1)
  return out
}

/** Sample-wise sum of equal-length signals. */
export function mix(...signals: Float32Array[]): Float32Array {
  const out = new Float32Array(signals[0].length)
  for (const s of signals) for (let n = 0; n < out.length; n++) out[n] += s[n]
  return out
}

/** Hard clip to ±limit, as an overdriven converter would. */
export function hardClip(signal: Float32Array, limit = 1): Float32Array {
  return signal.map((v) => Math.max(-limit, Math.min(limit, v)))
}

/** Ramp where sample i has value start + i (exact in float32 up to 2^24): checks ordering. */
export function ramp(start: number, length: number): Float32Array {
  return Float32Array.from({ length }, (_, i) => start + i)
}

/** Direct O(N²) DFT, X[k] = Σ x[n] e^(−j2πkn/N): the oracle for the FFT. */
export function naiveDft(re: Float64Array, im: Float64Array): { re: Float64Array; im: Float64Array } {
  const n = re.length
  const outRe = new Float64Array(n)
  const outIm = new Float64Array(n)
  for (let k = 0; k < n; k++) {
    let sr = 0
    let si = 0
    for (let t = 0; t < n; t++) {
      const angle = (-2 * Math.PI * k * t) / n
      const c = Math.cos(angle)
      const s = Math.sin(angle)
      sr += re[t] * c - im[t] * s
      si += re[t] * s + im[t] * c
    }
    outRe[k] = sr
    outIm[k] = si
  }
  return { re: outRe, im: outIm }
}

export function toDb(power: number): number {
  return 10 * Math.log10(power)
}
