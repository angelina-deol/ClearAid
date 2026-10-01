import { describe, expect, test } from 'vitest'
import { SessionAggregator } from '../../src/analysis/sessionAggregator.ts'
import { sessionSummaryRows, type SummaryRow } from '../../src/components/sessionSummaryRows.ts'
import { octaveBands } from '../../src/dsp/frequencyBands.ts'
import { runFixture } from '../helpers/fixtureSession.ts'

const byMetric = (rows: SummaryRow[]) => Object.fromEntries(rows.map((r) => [r.metric, r.value]))

describe('sessionSummaryRows', () => {
  test('the fixture session, as the user reads it', () => {
    const { sound, quality } = sessionSummaryRows(runFixture().summary)
    const s = byMetric(sound)
    const q = byMetric(quality)
    expect(s.leq).toBe('-6.6 dBFS')
    expect(s.percentiles).toBe('0.0 / -20.0 / -40.0 dBFS')
    expect(s.variation).toBe('40.0 dB')
    expect(s.background).toBe('-40.0 dBFS')
    expect(s.speech).toBe('0%')
    expect(s.tonal).toBe('0% of the time')
    expect(q.duration).toBe('0:07') // 7.25 s wall clock
    expect(q.received).toBe('0:04') // 4.75 s analysed
    expect(q.lost).toBe('500 ms in 1 gap')
    expect(q.interruptions).toBe('1, 2,000 ms in total')
    expect(q.clipping).toBe('23% of frames (levels may be underestimated)') // 17 / 74
    expect(q.segments).toBe('6 (the last is partial: 0.25 s)')
  })

  test('an empty session shows dashes, not zeros', () => {
    const summary = new SessionAggregator(48_000, octaveBands(48_000, 2048)).finish(0, null)
    const { sound, quality } = sessionSummaryRows(summary)
    const s = byMetric(sound)
    expect(s.leq).toBe('—')
    expect(s.percentiles).toBe('—')
    expect(s.speech).toBe('—')
    expect(s.tonal).toBe('—')
    expect(byMetric(quality).duration).toBe('—')
    expect(byMetric(quality).clipping).toBe('—')
  })
})
