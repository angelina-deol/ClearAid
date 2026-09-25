/**
 * Iterative radix-2 Cooley–Tukey FFT, in place.
 *
 * Forward, unnormalized: X[k] = Σ x[n] · e^(−j2πkn/N). (A full-scale sine at an exact bin gives
 * |X[k]| = N/2.) Scaling to physical units happens in spectrum.ts.
 *
 * Two tables are built once per size, so transform() allocates nothing:
 * - bit-reversal permutation: the iterative algorithm needs its input in bit-reversed index order;
 * - twiddle factors cos(2πk/N), sin(2πk/N) for k < N/2.
 *
 * Cost: log2(N) stages × N/2 butterflies = O(N log N), versus O(N²) for a direct DFT.
 * At N = 2,048: about 11,000 butterflies instead of about 4.2 million multiply-adds.
 *
 * Complex input with separate real and imaginary arrays; for real audio, `im` starts as zeros.
 * Float64 throughout (D28).
 */
export class FFT {
  readonly size: number
  private readonly cosTable: Float64Array
  private readonly sinTable: Float64Array
  private readonly reversed: Uint32Array

  constructor(size: number) {
    if (!Number.isInteger(size) || size < 1 || size > 2 ** 24 || (size & (size - 1)) !== 0) {
      throw new RangeError(`FFT size must be a power of two between 1 and 2^24, got ${size}`)
    }
    this.size = size

    const half = size >> 1
    this.cosTable = new Float64Array(half)
    this.sinTable = new Float64Array(half)
    for (let k = 0; k < half; k++) {
      const angle = (2 * Math.PI * k) / size
      this.cosTable[k] = Math.cos(angle)
      this.sinTable[k] = Math.sin(angle)
    }

    let bits = 0
    while (1 << bits < size) bits++
    this.reversed = new Uint32Array(size)
    for (let i = 0; i < size; i++) {
      let r = 0
      for (let b = 0, x = i; b < bits; b++, x >>= 1) r = (r << 1) | (x & 1)
      this.reversed[i] = r
    }
  }

  /** Replaces (re, im) with their forward DFT. Both arrays must have length `size`. */
  transform(re: Float64Array, im: Float64Array): void {
    const n = this.size
    if (re.length !== n || im.length !== n) {
      throw new RangeError(`expected arrays of length ${n}, got ${re.length} and ${im.length}`)
    }

    for (let i = 0; i < n; i++) {
      const j = this.reversed[i]
      if (j > i) {
        let t = re[i]
        re[i] = re[j]
        re[j] = t
        t = im[i]
        im[i] = im[j]
        im[j] = t
      }
    }

    // Combine pairs of size-(len/2) DFTs into size-len DFTs.
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1
      const step = n / len // index stride into the size-N twiddle table
      for (let start = 0; start < n; start += len) {
        for (let k = 0; k < half; k++) {
          // Twiddle w = e^(−j2πk/len) = cos − j·sin
          const wr = this.cosTable[k * step]
          const wi = -this.sinTable[k * step]
          const a = start + k
          const b = a + half
          const tr = re[b] * wr - im[b] * wi
          const ti = re[b] * wi + im[b] * wr
          re[b] = re[a] - tr
          im[b] = im[a] - ti
          re[a] += tr
          im[a] += ti
        }
      }
    }
  }
}
