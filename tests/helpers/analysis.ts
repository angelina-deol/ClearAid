import { FFT } from '../../src/dsp/fft.ts'
import { binLevelsDbfs, powerSpectrum } from '../../src/dsp/spectrum.ts'
import { applyWindow, hannWindow, windowPowerSum, windowSum } from '../../src/dsp/windowing.ts'

/**
 * Runs window → FFT → spectra on one frame. Each stage is verified by its own test file;
 * this composition is for tests of later stages (bands, dominant frequency).
 */
export function spectra(frame: Float32Array) {
  const n = frame.length
  const w = hannWindow(n)
  const re = new Float64Array(n)
  const im = new Float64Array(n)
  applyWindow(frame, w, re)
  new FFT(n).transform(re, im)
  const power = new Float64Array(n / 2 + 1)
  const levels = new Float64Array(n / 2 + 1)
  powerSpectrum(re, im, windowPowerSum(w), power)
  binLevelsDbfs(re, im, windowSum(w), levels)
  return { power, levels }
}
