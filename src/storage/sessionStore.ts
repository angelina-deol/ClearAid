import { normalizeCaption, normalizeFeedback, migrateSessionRecord, InvalidRecordError } from './migrate.ts'
import { openClearAidDb, type ClearAidDatabase } from './db.ts'
import { SESSION_SCHEMA_VERSION, type EditableDetails, type FinishedSession, type SessionRecord } from './schema.ts'
import { SessionNotFoundError } from './storageErrors.ts'
import type { Segment } from '../types/session.ts'

/** A saved session as the History screen lists it: readable, or damaged with the reason. */
export type ListedSession =
  | { ok: true; record: SessionRecord }
  | { ok: false; id: string; reason: string }

export interface LoadedSession {
  record: SessionRecord
  /** null if the segments are missing or damaged; the summary is still shown. */
  segments: Segment[] | null
}

/** The part of an idb transaction writeAll needs. */
interface Transaction {
  done: Promise<void>
  abort(): void
}

/**
 * Runs writes in one transaction and makes it all-or-nothing in practice.
 *
 * IndexedDB rolls a transaction back when a request fails, but an exception thrown synchronously
 * by a request method (e.g. DataCloneError from put() on an uncloneable value) does not abort it:
 * the earlier writes would commit. So any failure here aborts explicitly.
 */
async function writeAll(tx: Transaction, work: () => Promise<void>): Promise<void> {
  // Observe tx.done now: if we abort below it rejects, and an unobserved rejection is reported.
  const done = tx.done
  done.catch(() => undefined)
  try {
    await work()
    await done
  } catch (err) {
    try {
      tx.abort()
    } catch {
      // Already aborted (a failed request aborts it) or already finished.
    }
    throw err
  }
}

const describe = (err: unknown) => (err instanceof Error ? err.message : String(err))

/**
 * Saved sessions on this device (PRD §5 F7). Sessions and their segments live in two object
 * stores (D56) so the History list does not load every session's segments; every change to
 * both happens in a single transaction.
 */
export class SessionStore {
  private readonly db: ClearAidDatabase
  private readonly now: () => Date

  constructor(db: ClearAidDatabase, now: () => Date = () => new Date()) {
    this.db = db
    this.now = now
  }

  static async open(onClosed?: () => void): Promise<SessionStore> {
    return new SessionStore(await openClearAidDb({ onClosed }))
  }

  close(): void {
    this.db.close()
  }

  /**
   * Saves a finished session with its feedback and caption; returns the stored record. Saving the
   * same session twice fails (its id is already taken), so a double click cannot store two copies.
   */
  async save(finished: FinishedSession, details: EditableDetails): Promise<SessionRecord> {
    const time = this.now().toISOString()
    const record: SessionRecord = {
      schemaVersion: SESSION_SCHEMA_VERSION,
      id: finished.id,
      startedAt: finished.startedAt,
      savedAt: time,
      updatedAt: time,
      stopReason: finished.stopReason,
      capture: finished.capture,
      summary: finished.summary,
      feedback: normalizeFeedback(details.feedback),
      caption: normalizeCaption(details.caption),
    }
    const tx = this.db.transaction(['sessions', 'segments'], 'readwrite')
    await writeAll(tx, async () => {
      // add, not put: a duplicate id must fail, never overwrite another session.
      await tx.objectStore('sessions').add(record)
      await tx.objectStore('segments').add({ sessionId: record.id, segments: finished.segments })
    })
    return record
  }

  /** Replaces a saved session's feedback and caption; returns the updated record. */
  async updateDetails(id: string, details: EditableDetails): Promise<SessionRecord> {
    const feedback = normalizeFeedback(details.feedback)
    const caption = normalizeCaption(details.caption)
    const tx = this.db.transaction(['sessions'], 'readwrite')
    let updated: SessionRecord | null = null
    await writeAll(tx, async () => {
      const store = tx.objectStore('sessions')
      const raw: unknown = await store.get(id)
      if (raw === undefined) throw new SessionNotFoundError(id)
      // Writing back also upgrades an older record to the current schema.
      updated = { ...migrateSessionRecord(raw), feedback, caption, updatedAt: this.now().toISOString() }
      await store.put(updated)
    })
    if (updated === null) throw new SessionNotFoundError(id)
    return updated
  }

  /** One session with its segments, or null if it is not saved. Throws InvalidRecordError if damaged. */
  async get(id: string): Promise<LoadedSession | null> {
    const tx = this.db.transaction(['sessions', 'segments'], 'readonly')
    const [raw, rawSegments] = await Promise.all([
      tx.objectStore('sessions').get(id) as Promise<unknown>,
      tx.objectStore('segments').get(id) as Promise<unknown>,
      tx.done,
    ])
    if (raw === undefined) return null
    const record = migrateSessionRecord(raw)
    const segments =
      typeof rawSegments === 'object' && rawSegments !== null && Array.isArray((rawSegments as { segments?: unknown }).segments)
        ? (rawSegments as { segments: Segment[] }).segments
        : null
    return { record, segments }
  }

  /** All saved sessions, newest first; damaged records are listed last with the reason. */
  async list(): Promise<ListedSession[]> {
    const tx = this.db.transaction('sessions', 'readonly')
    const store = tx.objectStore('sessions')
    // Both return in key order within one transaction, so keys[i] belongs to values[i].
    const [keys, values] = await Promise.all([store.getAllKeys(), store.getAll() as Promise<unknown[]>, tx.done])
    const readable: ListedSession[] = []
    const damaged: ListedSession[] = []
    values.forEach((raw, i) => {
      try {
        readable.push({ ok: true, record: migrateSessionRecord(raw) })
      } catch (err) {
        if (!(err instanceof InvalidRecordError)) throw err
        damaged.push({ ok: false, id: String(keys[i]), reason: describe(err) })
      }
    })
    readable.sort((a, b) => (a.ok && b.ok ? Date.parse(b.record.startedAt) - Date.parse(a.record.startedAt) : 0))
    return [...readable, ...damaged]
  }

  /** Deletes a session and its segments together. Deleting a session that is not saved is not an error. */
  async delete(id: string): Promise<void> {
    const tx = this.db.transaction(['sessions', 'segments'], 'readwrite')
    await writeAll(tx, async () => {
      await tx.objectStore('sessions').delete(id)
      await tx.objectStore('segments').delete(id)
    })
  }
}

let shared: Promise<SessionStore> | null = null

/**
 * The app's one connection, opened on first use. If opening fails, or the browser or another tab
 * closes the connection, the next call opens a fresh one.
 */
export function getSessionStore(): Promise<SessionStore> {
  if (shared === null) {
    const opening = SessionStore.open(() => {
      if (shared === opening) shared = null
    })
    shared = opening
    opening.catch(() => {
      if (shared === opening) shared = null
    })
  }
  return shared
}
