export interface CanvasSurface {
  ctx: CanvasRenderingContext2D
  /** Backing-store size in device pixels. */
  width: number
  height: number
  /** Device pixels per CSS pixel. */
  dpr: number
}

/**
 * Sizes the canvas backing store to its CSS size × devicePixelRatio (sharp on high-density
 * screens) and clears it. Returns null if the canvas has no 2D context.
 */
export function prepareCanvas(canvas: HTMLCanvasElement): CanvasSurface | null {
  const dpr = window.devicePixelRatio || 1
  const width = Math.max(1, Math.round(canvas.clientWidth * dpr))
  const height = Math.max(1, Math.round(canvas.clientHeight * dpr))
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.clearRect(0, 0, width, height)
  return { ctx, width, height, dpr }
}

/** Maps a value in [min, max] to a y coordinate (max at the top), clamped to the canvas. */
export function valueToY(value: number, min: number, max: number, height: number): number {
  const t = (Math.min(max, Math.max(min, value)) - min) / (max - min)
  return height - t * height
}

export const COLORS = {
  trace: '#0f766e', // teal-700
  fill: '#14b8a6', // teal-500
  grid: '#e7e5e4', // stone-200
  axis: '#d6d3d1', // stone-300
  label: '#57534e', // stone-600
  warning: '#b45309', // amber-700
} as const
