import {
  CHALLENGES,
  COMPREHENSION,
  DEVICE_USE,
  DIFFICULTY_MAX,
  DIFFICULTY_MIN,
  EFFORT,
  ENVIRONMENTS,
  FEEDBACK_SCHEMA_VERSION,
  INTENDED_SPEAKERS,
  LISTENING_TARGETS,
  LOCAL_DATE_TIME,
  REPETITION,
  TEXT_MAX_LENGTH,
  emptyFeedback,
  type Feedback,
} from '../types/feedback.ts'
import type { SessionSummary } from '../types/session.ts'
import { CAPTION_MAX_LENGTH, SESSION_SCHEMA_VERSION, type CaptureConfig, type SessionRecord } from './schema.ts'

/**
 * Reading stored records (D57). IndexedDB keeps whatever an earlier version of the app wrote,
 * so every record read is treated as unknown data:
 * - fields added since it was written are filled with null (unanswered / unknown), never zero;
 * - values that cannot be valid (a difficulty of 11, an unknown code, a missing summary) raise
 *   InvalidRecordError, so the UI can show "this session could not be read" instead of crashing.
 * Records are upgraded in memory on every read and rewritten only when next saved.
 */

export class InvalidRecordError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'InvalidRecordError'
  }
}

type Obj = Record<string, unknown>

const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

function fail(message: string): never {
  throw new InvalidRecordError(message)
}

/** A field that may be absent (→ null), null, or one of the allowed codes. */
function code<T extends string>(o: Obj, key: string, allowed: readonly T[]): T | null {
  const v = o[key]
  if (v === undefined || v === null) return null
  if (typeof v === 'string' && (allowed as readonly string[]).includes(v)) return v as T
  return fail(`feedback.${key} has an unknown value: ${JSON.stringify(v)}`)
}

function text(o: Obj, key: string): string | null {
  const v = o[key]
  if (v === undefined || v === null) return null
  if (typeof v !== 'string' || v.length > TEXT_MAX_LENGTH) return fail(`feedback.${key} is not valid text`)
  return v.trim() === '' ? null : v
}

/** Feedback from any earlier feedback schema version, with missing fields as unanswered. */
export function normalizeFeedback(raw: unknown): Feedback {
  if (raw === undefined || raw === null) return emptyFeedback()
  if (!isObject(raw)) return fail('feedback is not an object')
  const version = raw.feedbackSchemaVersion ?? FEEDBACK_SCHEMA_VERSION
  if (typeof version !== 'number' || version > FEEDBACK_SCHEMA_VERSION) {
    return fail('feedback was saved by a newer version of ClearAid')
  }

  const difficulty = raw.difficulty ?? null
  if (
    difficulty !== null &&
    !(Number.isInteger(difficulty) && (difficulty as number) >= DIFFICULTY_MIN && (difficulty as number) <= DIFFICULTY_MAX)
  ) {
    return fail(`feedback.difficulty must be a whole number from ${DIFFICULTY_MIN} to ${DIFFICULTY_MAX}`)
  }

  let challenges: Feedback['challenges'] = null
  if (raw.challenges !== undefined && raw.challenges !== null) {
    if (!Array.isArray(raw.challenges)) return fail('feedback.challenges is not a list')
    const list = raw.challenges as unknown[]
    if (!list.every((c) => typeof c === 'string' && (CHALLENGES as readonly string[]).includes(c))) {
      return fail('feedback.challenges has an unknown value')
    }
    // Keep the canonical order and drop duplicates, so equal answers compare equal.
    challenges = CHALLENGES.filter((c) => list.includes(c))
  }

  const occurredAt = text(raw, 'occurredAt')
  if (occurredAt !== null && !LOCAL_DATE_TIME.test(occurredAt)) {
    return fail('feedback.occurredAt is not a local date and time')
  }

  return {
    feedbackSchemaVersion: FEEDBACK_SCHEMA_VERSION,
    title: text(raw, 'title'),
    occurredAt,
    environment: code(raw, 'environment', ENVIRONMENTS),
    difficulty: difficulty as number | null,
    listeningTarget: code(raw, 'listeningTarget', LISTENING_TARGETS),
    challenges,
    askedForRepetition: code(raw, 'askedForRepetition', REPETITION),
    whatHelped: text(raw, 'whatHelped'),
    notes: text(raw, 'notes'),
    comprehension: code(raw, 'comprehension', COMPREHENSION),
    effort: code(raw, 'effort', EFFORT),
    deviceUse: code(raw, 'deviceUse', DEVICE_USE),
    intendedSpeakers: code(raw, 'intendedSpeakers', INTENDED_SPEAKERS),
  }
}

const isNumberOrNull = (v: unknown) => v === null || (typeof v === 'number' && Number.isFinite(v))
const isIsoDate = (v: unknown) => typeof v === 'string' && !Number.isNaN(Date.parse(v))

/**
 * Checks the summary fields the screens read. It does not re-derive the numbers: they came from
 * audio that no longer exists, so a record from an older featureAlgorithmVersion keeps its values
 * and is labelled with the version that produced them.
 */
function checkSummary(v: unknown): SessionSummary {
  if (!isObject(v)) return fail('summary is missing')
  for (const key of ['featureAlgorithmVersion', 'sampleRate', 'streamSeconds', 'receivedSeconds', 'frames', 'segments']) {
    if (typeof v[key] !== 'number') fail(`summary.${key} is not a number`)
  }
  for (const key of ['wallClockMs', 'leqDbfs', 'peakDbfs', 'l10Dbfs', 'l50Dbfs', 'l90Dbfs', 'levelVariationDb', 'speechFraction', 'tonalFraction', 'dominantBandHz']) {
    if (!isNumberOrNull(v[key])) fail(`summary.${key} is not a number or null`)
  }
  if (!Array.isArray(v.bandCentersHz)) fail('summary.bandCentersHz is not a list')
  if (v.bandShares !== null && !Array.isArray(v.bandShares)) fail('summary.bandShares is not a list or null')
  const q = v.quality
  if (!isObject(q) || typeof q.lostMs !== 'number' || !Array.isArray(q.interruptions)) {
    fail('summary.quality is missing or incomplete')
  }
  return v as unknown as SessionSummary
}

function checkCapture(v: unknown): CaptureConfig {
  if (!isObject(v) || typeof v.sampleRate !== 'number' || !Array.isArray(v.processing)) {
    return fail('capture configuration is missing')
  }
  return {
    sampleRate: v.sampleRate,
    channelCount: typeof v.channelCount === 'number' ? v.channelCount : null,
    processing: v.processing as CaptureConfig['processing'],
  }
}

/**
 * Upgrades from each older session schema version to the next, applied in order on read.
 * A new field starts as null (unknown), never as a made-up value.
 */
const UPGRADES: Record<number, (record: Obj) => Obj> = {
  // 1 → 2 (M5): postcard caption.
  1: (r) => ({ ...r, caption: null, schemaVersion: 2 }),
}

/** Caption as stored: absent or blank → null; anything that is not short text is damage. */
export function normalizeCaption(v: unknown): string | null {
  if (v === undefined || v === null) return null
  if (typeof v !== 'string' || v.length > CAPTION_MAX_LENGTH) return fail('caption is not valid text')
  return v.trim() === '' ? null : v
}

/** Any stored session record → a current SessionRecord, or InvalidRecordError. */
export function migrateSessionRecord(raw: unknown): SessionRecord {
  if (!isObject(raw)) return fail('record is not an object')
  if (typeof raw.id !== 'string' || raw.id === '') return fail('record has no id')
  let record: Obj = raw
  if (typeof raw.schemaVersion !== 'number' || !Number.isInteger(raw.schemaVersion) || raw.schemaVersion < 1) {
    return fail('record has no valid schema version')
  }
  let version: number = raw.schemaVersion
  if (version > SESSION_SCHEMA_VERSION) {
    return fail('it was saved by a newer version of ClearAid')
  }
  while (version < SESSION_SCHEMA_VERSION) {
    const upgrade = UPGRADES[version]
    if (!upgrade) return fail(`no upgrade from schema version ${version}`)
    record = upgrade(record)
    version = record.schemaVersion as number
  }

  if (!isIsoDate(record.startedAt)) return fail('startedAt is not a date')
  if (!isIsoDate(record.savedAt)) return fail('savedAt is not a date')
  if (typeof record.stopReason !== 'string') return fail('stopReason is missing')

  return {
    schemaVersion: SESSION_SCHEMA_VERSION,
    id: record.id as string,
    startedAt: record.startedAt as string,
    savedAt: record.savedAt as string,
    updatedAt: isIsoDate(record.updatedAt) ? (record.updatedAt as string) : (record.savedAt as string),
    stopReason: record.stopReason as SessionRecord['stopReason'],
    capture: checkCapture(record.capture),
    summary: checkSummary(record.summary),
    feedback: normalizeFeedback(record.feedback),
    caption: normalizeCaption(record.caption),
  }
}
