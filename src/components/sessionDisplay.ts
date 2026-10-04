import { LOCAL_DATE_TIME, type Feedback } from '../types/feedback.ts'

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/** A user-entered local "YYYY-MM-DDTHH:mm" as a Date in this time zone; null if malformed. */
export function parseLocalDateTime(value: string): Date | null {
  if (!LOCAL_DATE_TIME.test(value)) return null
  const [date, time] = value.split('T')
  const [y, mo, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  const result = new Date(y, mo - 1, d, h, mi)
  return Number.isNaN(result.getTime()) ? null : result
}

/** When the session happened: the user's date if they gave one, otherwise the recorded start. */
export function sessionDate(startedAt: string, feedback: Feedback): Date {
  return (feedback.occurredAt !== null ? parseLocalDateTime(feedback.occurredAt) : null) ?? new Date(startedAt)
}

export function formatDateTime(date: Date): string {
  return dateTime.format(date)
}

/** The user's title, or "Session, <date>" when there is none. */
export function sessionTitle(startedAt: string, feedback: Feedback): string {
  return feedback.title ?? `Session, ${formatDateTime(sessionDate(startedAt, feedback))}`
}
