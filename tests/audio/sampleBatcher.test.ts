import { describe, expect, test } from 'vitest'
import { SampleBatcher } from '../../src/audio/sampleBatcher.ts'

/** Ramp where sample i has value i: exact in float32 up to 2^24, so contents are checkable. */
function ramp(start: number, length: number): Float32Array {
  return Float32Array.from({ length }, (_, i) => start + i)
}

/** Collects copies of every emitted batch (the batcher reuses its buffer). */
function collect(batchSize: number) {
  const batches: { start: number; samples: number[] }[] = []
  const batcher = new SampleBatcher(batchSize, (samples, start) => {
    batches.push({ start, samples: Array.from(samples) })
  })
  return { batcher, batches }
}

describe('SampleBatcher', () => {
  test.each([0, -1, 1.5, Number.NaN])('rejects batch size %s', (size) => {
    expect(() => new SampleBatcher(size, () => {})).toThrow(RangeError)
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

  test('consecutive batches are contiguous: next start = previous start + size', () => {
    const { batcher, batches } = collect(64)
    for (let b = 0; b < 40; b++) batcher.push(ramp(b * 128, 128))
    expect(batches).toHaveLength(80)
    batches.forEach((batch, i) => {
      expect(batch.start).toBe(i * 64)
      expect(batch.samples[0]).toBe(i * 64)
    })
  })

  test('ignores empty blocks', () => {
    const { batcher, batches } = collect(4)
    batcher.push(new Float32Array(0))
    expect(batches).toHaveLength(0)
    expect(batcher.samplesReceived).toBe(0)
  })

  test('reuses one buffer for every batch (callers must copy)', () => {
    const seen: Float32Array[] = []
    const batcher = new SampleBatcher(4, (samples) => seen.push(samples))
    batcher.push(ramp(0, 8))
    expect(seen).toHaveLength(2)
    expect(seen[0]).toBe(seen[1])
  })
})
