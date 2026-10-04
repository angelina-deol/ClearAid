/**
 * Subjective listening feedback (PRD §5 F5), recorded once per session.
 *
 * Every field is optional and starts unanswered. Unanswered is always `null`; "unknown",
 * "not applicable" and "prefer not to answer" are separate codes where the PRD lists them, so a
 * later analysis can tell "skipped the question" from "answered that they don't know".
 * Codes are stable identifiers: change a label freely, never a code (exports depend on them).
 */

/** Increment when a field is added, removed or changes meaning; see storage/migrate.ts. */
export const FEEDBACK_SCHEMA_VERSION = 1

export const ENVIRONMENTS = [
  'restaurant',
  'classroom',
  'workplace',
  'transportation',
  'outdoors',
  'home',
  'social_gathering',
  'other',
] as const
export type Environment = (typeof ENVIRONMENTS)[number]

export const LISTENING_TARGETS = [
  'one_person',
  'group_conversation',
  'announcement',
  'media',
  'other',
  'not_applicable',
] as const
export type ListeningTarget = (typeof LISTENING_TARGETS)[number]

export const CHALLENGES = [
  'following_one_speaker',
  'competing_conversations',
  'background_noise',
  'unclear_speech',
  'distance',
  'reverberation',
  'fatigue',
  'other',
] as const
export type Challenge = (typeof CHALLENGES)[number]

export const REPETITION = ['yes', 'no', 'unknown', 'not_applicable'] as const
export type Repetition = (typeof REPETITION)[number]

export const COMPREHENSION = [
  'almost_everything',
  'most',
  'about_half',
  'very_little',
  'none',
  'not_applicable',
  'prefer_not_to_answer',
] as const
export type Comprehension = (typeof COMPREHENSION)[number]

export const EFFORT = ['low', 'moderate', 'high', 'not_applicable', 'prefer_not_to_answer'] as const
export type Effort = (typeof EFFORT)[number]

export const DEVICE_USE = [
  'hearing_aids',
  'cochlear_implant',
  'other_device',
  'no_device',
  'unknown',
  'prefer_not_to_answer',
] as const
export type DeviceUse = (typeof DEVICE_USE)[number]

export const INTENDED_SPEAKERS = ['one', 'multiple', 'not_applicable', 'unknown'] as const
export type IntendedSpeakers = (typeof INTENDED_SPEAKERS)[number]

export const DIFFICULTY_MIN = 1
export const DIFFICULTY_MAX = 10
/** Longest accepted free-text answer, in characters. */
export const TEXT_MAX_LENGTH = 2000
/** Local date and time as a datetime-local input gives it, without a time zone. */
export const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/

export interface Feedback {
  feedbackSchemaVersion: number
  title: string | null
  /** When the user says the session happened, as local "YYYY-MM-DDTHH:mm"; null means the recorded start. */
  occurredAt: string | null
  environment: Environment | null
  /** Ordinal self-report: 1 = very easy, 10 = very difficult. Not a clinical score. */
  difficulty: number | null
  listeningTarget: ListeningTarget | null
  /** null = unanswered; [] = the user ticked "none of these". */
  challenges: Challenge[] | null
  askedForRepetition: Repetition | null
  whatHelped: string | null
  notes: string | null
  comprehension: Comprehension | null
  effort: Effort | null
  deviceUse: DeviceUse | null
  intendedSpeakers: IntendedSpeakers | null
}

export function emptyFeedback(): Feedback {
  return {
    feedbackSchemaVersion: FEEDBACK_SCHEMA_VERSION,
    title: null,
    occurredAt: null,
    environment: null,
    difficulty: null,
    listeningTarget: null,
    challenges: null,
    askedForRepetition: null,
    whatHelped: null,
    notes: null,
    comprehension: null,
    effort: null,
    deviceUse: null,
    intendedSpeakers: null,
  }
}
