import { describe, expect, it } from 'vitest'
import { boundaryAt, contourPath, layerIsEmpty, layerPath, smoothstep, type Stretch } from '../../src/postcard/flow.ts'

/**
 * The flowing-layer geometry: exact at measured points, no overshoot, no crossing layers, and the
 * SVG path is the same curve the tests evaluate.
 */

// Three knots, three boundaries (two layers); y grows downward, so boundaries are non-increasing.
const stretch: Stretch = {
  x0: 0,
  x1: 30,
  knots: [
    { x: 5, column: 0, boundaries: [100, 80, 40] },
    { x: 15, column: 1, boundaries: [100, 95, 10] },
    { x: 25, column: 2, boundaries: [100, 60, 55] },
  ],
}

/** Many points in [a, b], including both ends. */
const samples = (a: number, b: number, n = 200) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n)

describe('smoothstep', () => {
  it('is 0 and 1 at the ends, monotonic, and stays in [0, 1]', () => {
    expect(smoothstep(0)).toBe(0)
    expect(smoothstep(1)).toBe(1)
    let previous = -1
    for (const t of samples(0, 1)) {
      const s = smoothstep(t)
      expect(s).toBeGreaterThanOrEqual(0)
      expect(s).toBeLessThanOrEqual(1)
      expect(s).toBeGreaterThanOrEqual(previous)
      previous = s
    }
  })
})

describe('boundaryAt', () => {
  it('passes exactly through every measured value', () => {
    for (const knot of stretch.knots) {
      knot.boundaries.forEach((y, k) => expect(boundaryAt(stretch, k, knot.x)).toBe(y))
    }
  })

  it('never overshoots: between two knots it stays between their values', () => {
    for (let i = 0; i + 1 < stretch.knots.length; i++) {
      const a = stretch.knots[i]
      const b = stretch.knots[i + 1]
      for (let k = 0; k < 3; k++) {
        const lo = Math.min(a.boundaries[k], b.boundaries[k])
        const hi = Math.max(a.boundaries[k], b.boundaries[k])
        for (const x of samples(a.x, b.x)) {
          const y = boundaryAt(stretch, k, x)
          expect(y).toBeGreaterThanOrEqual(lo - 1e-9)
          expect(y).toBeLessThanOrEqual(hi + 1e-9)
        }
      }
    }
  })

  it('never lets layers cross, even a thin layer moving steeply', () => {
    // A 1-unit layer that rises 40 units between knots: any difference in how its two boundaries
    // are eased (e.g. a spline fitted per boundary) makes them cross part way.
    const thin: Stretch = {
      x0: 0,
      x1: 20,
      knots: [
        { x: 5, column: 0, boundaries: [100, 60, 59, 10] },
        { x: 15, column: 1, boundaries: [100, 20, 19, 5] },
      ],
    }
    for (const st of [stretch, thin]) {
      const n = st.knots[0].boundaries.length
      for (const x of samples(st.x0, st.x1, 600)) {
        for (let k = 0; k + 1 < n; k++) {
          expect(boundaryAt(st, k, x)).toBeGreaterThanOrEqual(boundaryAt(st, k + 1, x) - 1e-9)
        }
      }
    }
  })

  it('holds the end values flat to the stretch edges (no invented fade)', () => {
    expect(boundaryAt(stretch, 2, 0)).toBe(40)
    expect(boundaryAt(stretch, 2, 30)).toBe(55)
  })

  it('works for a single-knot stretch (an isolated second is a flat block)', () => {
    const one: Stretch = { x0: 10, x1: 20, knots: [{ x: 15, column: 4, boundaries: [100, 70] }] }
    for (const x of samples(10, 20)) expect(boundaryAt(one, 1, x)).toBe(70)
  })
})

/** Parses "M x y L x y C x y x y x y …" into commands with numbers. */
function parse(d: string): { cmd: string; n: number[] }[] {
  return [...d.matchAll(/([MLCZ])([^MLCZ]*)/g)].map((m) => ({ cmd: m[1], n: m[2].trim() === '' ? [] : m[2].trim().split(/\s+/).map(Number) }))
}

describe('layerPath', () => {
  it('draws each segment as a cubic with horizontal handles at thirds, i.e. exactly the smoothstep curve', () => {
    const top = parse(layerPath(stretch, 1)).filter((c) => c.cmd === 'C').slice(0, 2)
    top.forEach((c, i) => {
      const a = stretch.knots[i]
      const b = stretch.knots[i + 1]
      const dx = b.x - a.x
      // Path coordinates are rounded to 0.01 for determinism.
      const r2 = (v: number) => Math.round(v * 100) / 100
      expect(c.n).toEqual([r2(a.x + dx / 3), a.boundaries[2], r2(b.x - dx / 3), b.boundaries[2], b.x, b.boundaries[2]])
    })
  })

  it('closes the layer: top boundary left to right, then the lower one back, flat to both edges', () => {
    const commands = parse(layerPath(stretch, 0))
    expect(commands[0]).toEqual({ cmd: 'M', n: [0, 80] })
    expect(commands.at(-1)?.cmd).toBe('Z')
    const ls = commands.filter((c) => c.cmd === 'L').map((c) => c.n)
    expect(ls).toContainEqual([30, 60]) // top boundary held to the right edge
    expect(ls).toContainEqual([30, 100]) // bottom boundary starts back at the right edge
    expect(ls).toContainEqual([0, 100]) // and ends at the left edge
  })

  it('draws the contour along the top boundary only', () => {
    const commands = parse(contourPath(stretch))
    expect(commands[0]).toEqual({ cmd: 'M', n: [0, 40] })
    expect(commands.some((c) => c.cmd === 'Z')).toBe(false)
  })

  it('detects layers with no thickness anywhere', () => {
    const flat: Stretch = { x0: 0, x1: 1, knots: [{ x: 0.5, column: 0, boundaries: [100, 100, 50] }] }
    expect(layerIsEmpty(flat, 0)).toBe(true)
    expect(layerIsEmpty(flat, 1)).toBe(false)
  })
})
