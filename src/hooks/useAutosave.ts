import { useCallback, useEffect, useRef, useState } from 'react'
import { describeStorageError, type StorageErrorInfo } from '../storage/storageErrors.ts'

export type AutosaveState =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'saving' }
  | { status: 'saved' }
  | { status: 'error'; error: StorageErrorInfo }

/** Wait after the last change before writing, so typing a note is one write, not one per key. */
export const AUTOSAVE_DELAY_MS = 500

/**
 * Debounced, ordered saving of the latest value (D59).
 *
 * - Only the newest value is written: changes within the delay replace each other.
 * - Writes run one after another (a promise chain), so an older write can never finish after a
 *   newer one and overwrite it.
 * - Leaving the screen or hiding the page writes any pending change at once instead of dropping it.
 * - discard() is for deleting: a queued write must not run against a record that is gone.
 */
export function useAutosave<T>(save: (value: T) => Promise<unknown>, delayMs = AUTOSAVE_DELAY_MS) {
  const [state, setState] = useState<AutosaveState>({ status: 'idle' })
  const saveRef = useRef(save)
  const pending = useRef<{ value: T } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const chain = useRef<Promise<void>>(Promise.resolve())
  const mounted = useRef(false)

  useEffect(() => {
    saveRef.current = save
  }, [save])

  const flush = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
    const next = pending.current
    if (next === null) return
    pending.current = null
    if (mounted.current) setState({ status: 'saving' })
    chain.current = chain.current
      .then(() => saveRef.current(next.value))
      .then(
        () => {
          // A newer change may be waiting; only report "saved" when nothing is.
          if (mounted.current && pending.current === null) setState({ status: 'saved' })
        },
        (err: unknown) => {
          console.error('ClearAid: autosave failed', err)
          if (mounted.current) setState({ status: 'error', error: describeStorageError(err) })
        },
      )
  }, [])

  const schedule = useCallback(
    (value: T) => {
      pending.current = { value }
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = setTimeout(flush, delayMs)
      setState({ status: 'pending' })
    },
    [flush, delayMs],
  )

  useEffect(() => {
    mounted.current = true
    window.addEventListener('pagehide', flush)
    return () => {
      mounted.current = false
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [flush])

  /** Drops any change not yet written and resolves once a write already running has finished. */
  const discard = useCallback((): Promise<void> => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
    pending.current = null
    return chain.current
  }, [])

  return { state, schedule, flush, discard }
}
