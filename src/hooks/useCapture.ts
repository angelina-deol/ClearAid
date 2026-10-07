import { useCallback, useEffect, useRef, useState } from 'react'
import { LivePipeline } from '../analysis/livePipeline.ts'
import { BATCH_SIZE } from '../audio/constants.ts'
import { observeLongTasks } from '../utils/longTasks.ts'
import { startCapture, type CaptureSession, type StopReason } from '../audio/capture.ts'
import { describeCaptureError, type CaptureErrorInfo } from '../audio/captureErrors.ts'
import type { CaptureReport } from '../audio/captureSettings.ts'
import { toCaptureConfig, type FinishedSession } from '../storage/schema.ts'

export type CaptureStatus = 'idle' | 'starting' | 'recording' | 'stopping'

/**
 * High-rate data written by the audio callback and read by the drawing loop.
 * Kept in a ref, not React state, so ~21 batches per second never trigger a re-render.
 */
export interface LiveAudio {
  /**
   * Copy of the most recent batch, for the waveform. The batch itself goes back to the worklet
   * as soon as the handler returns (D39), so drawing from it would show reused memory.
   */
  waveform: Float32Array
  /** False until the first batch of the session has been copied into `waveform`. */
  hasWaveform: boolean
  /** Increments with every batch, so the drawing loop can skip frames with no new data. */
  version: number
  /** Samples received this session, including dropped ones; elapsed time = samplesReceived / sampleRate. */
  samplesReceived: number
  sampleRate: number
  /** DSP state for the session. Kept after the session stops, so its final values stay visible. */
  pipeline: LivePipeline | null
  /** Main-thread long tasks during the session; null if the browser cannot report them. */
  longTasks: number | null
}

export function useCapture() {
  const [status, setStatus] = useState<CaptureStatus>('idle')
  const [error, setError] = useState<CaptureErrorInfo | null>(null)
  const [report, setReport] = useState<CaptureReport | null>(null)
  const [lastStop, setLastStop] = useState<StopReason | null>(null)
  /** True while recording but no audio has arrived for a while (see FlowMonitor). */
  const [stalled, setStalled] = useState(false)
  /** The session just ended (M3 aggregates, M4 record data); null while recording or if no audio arrived. */
  const [finished, setFinished] = useState<FinishedSession | null>(null)

  const live = useRef<LiveAudio>({
    waveform: new Float32Array(BATCH_SIZE),
    hasWaveform: false,
    version: 0,
    samplesReceived: 0,
    sampleRate: 0,
    pipeline: null,
    longTasks: null,
  })
  const session = useRef<CaptureSession | null>(null)
  const stopLongTasks = useRef<(() => void) | null>(null)
  const mounted = useRef(false)
  /** When the Start click happened (ISO 8601), and the settings report: read when the session ends. */
  const startedAt = useRef<string | null>(null)
  const reportRef = useRef<CaptureReport | null>(null)
  // Synchronous guard: `status` only updates on the next render, so two clicks in the same
  // frame would both see 'idle' and open the microphone twice.
  const active = useRef(false)

  // Release the microphone if the component unmounts mid-session.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      stopLongTasks.current?.()
      stopLongTasks.current = null
      void session.current?.stop('unmount')
      session.current = null
    }
  }, [])

  /**
   * Closes the session's segments, computes its aggregates and packages what the review screen
   * needs. Only after capture has stopped. null if no audio ever arrived (nothing to review).
   */
  const finishSession = useCallback((reason: StopReason): FinishedSession | null => {
    const pipeline = live.current.pipeline
    const report = reportRef.current
    if (!pipeline || !report || startedAt.current === null) return null
    const summary = pipeline.finish()
    if (summary.frames === 0) return null
    return {
      id: crypto.randomUUID(),
      startedAt: startedAt.current,
      stopReason: reason,
      capture: toCaptureConfig(report),
      summary,
      segments: pipeline.aggregator.segments,
    }
  }, [])

  /** Must be called directly from a click handler (see startCapture). */
  const start = useCallback(() => {
    if (active.current) return
    active.current = true
    setError(null)
    setLastStop(null)
    setStalled(false)
    setFinished(null)
    setStatus('starting')
    startedAt.current = new Date().toISOString()
    reportRef.current = null
    // Mutate rather than replace: the drawing loops hold this object.
    Object.assign(live.current, {
      hasWaveform: false,
      version: 0,
      samplesReceived: 0,
      sampleRate: 0,
      pipeline: null,
      longTasks: null,
    })
    stopLongTasks.current?.()
    stopLongTasks.current = observeLongTasks(() => {
      live.current.longTasks = (live.current.longTasks ?? 0) + 1
    })
    if (stopLongTasks.current) live.current.longTasks = 0

    startCapture({
      onSampleRate: (sampleRate) => {
        live.current.sampleRate = sampleRate
        live.current.pipeline = new LivePipeline(sampleRate)
      },
      onBatch: (samples, startSample, droppedSamples) => {
        const data = live.current
        // Copy before the buffer goes back to the worklet (see LiveAudio.waveform).
        if (samples.length === data.waveform.length) {
          data.waveform.set(samples)
          data.hasWaveform = true
        }
        data.pipeline?.push(samples, startSample, droppedSamples)
        data.version += 1
        data.samplesReceived = startSample + samples.length
      },
      onAutoStop: (reason) => {
        stopLongTasks.current?.()
        stopLongTasks.current = null
        session.current = null
        active.current = false
        // Called after cleanup has closed the worklet port, so no batch can follow.
        const ended = finishSession(reason)
        if (!mounted.current) return
        setFinished(ended)
        setStalled(false)
        setStatus('idle')
        setLastStop(reason)
      },
      onFlowChange: (state) => {
        if (mounted.current) setStalled(state === 'stalled')
      },
    })
      .then((started) => {
        if (!mounted.current) {
          void started.stop('unmount')
          return
        }
        session.current = started
        reportRef.current = started.report
        setReport(started.report)
        setStatus('recording')
      })
      .catch((err: unknown) => {
        console.error('ClearAid: capture failed to start', err)
        stopLongTasks.current?.()
        stopLongTasks.current = null
        active.current = false
        if (!mounted.current) return
        setError(describeCaptureError(err))
        setStatus('idle')
      })
  }, [finishSession])

  const stop = useCallback(() => {
    const current = session.current
    if (!current) return
    setStatus('stopping')
    stopLongTasks.current?.()
    stopLongTasks.current = null
    void current.stop('user').then(() => {
      session.current = null
      active.current = false
      const ended = finishSession('user')
      if (!mounted.current) return
      setFinished(ended)
      setStalled(false)
      setStatus('idle')
      setLastStop('user')
    })
  }, [finishSession])

  return { status, error, report, lastStop, stalled, finished, live, start, stop }
}
