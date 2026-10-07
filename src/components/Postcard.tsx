import { useId, useMemo } from 'react'
import { buildColumns } from '../postcard/columns.ts'
import { minuteRows, speechSentence } from '../postcard/describe.ts'
import { buildScene } from '../postcard/scene.ts'
import { CAPTION_MAX_LENGTH } from '../storage/schema.ts'
import type { Feedback } from '../types/feedback.ts'
import type { Segment, SessionSummary } from '../types/session.ts'
import { formatDuration } from '../utils/format.ts'
import { environmentLabel } from './feedbackLabels.ts'
import { formatDateTime, sessionDate, sessionTitle } from './sessionDisplay.ts'
import { Soundscape } from './Soundscape.tsx'

export interface PostcardProps {
  sessionId: string
  startedAt: string
  summary: SessionSummary
  /** null if the segments could not be read: the postcard says so instead of drawing guesses. */
  segments: Segment[] | null
  feedback: Feedback
  caption: string | null
  onCaptionChange: (caption: string | null) => void
}

function MinuteTable({ segments, summary }: { segments: Segment[]; summary: SessionSummary }) {
  const rows = minuteRows(buildColumns(segments, summary.sampleRate, 60), summary.bandCentersHz, summary.sampleRate)
  return (
    <details className="mt-4">
      <summary className="cursor-pointer font-semibold text-teal-800 underline underline-offset-2">
        Show the soundscape as a table (one row per minute)
      </summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-base" data-minute-table>
          <caption className="sr-only">Soundscape by minute</caption>
          <thead>
            <tr className="border-b border-stone-300">
              <th scope="col" className="py-1 pr-3">Time</th>
              <th scope="col" className="py-1 pr-3">Average level</th>
              <th scope="col" className="py-1 pr-3">Strongest bands</th>
              <th scope="col" className="py-1 pr-3">Speech-like</th>
              <th scope="col" className="py-1">Capture quality</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.range} className="border-b border-stone-200 align-top">
                <th scope="row" className="py-1 pr-3 font-normal tabular-nums">{r.range}</th>
                <td className="py-1 pr-3 tabular-nums">{r.level}</td>
                <td className="py-1 pr-3">{r.bands}</td>
                <td className="py-1 pr-3 tabular-nums">{r.speech}</td>
                <td className="py-1">{r.quality}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

/**
 * The soundscape postcard front (PRD §6.3): identity, title, place, date, duration, the
 * soundscape with its legend, and the user's caption. The back (synopsis, prompts) is M6.
 */
export function Postcard(props: PostcardProps) {
  const ids = useId()
  const { summary, segments } = props
  const scene = useMemo(
    () =>
      segments === null
        ? null
        : buildScene({
            sessionId: props.sessionId,
            sampleRate: summary.sampleRate,
            bandCentersHz: summary.bandCentersHz,
            segments,
            interruptionSamples: summary.quality.interruptions.map((i) => i.atSample),
          }),
    [props.sessionId, segments, summary.sampleRate, summary.bandCentersHz, summary.quality.interruptions],
  )
  const date = formatDateTime(sessionDate(props.startedAt, props.feedback))

  return (
    <section aria-labelledby={`${ids}-heading`} className="mt-10">
      <h2 id={`${ids}-heading`} className="text-2xl font-semibold">
        Soundscape postcard
      </h2>

      <figure className="mt-3 rounded-xl border border-stone-300 bg-[#fbf8f3] p-5 shadow-sm" data-postcard>
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <p className="text-base font-semibold tracking-wide text-teal-800 uppercase">ClearAid</p>
          <p className="text-base text-stone-700">
            {date} · {formatDuration(summary.streamSeconds)}
          </p>
        </div>
        <p className="mt-1 text-2xl font-semibold">{sessionTitle(props.startedAt, props.feedback)}</p>
        <p className="text-stone-700">{environmentLabel(props.feedback.environment)}</p>
        {props.caption && <p className="mt-2 text-lg italic">“{props.caption}”</p>}

        <div className="mt-4">
          {scene === null ? (
            <p className="rounded-md border border-amber-700 bg-amber-50 p-3">
              The one-second measurements for this session could not be read, so the soundscape cannot be drawn. The summary
              above is unaffected.
            </p>
          ) : (
            <Soundscape scene={scene} sampleRate={summary.sampleRate} />
          )}
        </div>

        <figcaption className="mt-4 text-base text-stone-700">
          <p>
            The session flows left to right. The height of the shape is the level on a fixed scale from −90 to 0 dBFS
            (relative to the microphone, not calibrated sound pressure), so quiet and loud places look different. Its
            coloured layers show how the energy was spread across frequency bands, lowest at the bottom. Each second was
            measured once, at the marked points; the shape between them is smoothed for readability and is not a
            measurement. The shape breaks wherever audio was lost or interrupted instead of being drawn across.
          </p>
          <p className="mt-2">
            Marker density shows speech-like activity: denser patterns mean more moments whose loudness, frequency range and
            rhythm resemble speech. {speechSentence(summary.speechFraction)} This estimates how often speech-like sound was
            present. It does not measure how clear or understandable speech was, or how many people were talking. Many
            overlapping voices can blend into the background and read lower than expected, and some music or beeping can
            read as speech-like.
          </p>
          <p className="mt-2">
            This image shows measurements from the microphone. It is not a picture of what you heard.
          </p>
        </figcaption>
      </figure>

      {scene !== null && segments !== null && <MinuteTable segments={segments} summary={summary} />}

      <div className="mt-6">
        <label htmlFor={`${ids}-caption`} className="font-semibold">
          Caption for the postcard (optional)
        </label>
        <p id={`${ids}-caption-hint`} className="text-base text-stone-600">
          A line or two, up to {CAPTION_MAX_LENGTH} characters.
        </p>
        <textarea
          id={`${ids}-caption`}
          aria-describedby={`${ids}-caption-hint`}
          rows={2}
          maxLength={CAPTION_MAX_LENGTH}
          value={props.caption ?? ''}
          onChange={(e) => props.onCaptionChange(e.target.value.trim() === '' ? null : e.target.value)}
          className="mt-1 w-full rounded-md border border-stone-400 bg-white px-3 py-2 focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-teal-700"
        />
      </div>
    </section>
  )
}
