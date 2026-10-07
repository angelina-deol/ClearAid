import type { ReactNode } from 'react'
import type { StopReason } from '../audio/capture.ts'
import type { Feedback } from '../types/feedback.ts'
import { FEATURE_ALGORITHM_VERSION, type Segment, type SessionSummary } from '../types/session.ts'
import { FeedbackForm } from './FeedbackForm.tsx'
import { Postcard } from './Postcard.tsx'
import { SessionSummaryView } from './SessionSummaryView.tsx'
import { formatDateTime } from './sessionDisplay.ts'

const INTERRUPTED_TEXT: Partial<Record<StopReason, string>> = {
  'track-ended': 'The session ended early: the microphone was disconnected or access was revoked.',
  'context-interrupted': 'The session ended early: the system interrupted audio (for example a call).',
  'page-hidden': 'The session ended early because the page was closed or hidden.',
  'no-audio': 'The session ended early: no audio arrived from the microphone for 5 seconds.',
}

export interface SessionReviewProps {
  sessionId: string
  title: string
  startedAt: string
  stopReason: StopReason
  summary: SessionSummary
  segments: Segment[] | null
  feedback: Feedback
  onFeedbackChange: (feedback: Feedback) => void
  caption: string | null
  onCaptionChange: (caption: string | null) => void
  /** Save status and actions, shown under the heading. */
  actions: ReactNode
}

/** The Review screen's content, the same before and after saving (PRD §9: summary, feedback, postcard). */
export function SessionReview(props: SessionReviewProps) {
  const started = formatDateTime(new Date(props.startedAt))
  const earlyStop = INTERRUPTED_TEXT[props.stopReason]
  return (
    <>
      <h1 id="page-heading" tabIndex={-1} className="text-4xl font-semibold focus:outline-none">
        {props.title}
      </h1>
      <p className="mt-2 text-stone-700">Recorded {started}.</p>
      {earlyStop && <p className="mt-2 text-stone-700">{earlyStop} The measurements cover the session up to that point.</p>}
      {props.summary.featureAlgorithmVersion !== FEATURE_ALGORITHM_VERSION && (
        <p className="mt-2 text-stone-700">
          Measured with an earlier version of ClearAid's analysis (version {props.summary.featureAlgorithmVersion}); values may
          differ slightly from newer sessions.
        </p>
      )}
      <div className="mt-6">{props.actions}</div>
      <SessionSummaryView summary={props.summary} />
      <FeedbackForm feedback={props.feedback} onChange={props.onFeedbackChange} recordedStart={started} />
      <Postcard
        sessionId={props.sessionId}
        startedAt={props.startedAt}
        summary={props.summary}
        segments={props.segments}
        feedback={props.feedback}
        caption={props.caption}
        onCaptionChange={props.onCaptionChange}
      />
    </>
  )
}
