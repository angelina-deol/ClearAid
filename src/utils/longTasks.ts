/**
 * Counts main-thread long tasks (> 50 ms) for profiling (D42).
 *
 * Uses the Long Tasks API, which only Chromium browsers implement. Returns a function that stops
 * observing, or null when the browser does not support it (then the count is unknown, not zero).
 */
export function observeLongTasks(onLongTask: (durationMs: number) => void): (() => void) | null {
  if (
    typeof PerformanceObserver === 'undefined' ||
    !PerformanceObserver.supportedEntryTypes.includes('longtask')
  ) {
    return null
  }
  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) onLongTask(entry.duration)
  })
  observer.observe({ type: 'longtask' })
  return () => observer.disconnect()
}
