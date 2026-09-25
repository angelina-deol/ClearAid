import { describe, expect, test } from 'vitest'
import { bandPowers, bandShares, octaveBands } from '../../src/dsp/frequencyBands.ts'
import { spectra } from '../helpers/analysis.ts'
import { sine, toDb, whiteNoise } from '../helpers/signals.ts'

const N = 2048

describe('octaveBands', () => {
  test('edges are fc/√2 and fc·√2 for centres 125 Hz … 8 kHz', () => {
    const bands = octaveBands(48_000, N)
    expect(bands.map((b) => b.centerHz)).toEqual([125, 250, 500, 1000, 2000, 4000, 8000])
    expect(bands[3].lowHz).toBeCloseTo(707.107, 3)
    expect(bands[3].highHz).toBeCloseTo(1414.214, 3)
  })

  test.each([44_100, 48_000])('every bin is assigned by its centre frequency (fs = %i)', (fs) => {
    const binHz = fs / N
    for (const band of octaveBands(fs, N)) {
      for (let k = band.firstBin; k < band.endBin; k++) {
        expect(k * binHz).toBeGreaterThanOrEqual(band.lowHz)
        expect(k * binHz).toBeLessThan(band.highHz)
      }
      expect((band.firstBin - 1) * binHz).toBeLessThan(band.lowHz) // bin just below is outside
      expect(band.endBin * binHz).toBeGreaterThanOrEqual(band.highHz) // bin just above is outside
    }
  })

  test('adjacent bands share an edge: no bin is counted twice or skipped', () => {
    const bands = octaveBands(44_100, N)
    for (let i = 1; i < bands.length; i++) expect(bands[i].firstBin).toBe(bands[i - 1].endBin)
  })

  test('the 125 Hz band has only a few bins at N = 2,048 (resolution limit)', () => {
    const b = octaveBands(44_100, N)[0]
    expect(b.endBin - b.firstBin).toBe(4)
  })

  test.each([
    [48_000, true],
    [22_050, false], // Nyquist 11,025 Hz < 11,314 Hz upper edge
    [16_000, false],
  ])('the 8 kHz band is available at fs = %i: %s', (fs, available) => {
    expect(octaveBands(fs, N)[6].available).toBe(available)
  })

  test('at 16 kHz the 4 kHz band is still available', () => {
    expect(octaveBands(16_000, N)[5].available).toBe(true)
  })
})

describe('bandPowers', () => {
  test.each([44_100, 48_000])(
    'a 1 kHz sine puts >99% of its power in the 1 kHz band and A²/2 in total (fs = %i)',
    (fs) => {
      const { power } = spectra(sine(N, 1000, fs, 0.5))
      const powers = bandPowers(power, octaveBands(fs, N))
      const total = powers.reduce<number>((a, p) => a + (p ?? 0), 0)
      expect((powers[3] ?? 0) / total).toBeGreaterThan(0.99)
      expect(Math.abs(toDb(total) - toDb(0.125))).toBeLessThan(0.1)
    },
  )

  test('white noise has a flat spectrum: equal power per bin in every band, +3 dB per octave', () => {
    const fs = 48_000
    const bands = octaveBands(fs, N)
    const sums = new Array<number>(bands.length).fill(0)
    // A noise estimate scatters by roughly 1/√(bins × frames / 1.5) (Hann correlates neighbouring
    // bins). With >= 15 bins and 160 frames that is ~0.1 dB, so 0.5 dB is a ~4.5σ tolerance.
    const frames = 160
    for (let f = 0; f < frames; f++) {
      const { power } = spectra(whiteNoise(N, 1000 + f, 0.5))
      bandPowers(power, bands).forEach((p, i) => (sums[i] += p ?? 0))
    }
    const bins = bands.map((b) => b.endBin - b.firstBin)
    // The 125 and 250 Hz bands (4 and 8 bins) are too narrow for a stable estimate; use 500 Hz up.
    const stable = [2, 3, 4, 5, 6]
    const pooledPerBin =
      stable.reduce((a, i) => a + sums[i], 0) / stable.reduce((a, i) => a + bins[i], 0)
    for (const i of stable) {
      expect(Math.abs(toDb(sums[i] / bins[i]) - toDb(pooledPerBin))).toBeLessThan(0.5)
    }
    // At 48 kHz the 2 kHz band has exactly twice the bins of the 1 kHz band.
    expect(toDb(sums[4] / sums[3])).toBeCloseTo(3.01, 0)
  })

  test('unavailable bands are null, not zero', () => {
    const { power } = spectra(sine(N, 1000, 16_000, 0.5))
    expect(bandPowers(power, octaveBands(16_000, N))[6]).toBeNull()
  })
})

describe('bandShares', () => {
  test('shares sum to 1 and keep unavailable bands as null', () => {
    const shares = bandShares([1, 3, null, 4])
    expect(shares).toEqual([0.125, 0.375, null, 0.5])
  })

  test('silence has no shares (null), because they are undefined', () => {
    expect(bandShares([0, 0, null])).toBeNull()
  })
})
