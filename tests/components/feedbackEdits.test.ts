import { describe, expect, it } from 'vitest'
import { answeredCount, setNoChallenges, textAnswer, toggleChallenge, withField } from '../../src/components/feedbackEdits.ts'
import { parseLocalDateTime, sessionTitle } from '../../src/components/sessionDisplay.ts'
import { emptyFeedback } from '../../src/types/feedback.ts'

describe('feedback edits', () => {
  it('text: blank is unanswered, anything else is kept as typed, up to the limit', () => {
    expect(textAnswer('')).toBeNull()
    expect(textAnswer('  \n ')).toBeNull()
    expect(textAnswer(' quiet corner ')).toBe(' quiet corner ')
    expect(textAnswer('x'.repeat(2500))).toHaveLength(2000)
  })

  it('challenges: ticking builds the list in canonical order', () => {
    let c = toggleChallenge(null, 'fatigue', true)
    c = toggleChallenge(c, 'background_noise', true)
    expect(c).toEqual(['background_noise', 'fatigue'])
  })

  it('challenges: unticking the last one returns to unanswered, not to "none"', () => {
    const c = toggleChallenge(['distance'], 'distance', false)
    expect(c).toBeNull()
  })

  it('challenges: "none of these" is an explicit empty list, and ticking a challenge replaces it', () => {
    expect(setNoChallenges(true)).toEqual([])
    expect(setNoChallenges(false)).toBeNull()
    expect(toggleChallenge([], 'reverberation', true)).toEqual(['reverberation'])
  })

  it('withField returns a new object and leaves the original unchanged', () => {
    const before = emptyFeedback()
    const after = withField(before, 'difficulty', 6)
    expect(after.difficulty).toBe(6)
    expect(before.difficulty).toBeNull()
  })

  it('answeredCount counts explicit non-answers and "none of these" as answered', () => {
    expect(answeredCount(emptyFeedback())).toEqual({ answered: 0, total: 11 })
    const f = { ...emptyFeedback(), effort: 'prefer_not_to_answer' as const, challenges: [], title: 'Dinner' }
    expect(answeredCount(f)).toEqual({ answered: 2, total: 11 })
  })
})

describe('session display', () => {
  it('parses a datetime-local value as local time', () => {
    const d = parseLocalDateTime('2026-10-01T18:30')
    expect(d && [d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2026, 9, 1, 18, 30])
    expect(parseLocalDateTime('2026-10-01')).toBeNull()
  })

  it('titles a session with the user title, or with its date', () => {
    expect(sessionTitle('2026-10-01T18:30:00.000Z', { ...emptyFeedback(), title: 'Dinner at Ana’s' })).toBe('Dinner at Ana’s')
    expect(sessionTitle('2026-10-01T18:30:00.000Z', emptyFeedback())).toMatch(/^Session, .*2026/)
  })
})
