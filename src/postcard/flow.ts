/**
 * Flowing layer geometry (D66). Pure and separate from the scene so it can be tested exactly.
 *
 * A stretch is a run of measured moments drawn as one continuous shape. Each knot is a measured
 * value at the centre of its time span; between two knots every layer boundary follows
 *
 *     y(t) = a + (b − a) · s(t),   s(t) = 3t² − 2t³,   t ∈ [0, 1]
 *
 * the "smoothstep" ease. It is exactly the cubic Bézier from (x₀, a) to (x₁, b) with horizontal
 * handles at one third of the way: (x₀ + Δx/3, a) and (x₁ − Δx/3, b). Three properties follow,
 * and the tests check them:
 * - exact: the curve passes through every measured value (s(0) = 0, s(1) = 1);
 * - no overshoot: s(t) ∈ [0, 1], so y stays between a and b;
 * - no crossing: every boundary uses the same s(t), so y is the same weighted blend of two ordered
 *   lists of boundaries, and a blend of ordered values stays ordered.
 * Before the first knot and after the last, the value is held flat to the stretch's edge: nothing
 * fades in or out that was not measured.
 */

export interface Knot {
  x: number
  /** The column the measurement belongs to. */
  column: number
  /** Boundary y values from the baseline (index 0) to the top; non-increasing (y grows downward). */
  boundaries: number[]
}

export interface Stretch {
  /** Left and right edges, in scene units. */
  x0: number
  x1: number
  knots: Knot[]
}

export const smoothstep = (t: number) => t * t * (3 - 2 * t)

/** Boundary k of a stretch at x (held flat outside the knots). */
export function boundaryAt(stretch: Stretch, k: number, x: number): number {
  const { knots } = stretch
  if (x <= knots[0].x) return knots[0].boundaries[k]
  const last = knots[knots.length - 1]
  if (x >= last.x) return last.boundaries[k]
  let i = 0
  while (knots[i + 1].x < x) i++
  const a = knots[i]
  const b = knots[i + 1]
  const t = (x - a.x) / (b.x - a.x)
  return a.boundaries[k] + (b.boundaries[k] - a.boundaries[k]) * smoothstep(t)
}

const r2 = (v: number) => Math.round(v * 100) / 100
const pt = (x: number, y: number) => `${r2(x)} ${r2(y)}`

/** Path commands along boundary k, left to right (or right to left), starting with a line to the first point. */
function along(stretch: Stretch, k: number, reverse: boolean): string {
  const knots = reverse ? [...stretch.knots].reverse() : stretch.knots
  const [start, end] = reverse ? [stretch.x1, stretch.x0] : [stretch.x0, stretch.x1]
  const parts = [`L ${pt(start, knots[0].boundaries[k])}`, `L ${pt(knots[0].x, knots[0].boundaries[k])}`]
  for (let i = 0; i + 1 < knots.length; i++) {
    const a = knots[i]
    const b = knots[i + 1]
    const dx = b.x - a.x
    const ya = a.boundaries[k]
    const yb = b.boundaries[k]
    parts.push(`C ${pt(a.x + dx / 3, ya)} ${pt(b.x - dx / 3, yb)} ${pt(b.x, yb)}`)
  }
  const last = knots[knots.length - 1]
  parts.push(`L ${pt(end, last.boundaries[k])}`)
  return parts.join(' ')
}

/** Closed path of the layer between boundary k (below) and k + 1 (above). */
export function layerPath(stretch: Stretch, k: number): string {
  const top = along(stretch, k + 1, false).replace(/^L/, 'M')
  return `${top} ${along(stretch, k, true)} Z`
}

/** Open path along the top boundary, for the contour line. */
export function contourPath(stretch: Stretch): string {
  const top = stretch.knots[0].boundaries.length - 1
  return along(stretch, top, false).replace(/^L/, 'M')
}

/** True if layer k has zero thickness everywhere (a band with no energy in this stretch). */
export function layerIsEmpty(stretch: Stretch, k: number): boolean {
  return stretch.knots.every((n) => n.boundaries[k] === n.boundaries[k + 1])
}
