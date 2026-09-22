/**
 * What ClearAid asks the browser for, and how to check what it actually applied.
 * Browsers may ignore these requests, so the actual settings are always read back.
 */

/**
 * Browser processing that would distort measurements. Plain `false` values are "ideal"
 * constraints: the browser tries to honour them but never fails the request over them,
 * so they cannot cause an OverconstrainedError.
 */
export const REQUESTED_PROCESSING = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
} as const

export type ProcessingSetting = keyof typeof REQUESTED_PROCESSING

const LABELS: Record<ProcessingSetting, string> = {
  echoCancellation: 'Echo cancellation',
  noiseSuppression: 'Noise suppression',
  autoGainControl: 'Automatic gain control',
}

export type ProcessingStatus = 'honoured' | 'not-honoured' | 'unreported'

export interface ProcessingCheck {
  setting: ProcessingSetting
  label: string
  requested: boolean
  /** undefined when the browser does not report this setting */
  actual: boolean | undefined
  status: ProcessingStatus
}

/** Everything recorded about how a session was captured. */
export interface CaptureReport {
  sampleRate: number
  deviceLabel: string
  channelCount: number | undefined
  processing: ProcessingCheck[]
}

export function buildAudioConstraints(): MediaTrackConstraints {
  return { ...REQUESTED_PROCESSING }
}

/** Compares requested processing with the settings the browser reports for the live track. */
export function checkProcessing(actual: MediaTrackSettings): ProcessingCheck[] {
  return (Object.keys(REQUESTED_PROCESSING) as ProcessingSetting[]).map((setting) => {
    const requested = REQUESTED_PROCESSING[setting]
    const value = actual[setting]
    let status: ProcessingStatus
    if (typeof value !== 'boolean') status = 'unreported'
    else status = value === requested ? 'honoured' : 'not-honoured'
    return {
      setting,
      label: LABELS[setting],
      requested,
      actual: typeof value === 'boolean' ? value : undefined,
      status,
    }
  })
}
