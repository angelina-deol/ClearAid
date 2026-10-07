import { describe, expect, it } from 'vitest'
import { binSecondsFor, buildColumns, MAX_COLUMNS } from '../../src/postcard/columns.ts'
import { everyStateSegments, FS, segment } from '../helpers/segments.ts'

const db = (p: number) => 10 * Math.log10(p)

describe('binSecondsFor', () => {
  it('keeps one second per column up to the column limit, then the smallest bin that fits', () => {
    expect(binSecondsFor(0)).toBe(1)
    expect(binSecondsFor(1)).toBe(1)
    expect(binSecondsFor(MAX_COLUMNS)).toBe(1)
    expect(binSecondsFor(MAX_COLUMNS + 1)).toBe(2)
    expect(binSecondsFor(3600)).toBe(15)
  })
})

describe('buildColumns', () => {
  it('maps segments one to one, unchanged, up to the limit', () => {
    const segments = everyStateSegments()
    const columns = buildColumns(segments, FS)
    expect(columns).toHaveLength(6)
    columns.forEach((c, i) => {
      expect(c.segmentCount).toBe(1)
      expect(c.leqDbfs).toBe(segments[i].leqDbfs)
      expect(c.bandShares).toEqual(segments[i].bandShares)
      expect(c.speechFraction).toBe(segments[i].speechFraction)
    })
    expect(columns[5].startSeconds).toBe(5)
    expect(columns[5].endSeconds).toBe(5.25)
    expect(columns[5].quality.partial).toBe(true)
  })

  it('combines levels as energy, not as an average of dB', () => {
    const [c] = buildColumns([segment(0, { leqDbfs: -20, frames: 10 }), segment(1, { leqDbfs: -40, frames: 10 })], FS, 2)
    // (0.01 + 0.0001) / 2 → −22.97 dBFS, not −30.
    expect(c.leqDbfs).toBeCloseTo(db((0.01 + 0.0001) / 2), 10)
    expect(c.startSeconds).toBe(0)
    expect(c.endSeconds).toBe(2)
    expect(c.segmentCount).toBe(2)
  })

  it('weights band shares by each segment’s unclipped energy', () => {
    const a = segment(0, { leqDbfs: -20, frames: 10, bandShares: [1, 0, 0, 0, 0, 0, 0] })
    const b = segment(1, { leqDbfs: -40, frames: 10, bandShares: [0, 1, 0, 0, 0, 0, 0] })
    const [c] = buildColumns([a, b], FS, 2)
    const wa = 10 * 0.01
    const wb = 10 * 0.0001
    expect(c.bandShares?.[0]).toBeCloseTo(wa / (wa + wb), 12)
    expect(c.bandShares?.[1]).toBeCloseTo(wb / (wa + wb), 12)
  })

  it('leaves fully clipped segments out of band shares, and keeps unavailable bands null', () => {
    const ok = segment(0, { bandShares: [0.5, 0.5, 0, 0, 0, 0, null] })
    const clipped = segment(1, { bandShares: [0, 0, 0, 0, 0, 0, 1], quality: { clippedFrames: 46 } })
    const [c] = buildColumns([ok, clipped], FS, 2)
    expect(c.bandShares).toEqual([0.5, 0.5, 0, 0, 0, 0, null])
    const [none] = buildColumns([segment(0, { bandShares: null }), segment(1, { bandShares: null })], FS, 2)
    expect(none.bandShares).toBeNull()
  })

  it('weights speech-like fractions by frames and ignores undecided segments', () => {
    const [c] = buildColumns(
      [segment(0, { frames: 30, speechFraction: 1 }), segment(1, { frames: 10, speechFraction: 0 }), segment(2, { speechFraction: null })],
      FS,
      3,
    )
    expect(c.speechFraction).toBeCloseTo(0.75, 12)
    const [none] = buildColumns([segment(0, { speechFraction: null })], FS, 2)
    expect(none.speechFraction).toBeNull()
  })

  it('adds up quality problems, so a bin never hides them', () => {
    const [c] = buildColumns(everyStateSegments(), FS, 6)
    expect(c.quality).toEqual({
      gapSamples: FS + 16_000,
      durationSamples: 5 * FS + 12_000,
      clippedFrames: 51,
      interruptedSegments: 1,
      partial: true,
    })
    expect(c.frames).toBe(46 + 0 + 30 + 46 + 46 + 11)
  })

  it('gives no level for a column with no frames', () => {
    const [c] = buildColumns([segment(0, { frames: 0, leqDbfs: null, quality: { gapSamples: FS } })], FS)
    expect(c.leqDbfs).toBeNull()
  })

  it('lets the last bin hold fewer seconds', () => {
    const segments = Array.from({ length: 5 }, (_, i) => segment(i))
    const columns = buildColumns(segments, FS, 2)
    expect(columns.map((c) => [c.segmentCount, c.startSeconds, c.endSeconds])).toEqual([
      [2, 0, 2],
      [2, 2, 4],
      [1, 4, 5],
    ])
  })

  it('places columns by sample position at 44.1 kHz', () => {
    const fs = 44_100
    const segs = [0, 1].map((i) => ({ ...segment(i), startSample: i * fs, durationSamples: fs }))
    const columns = buildColumns(segs, fs)
    expect(columns[1].startSeconds).toBe(1)
    expect(columns[1].endSeconds).toBe(2)
  })
})
