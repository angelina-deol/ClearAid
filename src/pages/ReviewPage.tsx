import { useState } from 'react'
import { routeHref } from '../app/routes.ts'
import { SessionReview } from '../components/SessionReview.tsx'
import { sessionTitle } from '../components/sessionDisplay.ts'
import { getSessionStore } from '../storage/sessionStore.ts'
import type { FinishedSession, SessionRecord } from '../storage/schema.ts'
import { describeStorageError, type StorageErrorInfo } from '../storage/storageErrors.ts'
import type { Feedback } from '../types/feedback.ts'

export interface UnsavedSession {
  session: FinishedSession
  feedback: Feedback
  caption: string | null
}

export interface ReviewPageProps {
  unsaved: UnsavedSession | null
  onFeedbackChange: (feedback: Feedback) => void
  onCaptionChange: (caption: string | null) => void
  onSaved: (record: SessionRecord) => void
}

const button =
  'min-h-12 rounded-lg bg-teal-700 px-6 py-3 font-semibold text-white hover:bg-teal-800 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-teal-700 disabled:cursor-not-allowed disabled:bg-stone-400'

/**
 * Review of the session that just ended, before it is saved (D59: saving is the user's choice).
 * The draft lives in the app, not here, so it survives a visit to another screen.
 */
export function ReviewPage({ unsaved, onFeedbackChange, onCaptionChange, onSaved }: ReviewPageProps) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<StorageErrorInfo | null>(null)

  if (unsaved === null) {
    return (
      <main className="mx-auto max-w-3xl px-6 py-12 text-lg">
        <h1 id="page-heading" tabIndex={-1} className="text-4xl font-semibold focus:outline-none">
          Nothing to review
        </h1>
        <p className="mt-3 text-stone-700">
          There is no unsaved session. Sessions that are not saved are lost when the page reloads.{' '}
          <a href={routeHref({ name: 'capture' })} className="text-teal-800 underline underline-offset-2">
            Record a session
          </a>{' '}
          or{' '}
          <a href={routeHref({ name: 'history' })} className="text-teal-800 underline underline-offset-2">
            open a saved one
          </a>
          .
        </p>
      </main>
    )
  }

  const save = () => {
    setSaving(true)
    setError(null)
    getSessionStore()
      .then((store) => store.save(unsaved.session, { feedback: unsaved.feedback, caption: unsaved.caption }))
      .then(onSaved, (err: unknown) => {
        console.error('ClearAid: saving the session failed', err)
        setError(describeStorageError(err))
        setSaving(false)
      })
  }

  const actions = (
    <div className="rounded-lg border border-amber-700 bg-amber-50 p-4">
      <p>
        <span className="font-semibold">Not saved yet.</span> Save it to keep it on this device. Nothing is sent anywhere.
        If you leave without saving, it is lost when the page reloads or a new session starts.
      </p>
      <button type="button" onClick={save} disabled={saving} className={`${button} mt-3`}>
        {saving ? 'Saving…' : 'Save to this device'}
      </button>
      {error && (
        <div role="alert" className="mt-3">
          <p className="font-semibold">{error.title}</p>
          <p>{error.message}</p>
        </div>
      )}
    </div>
  )

  return (
    <main className="mx-auto max-w-3xl px-6 py-12 text-lg">
      <SessionReview
        sessionId={unsaved.session.id}
        segments={unsaved.session.segments}
        caption={unsaved.caption}
        onCaptionChange={onCaptionChange}
        title={sessionTitle(unsaved.session.startedAt, unsaved.feedback)}
        startedAt={unsaved.session.startedAt}
        stopReason={unsaved.session.stopReason}
        summary={unsaved.session.summary}
        feedback={unsaved.feedback}
        onFeedbackChange={onFeedbackChange}
        actions={actions}
      />
    </main>
  )
}
