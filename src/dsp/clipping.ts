/**
 * Clipping detection (D32).
 *
 * A clipped signal is held at full scale for several consecutive samples. A single sample near
 * full scale can be a legitimate peak, so only runs of at least `minRun` samples with
 * |x| >= `threshold` count.
 *
 * Limits: an operating-system limiter can flatten peaks below full scale, which this cannot see,
 * so a clean result means "no clipping detected", not "no clipping". Because analysis frames
 * overlap, a run near a frame boundary is counted in both frames; aggregation (M3) must account
 * for that.
 */
export const CLIP_THRESHOLD = 0.999
export const CLIP_MIN_RUN = 3

export interface ClippingResult {
  /** Samples that belong to qualifying runs. */
  clippedSamples: number
  /** Number of qualifying runs. */
  events: number
}

export function detectClipping(
  samples: Float32Array,
  threshold = CLIP_THRESHOLD,
  minRun = CLIP_MIN_RUN,
): ClippingResult {
  let clippedSamples = 0
  let events = 0
  let run = 0
  const close = () => {
    if (run >= minRun) {
      clippedSamples += run
      events += 1
    }
    run = 0
  }
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= threshold) run += 1
    else if (run > 0) close()
  }
  close()
  return { clippedSamples, events }
}
