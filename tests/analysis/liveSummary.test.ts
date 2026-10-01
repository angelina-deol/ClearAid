import { describe, expect, test } from 'vitest'
import { LivePipeline } from '../../src/analysis/livePipeline.ts'
import { ANNOUNCEMENTS, announcementFor, summarizeLive } from '../../src/analysis/liveSummary.ts'
import { hardClip, sine } from '../helpers/signals.ts'

const FS = 48_000
const BATCH = 2048

function feed(p: LivePipeline, signal: Float32Array, start = 0, dropped = 0) {
  for (let i = 0; i + BATCH <= signal.length; i += BATCH) {
    p.push(signal.subarray(i, i + BATCH), start + i, dropped)
  }
}

describe('summarizeLive', () => {
  test('before a session everything is unknown (null), not zero', () => {
    const s = summarizeLive(null, null)
    expect(s.levelDbfs).toBeNull()
    expect(s.dominantHz).toBeNull()
    expect(s.analysisMeanMs).toBeNull()
    expect(s.frames).toBe(0)
    expect(s.durationSeconds).toBeNull()
    expect(s.noiseFloorDbfs).toBeNull()
    expect(s.speechLastSecond).toBeNull()
  })

  test('duration, noise floor and last-second speech fraction (M3)', () => {
    const p = new LivePipeline(FS, { wallClock: () => 0 })
    feed(p, sine(BATCH * 12, 1000, FS, 0.5)) // 0.512 s: no floor yet (needs 1 s of frames)
    let s = summarizeLive(p, null)
    expect(s.durationSeconds).toBeCloseTo((BATCH * 12) / FS, 12)
    expect(s.noiseFloorDbfs).toBeNull()
    expect(s.speechLastSecond).toBeNull()
    feed(p, sine(BATCH * 60, 1000, FS, 0.5), BATCH * 12) // to about 3.07 s
    s = summarizeLive(p, null)
    expect(s.noiseFloorDbfs).toBeCloseTo(-9.03, 1) // a steady tone is its own background
    expect(s.speechLastSecond).toBe(0) // steady tone: decided, and not speech-like
    expect(s.modulationDepth).toBeCloseTo(0, 2)
  })

  test('summarises a 1 kHz sine', () => {
    const p = new LivePipeline(FS)
    feed(p, sine(BATCH * 10, 1000, FS, 0.5))
    const s = summarizeLive(p, 0)
    expect(s.levelDbfs).toBeCloseTo(-9.03, 1)
    expect(s.peakDbfs).toBeCloseTo(-6.02, 1)
    expect(Math.abs((s.dominantHz ?? 0) - 1000)).toBeLessThan(2)
    expect(s.loudestBandHz).toBe(1000)
    expect(s.gaps).toBe(0)
    expect(s.lostMs).toBe(0)
  })

  test('silence has no loudest band and no dominant frequency', () => {
    const p = new LivePipeline(FS)
    feed(p, new Float32Array(BATCH * 4))
    const s = summarizeLive(p, null)
    expect(s.levelDbfs).toBe(-120)
    expect(s.loudestBandHz).toBeNull()
    expect(s.dominantHz).toBeNull()
  })

  test('converts lost audio to milliseconds', () => {
    const p = new LivePipeline(FS)
    feed(p, sine(BATCH * 2, 440, FS, 0.5))
    feed(p, sine(BATCH * 2, 440, FS, 0.5), BATCH * 2 + 4800, 4800) // 100 ms missing
    const s = summarizeLive(p, null)
    expect(s.gaps).toBe(1)
    expect(s.lostMs).toBeCloseTo(100, 9)
    expect(s.workletDroppedMs).toBeCloseTo(100, 9)
  })
})

describe('announcementFor', () => {
  const base = summarizeLive(null, null)

  test('announces lost audio when the gap count rises', () => {
    expect(announcementFor(base, { ...base, gaps: 1 })).toBe(ANNOUNCEMENTS.lost)
  })

  test('announces a new interruption, ahead of other messages', () => {
    expect(announcementFor(base, { ...base, interruptions: 1, gaps: 1 })).toBe(ANNOUNCEMENTS.interrupted)
  })

  test('announces clipping only when it starts, not while it continues', () => {
    const clipping = { ...base, clippingRecent: true }
    expect(announcementFor(base, clipping)).toBe(ANNOUNCEMENTS.clipping)
    expect(announcementFor(clipping, clipping)).toBeNull()
  })

  test('routine value changes are never announced', () => {
    expect(announcementFor(base, { ...base, levelDbfs: -20, frames: 50, dominantHz: 440 })).toBeNull()
  })

  test('works on real pipeline summaries', () => {
    const p = new LivePipeline(FS)
    feed(p, sine(BATCH * 2, 500, FS, 0.5))
    const before = summarizeLive(p, null)
    feed(p, hardClip(sine(BATCH * 2, 500, FS, 2)), BATCH * 2)
    expect(announcementFor(before, summarizeLive(p, null))).toBe(ANNOUNCEMENTS.clipping)
  })
})
