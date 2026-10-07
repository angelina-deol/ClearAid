import type { Segment } from '../types/session.ts'
import { formatBandHz, formatClock } from './describe.ts'
import { buildColumns, type Column } from './columns.ts'
import { contourPath, layerIsEmpty, layerPath, type Knot, type Stretch } from './flow.ts'
import { bandColor, POSTCARD_COLORS as C } from './palette.ts'
import { hashString, seededRandom } from './random.ts'

/**
 * The soundscape as a scene description (PRD §6.1, D62–D66): a pure function from session data
 * to a list of shapes, each tagged with what it encodes.
 *
 * Frequency bands are drawn as flowing layers (flow.ts): each measured column contributes one
 * knot at the centre of its time span, and layers are smoothed between knots only within a
 * stretch of uninterrupted measurements. Stretches break wherever the data says something
 * happened (D66):
 * - no measurement in a column (no frames, or no band estimate): the column gets its own mark;
 * - an interruption: the break is placed at its exact sample (stored in the session summary);
 * - audio lost inside a second: the stored data has the amount, not the position, so the column
 *   is flagged and drawn on its own, never joined to its neighbours, and no gap position is drawn.
 *
 * Determinism is defined here, not in pixels: the same input gives a deep-equal scene in every
 * environment (coordinates rounded to 0.01; decoration from a PRNG seeded by the session id).
 */

/** Fixed level scale (dBFS), not normalized per session, so quiet and loud rooms look different. */
export const LEVEL_MIN_DBFS = -90
export const LEVEL_MAX_DBFS = 0
/** At most this many dots per column in the speech-like strip. */
export const MAX_SPEECH_DOTS = 5
/** Up to this many columns, measured values are marked with rings on the contour; above, with ticks. */
export const MAX_RING_COLUMNS = 120

export const WIDTH = 1000
export const HEIGHT = 470
export const PLOT = { x: 64, y: 26, w: 924, h: 256 } as const
const FLAG_Y = 6
const STRIP = { y: 294, h: 44 } as const
const TIME_LABEL_Y = 356
const LEGEND_ROWS = [386, 414, 440] as const

export type PatternName = 'lost' | 'unmeasured'
export type Paint = string | { pattern: PatternName }

/** What a shape encodes: tests and the renderer's data attributes use these. */
export type ShapeTag =
  | 'scale'
  | 'axis-label'
  | 'layer'
  | 'contour'
  | 'measured'
  | 'lost'
  | 'loss-flag'
  | 'unmeasured-bands'
  | 'clip-cap'
  | 'interruption'
  | 'partial'
  | 'below-scale'
  | 'speech-dot'
  | 'speech-unmeasured'
  | 'empty'
  | 'legend'

interface Base {
  tag: ShapeTag
  /** Index of the column the shape belongs to; absent for axes, legend and multi-column layers. */
  column?: number
}
export interface RectShape extends Base {
  kind: 'rect'
  x: number
  y: number
  w: number
  h: number
  fill: Paint
  stroke?: string
  strokeWidth?: number
  dashed?: boolean
}
export interface CircleShape extends Base {
  kind: 'circle'
  cx: number
  cy: number
  r: number
  fill: string
  stroke?: string
  strokeWidth?: number
}
export interface LineShape extends Base {
  kind: 'line'
  x1: number
  y1: number
  x2: number
  y2: number
  stroke: string
  strokeWidth: number
  dashed?: boolean
}
export interface PolygonShape extends Base {
  kind: 'polygon'
  points: [number, number][]
  fill: string
}
export interface PathShape extends Base {
  kind: 'path'
  d: string
  fill: string
  stroke?: string
  strokeWidth?: number
  /** Index into Scene.stretches. */
  stretch: number
  /** Band index for layers. */
  band?: number
}
export interface TextShape extends Base {
  kind: 'text'
  x: number
  y: number
  text: string
  anchor: 'start' | 'middle' | 'end'
  size: number
  fill: string
  weight?: 'normal' | 'bold'
}
export type Shape = RectShape | CircleShape | LineShape | PolygonShape | PathShape | TextShape

export interface SceneColumn extends Column {
  /** Horizontal extent in scene units, proportional to time. */
  x: number
  w: number
}

export interface Scene {
  width: number
  height: number
  plot: typeof PLOT
  binSeconds: number
  totalSeconds: number
  bandCentersHz: number[]
  columns: SceneColumn[]
  /** Continuous runs of measurements; layers are smoothed only inside one. */
  stretches: Stretch[]
  /** Exact x positions of interruptions (from their stored samples). */
  interruptionXs: number[]
  shapes: Shape[]
}

export interface SceneInput {
  /** Seeds the decoration; the same session always looks the same. */
  sessionId: string
  sampleRate: number
  bandCentersHz: readonly number[]
  segments: readonly Segment[]
  /** Samples at which interruptions happened (SessionSummary.quality.interruptions[].atSample). */
  interruptionSamples?: readonly number[]
  /** Seconds per column; default from binSecondsFor (1 up to 240 segments). */
  binSeconds?: number
}

const r2 = (v: number) => Math.round(v * 100) / 100
const BOTTOM = PLOT.y + PLOT.h

/** y of a level on the fixed scale; levels outside are clamped to it. */
export function levelY(dbfs: number): number {
  const clamped = Math.min(LEVEL_MAX_DBFS, Math.max(LEVEL_MIN_DBFS, dbfs))
  return PLOT.y + PLOT.h * (1 - (clamped - LEVEL_MIN_DBFS) / (LEVEL_MAX_DBFS - LEVEL_MIN_DBFS))
}

/** Dots for a speech-like fraction: none only for exactly 0, so any detection stays visible. */
export function speechDotCount(fraction: number): number {
  if (fraction <= 0) return 0
  return Math.min(MAX_SPEECH_DOTS, Math.max(1, Math.round(fraction * MAX_SPEECH_DOTS)))
}

/** Layer boundaries of a measured column, baseline first: cumulative band shares × level height. */
export function columnBoundaries(column: Column): number[] | null {
  const shares = column.bandShares
  if (column.frames === 0 || column.leqDbfs === null || shares === null) return null
  const top = levelY(column.leqDbfs)
  const height = BOTTOM - top
  const boundaries = [r2(BOTTOM)]
  let cumulative = 0
  shares.forEach((share, b) => {
    cumulative += share ?? 0
    // The top boundary is the level itself, exactly; inner ones are rounded independently,
    // which keeps them ordered (rounding is monotonic).
    boundaries.push(b === shares.length - 1 ? r2(top) : r2(BOTTOM - height * Math.min(1, cumulative)))
  })
  return boundaries
}

/** Time-axis step: about 4–10 labels whatever the length. */
function timeStep(total: number): number {
  for (const step of [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]) {
    if (total / step <= 10) return step
  }
  return 7200
}

interface Piece {
  column: number
  x0: number
  x1: number
  boundaries: number[] | null
  /** Drawn on its own: audio was lost somewhere inside, or interrupted at an unknown position. */
  isolated: boolean
  /** A break precedes this piece (an interruption at its left edge). */
  breakBefore: boolean
}

/** Splits columns at interruption positions; marks what may not be smoothed across. */
function buildPieces(columns: readonly SceneColumn[], cutXs: readonly number[]): Piece[] {
  const pieces: Piece[] = []
  for (const col of columns) {
    const boundaries = columnBoundaries(col)
    const inside = cutXs.filter((x) => x > col.x && x < col.x + col.w)
    const atLeftEdge = cutXs.some((x) => Math.abs(x - col.x) < 0.005)
    const unknownInterruption = col.quality.interruptedSegments > 0 && inside.length === 0 && !atLeftEdge
    const isolated = (col.quality.gapSamples > 0 && col.frames > 0) || unknownInterruption
    const edges = [col.x, ...inside, col.x + col.w]
    for (let i = 0; i + 1 < edges.length; i++) {
      pieces.push({ column: col.index, x0: edges[i], x1: edges[i + 1], boundaries, isolated, breakBefore: i > 0 || (i === 0 && atLeftEdge) })
    }
  }
  return pieces
}

/** Groups pieces into stretches, breaking at anything that is not a continuous measurement. */
function buildStretches(pieces: readonly Piece[]): Stretch[] {
  const stretches: Stretch[] = []
  let current: Stretch | null = null
  let previous: Piece | null = null
  for (const piece of pieces) {
    const joins =
      current !== null && previous !== null && piece.boundaries !== null && previous.boundaries !== null &&
      !piece.isolated && !previous.isolated && !piece.breakBefore
    if (piece.boundaries === null) {
      current = null
    } else {
      const knot: Knot = { x: r2((piece.x0 + piece.x1) / 2), column: piece.column, boundaries: piece.boundaries }
      if (joins && current) {
        current.knots.push(knot)
        current.x1 = r2(piece.x1)
      } else {
        current = { x0: r2(piece.x0), x1: r2(piece.x1), knots: [knot] }
        stretches.push(current)
      }
    }
    previous = piece
  }
  return stretches
}

function layerShapes(stretches: readonly Stretch[], bandCount: number): Shape[] {
  const shapes: Shape[] = []
  stretches.forEach((stretch, s) => {
    for (let k = 0; k < bandCount; k++) {
      if (layerIsEmpty(stretch, k)) continue
      // A hairline in the background colour between layers gives the paper-cut look and keeps
      // neighbouring bands apart where their colours are close.
      shapes.push({ kind: 'path', tag: 'layer', stretch: s, band: k, d: layerPath(stretch, k), fill: bandColor(k), stroke: C.background, strokeWidth: 0.6 })
    }
    shapes.push({ kind: 'path', tag: 'contour', stretch: s, d: contourPath(stretch), fill: 'none', stroke: C.ink, strokeWidth: 1.1 })
  })
  return shapes
}

function columnShapes(col: SceneColumn, input: SceneInput, columnCount: number): Shape[] {
  const shapes: Shape[] = []
  const column = col.index
  const { x, w } = col
  const cx = x + w / 2
  const q = col.quality

  if (col.frames === 0) {
    // Nothing measured anywhere in this time range: the whole column, and only it, is marked.
    shapes.push({ kind: 'rect', tag: 'lost', column, x, y: PLOT.y, w, h: PLOT.h, fill: { pattern: 'lost' } })
  } else if (q.gapSamples > 0) {
    // Some audio lost at an unrecorded position inside: flag the column, draw no gap.
    shapes.push({ kind: 'rect', tag: 'loss-flag', column, x: r2(cx - 4.5), y: FLAG_Y, w: 9, h: 9, fill: { pattern: 'lost' }, stroke: C.outline, strokeWidth: 0.75 })
  }

  if (col.leqDbfs !== null && col.frames > 0) {
    const top = levelY(col.leqDbfs)
    if (col.bandShares === null) {
      shapes.push({ kind: 'rect', tag: 'unmeasured-bands', column, x, y: r2(top), w, h: r2(BOTTOM - top), fill: { pattern: 'unmeasured' }, stroke: C.outline, strokeWidth: 0.6 })
    }
    if (col.leqDbfs < LEVEL_MIN_DBFS) {
      shapes.push({ kind: 'polygon', tag: 'below-scale', column, points: [[r2(cx), BOTTOM - 6], [r2(cx - 3.5), BOTTOM], [r2(cx + 3.5), BOTTOM]], fill: C.muted })
    }
    if (q.clippedFrames > 0) {
      const capW = Math.min(w, 12)
      shapes.push({ kind: 'rect', tag: 'clip-cap', column, x: r2(cx - capW / 2), y: r2(Math.max(PLOT.y, top - 5)), w: r2(capW), h: 3, fill: C.warning })
    }
    // Where the value was measured; the shape between these is smoothed.
    if (col.bandShares !== null) {
      if (columnCount <= MAX_RING_COLUMNS) {
        shapes.push({ kind: 'circle', tag: 'measured', column, cx: r2(cx), cy: r2(top), r: 2.2, fill: C.background, stroke: C.ink, strokeWidth: 1 })
      } else {
        shapes.push({ kind: 'line', tag: 'measured', column, x1: r2(cx), y1: BOTTOM + 1, x2: r2(cx), y2: BOTTOM + 4, stroke: C.ink, strokeWidth: 0.75 })
      }
    }
  }

  if (q.partial) {
    shapes.push({ kind: 'rect', tag: 'partial', column, x, y: PLOT.y, w, h: PLOT.h, fill: 'none', stroke: C.ink, strokeWidth: 1, dashed: true })
  }

  // Speech-like strip: dot count from the fraction; dot positions vary with a seeded PRNG.
  if (col.speechFraction === null) {
    if (col.frames > 0) {
      shapes.push({ kind: 'rect', tag: 'speech-unmeasured', column, x, y: STRIP.y, w, h: STRIP.h, fill: { pattern: 'unmeasured' } })
    }
  } else {
    const count = speechDotCount(col.speechFraction)
    const random = seededRandom(hashString(`${input.sessionId}:${col.index}`))
    const radius = Math.min(2.6, Math.max(0.9, w * 0.28))
    const slot = STRIP.h / MAX_SPEECH_DOTS
    for (let k = 0; k < count; k++) {
      shapes.push({
        kind: 'circle',
        tag: 'speech-dot',
        column,
        cx: r2(x + w * (0.2 + 0.6 * random())),
        cy: r2(STRIP.y + STRIP.h - slot * (k + 0.5) + (random() - 0.5) * slot * 0.6),
        r: r2(radius),
        fill: C.speech,
      })
    }
  }
  return shapes
}

function interruptionShapes(xs: readonly number[], columns: readonly SceneColumn[]): Shape[] {
  const shapes: Shape[] = []
  for (const x of xs) {
    const column = columns.find((c) => x >= c.x && x < c.x + c.w)?.index
    shapes.push({ kind: 'polygon', tag: 'interruption', column, points: [[r2(x - 5), FLAG_Y], [r2(x + 5), FLAG_Y], [r2(x), FLAG_Y + 9]], fill: C.warning })
    // A seam in the background colour makes the break visible even when both sides hold the same
    // measured value (the cut is inside one second), then the dashed mark on top. Exact position only.
    shapes.push({ kind: 'line', tag: 'interruption', column, x1: x, y1: PLOT.y, x2: x, y2: BOTTOM, stroke: C.background, strokeWidth: 3 })
    shapes.push({ kind: 'line', tag: 'interruption', column, x1: x, y1: PLOT.y, x2: x, y2: BOTTOM, stroke: C.warning, strokeWidth: 1, dashed: true })
  }
  // Interruptions known only per column (no stored position): flag the column, no line.
  for (const col of columns) {
    if (col.quality.interruptedSegments > 0 && !xs.some((x) => x >= col.x && x <= col.x + col.w)) {
      const cx = col.x + col.w / 2
      shapes.push({ kind: 'polygon', tag: 'interruption', column: col.index, points: [[r2(cx - 5), FLAG_Y], [r2(cx + 5), FLAG_Y], [r2(cx), FLAG_Y + 9]], fill: C.warning })
    }
  }
  return shapes
}

function axisShapes(total: number): Shape[] {
  const shapes: Shape[] = []
  // A thin ruler instead of gridlines: the fixed scale stays visible without a chart grid.
  const rx = PLOT.x - 10
  shapes.push({ kind: 'line', tag: 'scale', x1: rx, y1: PLOT.y, x2: rx, y2: BOTTOM, stroke: C.muted, strokeWidth: 1 })
  for (const db of [0, -30, -60, -90]) {
    const y = r2(levelY(db))
    shapes.push({ kind: 'line', tag: 'scale', x1: rx - 4, y1: y, x2: rx, y2: y, stroke: C.muted, strokeWidth: 1 })
    shapes.push({ kind: 'text', tag: 'axis-label', x: rx - 7, y: r2(y + 4), text: db === 0 ? '0 dBFS' : `−${-db}`, anchor: 'end', size: 11, fill: C.muted })
  }
  shapes.push({ kind: 'text', tag: 'axis-label', x: rx - 7, y: STRIP.y + STRIP.h / 2 + 4, text: 'Speech', anchor: 'end', size: 11, fill: C.muted })
  if (total > 0) {
    const step = timeStep(total)
    for (let t = 0; t <= total + 1e-9; t += step) {
      const x = r2(PLOT.x + (t / total) * PLOT.w)
      shapes.push({ kind: 'line', tag: 'scale', x1: x, y1: STRIP.y + STRIP.h + 2, x2: x, y2: STRIP.y + STRIP.h + 6, stroke: C.muted, strokeWidth: 1 })
      shapes.push({ kind: 'text', tag: 'axis-label', x, y: TIME_LABEL_Y, text: formatClock(t), anchor: 'middle', size: 11, fill: C.muted })
    }
  }
  return shapes
}

function legendShapes(bandCentersHz: readonly number[], rings: boolean): Shape[] {
  const shapes: Shape[] = []
  const text = (x: number, y: number, t: string): TextShape => ({ kind: 'text', tag: 'legend', x, y, text: t, anchor: 'start', size: 11, fill: C.ink })
  const [rowBands, rowA, rowB] = LEGEND_ROWS
  shapes.push(text(PLOT.x - 40, rowBands + 4, 'Height: level. Layers: share of energy by frequency band, lowest at the bottom'))
  let x = PLOT.x + 470
  bandCentersHz.forEach((hz, b) => {
    shapes.push({ kind: 'rect', tag: 'legend', x, y: rowBands - 7, w: 14, h: 14, fill: bandColor(b), stroke: C.outline, strokeWidth: 0.75 })
    shapes.push(text(x + 18, rowBands + 4, formatBandHz(hz)))
    x += 64
  })

  let lx = PLOT.x - 40
  let y: number = rowA
  const item = (width: number, label: string, mark: Shape[]) => {
    shapes.push(...mark, text(lx + 20, y + 4, label))
    lx += width
  }
  item(330, 'Measured value (shapes between are smoothed)', [
    rings
      ? { kind: 'circle', tag: 'legend', cx: lx + 7, cy: y, r: 2.4, fill: C.background, stroke: C.ink, strokeWidth: 1 }
      : { kind: 'line', tag: 'legend', x1: lx + 7, y1: y - 4, x2: lx + 7, y2: y + 4, stroke: C.ink, strokeWidth: 1 },
  ])
  item(170, 'Speech-like activity', [{ kind: 'circle', tag: 'legend', cx: lx + 7, cy: y, r: 2.6, fill: C.speech }])
  item(160, 'No audio measured', [{ kind: 'rect', tag: 'legend', x: lx, y: y - 7, w: 14, h: 14, fill: { pattern: 'lost' }, stroke: C.outline, strokeWidth: 0.75 }])
  item(140, 'Not measured', [{ kind: 'rect', tag: 'legend', x: lx, y: y - 7, w: 14, h: 14, fill: { pattern: 'unmeasured' }, stroke: C.outline, strokeWidth: 0.75 }])

  lx = PLOT.x - 40
  y = rowB
  item(210, 'Some audio lost in this second', [
    { kind: 'rect', tag: 'legend', x: lx + 2, y: y - 5, w: 10, h: 10, fill: { pattern: 'lost' }, stroke: C.outline, strokeWidth: 0.75 },
  ])
  item(96, 'Clipping', [{ kind: 'rect', tag: 'legend', x: lx, y: y - 2, w: 14, h: 3, fill: C.warning }])
  item(118, 'Interruption', [{ kind: 'polygon', tag: 'legend', points: [[lx + 2, y - 5], [lx + 12, y - 5], [lx + 7, y + 4]], fill: C.warning }])
  item(130, 'Partial second', [
    { kind: 'rect', tag: 'legend', x: lx, y: y - 7, w: 14, h: 14, fill: 'none', stroke: C.ink, strokeWidth: 1, dashed: true },
  ])
  item(150, 'Quieter than −90', [{ kind: 'polygon', tag: 'legend', points: [[lx + 7, y - 4], [lx + 3, y + 3], [lx + 11, y + 3]], fill: C.muted }])
  return shapes
}

export function buildScene(input: SceneInput): Scene {
  const columns = buildColumns(input.segments, input.sampleRate, input.binSeconds)
  const total = columns.length > 0 ? columns[columns.length - 1].endSeconds : 0
  const sceneColumns: SceneColumn[] = columns.map((c) => ({
    ...c,
    x: r2(PLOT.x + (c.startSeconds / total) * PLOT.w),
    w: r2(((c.endSeconds - c.startSeconds) / total) * PLOT.w),
  }))
  const interruptionXs =
    total > 0 ? [...(input.interruptionSamples ?? [])].sort((a, b) => a - b).map((s) => r2(PLOT.x + (s / input.sampleRate / total) * PLOT.w)) : []
  const stretches = buildStretches(buildPieces(sceneColumns, interruptionXs))

  const shapes: Shape[] = [...axisShapes(total)]
  if (sceneColumns.length === 0) {
    shapes.push({ kind: 'text', tag: 'empty', x: PLOT.x + PLOT.w / 2, y: PLOT.y + PLOT.h / 2, text: 'No audio was measured in this session', anchor: 'middle', size: 14, fill: C.muted })
  }
  // Layers first, then per-column marks on top of them.
  shapes.push(...layerShapes(stretches, input.bandCentersHz.length))
  for (const col of sceneColumns) shapes.push(...columnShapes(col, input, sceneColumns.length))
  shapes.push(...interruptionShapes(interruptionXs, sceneColumns))
  shapes.push(...legendShapes(input.bandCentersHz, sceneColumns.length <= MAX_RING_COLUMNS))
  return {
    width: WIDTH,
    height: HEIGHT,
    plot: PLOT,
    binSeconds: columns.length > 0 ? columns[0].segmentCount : 1,
    totalSeconds: total,
    bandCentersHz: [...input.bandCentersHz],
    columns: sceneColumns,
    stretches,
    interruptionXs,
    shapes,
  }
}
