import { describe, expect, test } from 'vitest'
import { FFT } from '../../src/dsp/fft.ts'
import { mulberry32, naiveDft } from '../helpers/signals.ts'

function randomComplex(n: number, seed: number) {
  const random = mulberry32(seed)
  const re = Float64Array.from({ length: n }, () => 2 * random() - 1)
  const im = Float64Array.from({ length: n }, () => 2 * random() - 1)
  return { re, im }
}

function maxError(a: Float64Array, b: Float64Array): number {
  let max = 0
  for (let i = 0; i < a.length; i++) max = Math.max(max, Math.abs(a[i] - b[i]))
  return max
}

describe('FFT', () => {
  test.each([0, 3, 6, 1000, -4, 2.5, Number.NaN])('rejects size %s', (size) => {
    expect(() => new FFT(size)).toThrow(RangeError)
  })

  test('rejects arrays of the wrong length', () => {
    expect(() => new FFT(8).transform(new Float64Array(4), new Float64Array(8))).toThrow(RangeError)
  })

  // Oracle: the direct DFT definition, written independently in tests/helpers.
  test.each([1, 2, 4, 8, 16, 64, 256, 1024])(
    'matches the direct DFT on seeded random complex input (N = %i)',
    (n) => {
      const { re, im } = randomComplex(n, n)
      const expected = naiveDft(re, im)
      new FFT(n).transform(re, im)
      // Outputs grow to about √N·(input size); allow rounding that grows with N.
      const tolerance = 1e-12 * n * Math.log2(Math.max(2, n))
      expect(maxError(re, expected.re)).toBeLessThan(tolerance)
      expect(maxError(im, expected.im)).toBeLessThan(tolerance)
    },
  )

  test('an impulse at n = 0 transforms to all ones', () => {
    const n = 16
    const re = new Float64Array(n)
    const im = new Float64Array(n)
    re[0] = 1
    new FFT(n).transform(re, im)
    for (let k = 0; k < n; k++) {
      expect(re[k]).toBeCloseTo(1, 14)
      expect(im[k]).toBeCloseTo(0, 14)
    }
  })

  test('a constant (DC) lands entirely in bin 0 with value N·c', () => {
    const n = 32
    const re = new Float64Array(n).fill(0.25)
    const im = new Float64Array(n)
    new FFT(n).transform(re, im)
    expect(re[0]).toBeCloseTo(n * 0.25, 12)
    for (let k = 1; k < n; k++) expect(Math.hypot(re[k], im[k])).toBeLessThan(1e-12)
  })

  test('a sine exactly on bin k0 gives |X| = A·N/2 at k0 and N − k0, and ~0 elsewhere', () => {
    const n = 2048
    const k0 = 37
    const A = 0.8
    const re = Float64Array.from({ length: n }, (_, t) => A * Math.sin((2 * Math.PI * k0 * t) / n))
    const im = new Float64Array(n)
    new FFT(n).transform(re, im)
    expect(Math.hypot(re[k0], im[k0])).toBeCloseTo((A * n) / 2, 8)
    expect(Math.hypot(re[n - k0], im[n - k0])).toBeCloseTo((A * n) / 2, 8)
    for (let k = 0; k < n; k++) {
      if (k !== k0 && k !== n - k0) expect(Math.hypot(re[k], im[k])).toBeLessThan(1e-8)
    }
  })

  test('is linear: FFT(a·x + b·y) = a·FFT(x) + b·FFT(y)', () => {
    const n = 128
    const fft = new FFT(n)
    const x = randomComplex(n, 1)
    const y = randomComplex(n, 2)
    const combo = {
      re: x.re.map((v, i) => 2 * v - 3 * y.re[i]),
      im: x.im.map((v, i) => 2 * v - 3 * y.im[i]),
    }
    fft.transform(x.re, x.im)
    fft.transform(y.re, y.im)
    fft.transform(combo.re, combo.im)
    expect(maxError(combo.re, x.re.map((v, i) => 2 * v - 3 * y.re[i]))).toBeLessThan(1e-11)
    expect(maxError(combo.im, x.im.map((v, i) => 2 * v - 3 * y.im[i]))).toBeLessThan(1e-11)
  })

  test("conserves energy (Parseval's theorem): Σ|X|² = N·Σ|x|²", () => {
    const n = 2048
    const { re, im } = randomComplex(n, 99)
    let timeEnergy = 0
    for (let i = 0; i < n; i++) timeEnergy += re[i] ** 2 + im[i] ** 2
    new FFT(n).transform(re, im)
    let freqEnergy = 0
    for (let k = 0; k < n; k++) freqEnergy += re[k] ** 2 + im[k] ** 2
    expect(freqEnergy / (n * timeEnergy)).toBeCloseTo(1, 12)
  })

  test('the same instance gives identical results on repeated calls', () => {
    const n = 64
    const fft = new FFT(n)
    const a = randomComplex(n, 5)
    const b = { re: a.re.slice(), im: a.im.slice() }
    fft.transform(a.re, a.im)
    fft.transform(b.re, b.im)
    expect(Array.from(a.re)).toEqual(Array.from(b.re))
  })
})
