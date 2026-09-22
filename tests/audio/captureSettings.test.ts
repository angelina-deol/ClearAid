import { describe, expect, test } from 'vitest'
import {
  REQUESTED_PROCESSING,
  buildAudioConstraints,
  checkProcessing,
} from '../../src/audio/captureSettings.ts'

describe('buildAudioConstraints', () => {
  test('requests all three processing stages off', () => {
    expect(buildAudioConstraints()).toEqual({
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    })
  })

  test('returns a new object each time', () => {
    const constraints = buildAudioConstraints()
    constraints.echoCancellation = true
    expect(REQUESTED_PROCESSING.echoCancellation).toBe(false)
  })
})

describe('checkProcessing', () => {
  test('marks every setting honoured when the browser reports them off', () => {
    const rows = checkProcessing({
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    })
    expect(rows.map((r) => r.setting)).toEqual([
      'echoCancellation',
      'noiseSuppression',
      'autoGainControl',
    ])
    expect(rows.every((r) => r.status === 'honoured')).toBe(true)
  })

  test('flags only the setting the browser left on', () => {
    const rows = checkProcessing({
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: true,
    })
    const agc = rows.find((r) => r.setting === 'autoGainControl')
    expect(agc).toMatchObject({ requested: false, actual: true, status: 'not-honoured' })
    expect(rows.filter((r) => r.status === 'not-honoured')).toHaveLength(1)
  })

  test('reports settings the browser omits as unreported, never as honoured', () => {
    const rows = checkProcessing({ echoCancellation: false })
    expect(rows.find((r) => r.setting === 'noiseSuppression')).toMatchObject({
      actual: undefined,
      status: 'unreported',
    })
    expect(rows.find((r) => r.setting === 'autoGainControl')?.status).toBe('unreported')
  })
})
