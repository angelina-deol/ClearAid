import { describe, expect, test } from 'vitest'
import { InterruptionDetector } from '../../src/analysis/interruptionDetector.ts'

const FS = 48_000
const BATCH = 2048
const BATCH_MS = (BATCH / FS) * 1000 // 42.67 ms

/**
 * Simulates batch arrivals. `arrivalMs(i)` gives the wall time batch i arrives; batch i covers
 * samples [i·BATCH, (i+1)·BATCH). Returns the interruptions reported, including at finish().
 */
function simulate(batches: number, arrivalMs: (i: number) => number) {
  const d = new InterruptionDetector(FS)
  const found = []
  for (let i = 0; i < batches; i++) {
    const r = d.update(arrivalMs(i), i * BATCH, (i + 1) * BATCH)
    if (r) found.push(r)
  }
  const last = d.finish()
  if (last) found.push(last)
  return found
}

describe('InterruptionDetector', () => {
  test('steady capture with arrival jitter: nothing', () => {
    // ±10 ms jitter on every batch.
    expect(simulate(500, (i) => (i + 1) * BATCH_MS + (i % 3 === 0 ? 10 : -10))).toEqual([])
  })

  test('main-thread block of 1.5 s: batches wait, then arrive in a burst. Not an interruption', () => {
    // Batches 100–134 (about 1.5 s of audio) are held until the block ends at batch 135's time.
    const blockEnd = 135 * BATCH_MS + 5
    expect(simulate(400, (i) => (i >= 100 && i < 135 ? blockEnd + (i - 100) * 0.01 : (i + 1) * BATCH_MS))).toEqual([])
  })

  test('context stall of 2 s: one interruption of 2,000 ms where audio resumed', () => {
    // From batch 200 on, every batch arrives 2 s later than its audio time.
    const found = simulate(400, (i) => (i + 1) * BATCH_MS + (i >= 200 ? 2000 : 0))
    expect(found).toHaveLength(1)
    expect(found[0].atSample).toBe(200 * BATCH)
    expect(found[0].durationMs).toBeCloseTo(2000, 6)
  })

  test('two stalls are reported separately, each with its own duration', () => {
    const found = simulate(600, (i) => (i + 1) * BATCH_MS + (i >= 100 ? 800 : 0) + (i >= 400 ? 3000 : 0))
    expect(found.map((f) => f.atSample)).toEqual([100 * BATCH, 400 * BATCH])
    expect(found[0].durationMs).toBeCloseTo(800, 6)
    expect(found[1].durationMs).toBeCloseTo(3000, 6)
  })

  test('a stall shorter than the 500 ms threshold is not reported', () => {
    expect(simulate(400, (i) => (i + 1) * BATCH_MS + (i >= 200 ? 400 : 0))).toEqual([])
  })

  test('a stall just before Stop is confirmed at finish once audio flowed again for ≥ 250 ms', () => {
    // Stall at batch 200, then 10 more batches (≈ 427 ms) before the session ends.
    const found = simulate(210, (i) => (i + 1) * BATCH_MS + (i >= 200 ? 2000 : 0))
    expect(found).toHaveLength(1)
    expect(found[0].durationMs).toBeCloseTo(2000, 6)
  })

  test('a block right before Stop, whose burst never arrived, is not confirmed at finish', () => {
    // The last 2 batches arrive late and the session ends: too short to tell from a block.
    expect(simulate(202, (i) => (i + 1) * BATCH_MS + (i >= 200 ? 2000 : 0))).toEqual([])
  })

  test('clock drift of 100 ppm over 30 minutes stays below the threshold', () => {
    const batches = Math.round((30 * 60 * FS) / BATCH)
    expect(simulate(batches, (i) => (i + 1) * BATCH_MS * 1.0001)).toEqual([])
  })
})
