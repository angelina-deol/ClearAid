import { useEffect, useRef, useState, type RefObject } from 'react'
import { announcementFor, summarizeLive, type LiveSummary } from '../analysis/liveSummary.ts'
import { RECENT_CLIPPING_SECONDS } from '../analysis/livePipeline.ts'
import type { LiveAudio } from '../hooks/useCapture.ts'

/** Text values refresh 4 times per second: readable, and far below the frame rate (D41). */
const SUMMARY_INTERVAL_MS = 250

const dbfs = (v: number | null) => (v === null ? '—' : `${v.toFixed(1)} dBFS`)
const hz = (v: number | null) => (v === null ? '—' : `${Math.round(v).toLocaleString('en-US')} Hz`)
const ms = (v: number | null) => (v === null ? '—' : `${v.toFixed(2)} ms`)

function lostText(s: LiveSummary): string {
  if (s.gaps === 0) return 'None'
  return `${Math.round(s.lostMs).toLocaleString('en-US')} ms in ${s.gaps} ${s.gaps === 1 ? 'gap' : 'gaps'}`
}

function Row({ name, metric, children }: { name: string; metric: string; children: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-stone-200 py-1.5">
      <dt className="text-stone-700">{name}</dt>
      <dd data-metric={metric} className="font-mono text-stone-900">
        {children}
      </dd>
    </div>
  )
}

interface LiveMeasurementsProps {
  live: RefObject<LiveAudio>
  active: boolean
  /** Show profiling values (analysis time, long tasks, worklet drops). */
  debug: boolean
}

/**
 * Current measurements and data quality as text, refreshed a few times per second.
 * These are not a live region: a screen reader reads them on demand. Only state changes that
 * need attention (clipping, lost audio) are announced, through the status region (D41).
 */
export function LiveMeasurements({ live, active, debug }: LiveMeasurementsProps) {
  const [summary, setSummary] = useState<LiveSummary>(() => summarizeLive(null, null))
  const [announcement, setAnnouncement] = useState('')
  const previous = useRef(summary)

  useEffect(() => {
    const update = () => {
      const next = summarizeLive(live.current.pipeline, live.current.longTasks)
      const message = announcementFor(previous.current, next)
      previous.current = next
      setSummary(next)
      if (message) setAnnouncement(message)
    }
    // Asynchronously, so a new session or a stop shows its values without a render cascade.
    const first = window.setTimeout(update, 0)
    const timer = active ? window.setInterval(update, SUMMARY_INTERVAL_MS) : 0
    return () => {
      window.clearTimeout(first)
      window.clearInterval(timer)
    }
  }, [active, live])

  return (
    <section aria-labelledby="measurements-heading" className="mt-8">
      <h2 id="measurements-heading" className="text-xl font-semibold">
        Measurements
      </h2>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {summary.clippingRecent && (
        <p className="mt-3 rounded-lg border border-amber-700 bg-amber-50 p-3">
          <span aria-hidden="true">⚠ </span>
          Clipping in the last {RECENT_CLIPPING_SECONDS} seconds: the sound is too loud for the
          microphone, so levels and spectrum are distorted.
        </p>
      )}
      <div className="mt-3 grid gap-x-10 sm:grid-cols-2">
        <dl>
          <Row name="Level" metric="level">
            {dbfs(summary.levelDbfs)}
          </Row>
          <Row name="Peak" metric="peak">
            {dbfs(summary.peakDbfs)}
          </Row>
          <Row name="Dominant frequency" metric="dominant">
            {summary.levelDbfs === null ? '—' : summary.dominantHz === null ? 'No clear tone' : hz(summary.dominantHz)}
          </Row>
          <Row name="Loudest octave band" metric="loudest-band">
            {hz(summary.loudestBandHz)}
          </Row>
        </dl>
        <dl>
          <Row name="Frames analysed" metric="frames">
            {summary.frames.toLocaleString('en-US')}
          </Row>
          <Row name="Audio lost" metric="lost">
            {lostText(summary)}
          </Row>
          <Row name="Frames with clipping" metric="clipping">
            {summary.framesWithClipping.toLocaleString('en-US')}
          </Row>
          {debug && (
            <>
              <Row name="Dropped by worklet" metric="worklet-dropped">
                {`${Math.round(summary.workletDroppedMs)} ms`}
              </Row>
              <Row name="Analysis time (mean / max)" metric="analysis-ms">
                {`${ms(summary.analysisMeanMs)} / ${ms(summary.analysisMaxMs)}`}
              </Row>
              <Row name="Long tasks" metric="long-tasks">
                {summary.longTasks === null ? 'Not supported' : String(summary.longTasks)}
              </Row>
            </>
          )}
        </dl>
      </div>
      <p className="mt-2 text-base text-stone-600">
        Levels are relative to the microphone's digital full scale (dBFS), not calibrated sound
        pressure. Level and bands are smoothed over about an eighth of a second.
      </p>
    </section>
  )
}
