/**
 * Detects when audio stops arriving, independently of browser events.
 *
 * Why: when a Bluetooth microphone disconnects, Chrome on macOS delivered no samples for
 * ~10.5 s before firing the track's `ended` event. The only
 * immediate symptom is that batches stop arriving.
 *
 * Pure logic with injected timestamps, so it is unit-tested without timers or Web Audio.
 */

export type FlowState = 'flowing' | 'stalled' | 'lost'

export interface FlowThresholds {
  /** Silence after which the user is warned. */
  stallMs: number
  /** Silence after which the session is stopped. */
  lostMs: number
  /**
   * If the checker itself runs later than this after its previous run, the main thread
   * (not the audio) was blocked or throttled, so that check is skipped.
   */
  maxCheckDelayMs: number
}

export const DEFAULT_FLOW_THRESHOLDS: FlowThresholds = {
  stallMs: 1000, // ~21 missed batches at 44.1 kHz: far above normal jitter
  lostMs: 5000,
  maxCheckDelayMs: 1500,
}

export class FlowMonitor {
  private readonly thresholds: FlowThresholds
  private lastBatchAt: number
  private lastCheckAt: number
  private state: FlowState = 'flowing'

  /** `startedAt` counts as the last batch, so a session that never receives audio is detected too. */
  constructor(startedAt: number, thresholds: FlowThresholds = DEFAULT_FLOW_THRESHOLDS) {
    if (!(thresholds.stallMs > 0 && thresholds.lostMs > thresholds.stallMs)) {
      throw new RangeError('Flow thresholds must satisfy 0 < stallMs < lostMs')
    }
    this.thresholds = thresholds
    this.lastBatchAt = startedAt
    this.lastCheckAt = startedAt
  }

  get current(): FlowState {
    return this.state
  }

  /** Call when a batch arrives. Returns the new state if it changed, otherwise null. */
  recordBatch(now: number): FlowState | null {
    this.lastBatchAt = now
    if (this.state === 'stalled') return this.transition('flowing')
    return null // 'lost' is final: the session is being stopped.
  }

  /** Call periodically. Returns the new state if it changed, otherwise null. */
  check(now: number): FlowState | null {
    const sinceLastCheck = now - this.lastCheckAt
    this.lastCheckAt = now
    if (this.state === 'lost') return null
    if (sinceLastCheck > this.thresholds.maxCheckDelayMs) return null

    const silence = now - this.lastBatchAt
    if (silence >= this.thresholds.lostMs) return this.transition('lost')
    if (silence >= this.thresholds.stallMs && this.state === 'flowing') {
      return this.transition('stalled')
    }
    return null
  }

  private transition(next: FlowState): FlowState {
    this.state = next
    return next
  }
}
