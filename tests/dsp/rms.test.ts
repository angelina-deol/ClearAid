import { describe, expect, test } from 'vitest'
import { DBFS_FLOOR } from '../../src/dsp/constants.ts'
import { amplitudeToDbfs, peakAbs, powerToDbfs, rms } from '../../src/dsp/rms.ts'
import { sine, whiteNoise } from '../helpers/signals.ts'

const FS = 48_000
// 1 kHz at 48 kHz has exactly 48 samples per cycle; 4,800 samples = 100 whole cycles,
// so the RMS has no partial-cycle error.
const N = 4800

describe('rms', () => {
  test('full-scale sine: RMS 1/√2, which is −3.01 dBFS (D6)', () => {
    const value = rms(sine(N, 1000, FS, 1))
    expect(value).toBeCloseTo(Math.SQRT1_2, 6)
    expect(amplitudeToDbfs(value)).toBeCloseTo(-3.0103, 3)
  })

  test('half-scale sine: −9.03 dBFS (halving amplitude subtracts 6.02 dB)', () => {
    expect(amplitudeToDbfs(rms(sine(N, 1000, FS, 0.5)))).toBeCloseTo(-9.0309, 3)
  })

  test('full-scale square wave: 0 dBFS', () => {
    const square = Float32Array.from({ length: N }, (_, n) => (n % 48 < 24 ? 1 : -1))
    expect(rms(square)).toBe(1)
    expect(amplitudeToDbfs(rms(square))).toBe(0)
  })

  test('DC offset: RMS equals the constant', () => {
    expect(rms(new Float32Array(100).fill(0.25))).toBeCloseTo(0.25, 7)
  })

  test('silence: RMS 0, reported at the dBFS floor rather than −Infinity', () => {
    expect(rms(new Float32Array(N))).toBe(0)
    expect(amplitudeToDbfs(0)).toBe(DBFS_FLOOR)
  })

  test('seeded uniform white noise: RMS = amplitude/√3 within 1%', () => {
    const value = rms(whiteNoise(100_000, 42, 1))
    expect(Math.abs(value / (1 / Math.sqrt(3)) - 1)).toBeLessThan(0.01)
  })

  test('rejects an empty frame', () => {
    expect(() => rms(new Float32Array(0))).toThrow(RangeError)
  })
})

describe('peakAbs', () => {
  test('finds the largest magnitude of either sign', () => {
    expect(peakAbs(Float32Array.from([0.1, -0.7, 0.5]))).toBeCloseTo(0.7, 7)
  })
})

describe('dB conversions', () => {
  test('amplitude 1 is 0 dBFS; 0.1 is −20 dBFS', () => {
    expect(amplitudeToDbfs(1)).toBe(0)
    expect(amplitudeToDbfs(0.1)).toBeCloseTo(-20, 12)
  })

  test('values below the floor are clamped; negative and NaN input give the floor', () => {
    expect(amplitudeToDbfs(1e-7)).toBe(DBFS_FLOOR) // −140 dB → −120
    expect(amplitudeToDbfs(-1)).toBe(DBFS_FLOOR)
    expect(amplitudeToDbfs(Number.NaN)).toBe(DBFS_FLOOR)
  })

  test('power and amplitude conversions agree: powerToDbfs(a²) = amplitudeToDbfs(a)', () => {
    for (const a of [1, 0.5, 0.01, Math.SQRT1_2]) {
      expect(powerToDbfs(a * a)).toBeCloseTo(amplitudeToDbfs(a), 10)
    }
    expect(powerToDbfs(0.5)).toBeCloseTo(-3.0103, 4)
  })
})
