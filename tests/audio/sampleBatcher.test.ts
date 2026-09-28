import { describe, expect, test } from 'vitest'
import { SampleBatcher } from '../../src/audio/sampleBatcher.ts'

/** Ramp where sample i has value i: exact in float32 up to 2^24, so contents are checkable. */
function ramp(start: number, length: number): Float32Array {
  return Float32Array.from({ length }, (_, i) => start + i)
}

interface Emitted {
  buffer: Float32Array
  start: number
  dropped: number
  samples: number[]
}

/**
 * Collects every emitted batch. With `autoRelease`, each buffer goes straight back to the pool,
 * as the main thread does when it keeps up; otherwise the test releases buffers itself.
 */
function collect(batchSize: number, poolSize = 4, autoRelease = true) {
  const batches: Emitted[] = []
  const batcher: SampleBatcher = new SampleBatcher(batchSize, poolSize, (buffer, start, dropped) => {
    batches.push({ buffer, start, dropped, samples: Array.from(buffer) })
    if (autoRelease) batcher.release(buffer)
  })
  return { batcher, batches }
}

describe('SampleBatcher: batching', () => {
  test.each([0, -1, 1.5, Number.NaN])('rejects batch size %s', (size) => {
    expect(() => new SampleBatcher(size, 4, () => {})).toThrow(RangeError)
  })

  test.each([0, -1, 2.5])('rejects pool size %s', (size) => {
    expect(() => new SampleBatcher(8, size, () => {})).toThrow(RangeError)
  })

  test('emits one 2,048-sample batch after exactly 16 render quanta of 128', () => {
    const { batcher, batches } = collect(2048)
    for (let q = 0; q < 15; q++) batcher.push(ramp(q * 128, 128))
    expect(batches).toHaveLength(0)
    batcher.push(ramp(15 * 128, 128))
    expect(batches).toHaveLength(1)
    expect(batches[0].start).toBe(0)
    expect(batches[0].samples).toEqual(Array.from(ramp(0, 2048)))
  })

  test('handles blocks that straddle batch boundaries', () => {
    const { batcher, batches } = collect(2048)
    // 100 does not divide 2,048, so some blocks are split across two batches.
    for (let b = 0; b < 50; b++) batcher.push(ramp(b * 100, 100))
    expect(batches.map((b) => b.start)).toEqual([0, 2048])
    expect(batches[0].samples).toEqual(Array.from(ramp(0, 2048)))
    expect(batches[1].samples).toEqual(Array.from(ramp(2048, 2048)))
    expect(batcher.samplesReceived).toBe(5000)
  })

  test('splits one block larger than the batch into several batches', () => {
    const { batcher, batches } = collect(8)
    batcher.push(ramp(0, 20))
    expect(batches.map((b) => b.start)).toEqual([0, 8])
    expect(batches[1].samples).toEqual(Array.from(ramp(8, 8)))
    expect(batcher.samplesReceived).toBe(20)
  })

  test('consecutive batches are contiguous when the consumer keeps up', () => {
    const { batcher, batches } = collect(64)
    for (let b = 0; b < 40; b++) batcher.push(ramp(b * 128, 128))
    expect(batches).toHaveLength(80)
    batches.forEach((batch, i) => {
      expect(batch.start).toBe(i * 64)
      expect(batch.samples[0]).toBe(i * 64)
      expect(batch.dropped).toBe(0)
    })
  })

  test('ignores empty blocks', () => {
    const { batcher, batches } = collect(4)
    batcher.push(new Float32Array(0))
    expect(batches).toHaveLength(0)
    expect(batcher.samplesReceived).toBe(0)
  })
})

describe('SampleBatcher: buffer pool', () => {
  test('cycles through the pool: released buffers are reused, nothing is allocated', () => {
    const { batcher, batches } = collect(4, 2)
    batcher.push(ramp(0, 24))
    const distinct = new Set(batches.map((b) => b.buffer))
    expect(batches).toHaveLength(6)
    expect(distinct.size).toBeLessThanOrEqual(2)
  })

  test('a handed-off buffer is never written again until it is released', () => {
    const { batcher, batches } = collect(4, 3, false)
    batcher.push(ramp(0, 8))
    const first = batches[0]
    batcher.push(ramp(8, 4))
    expect(Array.from(first.buffer)).toEqual([0, 1, 2, 3])
    expect(batcher.inFlight).toBe(3)
  })

  test('when the pool is exhausted, the newest samples are dropped and counted', () => {
    const { batcher, batches } = collect(4, 2, false)
    batcher.push(ramp(0, 8)) // both buffers handed off
    batcher.push(ramp(8, 6)) // nowhere to put these
    expect(batches).toHaveLength(2)
    expect(batcher.droppedSamples).toBe(6)
    expect(batcher.samplesReceived).toBe(14)
  })

  test('after a release, batching resumes and startSample jumps by exactly the dropped samples', () => {
    const { batcher, batches } = collect(4, 2, false)
    batcher.push(ramp(0, 8))
    batcher.push(ramp(8, 6)) // dropped: 8 … 13
    batcher.release(batches[0].buffer)
    batcher.push(ramp(14, 4))
    const resumed = batches[2]
    expect(resumed.start).toBe(14)
    expect(resumed.samples).toEqual([14, 15, 16, 17])
    expect(resumed.dropped).toBe(6)
    // The consumer's view: previous batch ended at 8, next starts at 14 → a 6-sample gap.
    expect(resumed.start - (batches[1].start + 4)).toBe(resumed.dropped)
  })

  test('drops the remainder of a block mid-way, keeping the part that fitted', () => {
    const { batcher, batches } = collect(4, 1, false)
    batcher.push(ramp(0, 6)) // 0–3 fill the only buffer; 4, 5 are dropped
    expect(batches[0].samples).toEqual([0, 1, 2, 3])
    expect(batcher.droppedSamples).toBe(2)
  })

  test('rejects a buffer of the wrong size or one it never handed out', () => {
    const { batcher, batches } = collect(4, 2, false)
    expect(batcher.release(new Float32Array(4))).toBe(false) // nothing outstanding
    batcher.push(ramp(0, 4))
    expect(batcher.release(new Float32Array(8))).toBe(false)
    expect(batcher.release(batches[0].buffer)).toBe(true)
    expect(batcher.release(batches[0].buffer)).toBe(false) // double release
    expect(batcher.inFlight).toBe(0)
  })
})
