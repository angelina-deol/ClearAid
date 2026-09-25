import { describe, expect, test } from 'vitest'
import { binLevelsDbfs, powerSpectrum } from '../../src/dsp/spectrum.ts'
import { spectra } from '../helpers/analysis.ts'
import { binFrequency, sine, toDb, whiteNoise } from '../helpers/signals.ts'

const FS = 48_000
const N = 2048

describe('powerSpectrum', () => {
  test("bins sum to the window-weighted mean square (Parseval), computed independently", () => {
    const frame = whiteNoise(N, 3, 0.8)
    const { power } = spectra(frame)
    // Oracle: Σ x²w² / Σ w², with the Hann window written out here, not imported.
    let weighted = 0
    let wPower = 0
    for (let n = 0; n < N; n++) {
      const w = 0.5 * (1 - Math.cos((2 * Math.PI * n) / N))
      weighted += frame[n] ** 2 * w * w
      wPower += w * w
    }
    const total = power.reduce((a, b) => a + b, 0)
    expect(total / (weighted / wPower)).toBeCloseTo(1, 10)
  })

  test.each([
    [1, 'exact bin', 43],
    [0.5, 'exact bin', 43],
    [1, 'off bin', 43.37],
  ])('a sine of amplitude %s (%s) totals A²/2 within 0.1 dB', (A, _label, bin) => {
    const { power } = spectra(sine(N, binFrequency(bin, FS, N), FS, A))
    const total = power.reduce((a, b) => a + b, 0)
    expect(Math.abs(toDb(total) - toDb((A * A) / 2))).toBeLessThan(0.1)
  })

  test('rejects mismatched lengths', () => {
    const re = new Float64Array(8)
    expect(() => powerSpectrum(re, new Float64Array(8), 3, new Float64Array(4))).toThrow(RangeError)
    expect(() => powerSpectrum(re, new Float64Array(6), 3, new Float64Array(5))).toThrow(RangeError)
  })
})

describe('binLevelsDbfs', () => {
  test('a full-scale sine exactly on a bin reads −3.01 dBFS at that bin (same as its RMS level)', () => {
    const { levels } = spectra(sine(N, binFrequency(43, FS, N), FS, 1))
    expect(levels[43]).toBeCloseTo(-3.0103, 2)
  })

  test('a half-scale sine reads −9.03 dBFS', () => {
    const { levels } = spectra(sine(N, binFrequency(100, FS, N), FS, 0.5))
    expect(levels[100]).toBeCloseTo(-9.0309, 2)
  })

  test('halfway between bins the Hann peak reads about 1.42 dB low (scalloping loss)', () => {
    const { levels } = spectra(sine(N, binFrequency(43.5, FS, N), FS, 1))
    const peak = Math.max(levels[43], levels[44])
    expect(peak - -3.0103).toBeCloseTo(-1.42, 1)
  })

  test('a DC offset reads its own level at bin 0', () => {
    const { levels } = spectra(new Float32Array(N).fill(0.1))
    expect(levels[0]).toBeCloseTo(-20, 6)
  })

  test('rejects an output of the wrong length', () => {
    expect(() =>
      binLevelsDbfs(new Float64Array(8), new Float64Array(8), 4, new Float64Array(8)),
    ).toThrow(RangeError)
  })
})
