/**
 * Classifies capture failures and turns them into plain-language messages with a remedy.
 * Pure functions: no browser APIs, so they are unit-tested in Node.
 */

export type CaptureErrorKind =
  | 'insecure-context'
  | 'unsupported'
  | 'permission-denied'
  | 'no-device'
  | 'device-busy'
  | 'constraints'
  | 'audio-engine'
  | 'unknown'

export interface CaptureErrorInfo {
  kind: CaptureErrorKind
  title: string
  message: string
}

/** Thrown by startCapture(). `cause` keeps the original browser error for debugging. */
export class CaptureStartError extends Error {
  readonly kind: CaptureErrorKind

  constructor(kind: CaptureErrorKind, options?: { cause?: unknown }) {
    super(`Capture failed to start: ${kind}`, options)
    this.name = 'CaptureStartError'
    this.kind = kind
  }
}

export interface CaptureEnvironment {
  isSecureContext: boolean
  hasGetUserMedia: boolean
  hasAudioWorklet: boolean
}

/** Returns why capture cannot work in this environment, or null if it can. */
export function checkCaptureSupport(env: CaptureEnvironment): CaptureErrorKind | null {
  // Insecure contexts hide navigator.mediaDevices entirely, so check this first
  // to give the accurate reason rather than "unsupported".
  if (!env.isSecureContext) return 'insecure-context'
  if (!env.hasGetUserMedia || !env.hasAudioWorklet) return 'unsupported'
  return null
}

/** Maps a getUserMedia() rejection to a kind, using the DOMException name. */
export function classifyMicrophoneError(error: unknown): CaptureErrorKind {
  const name = error instanceof Error || error instanceof DOMException ? error.name : undefined
  switch (name) {
    case 'NotAllowedError': // user or browser denied, or prompt dismissed
    case 'SecurityError': // blocked by permissions policy
      return 'permission-denied'
    case 'NotFoundError': // no audio input device
      return 'no-device'
    case 'NotReadableError': // hardware or OS error, often another app holding the device
    case 'AbortError':
      return 'device-busy'
    case 'OverconstrainedError':
      return 'constraints'
    default:
      return 'unknown'
  }
}

const MESSAGES: Record<CaptureErrorKind, Omit<CaptureErrorInfo, 'kind'>> = {
  'insecure-context': {
    title: 'This page is not secure',
    message:
      'Browsers only allow microphone access on secure (https) pages. Open ClearAid from its https address.',
  },
  unsupported: {
    title: 'This browser cannot capture audio here',
    message:
      'ClearAid needs microphone access and AudioWorklet support. Try a current version of Chrome, Firefox or Safari.',
  },
  'permission-denied': {
    title: 'Microphone access was blocked',
    message:
      "Allow microphone access in your browser's site settings (usually the icon next to the address bar), then try again.",
  },
  'no-device': {
    title: 'No microphone found',
    message: 'Connect a microphone or check that your device has one enabled, then try again.',
  },
  'device-busy': {
    title: 'The microphone could not be opened',
    message:
      'Another app may be using it, or the system blocked it. Close other apps that use the microphone and check your system privacy settings.',
  },
  constraints: {
    title: 'The microphone does not support the requested settings',
    message: 'Try a different microphone. If this keeps happening, please report it.',
  },
  'audio-engine': {
    title: 'Audio processing could not start',
    message: 'Reload the page and try again. If this keeps happening, try another browser.',
  },
  unknown: {
    title: 'Something went wrong starting the microphone',
    message: 'Reload the page and try again.',
  },
}

export function describeCaptureError(error: unknown): CaptureErrorInfo {
  const kind = error instanceof CaptureStartError ? error.kind : 'unknown'
  return { kind, ...MESSAGES[kind] }
}
