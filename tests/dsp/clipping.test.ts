import { describe, expect, test } from 'vitest'
import { detectClipping } from '../../src/dsp/clipping.ts'
import { hardClip, sine } from '../helpers/signals.ts'

const FS = 48_000

describe('detectClipping', () => {
  test('a clean sine just below full scale has no clipping', () => {
    expect(detectClipping(sine(2048, 1000, FS, 0.99))).toEqual({ clippedSamples: 0, events: 0 })
  })

  test('an overdriven sine hard-clipped to ±1 is detected once per flattened half-cycle', () => {
    // 1 kHz at 48 kHz: 48 samples per cycle, so 4,800 samples hold 100 cycles = 200 half-cycles.
    const result = detectClipping(hardClip(sine(4800, 1000, FS, 1.5)))
    expect(result.events).toBe(200)
    expect(result.clippedSamples).toBeGreaterThan(200 * 3)
  })

  test('a single full-scale sample is a peak, not clipping', () => {
    expect(detectClipping(Float32Array.from([0, 0.5, 1, 0.5, 0])).events).toBe(0)
  })

  test('runs of 2 do not count; runs of 3 do (threshold inclusive at 0.999)', () => {
    expect(detectClipping(Float32Array.from([0, 1, 1, 0])).events).toBe(0)
    expect(detectClipping(Float32Array.from([0, 0.999, 0.999, 0.999, 0]))).toEqual({
      clippedSamples: 3,
      events: 1,
    })
  })

  test('negative clipping and a run at the end of the frame are counted', () => {
    expect(detectClipping(Float32Array.from([-1, -1, -1, 0, 1, 1, 1]))).toEqual({
      clippedSamples: 6,
      events: 2,
    })
  })
})
