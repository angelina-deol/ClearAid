/**
 * Detects interruptions in which the AudioContext itself produced no audio (D51), the case M2
 * could not see: a stalled context (for example a Bluetooth microphone dropping out) creates no
 * samples, so sample indices have no gap and nothing counts as lost.
 *
 * Clock deficit = wall time elapsed − audio time received (samples / sampleRate, including
 * samples the worklet dropped). In steady capture it stays roughly constant.
 *
 *  - Main-thread block: batches wait in the worklet's pool (or are dropped and counted), then
 *    arrive in a burst. The deficit rises while blocked and falls back within the burst.
 *  - Context stall: the audio for that time was never produced, so the deficit rises and stays.
 *
 * An interruption is recorded when the deficit stays more than INTERRUPTION_THRESHOLD_MS above its
 * baseline for INTERRUPTION_CONFIRM_MS of wall time. Its duration is the rise in the deficit and
 * its position is the stream index where audio resumed, so the timeline stays sample-based (PRD
 * §5 F2) and the interruption marks the segment it falls in.
 *
 * Clock drift between the audio clock and the wall clock is typically below 100 ppm, under 0.4 s
 * per hour, so it stays below the threshold in sessions of normal length.
 */
export const INTERRUPTION_THRESHOLD_MS = 500
export const INTERRUPTION_CONFIRM_MS = 1000
/**
 * At the end of a session a raised deficit is confirmed only if batches kept arriving at a normal
 * pace for this long while it stayed raised. A burst after a main-thread block lasts a few
 * milliseconds, so a block just before Stop is not mistaken for an interruption.
 */
export const INTERRUPTION_CONFIRM_AT_END_MS = 250

export interface Interruption {
  /** Stream index at which audio resumed. */
  atSample: number
  /** Wall time with no audio produced (ms). */
  durationMs: number
}

interface Excursion {
  atSample: number
  startWallMs: number
  lastWallMs: number
  minDeficitMs: number
}

export class InterruptionDetector {
  readonly sampleRate: number
  private originMs: number | null = null
  private baselineMs = 0
  private excursion: Excursion | null = null

  constructor(sampleRate: number) {
    if (!(sampleRate > 0)) throw new RangeError(`sampleRate must be positive, got ${sampleRate}`)
    this.sampleRate = sampleRate
  }

  /**
   * Call once per batch, when it arrives. `batchStart` is its first stream index and `streamEnd`
   * one past its last. Returns an interruption when one is confirmed, else null.
   */
  update(wallMs: number, batchStart: number, streamEnd: number): Interruption | null {
    const audioMs = (streamEnd / this.sampleRate) * 1000
    if (this.originMs === null) {
      this.originMs = wallMs - audioMs
      return null
    }
    const deficit = wallMs - audioMs - this.originMs
    const raised = deficit > this.baselineMs + INTERRUPTION_THRESHOLD_MS

    if (!raised) {
      this.excursion = null
      this.baselineMs = Math.min(this.baselineMs, deficit)
      return null
    }
    if (this.excursion === null) {
      this.excursion = { atSample: batchStart, startWallMs: wallMs, lastWallMs: wallMs, minDeficitMs: deficit }
      return null
    }
    this.excursion.minDeficitMs = Math.min(this.excursion.minDeficitMs, deficit)
    this.excursion.lastWallMs = wallMs
    if (wallMs - this.excursion.startWallMs >= INTERRUPTION_CONFIRM_MS) return this.confirm()
    return null
  }

  /** At the end of a session: a raised deficit that has not yet lasted the confirmation time. */
  finish(): Interruption | null {
    const e = this.excursion
    if (e === null || e.lastWallMs - e.startWallMs < INTERRUPTION_CONFIRM_AT_END_MS) return null
    return this.confirm()
  }

  private confirm(): Interruption {
    const excursion = this.excursion as Excursion
    this.excursion = null
    const durationMs = excursion.minDeficitMs - this.baselineMs
    this.baselineMs = excursion.minDeficitMs
    return { atSample: excursion.atSample, durationMs }
  }
}
