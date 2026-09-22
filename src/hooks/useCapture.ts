import { useCallback, useEffect, useRef, useState } from 'react'
import { startCapture, type CaptureSession, type StopReason } from '../audio/capture.ts'
import { describeCaptureError, type CaptureErrorInfo } from '../audio/captureErrors.ts'
import type { CaptureReport } from '../audio/captureSettings.ts'

export type CaptureStatus = 'idle' | 'starting' | 'recording' | 'stopping'

/**
 * High-rate data written by the audio callback and read by the drawing loop.
 * Kept in a ref, not React state, so ~21 batches per second never trigger a re-render.
 */
export interface LiveAudio {
  latest: Float32Array | null
  /** Increments with every batch, so the drawing loop can skip frames with no new data. */
  version: number
  /** Samples received this session; elapsed time = samplesReceived / sampleRate. */
  samplesReceived: number
  sampleRate: number
}

export function useCapture() {
  const [status, setStatus] = useState<CaptureStatus>('idle')
  const [error, setError] = useState<CaptureErrorInfo | null>(null)
  const [report, setReport] = useState<CaptureReport | null>(null)
  const [lastStop, setLastStop] = useState<StopReason | null>(null)
  /** True while recording but no audio has arrived for a while (see FlowMonitor). */
  const [stalled, setStalled] = useState(false)

  const live = useRef<LiveAudio>({ latest: null, version: 0, samplesReceived: 0, sampleRate: 0 })
  const session = useRef<CaptureSession | null>(null)
  const mounted = useRef(false)
  // Synchronous guard: `status` only updates on the next render, so two clicks in the same
  // frame would both see 'idle' and open the microphone twice.
  const active = useRef(false)

  // Release the microphone if the component unmounts mid-session.
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      void session.current?.stop('unmount')
      session.current = null
    }
  }, [])

  /** Must be called directly from a click handler (see startCapture). */
  const start = useCallback(() => {
    if (active.current) return
    active.current = true
    setError(null)
    setLastStop(null)
    setStalled(false)
    setStatus('starting')
    // Mutate rather than replace: the drawing loop holds this object.
    Object.assign(live.current, { latest: null, version: 0, samplesReceived: 0, sampleRate: 0 })

    startCapture({
      onBatch: (samples, startSample) => {
        const data = live.current
        data.latest = samples
        data.version += 1
        data.samplesReceived = startSample + samples.length
      },
      onAutoStop: (reason) => {
        session.current = null
        active.current = false
        if (!mounted.current) return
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
        live.current.sampleRate = started.report.sampleRate
        setReport(started.report)
        setStatus('recording')
      })
      .catch((err: unknown) => {
        console.error('ClearAid: capture failed to start', err)
        active.current = false
        if (!mounted.current) return
        setError(describeCaptureError(err))
        setStatus('idle')
      })
  }, [])

  const stop = useCallback(() => {
    const current = session.current
    if (!current) return
    setStatus('stopping')
    void current.stop('user').then(() => {
      session.current = null
      active.current = false
      if (!mounted.current) return
      setStalled(false)
      setStatus('idle')
      setLastStop('user')
    })
  }, [])

  return { status, error, report, lastStop, stalled, live, start, stop }
}
