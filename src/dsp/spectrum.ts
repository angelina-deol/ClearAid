import { amplitudeToDbfs } from './rms.ts'

/**
 * Turns FFT output of a windowed real frame into one-sided spectra (bins 0 … N/2).
 *
 * Two different scalings, because a window affects tones and energy differently (D30):
 *
 * - powerSpectrum: for SUMS of bins (band energy). Divides by N·Σw², so by Parseval the bins sum
 *   to the window-weighted mean square of the frame. A sine of amplitude A totals ≈ A²/2 however
 *   its energy spreads over neighbouring bins.
 *
 * - binLevelsDbfs: for READING a single peak (display). Divides by Σw (the coherent gain), so a
 *   sine of amplitude A exactly on a bin reads 20·log10(A/√2) dBFS: the same level rms.ts gives.
 *   Between bins the Hann peak reads up to 1.42 dB low (scalloping loss).
 *
 * Bins 1 … N/2−1 are doubled to fold in the mirrored negative frequencies of a real signal;
 * DC (0) and Nyquist (N/2) have no mirror.
 */

function checkLengths(re: Float64Array, im: Float64Array, out: Float64Array): number {
  const n = re.length
  if (n < 2 || n % 2 !== 0 || im.length !== n) {
    throw new RangeError('re and im must have the same even length >= 2')
  }
  if (out.length !== n / 2 + 1) throw new RangeError(`output must have length ${n / 2 + 1}`)
  return n
}

/** out[k] = one-sided power in bin k (mean-square units); Σ out = weighted mean square. */
export function powerSpectrum(
  re: Float64Array,
  im: Float64Array,
  windowPowerSum: number,
  out: Float64Array,
): void {
  const n = checkLengths(re, im, out)
  const half = n / 2
  const scale = 1 / (n * windowPowerSum)
  for (let k = 0; k <= half; k++) {
    const p = (re[k] * re[k] + im[k] * im[k]) * scale
    out[k] = k === 0 || k === half ? p : 2 * p
  }
}

/** out[k] = level of bin k in dBFS RMS, as if it held a single sine (or DC) component. */
export function binLevelsDbfs(
  re: Float64Array,
  im: Float64Array,
  windowSum: number,
  out: Float64Array,
): void {
  const n = checkLengths(re, im, out)
  const half = n / 2
  for (let k = 0; k <= half; k++) {
    const magnitude = Math.hypot(re[k], im[k]) / windowSum
    // Interior bins: amplitude = 2|X|/Σw, RMS = amplitude/√2. DC and Nyquist: RMS = |X|/Σw.
    out[k] = amplitudeToDbfs(k === 0 || k === half ? magnitude : magnitude * Math.SQRT2)
  }
}
