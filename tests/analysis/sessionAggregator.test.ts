import { describe, expect, test } from 'vitest'
import { SessionAggregator } from '../../src/analysis/sessionAggregator.ts'
import { HOP_SIZE } from '../../src/dsp/constants.ts'
import type { FrameFeatures } from '../../src/dsp/frameAnalyzer.ts'
import { octaveBands } from '../../src/dsp/frequencyBands.ts'

function frame(startSample: number, opts: Partial<FrameFeatures> = {}): FrameFeatures {
  const rms = opts.rms ?? 0.1
  return {
    startSample,
    rms,
    levelDbfs: 20 * Math.log10(rms),
    peak: rms,
    clipping: { events: 0, clippedSamples: 0 },
    bandPowers: [1, 1, 1, 1, 1, 1, 1],
    dominantHz: null,
    ...opts,
  }
}

const clipped = { events: 1, clippedSamples: 10 }

describe('SessionAggregator: frame-to-segment assignment', () => {
  for (const fs of [44_100, 48_000]) {
    test(`at ${fs} Hz a frame goes to the segment containing its centre sample`, () => {
      const agg = new SessionAggregator(fs, octaveBands(fs, 2048))
      const frames = Math.floor((10 * fs - 2048) / HOP_SIZE) + 1 // every frame in 10 s
      for (let s = 0; s < frames; s++) agg.addFrame(frame(s * HOP_SIZE), null)
      agg.finish(10 * fs, null)

      // Oracle: count centres (s·1024 + 1024) per second directly.
      const expected = new Array<number>(10).fill(0)
      for (let s = 0; s < frames; s++) expected[Math.floor((s * HOP_SIZE + 1024) / fs)] += 1
      expect(agg.segments.map((g) => g.frames)).toEqual(expected)
      expect(expected.reduce((a, b) => a + b)).toBe(frames)
      // 1,024 does not divide the sample rate, so full segments hold 43 or 44 (44.1k) or 46 or 47 (48k) frames.
      const middle = new Set(expected.slice(1, -1))
      expect([...middle].every((n) => Math.abs(n - fs / HOP_SIZE) < 1)).toBe(true)
    })
  }
})

describe('SessionAggregator: segments and quality', () => {
  const FS = 48_000
  const bands = () => octaveBands(FS, 2048)

  test('a gap is split across the segments it overlaps; segments inside it exist with null values', () => {
    const agg = new SessionAggregator(FS, bands())
    agg.addFrame(frame(0), null)
    agg.addGap(40_000, 150_000) // 8,000 in seg 0, 48,000 in seg 1 and 2, 6,000 in seg 3
    agg.addFrame(frame(150_000), null) // centre 151,024 → seg 3
    const summary = agg.finish(160_000, null)
    expect(agg.segments.map((g) => g.quality.gapSamples)).toEqual([8000, 48000, 48000, 6000])
    expect(agg.segments[1].frames).toBe(0)
    expect(agg.segments[1].leqDbfs).toBeNull()
    expect(agg.segments[1].bandShares).toBeNull()
    expect(summary.quality.gaps).toBe(1)
    expect(summary.quality.lostMs).toBeCloseTo((110_000 / FS) * 1000, 9)
    expect(summary.receivedSeconds).toBeCloseTo(50_000 / FS, 12)
  })

  test('the final segment is partial and records its real duration', () => {
    const agg = new SessionAggregator(FS, bands())
    const summary = agg.finish(FS * 2 + 12_000, null)
    expect(agg.segments).toHaveLength(3)
    expect(agg.segments[2].durationSamples).toBe(12_000)
    expect(agg.segments[2].quality.partial).toBe(true)
    expect(agg.segments[1].quality.partial).toBe(false)
    expect(summary.partialFinalSegment).toBe(true)
  })

  test('an interruption confirmed after its segment closed still marks that segment', () => {
    const agg = new SessionAggregator(FS, bands())
    for (let s = 0; s < 100; s++) agg.addFrame(frame(s * HOP_SIZE), null) // up to ~2.1 s
    expect(agg.segments.length).toBeGreaterThanOrEqual(2)
    agg.addInterruption({ atSample: 10_000, durationMs: 1500 })
    const summary = agg.finish(100 * HOP_SIZE + 1024, null)
    expect(agg.segments[0].quality.interrupted).toBe(true)
    expect(agg.segments[1].quality.interrupted).toBe(false)
    expect(summary.quality.interruptions).toEqual([{ atSample: 10_000, durationMs: 1500 }])
    expect(summary.quality.interruptedMs).toBe(1500)
  })

  test('clipped frames count in level and peak but not in band shares or dominant frequency (D50)', () => {
    const agg = new SessionAggregator(FS, bands())
    agg.addFrame(frame(0, { rms: 0.1, bandPowers: [1, 0, 0, 0, 0, 0, 0], dominantHz: 125 }), null)
    agg.addFrame(frame(HOP_SIZE, { rms: 0.9, peak: 1, clipping: clipped, bandPowers: [0, 0, 0, 0, 0, 0, 9], dominantHz: 8000 }), null)
    const summary = agg.finish(FS, null)
    // Leq of powers 0.01 and 0.81: 10·log10(0.41) = −3.872 dB.
    expect(summary.leqDbfs).toBeCloseTo(10 * Math.log10(0.41), 9)
    expect(summary.peakDbfs).toBeCloseTo(0, 9)
    expect(summary.bandShares).toEqual([1, 0, 0, 0, 0, 0, 0])
    expect(summary.dominantBandHz).toBe(125)
    expect(summary.tonalFraction).toBe(1) // 1 of 1 unclipped frames
    expect(summary.quality.clippedFrameFraction).toBe(0.5)
    expect(agg.segments[0].quality.clippedFrames).toBe(1)
  })

  test('segment dominant frequency is the median of its tonal frames', () => {
    const agg = new SessionAggregator(FS, bands())
    for (const [i, hz] of [990, 1010, null, 1000, 2000].entries()) {
      agg.addFrame(frame(i * HOP_SIZE, { dominantHz: hz }), null)
    }
    const summary = agg.finish(FS, null)
    expect(agg.segments[0].dominantHz).toBe(1005) // median of 990, 1000, 1010, 2000
    expect(agg.segments[0].tonalFraction).toBe(0.8)
    expect(summary.dominantBandHz).toBe(1000) // 3 of 4 tonal frames
  })

  test('speech fraction counts only decided frames', () => {
    const agg = new SessionAggregator(FS, bands())
    const decisions = [null, null, true, false, true, true]
    decisions.forEach((d, i) => agg.addFrame(frame(i * HOP_SIZE), d))
    expect(agg.finish(FS, null).speechFraction).toBe(0.75)
  })

  test('an empty session gives nulls, not zeros', () => {
    const summary = new SessionAggregator(FS, bands()).finish(0, null)
    expect(summary.segments).toBe(0)
    expect(summary.leqDbfs).toBeNull()
    expect(summary.l90Dbfs).toBeNull()
    expect(summary.levelVariationDb).toBeNull()
    expect(summary.speechFraction).toBeNull()
    expect(summary.bandShares).toBeNull()
    expect(summary.quality.clippedFrameFraction).toBeNull()
  })

  test('nothing can be added after finish', () => {
    const agg = new SessionAggregator(FS, bands())
    agg.finish(FS, null)
    expect(() => agg.addFrame(frame(0), null)).toThrow()
    expect(() => agg.finish(FS, null)).toThrow()
  })
})
