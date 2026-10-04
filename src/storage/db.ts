import { openDB, type IDBPDatabase } from 'idb'
import { DB_NAME, DB_VERSION, type ClearAidDB } from './schema.ts'
import { StorageBlockedError, StorageUnavailableError } from './storageErrors.ts'

export type ClearAidDatabase = IDBPDatabase<ClearAidDB>

export interface OpenOptions {
  /** Called if another tab needs this connection closed to upgrade; the connection is already closed. */
  onClosed?: () => void
}

/**
 * Opens (and if needed creates or upgrades) the ClearAid database.
 *
 * Version changes and other tabs: an upgrade can only run when no other connection is open.
 * - If an older tab holds a connection, the open request is `blocked`. We reject at once with
 *   StorageBlockedError (the request may still succeed later; that late connection is closed).
 * - If this tab holds the old connection and a newer tab asks to upgrade, `blocking` fires and we
 *   close ours, so the other tab is not stuck.
 */
export function openClearAidDb(options: OpenOptions = {}): Promise<ClearAidDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new StorageUnavailableError())

  return new Promise((resolve, reject) => {
    let settled = false
    let db: ClearAidDatabase | null = null

    openDB<ClearAidDB>(DB_NAME, DB_VERSION, {
      upgrade(database, oldVersion) {
        // Runs inside the version-change transaction; each step brings the stores from one
        // database version to the next, so a browser several versions behind runs them all.
        if (oldVersion < 1) {
          database.createObjectStore('sessions', { keyPath: 'id' })
          database.createObjectStore('segments', { keyPath: 'sessionId' })
        }
      },
      blocked() {
        if (settled) return
        settled = true
        reject(new StorageBlockedError())
      },
      blocking() {
        db?.close()
        options.onClosed?.()
      },
      terminated() {
        // The browser closed the connection abnormally (e.g. storage cleared in settings).
        options.onClosed?.()
      },
    }).then(
      (opened) => {
        if (settled) {
          opened.close()
          return
        }
        settled = true
        db = opened
        resolve(opened)
      },
      (err: unknown) => {
        if (settled) return
        settled = true
        reject(err instanceof Error ? err : new StorageUnavailableError())
      },
    )
  })
}
