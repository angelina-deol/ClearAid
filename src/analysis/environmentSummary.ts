import { ENVIRONMENTS, type Environment, type Feedback } from '../types/feedback.ts'

export interface EnvironmentRow {
  /** null = sessions with no environment recorded. */
  environment: Environment | null
  sessions: number
  /** Sessions with a difficulty rating: the denominator of meanDifficulty. */
  ratedSessions: number
  /** Mean of the answered ratings; null when no session in the group has one. */
  meanDifficulty: number | null
}

/**
 * The History screen's one descriptive summary (PRD §5 F7): per environment, how many sessions
 * and their average reported difficulty. Counted per session (never per segment), averaged over
 * answered ratings only, and always shown with its counts: a mean of 2 sessions is not a pattern.
 * Rows follow the form's environment order, "not specified" last; empty groups are left out.
 */
export function summarizeEnvironments(feedback: readonly Feedback[]): EnvironmentRow[] {
  const groups = new Map<Environment | null, { sessions: number; rated: number; sum: number }>()
  for (const f of feedback) {
    const g = groups.get(f.environment) ?? { sessions: 0, rated: 0, sum: 0 }
    g.sessions += 1
    if (f.difficulty !== null) {
      g.rated += 1
      g.sum += f.difficulty
    }
    groups.set(f.environment, g)
  }
  const order: (Environment | null)[] = [...ENVIRONMENTS, null]
  return order.flatMap((environment) => {
    const g = groups.get(environment)
    if (!g) return []
    return [{ environment, sessions: g.sessions, ratedSessions: g.rated, meanDifficulty: g.rated > 0 ? g.sum / g.rated : null }]
  })
}
