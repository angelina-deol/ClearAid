import { describe, expect, test } from 'vitest'
import { Framer } from '../../src/dsp/framing.ts'
import { mulberry32, ramp } from '../helpers/signals.ts'

/** Pushes `signal` in batches and returns copies of the emitted frames. */
function collect(frameSize: number, hopSize: number, capacity?: number) {
  const frames: { start: number; first: number; last: number; samples: Float32Array }[] = []
  const framer = new Framer(
    frameSize,
    hopSize,
    (frame, start) => {
      frames.push({ start, first: frame[0], last: frame[frame.length - 1], samples: frame.slice() })
    },
    capacity,
  )
  return { framer, frames }
}

describe('Framer', () => {
  test.each([
    [0, 1],
    [8, 0],
    [8, 9],
    [8, 2.5],
  ])('rejects frameSize %s with hopSize %s', (frameSize, hopSize) => {
    expect(() => new Framer(frameSize, hopSize, () => {})).toThrow(RangeError)
  })

  test('rejects a capacity smaller than one frame', () => {
    expect(() => new Framer(8, 4, () => {}, 7)).toThrow(RangeError)
  })

  test('emits 2,048-sample frames every 1,024 samples, tagged with their first sample', () => {
    const { framer, frames } = collect(2048, 1024)
    const n = 10_000
    for (let i = 0; i < n; i += 128) framer.push(ramp(i, Math.min(128, n - i)), i)
    // Frames fit while start + 2048 <= n: floor((n − 2048) / 1024) + 1
    expect(frames).toHaveLength(Math.floor((n - 2048) / 1024) + 1)
    frames.forEach((f, i) => {
      expect(f.start).toBe(i * 1024)
      expect(f.first).toBe(i * 1024) // ramp: sample value = stream index
      expect(f.last).toBe(i * 1024 + 2047)
    })
  })

  test('produces the same frames regardless of batch sizes', () => {
    const signal = ramp(0, 9000)
    const whole = collect(256, 64)
    whole.framer.push(signal, 0)

    const pieces = collect(256, 64)
    const random = mulberry32(7)
    for (let i = 0; i < signal.length; ) {
      const size = 1 + Math.floor(random() * 700)
      pieces.framer.push(signal.subarray(i, i + size), i)
      i += size
    }
    expect(pieces.frames.map((f) => f.start)).toEqual(whole.frames.map((f) => f.start))
    expect(pieces.frames.map((f) => Array.from(f.samples))).toEqual(
      whole.frames.map((f) => Array.from(f.samples)),
    )
  })

  test('handles a batch larger than the ring capacity without losing samples', () => {
    const { framer, frames } = collect(8, 4, 8)
    framer.push(ramp(0, 40), 0)
    expect(frames.map((f) => f.start)).toEqual([0, 4, 8, 12, 16, 20, 24, 28, 32])
    expect(frames[8].first).toBe(32)
  })

  test('supports frames without overlap (hop = frame size)', () => {
    const { framer, frames } = collect(4, 4)
    framer.push(ramp(0, 12), 0)
    expect(frames.map((f) => f.first)).toEqual([0, 4, 8])
  })

  test('uses the first batch’s startSample as the stream origin', () => {
    const { framer, frames } = collect(4, 2)
    framer.push(ramp(500, 6), 500)
    expect(frames.map((f) => f.start)).toEqual([500, 502])
  })

  test('never builds a frame across a gap, and counts what was lost', () => {
    const { framer, frames } = collect(2048, 1024)
    framer.push(ramp(0, 3000), 0) // one frame at 0; 1,976 samples still buffered
    framer.push(ramp(5000, 4096), 5000) // 2,000 samples missing
    expect(frames.map((f) => f.start)).toEqual([0, 5000, 6024, 7048])
    for (const f of frames) {
      // A frame is contiguous iff last − first = 2047 on the ramp.
      expect(f.last - f.first).toBe(2047)
    }
    expect(framer.gapCount).toBe(1)
    expect(framer.gapSamples).toBe(2000)
    expect(framer.discardedSamples).toBe(1976)
  })

  test('treats a batch that goes backwards as a discontinuity too', () => {
    const { framer } = collect(8, 4)
    framer.push(ramp(0, 6), 0)
    framer.push(ramp(3, 6), 3) // overlaps the previous batch
    expect(framer.gapCount).toBe(1)
    expect(framer.gapSamples).toBe(0)
  })

  test('reuses one frame buffer (consumers must copy)', () => {
    const seen: Float32Array[] = []
    const framer = new Framer(4, 4, (frame) => seen.push(frame))
    framer.push(ramp(0, 8), 0)
    expect(seen).toHaveLength(2)
    expect(seen[0]).toBe(seen[1])
  })

  test('reset starts a new stream', () => {
    const { framer, frames } = collect(4, 4)
    framer.push(ramp(0, 6), 0)
    framer.reset()
    framer.push(ramp(100, 4), 100)
    expect(frames.map((f) => f.start)).toEqual([0, 100])
    expect(framer.gapCount).toBe(0)
  })
})
