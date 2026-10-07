import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { toCaptureConfig, DB_NAME, DB_VERSION, type ClearAidDB, type EditableDetails } from '../../src/storage/schema.ts'
import { SessionStore } from '../../src/storage/sessionStore.ts'
import { SessionNotFoundError } from '../../src/storage/storageErrors.ts'
import { emptyFeedback, type Feedback } from '../../src/types/feedback.ts'
import { finishedFixture, freshIndexedDb } from '../helpers/storedSession.ts'

/**
 * Persistence against an in-memory IndexedDB (fake-indexeddb implements the spec, including
 * transactions and rollback). "Reload" is modelled by closing the connection and opening a new one.
 */

let store: SessionStore

const details = (over: Partial<Feedback> = {}, caption: string | null = null): EditableDetails => ({
  feedback: { ...emptyFeedback(), ...over },
  caption,
})

async function rawDb() {
  return openDB<ClearAidDB>(DB_NAME, DB_VERSION)
}

beforeEach(async () => {
  freshIndexedDb()
  store = await SessionStore.open()
})

afterEach(() => {
  store.close()
})

describe('SessionStore', () => {
  it('saves a session and reads it back after a reload, segments included', async () => {
    const finished = finishedFixture()
    const saved = await store.save(finished, details({ environment: 'restaurant', difficulty: 7, challenges: [] }))
    store.close()

    store = await SessionStore.open()
    const loaded = await store.get(saved.id)
    expect(loaded).not.toBeNull()
    expect(loaded?.record).toEqual(saved)
    expect(loaded?.record.summary).toEqual(finished.summary)
    expect(loaded?.segments).toEqual(finished.segments)
    expect(loaded?.segments).toHaveLength(6)
    // [] ("none of these") must survive as [], not turn into null.
    expect(loaded?.record.feedback.challenges).toEqual([])
    expect(loaded?.record.feedback.comprehension).toBeNull()
  })

  it('records schema version, times and a random id', async () => {
    const saved = await store.save(finishedFixture(), details())
    const finished = finishedFixture()
    expect(saved.schemaVersion).toBe(2)
    expect(saved.id).toMatch(/^[0-9a-f-]{36}$/)
    expect((await store.save(finished, details())).id).toBe(finished.id)
    expect(saved.savedAt).toBe(saved.updatedAt)
    expect(saved.startedAt).toBe('2026-10-01T18:30:00.000Z')
    const other = await store.save(finishedFixture(), details())
    expect(other.id).not.toBe(saved.id)
  })

  it('never stores the device label', async () => {
    const capture = toCaptureConfig({
      sampleRate: 48_000,
      deviceLabel: "Sam's AirPods Pro",
      channelCount: 1,
      processing: [],
    })
    const saved = await store.save({ ...finishedFixture(), capture }, details())
    const db = await rawDb()
    const raw = await db.get('sessions', saved.id)
    db.close()
    expect(JSON.stringify(raw)).not.toContain('AirPods')
    expect(raw?.capture).toEqual({ sampleRate: 48_000, channelCount: 1, processing: [] })
  })

  it('lists sessions newest first by start time', async () => {
    const a = await store.save(finishedFixture('2026-10-01T10:00:00.000Z'), details({ title: 'a' }))
    const c = await store.save(finishedFixture('2026-10-03T10:00:00.000Z'), details({ title: 'c' }))
    const b = await store.save(finishedFixture('2026-10-02T10:00:00.000Z'), details({ title: 'b' }))
    const list = await store.list()
    expect(list.map((e) => (e.ok ? e.record.id : null))).toEqual([c.id, b.id, a.id])
  })

  it('lists nothing for an empty database', async () => {
    expect(await store.list()).toEqual([])
  })

  it('refuses to save the same session twice (no duplicate copies)', async () => {
    const finished = finishedFixture()
    await store.save(finished, details())
    await expect(store.save(finished, details())).rejects.toThrow()
    expect(await store.list()).toHaveLength(1)
  })

  it('stores the caption, and blank captions as null', async () => {
    const saved = await store.save(finishedFixture(), details({}, 'Friday dinner, back corner'))
    expect((await store.get(saved.id))?.record.caption).toBe('Friday dinner, back corner')
    const updated = await store.updateDetails(saved.id, details({}, '   '))
    expect(updated.caption).toBeNull()
    await expect(store.updateDetails(saved.id, details({}, 'x'.repeat(281)))).rejects.toThrow(/caption/)
  })

  it('updates feedback without touching the measurements', async () => {
    let now = new Date('2026-10-01T19:00:00.000Z')
    store.close()
    store = new SessionStore(await (await import('../../src/storage/db.ts')).openClearAidDb(), () => now)
    const saved = await store.save(finishedFixture(), details())
    now = new Date('2026-10-01T19:05:00.000Z')
    const updated = await store.updateDetails(saved.id, details({ effort: 'high', notes: 'Loud music' }))
    expect(updated.feedback.effort).toBe('high')
    expect(updated.updatedAt).toBe('2026-10-01T19:05:00.000Z')
    expect(updated.savedAt).toBe('2026-10-01T19:00:00.000Z')
    const loaded = await store.get(saved.id)
    expect(loaded?.record.feedback.notes).toBe('Loud music')
    expect(loaded?.record.summary).toEqual(saved.summary)
  })

  it('rejects feedback updates for a session that is not saved', async () => {
    await expect(store.updateDetails('missing', details())).rejects.toBeInstanceOf(SessionNotFoundError)
  })

  it('rejects invalid feedback instead of storing it', async () => {
    const saved = await store.save(finishedFixture(), details())
    await expect(store.updateDetails(saved.id, details({ difficulty: 11 }))).rejects.toThrow(/difficulty/)
    expect((await store.get(saved.id))?.record.feedback.difficulty).toBeNull()
  })

  it('deletes a session and its segments together', async () => {
    const keep = await store.save(finishedFixture(), details())
    const gone = await store.save(finishedFixture(), details())
    await store.delete(gone.id)

    expect(await store.get(gone.id)).toBeNull()
    expect(await store.get(keep.id)).not.toBeNull()
    const db = await rawDb()
    expect(await db.getAllKeys('sessions')).toEqual([keep.id])
    expect(await db.getAllKeys('segments')).toEqual([keep.id])
    db.close()
  })

  it('treats deleting an unknown session as done', async () => {
    await expect(store.delete('missing')).resolves.toBeUndefined()
  })

  it('saves nothing if writing the segments fails (the transaction rolls back)', async () => {
    const finished = finishedFixture()
    // A function cannot be stored (structured clone): put() throws DataCloneError synchronously,
    // after the session record was already written in the same transaction.
    const bad = { ...finished, segments: [{ ...finished.segments[0], index: () => 0 }] } as unknown as typeof finished
    await expect(store.save(bad, details())).rejects.toThrow()
    const db = await rawDb()
    expect(await db.count('sessions')).toBe(0)
    expect(await db.count('segments')).toBe(0)
    db.close()
  })

  it('reads an older record with missing feedback fields as unanswered', async () => {
    const saved = await store.save(finishedFixture(), details({ environment: 'home' }))
    const db = await rawDb()
    // As an earlier app version might have written it: no comprehension/effort/device fields.
    const legacy = structuredClone(saved) as unknown as { feedback: Record<string, unknown> }
    for (const key of ['comprehension', 'effort', 'deviceUse', 'intendedSpeakers', 'feedbackSchemaVersion']) delete legacy.feedback[key]
    await db.put('sessions', legacy as never)
    db.close()

    const loaded = await store.get(saved.id)
    expect(loaded?.record.feedback.environment).toBe('home')
    expect(loaded?.record.feedback.comprehension).toBeNull()
    expect(loaded?.record.feedback.effort).toBeNull()
    expect(loaded?.record.feedback.deviceUse).toBeNull()
    expect(loaded?.record.feedback.intendedSpeakers).toBeNull()
  })

  it('lists damaged records last with a reason, without hiding the others', async () => {
    const good = await store.save(finishedFixture(), details())
    const db = await rawDb()
    await db.put('sessions', { id: 'broken', schemaVersion: 1 } as never)
    await db.put('sessions', { ...good, id: 'future', schemaVersion: 99 })
    db.close()

    const list = await store.list()
    expect(list).toHaveLength(3)
    expect(list[0]).toEqual({ ok: true, record: good })
    const damaged = list.slice(1).map((e) => (e.ok ? null : e.id)).sort()
    expect(damaged).toEqual(['broken', 'future'])
    const future = list.find((e) => !e.ok && e.id === 'future')
    expect(future && !future.ok && future.reason).toMatch(/newer version/)
    await expect(store.get('broken')).rejects.toThrow(/startedAt/)
  })

  it('returns segments as null when they are missing, keeping the summary', async () => {
    const saved = await store.save(finishedFixture(), details())
    const db = await rawDb()
    await db.delete('segments', saved.id)
    db.close()
    const loaded = await store.get(saved.id)
    expect(loaded?.segments).toBeNull()
    expect(loaded?.record.summary.frames).toBe(saved.summary.frames)
  })
})
