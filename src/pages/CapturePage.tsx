import { useEffect } from 'react'
import type { StopReason } from '../audio/capture.ts'
import { routeHref } from '../app/routes.ts'
import { captureLogEnabled } from '../audio/captureLog.ts'
import { CaptureSettingsTable } from '../components/CaptureSettingsTable.tsx'
import { BandView, LevelMeter, SpectrumView } from '../components/LiveAnalysisViews.tsx'
import { LiveMeasurements } from '../components/LiveMeasurements.tsx'
import { LiveWaveform } from '../components/LiveWaveform.tsx'
import { useCapture, type CaptureStatus } from '../hooks/useCapture.ts'
import type { FinishedSession } from '../storage/schema.ts'

const STATUS_TEXT: Record<CaptureStatus, string> = {
  idle: 'Not recording',
  starting: 'Starting microphone…',
  recording: 'Recording',
  stopping: 'Stopping…',
}

export const STOP_TEXT: Record<StopReason, string> = {
  user: 'Session stopped. The microphone has been released.',
  unmount: 'Session stopped. The microphone has been released.',
  'track-ended': 'Session interrupted: the microphone was disconnected or access was revoked.',
  'context-interrupted': 'Session interrupted: the system interrupted audio (for example a call).',
  'page-hidden': 'Session interrupted because the page was closed or hidden.',
  'no-audio':
    'Session interrupted: no audio arrived from the microphone for 5 seconds. It may have been disconnected or turned off.',
}

export interface CapturePageProps {
  /** Called once when a session with audio ends; the app then shows the review screen. */
  onFinished: (session: FinishedSession) => void
  /** True from Start until the session has fully stopped; the app hides navigation meanwhile. */
  onBusyChange: (busy: boolean) => void
  /** An ended session that has not been saved; a new session replaces it. */
  hasUnsaved: boolean
}

export function CapturePage({ onFinished, onBusyChange, hasUnsaved }: CapturePageProps) {
  const { status, error, report, lastStop, stalled, finished, live, start, stop } = useCapture()
  const recording = status === 'recording'
  const busy = status === 'starting' || status === 'stopping'

  useEffect(() => {
    onBusyChange(status !== 'idle')
  }, [status, onBusyChange])
  // Leaving the page (e.g. the Back button) stops capture on unmount; the app must not stay "busy".
  useEffect(() => () => onBusyChange(false), [onBusyChange])

  // `finished` changes once per ended session, so this hands each session over exactly once.
  useEffect(() => {
    if (finished) onFinished(finished)
  }, [finished, onFinished])

  return (
    <main className="mx-auto max-w-3xl px-6 py-12 text-lg">
      {captureLogEnabled && (
        <p className="mb-6 rounded-lg border border-stone-300 bg-white p-3 text-base">
          Capture diagnostics are on: session events are logged to the browser console as{' '}
          <code>[capture …]</code> lines.
        </p>
      )}
      <h1 id="page-heading" tabIndex={-1} className="text-4xl font-semibold focus:outline-none">
        Record a session
      </h1>
      <p className="mt-3 text-stone-700">
        Capture the sound around you. Audio is processed on this device and never stored or sent
        anywhere.
      </p>

      <div className="mt-8 flex flex-wrap items-center gap-4">
        <button
          type="button"
          onClick={recording ? stop : start}
          disabled={busy}
          className="min-h-12 rounded-lg bg-teal-700 px-6 py-3 font-semibold text-white hover:bg-teal-800 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:bg-stone-400"
        >
          {recording ? 'Stop session' : 'Start session'}
        </button>
        <p role="status" className="text-stone-800">
          {recording && <span aria-hidden="true">{stalled ? '⚠ ' : '● '}</span>}
          {recording && stalled ? 'Recording: no audio from the microphone' : STATUS_TEXT[status]}
        </p>
      </div>

      {error && (
        <div role="alert" className="mt-6 rounded-lg border border-amber-700 bg-amber-50 p-4">
          <p className="font-semibold">{error.title}</p>
          <p className="mt-1">{error.message}</p>
        </div>
      )}
      {recording && stalled && (
        <div role="alert" className="mt-6 rounded-lg border border-amber-700 bg-amber-50 p-4">
          <p className="font-semibold">No audio from the microphone</p>
          <p className="mt-1">
            It may have been disconnected or turned off. The session stops automatically if audio
            does not return within a few seconds.
          </p>
        </div>
      )}
      {lastStop && !error && !finished && (
        <p className="mt-6 text-stone-700">
          {STOP_TEXT[lastStop]} No audio was measured, so there is nothing to review.
        </p>
      )}
      {hasUnsaved && status === 'idle' && (
        <p className="mt-6 rounded-lg border border-stone-300 bg-white p-4">
          Your last session is not saved.{' '}
          <a href={routeHref({ name: 'review' })} className="font-semibold text-teal-800 underline underline-offset-2">
            Review and save it
          </a>
          . Starting a new session replaces it.
        </p>
      )}

      <LiveWaveform live={live} active={recording} stalled={recording && stalled} />

      <section aria-labelledby="level-heading" className="mt-8">
        <h2 id="level-heading" className="text-xl font-semibold">
          Level
        </h2>
        <div className="mt-3">
          <LevelMeter live={live} active={recording} />
        </div>
      </section>

      <section aria-labelledby="spectrum-heading" className="mt-8">
        <h2 id="spectrum-heading" className="text-xl font-semibold">
          Frequency spectrum
        </h2>
        <div className="mt-3">
          <SpectrumView live={live} active={recording} />
        </div>
      </section>

      <section aria-labelledby="bands-heading" className="mt-8">
        <h2 id="bands-heading" className="text-xl font-semibold">
          Octave bands
        </h2>
        <div className="mt-3">
          <BandView live={live} active={recording} />
        </div>
      </section>

      <LiveMeasurements live={live} active={recording} debug={captureLogEnabled} />
      {report && <CaptureSettingsTable report={report} />}
    </main>
  )
}
