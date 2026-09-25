import { DBFS_FLOOR } from './constants.ts'

/**
 * Root mean square: sqrt(mean(x²)). Accumulates in float64.
 * Computed on the raw (unwindowed) frame: a window would reduce the level.
 */
export function rms(samples: Float32Array): number {
  if (samples.length === 0) throw new RangeError('rms of an empty frame is undefined')
  let sum = 0
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i]
  return Math.sqrt(sum / samples.length)
}

/** Largest absolute sample value. */
export function peakAbs(samples: Float32Array): number {
  let peak = 0
  for (let i = 0; i < samples.length; i++) {
    const v = Math.abs(samples[i])
    if (v > peak) peak = v
  }
  return peak
}

/**
 * Amplitude (an RMS or peak value) → dBFS: 20·log10(a), floored at DBFS_FLOOR.
 * Convention (D6): no offset, so a full-scale sine (RMS 1/√2) is −3.01 dBFS and a
 * full-scale square wave is 0 dBFS.
 */
export function amplitudeToDbfs(amplitude: number): number {
  if (!(amplitude > 0)) return DBFS_FLOOR
  return Math.max(DBFS_FLOOR, 20 * Math.log10(amplitude))
}

/** Power (mean square) → dBFS: 10·log10(p), floored. Equals amplitudeToDbfs(√p). */
export function powerToDbfs(power: number): number {
  if (!(power > 0)) return DBFS_FLOOR
  return Math.max(DBFS_FLOOR, 10 * Math.log10(power))
}
