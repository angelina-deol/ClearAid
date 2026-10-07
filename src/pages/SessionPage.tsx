import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { routeHref } from '../app/routes.ts'
import { SessionReview } from '../components/SessionReview.tsx'
import { sessionTitle } from '../components/sessionDisplay.ts'
import { navigate } from '../hooks/useHashRoute.ts'
import { useAutosave, type AutosaveState } from '../hooks/useAutosave.ts'
import { InvalidRecordError } from '../storage/migrate.ts'
import type { EditableDetails, SessionRecord } from '../storage/schema.ts'
import { getSessionStore } from '../storage/sessionStore.ts'
import { describeStorageError, type StorageErrorInfo } from '../storage/storageErrors.ts'
import type { Segment } from '../types/session.ts'

type Load =
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'damaged'; reason: string }
  | { status: 'error'; error: StorageErrorInfo }
  | { status: 'ready'; record: SessionRecord; segments: Segment[] | null }

const SAVE_TEXT: Record<AutosaveState['status'], string> = {
  idle: 'Saved on this device. Changes to your answers save automatically.',
  pending: 'Saving changes…',
  saving: 'Saving changes…',
  saved: 'All changes saved on this device.',
  error: '',
}

const secondaryButton =
  'min-h-11 rounded-lg border border-stone-500 bg-white px-4 py-2 font-semibold hover:bg-stone-100 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-teal-700'
const dangerButton =
  'min-h-11 rounded-lg bg-red-800 px-4 py-2 font-semibold text-white hover:bg-red-900 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-red-800 disabled:bg-stone-400'

interface DeleteControlProps {
  id: string
  /** Settles anything else writing to this session first (pending autosave). */
  beforeDelete: () => Promise<void>
  onError: (e: StorageErrorInfo) => void
}

function DeleteControl({ id, beforeDelete, onError }: DeleteControlProps) {
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const remove = () => {
    setDeleting(true)
    beforeDelete()
      .then(() => getSessionStore())
      .then((store) => store.delete(id))
      .then(
        // Replace: Back must not return to a session that no longer exists.
        () => navigate({ name: 'history' }, { replace: true }),
        (err: unknown) => {
          console.error('ClearAid: deleting the session failed', err)
          onError(describeStorageError(err))
          setDeleting(false)
          setConfirming(false)
        },
      )
  }
  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className={secondaryButton}>
        Delete session
      </button>
    )
  }
  return (
    <div role="group" aria-label="Confirm deletion" className="flex flex-wrap items-center gap-3">
      <p className="font-semibold">Delete this session and its answers from this device? This cannot be undone.</p>
      <button type="button" onClick={remove} disabled={deleting} className={dangerButton}>
        {deleting ? 'Deleting…' : 'Delete permanently'}
      </button>
      <button type="button" onClick={() => setConfirming(false)} disabled={deleting} className={secondaryButton} autoFocus>
        Cancel
      </button>
    </div>
  )
}

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12 text-lg">
      <h1 id="page-heading" tabIndex={-1} className="text-4xl font-semibold focus:outline-none">
        {title}
      </h1>
      <div className="mt-3 text-stone-700">{children}</div>
      <p className="mt-4">
        <a href={routeHref({ name: 'history' })} className="text-teal-800 underline underline-offset-2">
          Back to history
        </a>
      </p>
    </main>
  )
}

/** A saved session, reopened (PRD §5 F7). Rendered with key={id}, so a new id starts fresh. */
export function SessionPage({ id }: { id: string }) {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  /** The user's edits; null until loaded. Saved as a whole (feedback and caption together). */
  const [details, setDetails] = useState<EditableDetails | null>(null)
  const [deleteError, setDeleteError] = useState<StorageErrorInfo | null>(null)

  useEffect(() => {
    let cancelled = false
    getSessionStore()
      .then((store) => store.get(id))
      .then(
        (loaded) => {
          if (cancelled) return
          if (loaded === null) setLoad({ status: 'missing' })
          else {
            setLoad({ status: 'ready', record: loaded.record, segments: loaded.segments })
            setDetails({ feedback: loaded.record.feedback, caption: loaded.record.caption })
          }
        },
        (err: unknown) => {
          if (cancelled) return
          console.error('ClearAid: loading the session failed', err)
          if (err instanceof InvalidRecordError) setLoad({ status: 'damaged', reason: err.message })
          else setLoad({ status: 'error', error: describeStorageError(err) })
        },
      )
    return () => {
      cancelled = true
    }
  }, [id])

  const saveDetails = useCallback(
    (value: EditableDetails) => getSessionStore().then((store) => store.updateDetails(id, value)),
    [id],
  )
  const autosave = useAutosave(saveDetails)

  switch (load.status) {
    case 'loading':
      return <Message title="Opening session…">Loading from this device.</Message>
    case 'missing':
      return <Message title="Session not found">This session is not saved on this device. It may have been deleted.</Message>
    case 'error':
      return <Message title={load.error.title}>{load.error.message}</Message>
    case 'damaged':
      return (
        <Message title="This session could not be read">
          <p>The saved data is damaged or incomplete ({load.reason}). You can delete it.</p>
          <div className="mt-3">
            <DeleteControl id={id} beforeDelete={() => Promise.resolve()} onError={setDeleteError} />
          </div>
          {deleteError && <p role="alert">{deleteError.message}</p>}
        </Message>
      )
    case 'ready': {
      const current = details ?? { feedback: load.record.feedback, caption: load.record.caption }
      const change = (next: EditableDetails) => {
        setDetails(next)
        autosave.schedule(next)
      }
      const actions = (
        <div className="flex flex-col gap-3">
          <p role="status" className="text-stone-700">
            {autosave.state.status === 'error' ? '' : SAVE_TEXT[autosave.state.status]}
          </p>
          {autosave.state.status === 'error' && (
            <div role="alert" className="rounded-lg border border-amber-700 bg-amber-50 p-4">
              <p className="font-semibold">Your latest changes are not saved: {autosave.state.error.title}</p>
              <p>{autosave.state.error.message}</p>
            </div>
          )}
          {deleteError && (
            <div role="alert" className="rounded-lg border border-amber-700 bg-amber-50 p-4">
              <p className="font-semibold">{deleteError.title}</p>
              <p>{deleteError.message}</p>
            </div>
          )}
          <div>
            <DeleteControl id={id} beforeDelete={autosave.discard} onError={setDeleteError} />
          </div>
        </div>
      )
      return (
        <main className="mx-auto max-w-3xl px-6 py-12 text-lg">
          <SessionReview
            sessionId={load.record.id}
            title={sessionTitle(load.record.startedAt, current.feedback)}
            startedAt={load.record.startedAt}
            stopReason={load.record.stopReason}
            summary={load.record.summary}
            segments={load.segments}
            feedback={current.feedback}
            onFeedbackChange={(feedback) => change({ ...current, feedback })}
            caption={current.caption}
            onCaptionChange={(caption) => change({ ...current, caption })}
            actions={actions}
          />
        </main>
      )
    }
  }
}
