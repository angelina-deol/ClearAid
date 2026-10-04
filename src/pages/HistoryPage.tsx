import { useEffect, useState } from 'react'
import { summarizeEnvironments } from '../analysis/environmentSummary.ts'
import { routeHref } from '../app/routes.ts'
import { environmentLabel } from '../components/feedbackLabels.ts'
import { formatDateTime, sessionDate, sessionTitle } from '../components/sessionDisplay.ts'
import { getSessionStore, type ListedSession } from '../storage/sessionStore.ts'
import { describeStorageError, type StorageErrorInfo } from '../storage/storageErrors.ts'
import { formatDuration } from '../utils/format.ts'

type Load = { status: 'loading' } | { status: 'error'; error: StorageErrorInfo } | { status: 'ready'; sessions: ListedSession[] }

const link = 'font-semibold text-teal-800 underline underline-offset-2 hover:text-teal-900'

function EnvironmentSummary({ sessions }: { sessions: ListedSession[] }) {
  const rows = summarizeEnvironments(sessions.flatMap((s) => (s.ok ? [s.record.feedback] : [])))
  if (rows.length === 0) return null
  return (
    <section aria-labelledby="environments-heading" className="mt-8">
      <h2 id="environments-heading" className="text-xl font-semibold">
        Difficulty by place
      </h2>
      <p className="mt-1 text-base text-stone-600">
        Your own ratings, from 1 (very easy) to 10 (very difficult). The average uses only sessions you rated. With a few
        sessions, a difference can easily be chance.
      </p>
      <table className="mt-3 w-full text-left">
        <thead>
          <tr className="border-b border-stone-300">
            <th scope="col" className="py-1.5 pr-4 font-semibold">
              Place
            </th>
            <th scope="col" className="py-1.5 pr-4 text-right font-semibold">
              Sessions
            </th>
            <th scope="col" className="py-1.5 pr-4 text-right font-semibold">
              Rated
            </th>
            <th scope="col" className="py-1.5 text-right font-semibold">
              Average difficulty
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.environment ?? 'none'} className="border-b border-stone-200" data-environment={row.environment ?? 'none'}>
              <th scope="row" className="py-1.5 pr-4 font-normal">
                {environmentLabel(row.environment)}
              </th>
              <td className="py-1.5 pr-4 text-right tabular-nums">{row.sessions}</td>
              <td className="py-1.5 pr-4 text-right tabular-nums">{row.ratedSessions}</td>
              <td className="py-1.5 text-right tabular-nums">
                {row.meanDifficulty === null ? 'No ratings' : `${row.meanDifficulty.toFixed(1)} of 10`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

function DamagedEntry({ id, reason, onDeleted }: { id: string; reason: string; onDeleted: () => void }) {
  const [error, setError] = useState<StorageErrorInfo | null>(null)
  const remove = () => {
    getSessionStore()
      .then((store) => store.delete(id))
      .then(onDeleted, (err: unknown) => setError(describeStorageError(err)))
  }
  return (
    <li className="border-b border-stone-200 py-3">
      <p className="font-semibold">A saved session could not be read</p>
      <p className="text-base text-stone-600">The data is damaged or incomplete ({reason}).</p>
      <button type="button" onClick={remove} className="mt-2 text-base text-red-800 underline underline-offset-2">
        Delete this damaged session
      </button>
      {error && <p role="alert">{error.message}</p>}
    </li>
  )
}

/** Listening History (PRD §5 F7): saved sessions, newest first, and the environment summary. */
export function HistoryPage() {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    getSessionStore()
      .then((store) => store.list())
      .then(
        (sessions) => {
          if (!cancelled) setLoad({ status: 'ready', sessions })
        },
        (err: unknown) => {
          console.error('ClearAid: loading saved sessions failed', err)
          if (!cancelled) setLoad({ status: 'error', error: describeStorageError(err) })
        },
      )
    return () => {
      cancelled = true
    }
  }, [version])

  return (
    <main className="mx-auto max-w-3xl px-6 py-12 text-lg">
      <h1 id="page-heading" tabIndex={-1} className="text-4xl font-semibold focus:outline-none">
        Listening history
      </h1>
      <p className="mt-3 text-stone-700">Sessions saved in this browser on this device. They are not sent anywhere.</p>

      {load.status === 'loading' && <p className="mt-6">Loading saved sessions…</p>}
      {load.status === 'error' && (
        <div role="alert" className="mt-6 rounded-lg border border-amber-700 bg-amber-50 p-4">
          <p className="font-semibold">{load.error.title}</p>
          <p className="mt-1">{load.error.message}</p>
        </div>
      )}
      {load.status === 'ready' && load.sessions.length === 0 && (
        <p className="mt-6">
          No saved sessions yet.{' '}
          <a href={routeHref({ name: 'capture' })} className={link}>
            Record one
          </a>
          .
        </p>
      )}
      {load.status === 'ready' && load.sessions.length > 0 && (
        <>
          <EnvironmentSummary sessions={load.sessions} />
          <section aria-labelledby="sessions-heading" className="mt-8">
            <h2 id="sessions-heading" className="text-xl font-semibold">
              Saved sessions ({load.sessions.length})
            </h2>
            <ul className="mt-2">
              {load.sessions.map((entry) =>
                entry.ok ? (
                  <li key={entry.record.id} className="border-b border-stone-200 py-3" data-session={entry.record.id}>
                    <a href={routeHref({ name: 'session', id: entry.record.id })} className={link}>
                      {sessionTitle(entry.record.startedAt, entry.record.feedback)}
                    </a>
                    <p className="text-base text-stone-700">
                      {/* Untitled sessions already show the date in their title. */}
                      {entry.record.feedback.title !== null &&
                        `${formatDateTime(sessionDate(entry.record.startedAt, entry.record.feedback))} · `}
                      {formatDuration(entry.record.summary.streamSeconds)} · {environmentLabel(entry.record.feedback.environment)} ·{' '}
                      {entry.record.feedback.difficulty === null
                        ? 'difficulty not rated'
                        : `difficulty ${entry.record.feedback.difficulty} of 10`}
                    </p>
                  </li>
                ) : (
                  <DamagedEntry key={entry.id} id={entry.id} reason={entry.reason} onDeleted={() => setVersion((v) => v + 1)} />
                ),
              )}
            </ul>
          </section>
        </>
      )}
    </main>
  )
}
