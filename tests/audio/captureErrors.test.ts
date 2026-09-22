import { describe, expect, test } from 'vitest'
import {
  CaptureStartError,
  checkCaptureSupport,
  classifyMicrophoneError,
  describeCaptureError,
  type CaptureErrorKind,
} from '../../src/audio/captureErrors.ts'

describe('checkCaptureSupport', () => {
  const full = { isSecureContext: true, hasGetUserMedia: true, hasAudioWorklet: true }

  test('returns null when everything is available', () => {
    expect(checkCaptureSupport(full)).toBeNull()
  })

  test('reports an insecure context before missing APIs', () => {
    // Insecure pages hide mediaDevices, so "unsupported" would be the wrong diagnosis.
    expect(
      checkCaptureSupport({ isSecureContext: false, hasGetUserMedia: false, hasAudioWorklet: false }),
    ).toBe('insecure-context')
  })

  test.each([
    { hasGetUserMedia: false, hasAudioWorklet: true },
    { hasGetUserMedia: true, hasAudioWorklet: false },
  ])('reports unsupported for %o', (missing) => {
    expect(checkCaptureSupport({ ...full, ...missing })).toBe('unsupported')
  })
})

describe('classifyMicrophoneError', () => {
  test.each<[string, CaptureErrorKind]>([
    ['NotAllowedError', 'permission-denied'],
    ['SecurityError', 'permission-denied'],
    ['NotFoundError', 'no-device'],
    ['NotReadableError', 'device-busy'],
    ['AbortError', 'device-busy'],
    ['OverconstrainedError', 'constraints'],
    ['SomethingNewError', 'unknown'],
  ])('maps DOMException %s to %s', (name, kind) => {
    expect(classifyMicrophoneError(new DOMException('test', name))).toBe(kind)
  })

  test('uses the name of plain Error objects (browsers expose OverconstrainedError as its own class)', () => {
    const error = new Error('test')
    error.name = 'OverconstrainedError'
    expect(classifyMicrophoneError(error)).toBe('constraints')
  })

  test.each([undefined, null, 'NotAllowedError', { name: 'NotAllowedError' }])(
    'treats non-error value %o as unknown',
    (value) => {
      expect(classifyMicrophoneError(value)).toBe('unknown')
    },
  )
})

describe('describeCaptureError', () => {
  test('keeps the kind and the original cause', () => {
    const cause = new DOMException('denied', 'NotAllowedError')
    const error = new CaptureStartError('permission-denied', { cause })
    expect(error.cause).toBe(cause)
    expect(describeCaptureError(error).kind).toBe('permission-denied')
  })

  test('describes errors that are not CaptureStartError as unknown', () => {
    expect(describeCaptureError(new TypeError('boom')).kind).toBe('unknown')
  })

  const kinds: CaptureErrorKind[] = [
    'insecure-context',
    'unsupported',
    'permission-denied',
    'no-device',
    'device-busy',
    'constraints',
    'audio-engine',
    'unknown',
  ]
  test.each(kinds)('has a title and a remedy for %s', (kind) => {
    const info = describeCaptureError(new CaptureStartError(kind))
    expect(info.title.length).toBeGreaterThan(0)
    expect(info.message.length).toBeGreaterThan(0)
  })
})
