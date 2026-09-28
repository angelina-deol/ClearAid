import { useEffect, useRef, useSyncExternalStore } from 'react'

/** Redraw interval when the user prefers reduced motion (D43): 4 updates per second. */
export const REDUCED_MOTION_INTERVAL_MS = 250

const QUERY = '(prefers-reduced-motion: reduce)'

function subscribe(onChange: () => void): () => void {
  const media = window.matchMedia(QUERY)
  media.addEventListener('change', onChange)
  return () => media.removeEventListener('change', onChange)
}

/** Tracks the operating-system "reduce motion" setting, updating if it changes. */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches)
}

/**
 * Calls `draw` once now, and then on every animation frame while `active` (at most every
 * REDUCED_MOTION_INTERVAL_MS if the user prefers reduced motion). Never re-renders React:
 * `draw` reads refs and paints a canvas. The latest `draw` is always used, without restarting
 * the loop.
 */
export function useDrawLoop(active: boolean, draw: () => void): void {
  const drawRef = useRef(draw)
  const reducedMotion = usePrefersReducedMotion()

  useEffect(() => {
    drawRef.current = draw
  })

  useEffect(() => {
    // Draw once immediately: the empty state when idle, or the final values after a stop.
    drawRef.current()
    if (!active) return

    let frame = 0
    let last = 0
    const tick = (time: number) => {
      if (!reducedMotion || time - last >= REDUCED_MOTION_INTERVAL_MS) {
        last = time
        drawRef.current()
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [active, reducedMotion])
}
