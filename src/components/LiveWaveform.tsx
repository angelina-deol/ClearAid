import { useEffect, useRef, type RefObject } from 'react'
import type { LiveAudio } from '../hooks/useCapture.ts'
import { formatDuration } from '../utils/formatDuration.ts'

const TRACE_COLOR = '#0f766e' // teal-700
const AXIS_COLOR = '#d6d3d1' // stone-300

/**
 * Sizes the canvas backing store to its CSS size × devicePixelRatio, then draws the
 * samples as a min/max envelope: one vertical line per pixel column from the smallest to
 * the largest sample in that column (plus the last sample of the previous column, so the
 * trace is continuous). Unlike drawing every Nth sample, this cannot hide peaks between
 * the samples it skips.
 *
 * The vertical scale is fixed at ±1.0 (digital full scale), so quiet sound looks small.
 */
function drawWaveform(canvas: HTMLCanvasElement, samples: Float32Array | null): void {
  const dpr = window.devicePixelRatio || 1
  const width = Math.max(1, Math.round(canvas.clientWidth * dpr))
  const height = Math.max(1, Math.round(canvas.clientHeight * dpr))
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width
    canvas.height = height
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const mid = height / 2
  ctx.clearRect(0, 0, width, height)
  ctx.fillStyle = AXIS_COLOR
  ctx.fillRect(0, Math.floor(mid), width, Math.max(1, Math.round(dpr)))
  if (!samples || samples.length === 0) return

  ctx.strokeStyle = TRACE_COLOR
  ctx.lineWidth = Math.max(1, dpr)
  ctx.beginPath()
  const n = samples.length
  for (let x = 0; x < width; x++) {
    const from = Math.floor((x * n) / width)
    const to = Math.max(from + 1, Math.floor(((x + 1) * n) / width))
    // Start from the previous column's last sample so neighbouring columns overlap:
    // otherwise steep slopes render as disconnected dashes.
    const first = from > 0 ? from - 1 : from
    let min = samples[first]
    let max = min
    for (let i = first + 1; i < to; i++) {
      const v = samples[i]
      if (v < min) min = v
      else if (v > max) max = v
    }
    // Clamp so out-of-range values stay inside the canvas, and keep at least 1px of trace.
    const yTop = mid - Math.min(1, Math.max(-1, max)) * mid
    const yBottom = mid - Math.min(1, Math.max(-1, min)) * mid
    ctx.moveTo(x + 0.5, yTop)
    ctx.lineTo(x + 0.5, Math.max(yBottom, yTop + 1))
  }
  ctx.stroke()
}

interface LiveWaveformProps {
  live: RefObject<LiveAudio>
  active: boolean
  /** Audio has stopped arriving: the trace is dimmed because it no longer shows the present. */
  stalled: boolean
}

/** Draws the latest batch on requestAnimationFrame. Never re-renders per batch. */
export function LiveWaveform({ live, active, stalled }: LiveWaveformProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const elapsedRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    // Draw once immediately: the axis when idle, or the last batch after a stop.
    drawWaveform(canvas, live.current.latest)
    if (!active) return

    let frame = 0
    let drawnVersion = -1
    const tick = () => {
      const data = live.current
      if (data.version !== drawnVersion) {
        drawnVersion = data.version
        drawWaveform(canvas, data.latest)
        if (elapsedRef.current && data.sampleRate > 0) {
          elapsedRef.current.textContent = formatDuration(data.samplesReceived / data.sampleRate)
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [active, live])

  return (
    <section aria-labelledby="waveform-heading" className="mt-8">
      <div className="flex items-baseline justify-between">
        <h2 id="waveform-heading" className="text-xl font-semibold">
          Live waveform
        </h2>
        <p className="text-stone-700">
          Elapsed{' '}
          <span ref={elapsedRef} className="font-mono text-stone-900">
            0:00
          </span>
        </p>
      </div>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Live waveform of the most recent 46 milliseconds of microphone input"
        className={`mt-3 h-40 w-full rounded-lg border border-stone-200 bg-white ${stalled ? 'opacity-40' : ''}`}
      />
      <p className="mt-2 text-base text-stone-600">
        Vertical scale is digital full scale (±1.0), so quiet rooms look nearly flat. The elapsed
        time counts audio samples received, not clock time.
      </p>
    </section>
  )
}
