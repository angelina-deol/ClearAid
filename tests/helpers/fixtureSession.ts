import { LivePipeline } from '../../src/analysis/livePipeline.ts'
import type { SessionSummary } from '../../src/types/session.ts'

/**
 * M3 exit gate: "aggregates match hand-computed values for a fixture session".
 *
 * Every number below is derived by hand in the comments, not by running the code.
 *
 * Sample rate 16,384 Hz, so one second is exactly 16 hops of 1,024 samples, which keeps the
 * arithmetic exact. (Assignment at 44.1 and 48 kHz is tested in sessionAggregator.test.ts.)
 *
 * The signal is constant (DC) within each block of 1,024 samples ("hop block" H_i), so a frame's
 * RMS is known exactly: frame s covers H_s and H_{s+1}, and its power is the mean of their powers.
 * DC has no energy in any octave band and no clear peak, so the fixture is about levels, segments
 * and quality, not spectrum or speech.
 *
 *   H0–H31   (s 0–2)   value 0.1   power 0.01      (−20 dBFS)
 *   H32–H47  (s 2–3)   value 0.01  power 0.0001    (−40 dBFS)
 *   H48–H55  (s 3.0–3.5)  missing: the worklet dropped 8,192 samples (0.5 s)
 *   H56–H63  (s 3.5–4) value 0.01  power 0.0001
 *   H64–H79  (s 4–5)   value 1.0   power 1         (0 dBFS, clipped)
 *   H80–H83  (s 5–5.25) value 0.1  power 0.01
 *   End of stream: 84 · 1,024 = 86,016 samples = 5.25 s.
 *
 * Wall clock: audio arrives on time, except that before H64 the context stalled for 2 s.
 */
export const FIXTURE_FS = 16_384
const FS = FIXTURE_FS
const HOP = 1024
const BATCH = 2048
const VALUES: (number | null)[] = [
  ...new Array<number>(32).fill(0.1),
  ...new Array<number>(16).fill(0.01),
  ...new Array<null>(8).fill(null),
  ...new Array<number>(8).fill(0.01),
  ...new Array<number>(16).fill(1.0),
  ...new Array<number>(4).fill(0.1),
]

export function runFixture(): { pipeline: LivePipeline; summary: SessionSummary } {
  let wall = 0
  const pipeline = new LivePipeline(FS, { now: () => 0, wallClock: () => wall })
  let dropped = 0
  for (let h = 0; h < VALUES.length; h += 2) {
    const start = h * HOP
    if (VALUES[h] === null) {
      dropped += BATCH // the worklet counts drops; the next batch's startSample jumps
      continue
    }
    const batch = new Float32Array(BATCH)
    batch.fill(VALUES[h] as number, 0, HOP)
    batch.fill(VALUES[h + 1] as number, HOP)
    // Arrival time = audio time of the batch end, plus 2 s once the stall has happened.
    wall = ((start + BATCH) / FS) * 1000 + (h >= 64 ? 2000 : 0)
    pipeline.push(batch, start, dropped)
  }
  const summary = pipeline.finish()
  return { pipeline, summary }
}
