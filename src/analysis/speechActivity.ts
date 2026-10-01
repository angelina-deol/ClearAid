import { HOP_SIZE } from '../dsp/constants.ts'
import type { FrameFeatures } from '../dsp/frameAnalyzer.ts'
import type { FrequencyBand } from '../dsp/frequencyBands.ts'

/**
 * Speech-like activity heuristic (D48). A frame is speech-like when all three hold:
 *
 *  1. Above the background: level ≥ noise floor + SPEECH_MIN_SNR_DB.
 *  2. Speech-range energy: at least SPEECH_MIN_BAND_SHARE of the power in the available octave
 *     bands lies in the 250 Hz – 2 kHz bands (177–2,828 Hz), where most speech energy is.
 *  3. Syllable rhythm: over the last MODULATION_WINDOW_SECONDS the frame-level envelope
 *     fluctuates at 2–8 Hz (syllables come at about 4 per second) with a modulation depth of at
 *     least SPEECH_MIN_MODULATION. This is what rejects steady tones, hum and steady noise.
 *
 * It is a heuristic, not speaker recognition and not a measure of intelligibility. Known false
 * positives, tested and documented: noise or tones switched on and off at a syllable rate, and
 * crowd babble. Below about 0 dB speech-to-noise ratio speech is no longer detected.
 * Thresholds were set on synthetic signals (DSP.md) and are validated on real recordings in M7.
 *
 * Why 3 dB and not 6: with 6 dB, synthetic speech in equally loud speech-shaped noise (0 dB SNR,
 * typical of a restaurant) read 0% speech-like, because the floor (L90) rises to the noise level
 * and the speech peaks stand only about 5 dB above it. With 3 dB it reads 51%, while steady
 * noise, tones and silence still read 0%.
 */
export const SPEECH_MIN_SNR_DB = 3
export const SPEECH_MIN_BAND_SHARE = 0.5
export const SPEECH_MIN_MODULATION = 0.25
export const MODULATION_WINDOW_SECONDS = 1
export const MODULATION_MIN_HZ = 2
export const MODULATION_MAX_HZ = 8
/** Octave bands (by centre) counted as the speech range for criterion 2. */
export const SPEECH_BAND_CENTERS_HZ: readonly number[] = [250, 500, 1000, 2000]

export interface SpeechFrameResult {
  /** True/false once all inputs exist; null while warming up (no floor yet, or < 1 s of envelope). */
  speechLike: boolean | null
  /** Level above the noise floor (dB); null before a floor exists. */
  snrDb: number | null
  /** Share of band power in the speech bands; null when there is no band power at all. */
  speechBandShare: number | null
  /** Envelope modulation depth at 2–8 Hz (0 = steady); null until the window is full. */
  modulationDepth: number | null
}

/**
 * Stateful per-frame detector. Pure TypeScript; frames must arrive in stream order.
 *
 * Modulation depth: the envelope is the frame RMS, one value per hop (≈ 43 Hz at 44.1 kHz).
 * Over the last M values (≈ 1 s) the mean μ is removed and the DFT is evaluated only at the bins
 * k whose frequency k / T (T = M · hop / fs) lies in 2–8 Hz:
 *
 *   depth = 2 · sqrt(Σ_k |X_k|²) / (M · μ)
 *
 * For an envelope μ · (1 + d · cos(2π f t)) with f on a bin, |X_k| = μ d M / 2, so depth = d:
 * the classic modulation index. A DFT's magnitude does not change when its input is rotated
 * circularly, so the ring buffer is transformed in place without reordering it.
 */
export class SpeechActivityDetector {
  readonly windowFrames: number
  /** Modulation bins evaluated (k values), for tests and documentation. */
  readonly modulationBins: readonly number[]
  private readonly envelope: Float64Array
  private readonly cos: Float64Array[]
  private readonly sin: Float64Array[]
  private readonly speechBands: boolean[]
  private filled = 0
  private next = 0
  private expectedStart: number | null = null

  constructor(sampleRate: number, bands: FrequencyBand[]) {
    if (!(sampleRate > 0)) throw new RangeError(`sampleRate must be positive, got ${sampleRate}`)
    this.windowFrames = Math.round((MODULATION_WINDOW_SECONDS * sampleRate) / HOP_SIZE)
    const m = this.windowFrames
    const windowSeconds = (m * HOP_SIZE) / sampleRate
    const bins: number[] = []
    for (let k = Math.ceil(MODULATION_MIN_HZ * windowSeconds); k <= Math.floor(MODULATION_MAX_HZ * windowSeconds); k++) {
      if (k >= 1 && k < m / 2) bins.push(k)
    }
    this.modulationBins = bins
    this.envelope = new Float64Array(m)
    this.cos = bins.map((k) => Float64Array.from({ length: m }, (_, n) => Math.cos((2 * Math.PI * k * n) / m)))
    this.sin = bins.map((k) => Float64Array.from({ length: m }, (_, n) => Math.sin((2 * Math.PI * k * n) / m)))
    this.speechBands = bands.map((b) => SPEECH_BAND_CENTERS_HZ.includes(b.centerHz))
  }

  analyze(features: FrameFeatures, noiseFloorDbfs: number | null): SpeechFrameResult {
    // The envelope must be evenly spaced: after a gap, start the window again.
    if (this.expectedStart !== null && features.startSample !== this.expectedStart) this.reset()
    this.expectedStart = features.startSample + HOP_SIZE

    this.envelope[this.next] = features.rms
    this.next = (this.next + 1) % this.windowFrames
    if (this.filled < this.windowFrames) this.filled += 1

    const snrDb = noiseFloorDbfs === null ? null : features.levelDbfs - noiseFloorDbfs
    const speechBandShare = this.bandShare(features.bandPowers)
    const modulationDepth = this.filled === this.windowFrames ? this.modulation() : null

    let speechLike: boolean | null = null
    if (snrDb !== null && modulationDepth !== null) {
      speechLike =
        snrDb >= SPEECH_MIN_SNR_DB &&
        speechBandShare !== null &&
        speechBandShare >= SPEECH_MIN_BAND_SHARE &&
        modulationDepth >= SPEECH_MIN_MODULATION
    }
    return { speechLike, snrDb, speechBandShare, modulationDepth }
  }

  reset(): void {
    this.filled = 0
    this.next = 0
    this.expectedStart = null
  }

  private bandShare(powers: (number | null)[]): number | null {
    let total = 0
    let speech = 0
    for (let i = 0; i < powers.length; i++) {
      const p = powers[i]
      if (p === null) continue
      total += p
      if (this.speechBands[i]) speech += p
    }
    return total > 0 ? speech / total : null
  }

  private modulation(): number {
    const m = this.windowFrames
    let mean = 0
    for (let n = 0; n < m; n++) mean += this.envelope[n]
    mean /= m
    if (!(mean > 0)) return 0
    let energy = 0
    for (let b = 0; b < this.cos.length; b++) {
      const c = this.cos[b]
      const s = this.sin[b]
      let re = 0
      let im = 0
      for (let n = 0; n < m; n++) {
        const v = this.envelope[n] - mean
        re += v * c[n]
        im -= v * s[n]
      }
      energy += re * re + im * im
    }
    return (2 * Math.sqrt(energy)) / (m * mean)
  }
}
