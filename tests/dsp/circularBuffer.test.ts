import { describe, expect, test } from 'vitest'
import { CircularBuffer } from '../../src/dsp/circularBuffer.ts'
import { ramp } from '../helpers/signals.ts'

function contents(buffer: CircularBuffer): number[] {
  const out = new Float32Array(buffer.size)
  buffer.peek(out)
  return Array.from(out)
}

describe('CircularBuffer', () => {
  test.each([0, -1, 2.5, Number.NaN])('rejects capacity %s', (capacity) => {
    expect(() => new CircularBuffer(capacity)).toThrow(RangeError)
  })

  test('is first-in, first-out', () => {
    const b = new CircularBuffer(8)
    b.write(ramp(0, 5))
    expect(contents(b)).toEqual([0, 1, 2, 3, 4])
    b.discard(2)
    expect(contents(b)).toEqual([2, 3, 4])
  })

  test('keeps order across the wrap point', () => {
    const b = new CircularBuffer(8)
    b.write(ramp(0, 6))
    b.discard(4) // read index now 4; next write wraps past the end
    b.write(ramp(6, 5))
    expect(b.size).toBe(7)
    expect(contents(b)).toEqual([4, 5, 6, 7, 8, 9, 10])
    expect(b.overwritten).toBe(0)
  })

  test('distinguishes full from empty (indices coincide in both states)', () => {
    const b = new CircularBuffer(4)
    expect(b.size).toBe(0)
    b.write(ramp(0, 4))
    expect(b.size).toBe(4)
    expect(contents(b)).toEqual([0, 1, 2, 3])
    b.discard(4)
    expect(b.size).toBe(0)
    expect(contents(b)).toEqual([])
  })

  test('overflow overwrites the oldest samples and counts them', () => {
    const b = new CircularBuffer(4)
    b.write(ramp(1, 3)) // 1 2 3
    b.write(ramp(4, 3)) // 4 5 6 → 1 and 2 are lost
    expect(contents(b)).toEqual([3, 4, 5, 6])
    expect(b.overwritten).toBe(2)
  })

  test('a single write larger than the capacity keeps only the newest samples', () => {
    const b = new CircularBuffer(4)
    b.write(ramp(100, 2))
    b.write(ramp(1, 10))
    expect(contents(b)).toEqual([7, 8, 9, 10])
    expect(b.overwritten).toBe(2 + 6)
  })

  test('peek does not consume; partial peeks return the oldest samples', () => {
    const b = new CircularBuffer(8)
    b.write(ramp(0, 6))
    const out = new Float32Array(3)
    b.peek(out, 3)
    b.peek(out, 3)
    expect(Array.from(out)).toEqual([0, 1, 2])
    expect(b.size).toBe(6)
  })

  test('rejects reading or discarding more than is stored', () => {
    const b = new CircularBuffer(8)
    b.write(ramp(0, 3))
    expect(() => b.peek(new Float32Array(4))).toThrow(RangeError)
    expect(() => b.peek(new Float32Array(2), 3)).toThrow(RangeError)
    expect(() => b.discard(4)).toThrow(RangeError)
    expect(() => b.discard(-1)).toThrow(RangeError)
  })

  test('clear empties the buffer but keeps the overflow count', () => {
    const b = new CircularBuffer(2)
    b.write(ramp(0, 3))
    b.clear()
    expect(b.size).toBe(0)
    expect(b.overwritten).toBe(1)
    b.write(ramp(5, 2))
    expect(contents(b)).toEqual([5, 6])
  })
})
