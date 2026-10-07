import { describe, expect, it } from 'vitest'
import { boundaryAt, type Stretch } from '../../src/postcard/flow.ts'
import { BAND_RAMP } from '../../src/postcard/palette.ts'
import {
  buildScene,
  columnBoundaries,
  levelY,
  LEVEL_MIN_DBFS,
  PLOT,
  speechDotCount,
  type Scene,
  type SceneColumn,
  type SceneInput,
  type ShapeTag,
} from '../../src/postcard/scene.ts'
import { BAND_CENTERS, everyStateSegments, FS, segment } from '../helpers/segments.ts'

const ID = '7f2a9f5f-ef38-4cb4-8f78-16fafd5dab31'
const scene = (segments = everyStateSegments(), over: Partial<SceneInput> = {}) =>
  buildScene({ sessionId: ID, sampleRate: FS, bandCentersHz: BAND_CENTERS, segments, ...over })
const tags = (s: Scene, column: number): ShapeTag[] => s.shapes.filter((x) => x.column === column).map((x) => x.tag)
const of = (s: Scene, tag: ShapeTag, column?: number) => s.shapes.filter((x) => x.tag === tag && (column === undefined || x.column === column))
const centre = (c: SceneColumn) => c.x + c.w / 2
const TOP = BAND_CENTERS.length

/** Ten continuous seconds with varied levels and spectra: one long stretch. */
const flowing = () =>
  Array.from({ length: 10 }, (_, i) =>
    segment(i, {
      leqDbfs: -60 + 4 * i + (i % 3 === 0 ? 12 : 0),
      bandShares: [0.4 - i * 0.03, 0.2, 0.1 + i * 0.01, 0.1, 0.1 + i * 0.02, 0.05, 0.05],
      speechFraction: i / 9,
    }),
  )

/** Stretch covering x, or undefined. */
const stretchAt = (s: Scene, x: number): Stretch | undefined => s.stretches.find((st) => x >= st.x0 && x <= st.x1)

describe('buildScene: determinism', () => {
  it('gives an identical scene for identical input', () => {
    const a = scene(flowing(), { interruptionSamples: [4.3 * FS] })
    const b = scene(flowing(), { interruptionSamples: [4.3 * FS] })
    expect(b).toEqual(a)
    expect(JSON.stringify(b)).toBe(JSON.stringify(a))
  })

  it('matches the stored scenes', () => {
    // A change to these snapshots is a change to every postcard: review it, then update with `vitest -u`.
    expect(scene()).toMatchSnapshot('every state')
    expect(scene(flowing(), { interruptionSamples: [4.3 * FS] })).toMatchSnapshot('flowing with an interruption')
  })

  it('changes only the speech-dot decoration when the session id changes', () => {
    const a = scene(flowing())
    const b = scene(flowing(), { sessionId: 'another-session' })
    const withoutDots = (s: Scene) => s.shapes.filter((x) => x.tag !== 'speech-dot')
    expect(withoutDots(b)).toEqual(withoutDots(a))
    expect(of(b, 'speech-dot')).not.toEqual(of(a, 'speech-dot'))
  })

  it('does not depend on input object identity', () => {
    expect(scene(structuredClone(flowing()))).toEqual(scene(flowing()))
  })
})

describe('buildScene: measurement accuracy', () => {
  const s = scene(flowing())

  it('draws ten continuous seconds as one stretch with one knot per second, at the column centres', () => {
    expect(s.stretches).toHaveLength(1)
    expect(s.stretches[0].knots.map((k) => k.x)).toEqual(s.columns.map((c) => Math.round(centre(c) * 100) / 100))
    expect(s.stretches[0].x0).toBe(PLOT.x)
    expect(s.stretches[0].x1).toBeCloseTo(PLOT.x + PLOT.w, 2)
  })

  it('passes exactly through every measured value: level at the top, cumulative band shares below', () => {
    const st = s.stretches[0]
    for (const col of s.columns) {
      const expected = columnBoundaries(col)!
      const x = st.knots[col.index].x
      expected.forEach((y, k) => expect(boundaryAt(st, k, x)).toBe(y))
      expect(expected[TOP]).toBeCloseTo(levelY(col.leqDbfs!), 2)
    }
  })

  it('keeps band proportions: at each measured point a layer’s thickness is its share of the height', () => {
    for (const col of s.columns) {
      const b = columnBoundaries(col)!
      const height = b[0] - b[TOP]
      col.bandShares!.forEach((share, k) => expect((b[k] - b[k + 1]) / height).toBeCloseTo(share!, 2))
    }
  })

  it('uses a fixed level scale, not one normalized per session', () => {
    const quiet = scene([segment(0, { leqDbfs: -60 })])
    const loud = scene([segment(0, { leqDbfs: -15 })])
    expect(quiet.stretches[0].knots[0].boundaries[TOP]).toBeCloseTo(levelY(-60), 2)
    expect(loud.stretches[0].knots[0].boundaries[TOP]).toBeCloseTo(levelY(-15), 2)
    expect(levelY(0)).toBe(PLOT.y)
    expect(levelY(LEVEL_MIN_DBFS)).toBe(PLOT.y + PLOT.h)
    expect(levelY(-150)).toBe(PLOT.y + PLOT.h)
  })

  it('never overshoots and never crosses layers anywhere in a scene', () => {
    const scenes = [s, scene(), scene(flowing(), { interruptionSamples: [4.3 * FS] })]
    for (const sc of scenes) {
      for (const st of sc.stretches) {
        for (let i = 0; i <= 400; i++) {
          const x = st.x0 + ((st.x1 - st.x0) * i) / 400
          const ys = Array.from({ length: TOP + 1 }, (_, k) => boundaryAt(st, k, x))
          for (let k = 0; k < TOP; k++) expect(ys[k]).toBeGreaterThanOrEqual(ys[k + 1] - 1e-9)
          // No overshoot: within the range of the two knots around x.
          const after = st.knots.findIndex((n) => n.x >= x)
          const a = st.knots[Math.max(0, after - 1)]
          const b = st.knots[after === -1 ? st.knots.length - 1 : after]
          ys.forEach((y, k) => {
            expect(y).toBeGreaterThanOrEqual(Math.min(a.boundaries[k], b.boundaries[k]) - 1e-9)
            expect(y).toBeLessThanOrEqual(Math.max(a.boundaries[k], b.boundaries[k]) + 1e-9)
          })
        }
      }
    }
  })

  it('marks where each value was measured, on the curve', () => {
    const rings = of(s, 'measured')
    expect(rings).toHaveLength(10)
    for (const ring of rings) {
      if (ring.kind !== 'circle') throw new Error('expected rings for ≤ 120 columns')
      expect(boundaryAt(s.stretches[0], TOP, ring.cx)).toBeCloseTo(ring.cy, 1)
    }
  })

  it('emits one layer path per band with energy, in ramp order, plus a contour', () => {
    const layers = of(s, 'layer')
    expect(layers).toHaveLength(7)
    expect(layers.map((l) => (l.kind === 'path' ? l.fill : ''))).toEqual([...BAND_RAMP])
    expect(of(s, 'contour')).toHaveLength(1)
    const empty = scene([segment(0, { bandShares: [1, 0, 0, 0, 0, 0, null] })])
    expect(of(empty, 'layer')).toHaveLength(1)
  })
})

describe('buildScene: discontinuities are never smoothed across', () => {
  const s = scene()
  const col = (i: number) => s.columns[i]
  const covered = (sc: Scene, c: SceneColumn) => sc.stretches.some((st) => st.x1 > c.x + 0.01 && st.x0 < c.x + c.w - 0.01)

  it('normal seconds next to gaps become their own stretches', () => {
    expect(s.stretches.map((st) => st.knots.map((k) => k.column))).toEqual([[0], [2], [3], [5]])
  })

  it('no audio in a second: no stretch covers it, the whole column is marked', () => {
    expect(covered(s, col(1))).toBe(false)
    expect(tags(s, 1)).toEqual(['lost'])
  })

  it('audio lost at an unrecorded position: the second is drawn alone and flagged, with no gap drawn inside it', () => {
    const st = stretchAt(s, centre(col(2)))!
    expect(st.knots).toHaveLength(1)
    expect([st.x0, st.x1]).toEqual([col(2).x, Math.round((col(2).x + col(2).w) * 100) / 100])
    expect(tags(s, 2)).toContain('loss-flag')
    expect(tags(s, 2)).not.toContain('lost')
  })

  it('no band estimate (every frame clipped): not part of any stretch, marked "not measured" up to its level', () => {
    expect(covered(s, col(4))).toBe(false)
    expect(tags(s, 4)).toEqual(expect.arrayContaining(['unmeasured-bands', 'clip-cap', 'speech-unmeasured']))
  })

  it('interruption with a stored position: the shape breaks exactly there and both sides hold measured values', () => {
    const cutSample = 4.3 * FS
    const sc = scene(flowing(), { interruptionSamples: [cutSample] })
    const cutX = sc.interruptionXs[0]
    expect(cutX).toBeCloseTo(PLOT.x + (4.3 / 10) * PLOT.w, 2)
    const left = sc.stretches.find((st) => Math.abs(st.x1 - cutX) < 0.01)
    const right = sc.stretches.find((st) => Math.abs(st.x0 - cutX) < 0.01)
    expect(left && right).toBeTruthy()
    expect(sc.stretches).toHaveLength(2)
    // Second 4 contains the cut: both pieces carry its own measured values, nothing else.
    const b4 = columnBoundaries(sc.columns[4])!
    expect(left!.knots.at(-1)).toMatchObject({ column: 4, boundaries: b4 })
    expect(right!.knots[0]).toMatchObject({ column: 4, boundaries: b4 })
    expect(boundaryAt(left!, TOP, cutX)).toBe(b4[TOP])
    expect(boundaryAt(right!, TOP, cutX)).toBe(b4[TOP])
    // Marked at the exact position: a flag and a dashed line.
    const marks = of(sc, 'interruption')
    expect(marks.map((m) => m.kind).sort()).toEqual(['line', 'line', 'polygon'])
    for (const line of marks.filter((m) => m.kind === 'line')) expect(line.kind === 'line' && [line.x1, line.x2]).toEqual([cutX, cutX])
  })

  it('interruption exactly on a second boundary breaks between the two seconds', () => {
    const sc = scene(flowing(), { interruptionSamples: [5 * FS] })
    expect(sc.stretches.map((st) => st.knots.map((k) => k.column))).toEqual([
      [0, 1, 2, 3, 4],
      [5, 6, 7, 8, 9],
    ])
  })

  it('interruption without a stored position: the second is drawn alone and flagged at its centre, no line', () => {
    const segs = flowing()
    segs[6] = { ...segs[6], quality: { ...segs[6].quality, interrupted: true } }
    const sc = scene(segs)
    expect(sc.stretches.map((st) => st.knots.map((k) => k.column))).toEqual([[0, 1, 2, 3, 4, 5], [6], [7, 8, 9]])
    expect(of(sc, 'interruption').map((m) => m.kind)).toEqual(['polygon'])
  })

  it('clipping, partial second and below-scale keep their marks', () => {
    expect(tags(s, 3)).toContain('clip-cap')
    expect(tags(s, 5)).toEqual(expect.arrayContaining(['partial', 'below-scale', 'speech-dot']))
  })

  it('speech: 0% draws nothing, "not estimated" draws a pattern', () => {
    expect(tags(s, 2)).not.toContain('speech-dot')
    expect(tags(s, 2)).not.toContain('speech-unmeasured')
    expect([0, 0.01, 0.2, 0.5, 0.79, 1].map(speechDotCount)).toEqual([0, 1, 1, 3, 4, 5])
  })

  it('a session with no segments says so', () => {
    const empty = scene([])
    expect(empty.columns).toEqual([])
    expect(empty.stretches).toEqual([])
    expect(of(empty, 'empty')).toHaveLength(1)
  })
})

describe('buildScene: long sessions', () => {
  it('bins an hour into 240 columns that form one continuous stretch, marked by ticks', () => {
    const hour = Array.from({ length: 3600 }, (_, i) => segment(i))
    const s = scene(hour)
    expect(s.binSeconds).toBe(15)
    expect(s.columns).toHaveLength(240)
    expect(s.stretches).toHaveLength(1)
    expect(s.stretches[0].knots).toHaveLength(240)
    expect(of(s, 'measured').every((m) => m.kind === 'line')).toBe(true)
  })
})

describe('band ramp', () => {
  it('rises in lightness at every step, so band order reads without hue', () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const l = BAND_RAMP.map(luminance)
    for (let i = 1; i < l.length; i++) expect(l[i]).toBeGreaterThan(l[i - 1])
  })
})
