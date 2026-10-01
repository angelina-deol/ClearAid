import { beforeAll, describe, expect, test } from 'vitest'
import type { LivePipeline } from '../../src/analysis/livePipeline.ts'
import type { SessionSummary } from '../../src/types/session.ts'
import { runFixture } from '../helpers/fixtureSession.ts'

/**
 * M3 exit gate: "aggregates match hand-computed values for a fixture session".
 * The fixture and its derivation are in tests/helpers/fixtureSession.ts; every expected number
 * below is worked out by hand in the comments, not by running the code.
 */
const BATCH = 2048
const dB = (power: number) => 10 * Math.log10(power)
/** Float32 storage of 0.1 and 0.01 shifts levels by about 1e-7 dB. */
const DB_TOLERANCE = 1e-4

describe('fixture session (hand-computed)', () => {
  let pipeline: LivePipeline
  let summary: SessionSummary
  beforeAll(() => ({ pipeline, summary } = runFixture()))

  /*
   * Frames: s = 0…46 before the gap (the last needs H46, H47; H47's remainder is discarded at
   * the gap) and s = 56…82 after it (the last needs H82, H83). 47 + 27 = 74 frames.
   * Segment of frame s = floor(centre / 16,384) = floor((s + 1) / 16).
   *
   *   seg 0: s 0–14  (15 frames), all power 0.01                    → Leq −20
   *   seg 1: s 15–30 (16), all 0.01                                  → Leq −20
   *   seg 2: s 31–46 (16): s31 straddles H31/H32 → (0.01 + 0.0001)/2 = 0.00505; 15 × 0.0001
   *          mean = (0.00505 + 0.0015)/16 = 0.000409375               → Leq −33.879
   *   seg 3: s 56–62 (7, s47–55 missing), all 0.0001                 → Leq −40; gap 8,192 samples
   *   seg 4: s 63–78 (16): s63 = (0.0001 + 1)/2 = 0.50005; 15 × 1
   *          mean = 15.50005/16 = 0.968753…                          → Leq −0.1379; all 16 clipped
   *   seg 5: s 79–82 (4): s79 = (1 + 0.01)/2 = 0.505; 3 × 0.01
   *          mean = 0.535/4 = 0.13375                                → Leq −8.737; partial (4,096)
   */
  test('frames are assigned by centre sample', () => {
    expect(pipeline.aggregator.segments.map((s) => s.frames)).toEqual([15, 16, 16, 7, 16, 4])
    expect(summary.frames).toBe(74)
  })

  test('segment Leq is the mean frame power in dB, not the mean of dB values', () => {
    const expected = [dB(0.01), dB(0.01), dB(0.000409375), dB(0.0001), dB(15.50005 / 16), dB(0.13375)]
    const actual = pipeline.aggregator.segments.map((s) => s.leqDbfs as number)
    actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i], 4))
    // For seg 2 an arithmetic mean of dB would give (−22.967 + 15 · −40)/16 = −38.94, 5 dB lower.
    expect(Math.abs(actual[2] - dB(0.000409375))).toBeLessThan(DB_TOLERANCE)
  })

  test('segment peaks: the loudest sample of any frame in the segment', () => {
    // seg 2 contains frame 31, which includes H31 (0.1); seg 5 contains frame 79 (H79 = 1.0).
    const peaks = pipeline.aggregator.segments.map((s) => s.peakDbfs as number)
    ;[-20, -20, -20, -40, 0, 0].forEach((p, i) => expect(peaks[i]).toBeCloseTo(p, 4))
  })

  test('quality flags mark the affected segments, not the whole session', () => {
    const q = pipeline.aggregator.segments.map((s) => s.quality)
    expect(q.map((x) => x.gapSamples)).toEqual([0, 0, 0, 8192, 0, 0])
    // Clipped frames: s63–78 in seg 4 (16) and s79 in seg 5 (1).
    expect(q.map((x) => x.clippedFrames)).toEqual([0, 0, 0, 0, 16, 1])
    // The stall ended where H64 resumed: sample 65,536, in seg 4.
    expect(q.map((x) => x.interrupted)).toEqual([false, false, false, false, true, false])
    expect(q.map((x) => x.partial)).toEqual([false, false, false, false, false, true])
    expect(pipeline.aggregator.segments[5].durationSamples).toBe(4096)
  })

  /*
   * Session Leq: total power = seg sums 0.15 + 0.16 + 0.00655 + 0.0007 + 15.50005 + 0.535
   *            = 16.35230 over 74 frames → 10·log10(0.220977) = −6.5565 dB.
   *
   * Frame levels sorted (74): 22 × −40 (s32–46, s56–62), 1 × −22.967 (s31),
   * 34 × −20 (s0–30, s80–82), 1 × −3.010 (s63), 1 × −2.967 (s79), 15 × 0 (s64–78).
   *   L90 = rank ceil(10·74/100) = 8  → −40
   *   L50 = rank ceil(50·74/100) = 37 → −20   (ranks 24–57 are −20)
   *   L10 = rank ceil(90·74/100) = 67 → 0     (ranks 60–74 are 0)
   *   Variation L10 − L90 = 40 dB.
   */
  test('session aggregates', () => {
    expect(summary.leqDbfs as number).toBeCloseTo(dB(16.3523 / 74), 4)
    expect(summary.peakDbfs as number).toBeCloseTo(0, 4)
    expect(summary.l90Dbfs).toBe(-40)
    expect(summary.l50Dbfs).toBe(-20)
    expect(summary.l10Dbfs).toBe(0)
    expect(summary.levelVariationDb).toBe(40)
    expect(summary.segments).toBe(6)
    expect(summary.partialFinalSegment).toBe(true)
  })

  test('durations and data quality', () => {
    expect(summary.streamSeconds).toBe(5.25) // 86,016 / 16,384
    expect(summary.receivedSeconds).toBe(4.75) // minus 8,192 lost samples
    expect(summary.quality.lostMs).toBe(500)
    expect(summary.quality.gaps).toBe(1)
    expect(summary.quality.clippedFrames).toBe(17)
    expect(summary.quality.clippedFrameFraction).toBeCloseTo(17 / 74, 12)
    expect(summary.quality.interruptions).toHaveLength(1)
    expect(summary.quality.interruptions[0].atSample).toBe(65_536)
    expect(summary.quality.interruptedMs).toBeCloseTo(2000, 6)
    // Wall clock: 5.25 s of audio + 2 s stall.
    expect(summary.wallClockMs).toBeCloseTo(7250, 6)
  })

  test('nothing is invented for DC: no dominant tone, no speech', () => {
    expect(summary.dominantBandHz).toBeNull()
    expect(summary.tonalFraction).toBe(0)
    expect(summary.speechFraction).toBe(0)
  })

  test('finish is idempotent and push after finish is refused', () => {
    expect(pipeline.finish()).toBe(summary)
    expect(() => pipeline.push(new Float32Array(BATCH), 86_016, 0)).toThrow()
  })
})
