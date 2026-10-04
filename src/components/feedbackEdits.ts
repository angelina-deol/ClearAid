import { CHALLENGES, TEXT_MAX_LENGTH, type Challenge, type Feedback } from '../types/feedback.ts'

/**
 * Pure edits behind the feedback form, so the rules for "unanswered" are testable without a DOM.
 * Each returns a new Feedback; the form never mutates the one it was given.
 */

/** Text from an input: empty or whitespace-only means unanswered (null). Kept as typed otherwise. */
export function textAnswer(value: string): string | null {
  const limited = value.slice(0, TEXT_MAX_LENGTH)
  return limited.trim() === '' ? null : limited
}

/**
 * Ticks or unticks one challenge. Unticking the last one returns to unanswered (null), not to
 * "none of these" ([]): only the explicit "none" box means none.
 */
export function toggleChallenge(current: Challenge[] | null, challenge: Challenge, checked: boolean): Challenge[] | null {
  const set = new Set(current ?? [])
  if (checked) set.add(challenge)
  else set.delete(challenge)
  const next = CHALLENGES.filter((c) => set.has(c))
  return next.length === 0 ? null : next
}

/** The "none of these" box: ticked → [], unticked → unanswered. */
export function setNoChallenges(checked: boolean): Challenge[] | null {
  return checked ? [] : null
}

export function withField<K extends keyof Feedback>(feedback: Feedback, key: K, value: Feedback[K]): Feedback {
  return { ...feedback, [key]: value }
}

/** Number of questions answered, for the form's progress line. Title and date are not questions. */
export function answeredCount(f: Feedback): { answered: number; total: number } {
  const answers = [
    f.environment,
    f.difficulty,
    f.listeningTarget,
    f.challenges,
    f.askedForRepetition,
    f.whatHelped,
    f.comprehension,
    f.effort,
    f.deviceUse,
    f.intendedSpeakers,
    f.notes,
  ]
  return { answered: answers.filter((a) => a !== null).length, total: answers.length }
}
