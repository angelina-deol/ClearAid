import { useRef, type RefObject } from 'react'
import type { LivePipeline } from '../analysis/livePipeline.ts'
import { DBFS_FLOOR } from '../dsp/constants.ts'
import { OCTAVE_CENTERS_HZ } from '../dsp/frequencyBands.ts'
import { amplitudeToDbfs } from '../dsp/rms.ts'
import type { LiveAudio } from '../hooks/useCapture.ts'
import { useDrawLoop } from '../hooks/useDrawLoop.ts'
import { COLORS, prepareCanvas, valueToY, type CanvasSurface } from './canvas.ts'

/** Level and band scale, shared with the postcard (−90 to 0 dBFS). */
const LEVEL_MIN_DBFS = -90
/** Per-bin levels sit well below the overall level in broadband sound, so the spectrum goes lower. */
const SPECTRUM_MIN_DBFS = DBFS_FLOOR
const SPECTRUM_MIN_HZ = 20

function formatHz(hz: number): string {
  return hz >= 1000 ? `${hz / 1000}k` : `${hz}`
}

function label(surface: CanvasSurface, text: string, x: number, y: number, align: CanvasTextAlign) {
  const { ctx, dpr } = surface
  ctx.fillStyle = COLORS.label
  ctx.font = `${12 * dpr}px system-ui, sans-serif`
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, y)
}

/**
 * Runs `draw` with the session's pipeline, skipping animation frames when no new analysis frame
 * has arrived (and always drawing once after (re)activation or a new session).
 */
function usePipelineDraw(
  live: RefObject<LiveAudio>,
  active: boolean,
  draw: (canvas: HTMLCanvasElement, pipeline: LivePipeline | null) => void,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawn = useRef<{ pipeline: LivePipeline | null; version: number } | null>(null)
  useDrawLoop(active, () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const pipeline = live.current.pipeline
    const version = pipeline?.version ?? -1
    const last = drawn.current
    if (active && last && last.pipeline === pipeline && last.version === version) return
    drawn.current = { pipeline, version }
    draw(canvas, pipeline)
  })
  return canvasRef
}

interface ViewProps {
  live: RefObject<LiveAudio>
  active: boolean
}

/** Horizontal level bar (smoothed RMS) with a mark at the latest frame's peak. */
export function LevelMeter({ live, active }: ViewProps) {
  const canvasRef = usePipelineDraw(live, active, (canvas, pipeline) => {
    const surface = prepareCanvas(canvas)
    if (!surface) return
    const { ctx, width, height, dpr } = surface
    const toX = (db: number) =>
      ((Math.min(0, Math.max(LEVEL_MIN_DBFS, db)) - LEVEL_MIN_DBFS) / -LEVEL_MIN_DBFS) * width

    ctx.fillStyle = COLORS.grid
    for (let db = LEVEL_MIN_DBFS; db <= 0; db += 10) {
      ctx.fillRect(Math.min(width - dpr, toX(db)), 0, dpr, height)
    }
    if (!pipeline?.latest) return
    ctx.fillStyle = COLORS.fill
    ctx.fillRect(0, height * 0.2, toX(pipeline.displayLevelDbfs), height * 0.6)
    ctx.fillStyle = pipeline.clippingRecent ? COLORS.warning : COLORS.trace
    const peakX = Math.min(width - 2 * dpr, toX(amplitudeToDbfs(pipeline.latest.peak)))
    ctx.fillRect(peakX, 0, 2 * dpr, height)
  })

  return (
    <div>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Level meter from −90 to 0 dBFS. The current values are listed under Measurements."
        className="h-10 w-full rounded-lg border border-stone-200 bg-white"
      />
      <div aria-hidden="true" className="mt-1 flex justify-between text-sm text-stone-600">
        <span>−90 dBFS</span>
        <span>−60</span>
        <span>−30</span>
        <span>0 dBFS</span>
      </div>
    </div>
  )
}

/** Smoothed per-bin spectrum on a logarithmic frequency axis. */
export function SpectrumView({ live, active }: ViewProps) {
  const canvasRef = usePipelineDraw(live, active, (canvas, pipeline) => {
    const surface = prepareCanvas(canvas)
    if (!surface) return
    const { ctx, width, height, dpr } = surface
    const left = 44 * dpr
    const bottom = 20 * dpr
    const plotW = width - left
    const plotH = height - bottom
    const maxHz = pipeline ? pipeline.sampleRate / 2 : 24_000
    const logMin = Math.log10(SPECTRUM_MIN_HZ)
    const logSpan = Math.log10(maxHz) - logMin
    const toX = (hz: number) => left + ((Math.log10(hz) - logMin) / logSpan) * plotW
    const toY = (db: number) => valueToY(db, SPECTRUM_MIN_DBFS, 0, plotH)

    ctx.fillStyle = COLORS.grid
    for (let db = SPECTRUM_MIN_DBFS; db <= 0; db += 20) {
      const y = Math.min(plotH - dpr, toY(db))
      ctx.fillRect(left, y, plotW, dpr)
      label(surface, `${db}`, left - 6 * dpr, Math.max(6 * dpr, y), 'right')
    }
    for (const hz of [50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000]) {
      if (hz > maxHz) continue
      const x = toX(hz)
      ctx.fillStyle = COLORS.grid
      ctx.fillRect(x, 0, dpr, plotH)
      label(surface, formatHz(hz), x, plotH + bottom / 2, 'center')
    }
    if (!pipeline?.latest) return

    const levels = pipeline.displaySpectrumDbfs
    const binHz = pipeline.analyzer.binHz
    ctx.strokeStyle = COLORS.trace
    ctx.lineWidth = 1.5 * dpr
    ctx.beginPath()
    let started = false
    for (let k = 1; k < levels.length; k++) {
      const hz = k * binHz
      if (hz < SPECTRUM_MIN_HZ) continue
      const x = toX(hz)
      const y = toY(levels[k])
      if (started) ctx.lineTo(x, y)
      else ctx.moveTo(x, y)
      started = true
    }
    ctx.stroke()
  })

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label="Frequency spectrum: level in dBFS against frequency in hertz, on a logarithmic axis. The dominant frequency, if any, is listed under Measurements."
      className="h-52 w-full rounded-lg border border-stone-200 bg-white"
    />
  )
}

/** Smoothed octave-band levels as bars; bands above the Nyquist frequency are marked n/a. */
export function BandView({ live, active }: ViewProps) {
  const canvasRef = usePipelineDraw(live, active, (canvas, pipeline) => {
    const surface = prepareCanvas(canvas)
    if (!surface) return
    const { ctx, width, height, dpr } = surface
    const bottom = 20 * dpr
    const plotH = height - bottom
    const toY = (db: number) => valueToY(db, LEVEL_MIN_DBFS, 0, plotH)
    const slot = width / OCTAVE_CENTERS_HZ.length

    ctx.fillStyle = COLORS.grid
    for (let db = LEVEL_MIN_DBFS; db <= 0; db += 30) {
      ctx.fillRect(0, Math.min(plotH - dpr, toY(db)), width, dpr)
    }
    OCTAVE_CENTERS_HZ.forEach((hz, i) => {
      const x = i * slot
      label(surface, `${formatHz(hz)} Hz`, x + slot / 2, plotH + bottom / 2, 'center')
      const db = pipeline ? pipeline.displayBandDbfs[i] : DBFS_FLOOR
      if (db === null) {
        label(surface, 'n/a', x + slot / 2, plotH / 2, 'center')
        return
      }
      if (!pipeline?.latest) return
      const y = toY(db)
      ctx.fillStyle = COLORS.fill
      ctx.fillRect(x + slot * 0.2, y, slot * 0.6, plotH - y)
    })
  })

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label="Octave-band levels from 125 hertz to 8 kilohertz, each from −90 to 0 dBFS. The loudest band is listed under Measurements."
      className="h-40 w-full rounded-lg border border-stone-200 bg-white"
    />
  )
}
