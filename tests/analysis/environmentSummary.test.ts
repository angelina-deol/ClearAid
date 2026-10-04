import { describe, expect, it } from 'vitest'
import { summarizeEnvironments } from '../../src/analysis/environmentSummary.ts'
import { emptyFeedback, type Environment, type Feedback } from '../../src/types/feedback.ts'

const f = (environment: Environment | null, difficulty: number | null): Feedback => ({ ...emptyFeedback(), environment, difficulty })

describe('summarizeEnvironments', () => {
  it('is empty with no sessions', () => {
    expect(summarizeEnvironments([])).toEqual([])
  })

  it('counts sessions and averages only the answered ratings', () => {
    // Restaurant: 4 sessions, 3 rated (7, 8, 6) → mean 7, not 21/4.
    const rows = summarizeEnvironments([f('restaurant', 7), f('restaurant', 8), f('restaurant', null), f('restaurant', 6)])
    expect(rows).toEqual([{ environment: 'restaurant', sessions: 4, ratedSessions: 3, meanDifficulty: 7 }])
  })

  it('gives no average, not 0, when no session in a group is rated', () => {
    expect(summarizeEnvironments([f('home', null), f('home', null)])).toEqual([
      { environment: 'home', sessions: 2, ratedSessions: 0, meanDifficulty: null },
    ])
  })

  it('groups sessions with no environment as "not specified", listed last', () => {
    const rows = summarizeEnvironments([f(null, 3), f('workplace', 5), f(null, null), f('classroom', 2)])
    expect(rows.map((r) => r.environment)).toEqual(['classroom', 'workplace', null])
    expect(rows[2]).toEqual({ environment: null, sessions: 2, ratedSessions: 1, meanDifficulty: 3 })
  })

  it('follows the form order, leaves out empty groups and keeps exact means', () => {
    const rows = summarizeEnvironments([f('other', 1), f('restaurant', 10), f('restaurant', 9), f('restaurant', 9)])
    expect(rows.map((r) => r.environment)).toEqual(['restaurant', 'other'])
    expect(rows[0].meanDifficulty).toBeCloseTo(28 / 3, 12)
  })

  it('counts one row per session, whatever the session length', () => {
    // The summary takes one Feedback per session; segments never enter it.
    const rows = summarizeEnvironments([f('outdoors', 4)])
    expect(rows[0].sessions).toBe(1)
  })
})
