/**
 * Opt-in capture event timeline for diagnosing device behaviour.
 * Enable by opening the app with `?debug=capture`; entries go to the browser console with
 * milliseconds since the session started. Disabled by default, so it costs nothing in normal use.
 */
export const captureLogEnabled =
  typeof location !== 'undefined' && new URLSearchParams(location.search).get('debug') === 'capture'
const enabled = captureLogEnabled

let origin = 0

export function resetCaptureLog(): void {
  origin = performance.now()
}

export function captureLog(event: string, detail?: unknown): void {
  if (!enabled) return
  const ms = (performance.now() - origin).toFixed(0).padStart(6)
  if (detail === undefined) console.info(`[capture +${ms} ms] ${event}`)
  else console.info(`[capture +${ms} ms] ${event}`, detail)
}
