import { describe, expect, it } from 'vitest'
import { InvalidRecordError, migrateSessionRecord, normalizeFeedback } from '../../src/storage/migrate.ts'
import { emptyFeedback } from '../../src/types/feedback.ts'
import { finishedFixture } from '../helpers/storedSession.ts'

function storedRecord(): Record<string, unknown> {
  const f = finishedFixture()
  return {
    schemaVersion: 2,
    id: 'abc',
    startedAt: f.startedAt,
    savedAt: '2026-10-01T19:00:00.000Z',
    updatedAt: '2026-10-01T19:00:00.000Z',
    stopReason: 'user',
    capture: f.capture,
    summary: f.summary,
    feedback: { ...emptyFeedback(), difficulty: 4 },
    caption: 'Back corner table',
  }
}

describe('normalizeFeedback', () => {
  it('treats missing feedback as entirely unanswered', () => {
    expect(normalizeFeedback(undefined)).toEqual(emptyFeedback())
    expect(normalizeFeedback(null)).toEqual(emptyFeedback())
  })

  it('fills fields missing from an older version with null, never zero or a default answer', () => {
    const f = normalizeFeedback({ feedbackSchemaVersion: 1, environment: 'classroom' })
    expect(f).toEqual({ ...emptyFeedback(), environment: 'classroom' })
    expect(f.difficulty).toBeNull()
  })

  it('keeps the distinct non-answers apart', () => {
    const f = normalizeFeedback({
      comprehension: 'prefer_not_to_answer',
      effort: 'not_applicable',
      deviceUse: 'unknown',
      askedForRepetition: 'no',
    })
    expect([f.comprehension, f.effort, f.deviceUse, f.askedForRepetition]).toEqual([
      'prefer_not_to_answer',
      'not_applicable',
      'unknown',
      'no',
    ])
  })

  it('keeps [] ("none of these") distinct from null (unanswered), and orders challenges canonically', () => {
    expect(normalizeFeedback({ challenges: [] }).challenges).toEqual([])
    expect(normalizeFeedback({ challenges: null }).challenges).toBeNull()
    expect(normalizeFeedback({ challenges: ['fatigue', 'distance', 'fatigue'] }).challenges).toEqual(['distance', 'fatigue'])
  })

  it('accepts difficulty 1 and 10 and rejects anything else', () => {
    expect(normalizeFeedback({ difficulty: 1 }).difficulty).toBe(1)
    expect(normalizeFeedback({ difficulty: 10 }).difficulty).toBe(10)
    for (const bad of [0, 11, 5.5, '5', Number.NaN]) {
      expect(() => normalizeFeedback({ difficulty: bad })).toThrow(InvalidRecordError)
    }
  })

  it('rejects unknown codes', () => {
    expect(() => normalizeFeedback({ environment: 'moon' })).toThrow(/environment/)
    expect(() => normalizeFeedback({ challenges: ['noise'] })).toThrow(/challenges/)
    expect(() => normalizeFeedback({ challenges: 'noise' })).toThrow(/challenges/)
  })

  it('turns blank text into unanswered and rejects overlong or non-text values', () => {
    expect(normalizeFeedback({ notes: '   ' }).notes).toBeNull()
    expect(normalizeFeedback({ notes: ' kept as typed ' }).notes).toBe(' kept as typed ')
    expect(() => normalizeFeedback({ notes: 'x'.repeat(2001) })).toThrow(/notes/)
    expect(() => normalizeFeedback({ title: 42 })).toThrow(/title/)
  })

  it('accepts a local date and time only in datetime-local form', () => {
    expect(normalizeFeedback({ occurredAt: '2026-10-01T18:30' }).occurredAt).toBe('2026-10-01T18:30')
    expect(() => normalizeFeedback({ occurredAt: '1 Oct 2026' })).toThrow(/occurredAt/)
  })

  it('rejects feedback from a newer feedback schema', () => {
    expect(() => normalizeFeedback({ feedbackSchemaVersion: 2 })).toThrow(/newer/)
  })
})

describe('migrateSessionRecord', () => {
  it('passes a current record through unchanged', () => {
    const raw = storedRecord()
    expect(migrateSessionRecord(raw)).toEqual(raw)
  })

  it('upgrades a version 1 record (no caption) to version 2 with caption null', () => {
    const v1 = storedRecord()
    v1.schemaVersion = 1
    delete v1.caption
    const record = migrateSessionRecord(v1)
    expect(record.schemaVersion).toBe(2)
    expect(record.caption).toBeNull()
    expect(record.feedback.difficulty).toBe(4)
  })

  it('rejects a caption that is not short text', () => {
    expect(() => migrateSessionRecord({ ...storedRecord(), caption: 7 })).toThrow(/caption/)
    expect(() => migrateSessionRecord({ ...storedRecord(), caption: 'x'.repeat(281) })).toThrow(/caption/)
  })

  it('falls back to savedAt when updatedAt is missing', () => {
    const raw = storedRecord()
    delete raw.updatedAt
    expect(migrateSessionRecord(raw).updatedAt).toBe(raw.savedAt)
  })

  it('rejects records from a newer schema, or with no valid version', () => {
    expect(() => migrateSessionRecord({ ...storedRecord(), schemaVersion: 3 })).toThrow(/newer version/)
    expect(() => migrateSessionRecord({ ...storedRecord(), schemaVersion: undefined })).toThrow(/schema version/)
    expect(() => migrateSessionRecord({ ...storedRecord(), schemaVersion: 0 })).toThrow(/schema version/)
  })

  it('rejects records missing what the screens need', () => {
    expect(() => migrateSessionRecord('text')).toThrow(InvalidRecordError)
    expect(() => migrateSessionRecord({ ...storedRecord(), id: '' })).toThrow(/id/)
    expect(() => migrateSessionRecord({ ...storedRecord(), startedAt: 'yesterday' })).toThrow(/startedAt/)
    expect(() => migrateSessionRecord({ ...storedRecord(), summary: undefined })).toThrow(/summary/)
    const summary = { ...(storedRecord().summary as object), leqDbfs: 'loud' }
    expect(() => migrateSessionRecord({ ...storedRecord(), summary })).toThrow(/leqDbfs/)
    const noQuality = { ...(storedRecord().summary as object), quality: null }
    expect(() => migrateSessionRecord({ ...storedRecord(), summary: noQuality })).toThrow(/quality/)
    expect(() => migrateSessionRecord({ ...storedRecord(), capture: {} })).toThrow(/capture/)
  })

  it('keeps null measurements as null', () => {
    const summary = { ...(storedRecord().summary as object), leqDbfs: null, dominantBandHz: null }
    const record = migrateSessionRecord({ ...storedRecord(), summary })
    expect(record.summary.leqDbfs).toBeNull()
    expect(record.summary.dominantBandHz).toBeNull()
  })
})
