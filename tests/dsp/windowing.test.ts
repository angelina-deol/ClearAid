import { describe, expect, test } from 'vitest'
import { applyWindow, hannWindow, windowPowerSum, windowSum } from '../../src/dsp/windowing.ts'

describe('hannWindow (periodic)', () => {
  test.each([0, 1, 2.5])('rejects size %s', (size) => {
    expect(() => hannWindow(size)).toThrow(RangeError)
  })

  test('matches 0.5·(1 − cos(2πn/N)) for N = 8', () => {
    const c = Math.SQRT1_2
    const expected = [0, (1 - c) / 2, 0.5, (1 + c) / 2, 1, (1 + c) / 2, 0.5, (1 - c) / 2]
    const w = hannWindow(8)
    expected.forEach((value, n) => expect(w[n]).toBeCloseTo(value, 15))
  })

  test('is periodic: w[0] = 0, w[N/2] = 1 and w[n] = w[N − n]', () => {
    const N = 2048
    const w = hannWindow(N)
    expect(w[0]).toBe(0)
    expect(w[N / 2]).toBe(1)
    for (let n = 1; n < N; n++) expect(w[n]).toBeCloseTo(w[N - n], 12)
  })

  test('Σw = N/2 (coherent gain 0.5) and Σw² = 3N/8 (noise bandwidth 1.5 bins)', () => {
    const N = 2048
    const w = hannWindow(N)
    expect(windowSum(w)).toBeCloseTo(N / 2, 9)
    expect(windowPowerSum(w)).toBeCloseTo((3 * N) / 8, 9)
    // Equivalent noise bandwidth in bins = N·Σw² / (Σw)²
    expect((N * windowPowerSum(w)) / windowSum(w) ** 2).toBeCloseTo(1.5, 12)
  })

  test('copies shifted by N/2 sum to exactly 1 (constant overlap-add at 50%)', () => {
    const N = 64
    const w = hannWindow(N)
    for (let n = 0; n < N / 2; n++) expect(w[n] + w[n + N / 2]).toBeCloseTo(1, 14)
  })
})

describe('applyWindow', () => {
  test('multiplies sample by sample', () => {
    const out = new Float64Array(4)
    applyWindow(Float32Array.from([2, 2, 2, 2]), Float64Array.from([0, 0.5, 1, 0.5]), out)
    expect(Array.from(out)).toEqual([0, 1, 2, 1])
  })

  test('rejects mismatched lengths', () => {
    expect(() => applyWindow(new Float32Array(3), hannWindow(4), new Float64Array(4))).toThrow(
      RangeError,
    )
  })
})
