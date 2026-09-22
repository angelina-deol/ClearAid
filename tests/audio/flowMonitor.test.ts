import { describe, expect, test } from 'vitest'
import { FlowMonitor, type FlowThresholds } from '../../src/audio/flowMonitor.ts'

const T: FlowThresholds = { stallMs: 1000, lostMs: 5000, maxCheckDelayMs: 1500 }

/** Calls check() every `step` ms from `from` to `to` (inclusive) and returns the changes. */
function run(monitor: FlowMonitor, from: number, to: number, step = 250) {
  const changes: [number, string][] = []
  for (let t = from; t <= to; t += step) {
    const change = monitor.check(t)
    if (change) changes.push([t, change])
  }
  return changes
}

describe('FlowMonitor', () => {
  test.each([
    { stallMs: 0, lostMs: 5000, maxCheckDelayMs: 1500 },
    { stallMs: 1000, lostMs: 1000, maxCheckDelayMs: 1500 },
  ])('rejects invalid thresholds %o', (bad) => {
    expect(() => new FlowMonitor(0, bad)).toThrow(RangeError)
  })

  test('stays flowing while batches arrive every ~46 ms', () => {
    const m = new FlowMonitor(0, T)
    for (let t = 0; t <= 10_000; t += 46) {
      m.recordBatch(t)
      expect(m.check(t)).toBeNull()
    }
    expect(m.current).toBe('flowing')
  })

  test('warns at exactly 1 s of silence and stops at exactly 5 s', () => {
    const m = new FlowMonitor(0, T)
    m.recordBatch(0)
    expect(run(m, 250, 6000)).toEqual([
      [1000, 'stalled'],
      [5000, 'lost'],
    ])
  })

  test('does not warn just below the threshold', () => {
    const m = new FlowMonitor(0, T)
    m.recordBatch(0)
    expect(m.check(999)).toBeNull()
    expect(m.current).toBe('flowing')
  })

  test('recovers to flowing when batches return after a stall', () => {
    const m = new FlowMonitor(0, T)
    m.recordBatch(0)
    run(m, 250, 2000)
    expect(m.current).toBe('stalled')
    expect(m.recordBatch(2100)).toBe('flowing')
    expect(m.recordBatch(2146)).toBeNull() // only the transition is reported
    expect(run(m, 2250, 3000)).toEqual([])
  })

  test('detects a session that never receives any audio', () => {
    const m = new FlowMonitor(0, T)
    expect(run(m, 250, 5000)).toEqual([
      [1000, 'stalled'],
      [5000, 'lost'],
    ])
  })

  test('lost is final: late batches do not revive it', () => {
    const m = new FlowMonitor(0, T)
    run(m, 250, 5000)
    expect(m.recordBatch(5100)).toBeNull()
    expect(m.check(5200)).toBeNull()
    expect(m.current).toBe('lost')
  })

  test('skips a check that runs late, because the main thread was blocked, not the audio', () => {
    const m = new FlowMonitor(0, T)
    m.recordBatch(0)
    // Main thread frozen for 6 s: the next check is late, so it must not declare loss.
    expect(m.check(6000)).toBeNull()
    // Queued batches are delivered once the thread is free again.
    m.recordBatch(6010)
    expect(m.check(6250)).toBeNull()
    expect(m.current).toBe('flowing')
  })

  test('a late check is skipped, but checks on time afterwards still detect real silence', () => {
    const m = new FlowMonitor(0, T)
    m.recordBatch(0)
    expect(m.check(2000)).toBeNull() // late: skipped
    expect(m.check(2250)).toBe('stalled') // on time: 2.25 s of silence is real
  })
})
