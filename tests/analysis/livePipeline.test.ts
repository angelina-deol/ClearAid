import { describe, expect, test } from 'vitest'
import { LivePipeline } from '../../src/analysis/livePipeline.ts'
import { hardClip, sine, whiteNoise } from '../helpers/signals.ts'

const FS = 48_000
const BATCH = 2048

/** Feeds `signal` in 2,048-sample batches, as the worklet would. */
function feed(pipeline: LivePipeline, signal: Float32Array, start = 0, dropped = 0) {
  for (let i = 0; i + BATCH <= signal.length; i += BATCH) {
    pipeline.push(signal.subarray(i, i + BATCH), start + i, dropped)
  }
}

describe('LivePipeline', () => {
  test('each batch yields two frames once the first frame has filled', () => {
    const p = new LivePipeline(FS)
    feed(p, sine(BATCH * 10, 1000, FS, 0.5))
    expect(p.counters.batches).toBe(10)
    // 20,480 samples: frames at 0, 1,024, … while start + 2,048 <= 20,480 → 19 frames.
    expect(p.counters.frames).toBe(19)
    expect(p.samplesReceived).toBe(BATCH * 10)
  })

  test('measures a half-scale 1 kHz sine end to end', () => {
    const p = new LivePipeline(FS)
    feed(p, sine(BATCH * 20, 1000, FS, 0.5))
    expect(Math.abs((p.latest?.dominantHz ?? 0) - 1000)).toBeLessThan(2)
    expect(Math.abs(p.displayLevelDbfs - -9.03)).toBeLessThan(0.05)
    const loudest = p.displayBandDbfs.indexOf(Math.max(...p.displayBandDbfs.map((d) => d ?? -999)))
    expect(p.analyzer.bands[loudest].centerHz).toBe(1000)
  })

  test('copies what it needs: overwriting a batch after push() changes nothing', () => {
    const a = new LivePipeline(FS)
    const b = new LivePipeline(FS)
    const signal = whiteNoise(BATCH * 4, 3, 0.3)
    for (let i = 0; i < 4; i++) {
      const batch = signal.slice(i * BATCH, (i + 1) * BATCH)
      a.push(batch, i * BATCH, 0)
      batch.fill(0.9) // the worklet reuses the buffer
      b.push(signal.subarray(i * BATCH, (i + 1) * BATCH), i * BATCH, 0)
    }
    expect(a.latest).toEqual(b.latest)
  })

  test('counts a gap from dropped batches, and the gap equals what the worklet reported', () => {
    const p = new LivePipeline(FS)
    const signal = sine(BATCH * 8, 440, FS, 0.5)
    feed(p, signal.subarray(0, BATCH * 3)) // batches 0–2
    // Batches 3 and 4 dropped by the worklet: 4,096 samples.
    feed(p, signal.subarray(BATCH * 5), BATCH * 5, 2 * BATCH)
    expect(p.counters.gaps).toBe(1)
    expect(p.counters.gapSamples).toBe(2 * BATCH)
    expect(p.counters.droppedSamples).toBe(2 * BATCH)
    expect(p.samplesReceived).toBe(BATCH * 8)
  })

  test('display smoothing: α = exp(−hop / (fs·τ)); the first frame initialises without a ramp', () => {
    const p = new LivePipeline(FS)
    expect(p.smoothingFactor).toBeCloseTo(Math.exp(-1024 / (FS * 0.125)), 12)
    feed(p, sine(BATCH, 1000, FS, 0.5)) // exactly one frame
    expect(p.counters.frames).toBe(1)
    expect(Math.abs(p.displayLevelDbfs - -9.03)).toBeLessThan(0.05)
  })

  test('smoothed level follows an exponential average of frame power (independent oracle)', () => {
    // A step from a 0.5 sine to silence. Oracle: mean square of every frame computed directly
    // from the signal, averaged with α = exp(−hop / (fs·τ)) written out here.
    const signal = new Float32Array(BATCH * 13)
    signal.set(sine(BATCH * 10, 1000, FS, 0.5))
    const p = new LivePipeline(FS)
    feed(p, signal)

    const alpha = Math.exp(-1024 / (FS * 0.125))
    let smoothed = 0
    let frames = 0
    for (let start = 0; start + 2048 <= signal.length; start += 1024) {
      let sum = 0
      for (let n = start; n < start + 2048; n++) sum += signal[n] * signal[n]
      const power = sum / 2048
      smoothed = frames === 0 ? power : alpha * smoothed + (1 - alpha) * power
      frames += 1
    }
    expect(p.counters.frames).toBe(frames)
    expect(p.displayLevelDbfs).toBeCloseTo(10 * Math.log10(smoothed), 6)
    // The frame straddling the step is half silence, so it pulls the average down too:
    // after 6 decaying frames the level is ~4 dB below the sine's −9.03 dBFS.
    expect(p.displayLevelDbfs).toBeLessThan(-13)
  })

  test('smoothingSeconds = 0 shows the latest frame exactly', () => {
    const p = new LivePipeline(FS, { smoothingSeconds: 0 })
    feed(p, sine(BATCH * 4, 1000, FS, 0.5))
    feed(p, new Float32Array(BATCH * 2), BATCH * 4)
    expect(p.displayLevelDbfs).toBe(-120)
  })

  test('flags recent clipping, and clears the flag 2 s of audio later', () => {
    const p = new LivePipeline(FS)
    feed(p, hardClip(sine(BATCH * 2, 500, FS, 2)))
    expect(p.counters.framesWithClipping).toBeGreaterThan(0)
    expect(p.clippingRecent).toBe(true)
    const twoSeconds = Math.ceil((2 * FS) / BATCH) + 1
    feed(p, sine(BATCH * twoSeconds, 500, FS, 0.5), BATCH * 2)
    expect(p.clippingRecent).toBe(false)
  })

  test('marks the 8 kHz band unavailable at 16 kHz (null, never a level)', () => {
    const p = new LivePipeline(16_000)
    feed(p, whiteNoise(BATCH * 3, 1, 0.3))
    expect(p.displayBandDbfs[6]).toBeNull()
    expect(p.displayBandDbfs[5]).not.toBeNull()
  })

  test('profiles analysis time with the injected clock', () => {
    let t = 0
    const p = new LivePipeline(FS, { now: () => (t += 0.5) }) // every call advances 0.5 ms
    feed(p, sine(BATCH * 2, 1000, FS, 0.5))
    expect(p.counters.frames).toBe(3)
    expect(p.counters.analysisMsTotal).toBeCloseTo(1.5, 12)
    expect(p.counters.analysisMsMax).toBeCloseTo(0.5, 12)
  })

  test('rejects a negative smoothing time', () => {
    expect(() => new LivePipeline(FS, { smoothingSeconds: -1 })).toThrow(RangeError)
  })
})
