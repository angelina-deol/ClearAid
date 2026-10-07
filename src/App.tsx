import { useCallback, useEffect, useRef, useState } from 'react'
import { routeHref, type Route } from './app/routes.ts'
import { navigate, useHashRoute } from './hooks/useHashRoute.ts'
import { CapturePage } from './pages/CapturePage.tsx'
import { HistoryPage } from './pages/HistoryPage.tsx'
import { ReviewPage, type UnsavedSession } from './pages/ReviewPage.tsx'
import { SessionPage } from './pages/SessionPage.tsx'
import type { FinishedSession, SessionRecord } from './storage/schema.ts'
import { emptyFeedback, type Feedback } from './types/feedback.ts'

const TITLES: Record<Route['name'], string> = {
  capture: 'Record',
  review: 'Review',
  history: 'History',
  session: 'Saved session',
  'not-found': 'Not found',
}

function NavLink({ route, current, children }: { route: Route; current: boolean; children: string }) {
  return (
    <a
      href={routeHref(route)}
      aria-current={current ? 'page' : undefined}
      className="rounded-md px-3 py-2 font-semibold text-teal-800 hover:bg-stone-100 focus-visible:outline-3 focus-visible:outline-teal-700 aria-[current=page]:bg-stone-200 aria-[current=page]:text-stone-900"
    >
      {children}
    </a>
  )
}

/**
 * Screens and the state shared between them. The unsaved session lives here, not in a page, so
 * moving between screens before saving does not lose it (it is still lost on reload: D59).
 */
export default function App() {
  const route = useHashRoute()
  const [unsaved, setUnsaved] = useState<UnsavedSession | null>(null)
  const [capturing, setCapturing] = useState(false)

  const onFinished = useCallback((session: FinishedSession) => {
    setUnsaved({ session, feedback: emptyFeedback(), caption: null })
    navigate({ name: 'review' })
  }, [])
  const onFeedbackChange = useCallback((feedback: Feedback) => {
    setUnsaved((current) => (current ? { ...current, feedback } : current))
  }, [])
  const onCaptionChange = useCallback((caption: string | null) => {
    setUnsaved((current) => (current ? { ...current, caption } : current))
  }, [])
  const onSaved = useCallback((record: SessionRecord) => {
    setUnsaved(null)
    // Replace: Back from the saved session should not reopen the unsaved review.
    navigate({ name: 'session', id: record.id }, { replace: true })
  }, [])

  // Move focus to the new screen's heading, so keyboard and screen-reader users start there
  // (a hash change does not move focus by itself). Not on first load.
  const routeKey = route.name === 'session' ? `session/${route.id}` : route.name
  const firstRender = useRef(true)
  useEffect(() => {
    document.title = `${TITLES[route.name]} · ClearAid`
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    document.getElementById('page-heading')?.focus()
  }, [routeKey, route.name])

  let page
  switch (route.name) {
    case 'capture':
      page = <CapturePage onFinished={onFinished} onBusyChange={setCapturing} hasUnsaved={unsaved !== null} />
      break
    case 'review':
      page = <ReviewPage unsaved={unsaved} onFeedbackChange={onFeedbackChange} onCaptionChange={onCaptionChange} onSaved={onSaved} />
      break
    case 'history':
      page = <HistoryPage />
      break
    case 'session':
      page = <SessionPage key={route.id} id={route.id} />
      break
    case 'not-found':
      page = (
        <main className="mx-auto max-w-3xl px-6 py-12 text-lg">
          <h1 id="page-heading" tabIndex={-1} className="text-4xl font-semibold focus:outline-none">
            Page not found
          </h1>
          <p className="mt-3">
            <a href={routeHref({ name: 'capture' })} className="text-teal-800 underline underline-offset-2">
              Go to the recording screen
            </a>
          </p>
        </main>
      )
  }

  return (
    <>
      <header className="border-b border-stone-300 bg-white">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-6 py-3 text-lg">
          <p className="text-xl font-semibold">ClearAid</p>
          {capturing ? (
            <p className="text-base text-stone-700">Stop the session to use other screens.</p>
          ) : (
            <nav aria-label="Main">
              <NavLink route={{ name: 'capture' }} current={route.name === 'capture'}>
                Record
              </NavLink>
              {unsaved && (
                <NavLink route={{ name: 'review' }} current={route.name === 'review'}>
                  Unsaved session
                </NavLink>
              )}
              <NavLink route={{ name: 'history' }} current={route.name === 'history' || route.name === 'session'}>
                History
              </NavLink>
            </nav>
          )}
        </div>
      </header>
      {page}
    </>
  )
}
