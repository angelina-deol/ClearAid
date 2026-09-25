import { detectClipping, type ClippingResult } from './clipping.ts'
import { FRAME_SIZE } from './constants.ts'
import { DominantFrequencyDetector } from './dominantFrequency.ts'
import { FFT } from './fft.ts'
import { bandPowers, octaveBands, type FrequencyBand } from './frequencyBands.ts'
import { amplitudeToDbfs, peakAbs, rms } from './rms.ts'
import { binLevelsDbfs, powerSpectrum } from './spectrum.ts'
import { applyWindow, hannWindow, windowPowerSum, windowSum } from './windowing.ts'

/** Everything measured from one analysis frame. */
export interface FrameFeatures {
  /** Stream index of the frame's first sample. */
  startSample: number
  /** RMS of the raw frame (linear). */
  rms: number
  /** RMS level in dBFS (D6 convention). */
  levelDbfs: number
  /** Largest absolute sample value (linear). */
  peak: number
  clipping: ClippingResult
  /** Mean-square power per octave band (same order as `bands`); null = unavailable. */
  bandPowers: (number | null)[]
  /** Hz, or null when there is no clear peak. */
  dominantHz: number | null
}

/**
 * The per-frame DSP engine: raw frame → features. Owns the FFT, window and scratch buffers, so
 * analyze() allocates only the small result object. No browser APIs: runs on the main thread
 * or in a worker unchanged.
 */
export class FrameAnalyzer {
  readonly sampleRate: number
  readonly frameSize: number
  /** Width of one FFT bin in Hz: sampleRate / frameSize. */
  readonly binHz: number
  readonly bands: FrequencyBand[]
  /**
   * Per-bin levels (dBFS RMS, length frameSize/2 + 1) of the most recent frame, for display.
   * Overwritten by every analyze() call.
   */
  readonly spectrumDbfs: Float64Array

  private readonly fft: FFT
  private readonly window: Float64Array
  private readonly windowSum: number
  private readonly windowPowerSum: number
  private readonly re: Float64Array
  private readonly im: Float64Array
  private readonly power: Float64Array
  private readonly dominant: DominantFrequencyDetector

  constructor(sampleRate: number, frameSize: number = FRAME_SIZE) {
    if (!(sampleRate > 0)) throw new RangeError(`sampleRate must be positive, got ${sampleRate}`)
    this.fft = new FFT(frameSize) // validates power of two
    if (frameSize < 8) throw new RangeError('frameSize must be at least 8')
    this.sampleRate = sampleRate
    this.frameSize = frameSize
    this.binHz = sampleRate / frameSize
    this.bands = octaveBands(sampleRate, frameSize)
    this.window = hannWindow(frameSize)
    this.windowSum = windowSum(this.window)
    this.windowPowerSum = windowPowerSum(this.window)
    this.re = new Float64Array(frameSize)
    this.im = new Float64Array(frameSize)
    this.power = new Float64Array(frameSize / 2 + 1)
    this.spectrumDbfs = new Float64Array(frameSize / 2 + 1)
    this.dominant = new DominantFrequencyDetector(frameSize, sampleRate)
  }

  analyze(frame: Float32Array, startSample: number): FrameFeatures {
    if (frame.length !== this.frameSize) {
      throw new RangeError(`expected a frame of ${this.frameSize} samples, got ${frame.length}`)
    }
    // Time domain, on the raw samples.
    const frameRms = rms(frame)
    const levelDbfs = amplitudeToDbfs(frameRms)

    // Frequency domain, on the windowed samples.
    applyWindow(frame, this.window, this.re)
    this.im.fill(0)
    this.fft.transform(this.re, this.im)
    powerSpectrum(this.re, this.im, this.windowPowerSum, this.power)
    binLevelsDbfs(this.re, this.im, this.windowSum, this.spectrumDbfs)

    return {
      startSample,
      rms: frameRms,
      levelDbfs,
      peak: peakAbs(frame),
      clipping: detectClipping(frame),
      bandPowers: bandPowers(this.power, this.bands),
      dominantHz: this.dominant.detect(this.power, levelDbfs),
    }
  }
}
