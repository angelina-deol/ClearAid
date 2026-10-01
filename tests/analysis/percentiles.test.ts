import { describe, expect, test } from 'vitest'
import { LevelHistogram } from '../../src/analysis/levelHistogram.ts'
import { RollingPercentile } from '../../src/analysis/rollingPercentile.ts'
import { mulberry32 } from '../helpers/signals.ts'

/** Independent oracle: sort a copy and take nearest rank ceil(p·n/100). */
function nearestRank(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.max(1, Math.ceil((p * sorted.length) / 100)) - 1]
}

describe('RollingPercentile', () => {
  test('empty window gives null, not 0', () => {
    expect(new RollingPercentile(5, 10).value()).toBeNull()
  })

  test('matches a sort-based oracle on the last W values of a random stream', () => {
    const rand = mulberry32(42)
    const w = 50
    const rp = new RollingPercentile(w, 10)
    const all: number[] = []
    for (let i = 0; i < 500; i++) {
      // Coarse values so ties occur, which exercises removal of duplicates.
      const v = Math.round(rand() * 40) - 80
      rp.add(v)
      all.push(v)
      expect(rp.value()).toBe(nearestRank(all.slice(-w), 10))
      expect(rp.count).toBe(Math.min(all.length, w))
    }
  })

  test('nearest rank, worked by hand: 10th percentile of 1..30 is the 3rd value', () => {
    // ceil(10 · 30 / 100) = 3. Computed as (0.1 · 30) it would be 3.0000000000000004 → rank 4.
    const rp = new RollingPercentile(30, 10)
    for (let v = 1; v <= 30; v++) rp.add(v)
    expect(rp.value()).toBe(3)
  })

  test('old values leave the window', () => {
    const rp = new RollingPercentile(3, 100) // maximum of the last 3
    for (const v of [9, 1, 2, 3]) rp.add(v)
    expect(rp.value()).toBe(3)
  })

  test('rejects invalid arguments and NaN', () => {
    expect(() => new RollingPercentile(0, 10)).toThrow(RangeError)
    expect(() => new RollingPercentile(5, 0)).toThrow(RangeError)
    expect(() => new RollingPercentile(5, 10).add(NaN)).toThrow(RangeError)
  })
})

describe('LevelHistogram', () => {
  test('empty gives null', () => {
    expect(new LevelHistogram().percentile(50)).toBeNull()
  })

  test('within 0.05 dB of the exact nearest-rank value', () => {
    const rand = mulberry32(7)
    const h = new LevelHistogram()
    const values: number[] = []
    for (let i = 0; i < 2000; i++) {
      const v = -90 + 80 * rand()
      h.add(v)
      values.push(v)
    }
    for (const p of [10, 50, 90]) {
      expect(Math.abs(h.percentile(p)! - nearestRank(values, p))).toBeLessThanOrEqual(0.05 + 1e-9)
    }
  })

  test('grid values come out exact, and L-numbers map to percentiles', () => {
    const h = new LevelHistogram()
    for (const v of [-40, -40, -20, -20, -20, -20, -20, -20, 0, 0]) h.add(v)
    expect(h.percentile(10)).toBe(-40) // L90: rank 1
    expect(h.percentile(50)).toBe(-20) // L50: rank 5
    expect(h.percentile(90)).toBe(0) // L10: rank 9
  })

  test('levels outside −120…0 dBFS are clamped to the end bins', () => {
    const h = new LevelHistogram()
    h.add(-200)
    h.add(3)
    expect(h.percentile(50)).toBe(-120)
    expect(h.percentile(100)).toBe(0)
  })
})
