import { beforeAll, describe, expect, test } from 'vitest'
import {
  SpeechActivityDetector,
  SPEECH_MIN_BAND_SHARE,
} from '../../src/analysis/speechActivity.ts'
import { HOP_SIZE } from '../../src/dsp/constants.ts'
import type { FrameFeatures } from '../../src/dsp/frameAnalyzer.ts'
import { octaveBands } from '../../src/dsp/frequencyBands.ts'
import { runPipeline } from '../helpers/runPipeline.ts'
import { sine, whiteNoise } from '../helpers/signals.ts'
import { atSnr, babble, gated, speechShapedNoise, syntheticSpeech } from '../helpers/speechSignals.ts'

const FS = 48_000
const BANDS = octaveBands(FS, 2048)

function frame(startSample: number, rms: number, bandPowers: (number | null)[] = BANDS.map(() => 1)): FrameFeatures {
  return {
    startSample,
    rms,
    levelDbfs: 20 * Math.log10(rms),
    peak: rms,
    clipping: { events: 0, clippedSamples: 0 },
    bandPowers,
    dominantHz: null,
  }
}

describe('SpeechActivityDetector: the modulation measure', () => {
  test('a sinusoidal envelope with depth 0.5 on a modulation bin measures 0.5', () => {
    const d = new SpeechActivityDetector(FS, BANDS)
    const m = d.windowFrames // 47 frames ≈ 1.003 s at 48 kHz
    const k = 4 // bin 4 ≈ 3.99 Hz, inside 2–8 Hz
    expect(d.modulationBins).toContain(k)
    let depth: number | null = null
    for (let n = 0; n < 3 * m; n++) {
      const rms = 0.1 * (1 + 0.5 * Math.cos((2 * Math.PI * k * n) / m))
      depth = d.analyze(frame(n * HOP_SIZE, rms), -60).modulationDepth
    }
    expect(depth).toBeCloseTo(0.5, 9)
  })

  test('a steady envelope has depth 0; modulation outside 2–8 Hz is ignored', () => {
    const steady = new SpeechActivityDetector(FS, BANDS)
    const slow = new SpeechActivityDetector(FS, BANDS) // 1 cycle per window ≈ 1 Hz
    const m = steady.windowFrames
    let a: number | null = null
    let b: number | null = null
    for (let n = 0; n < 2 * m; n++) {
      a = steady.analyze(frame(n * HOP_SIZE, 0.1), -60).modulationDepth
      b = slow.analyze(frame(n * HOP_SIZE, 0.1 * (1 + 0.8 * Math.cos((2 * Math.PI * n) / m))), -60).modulationDepth
    }
    expect(a).toBeCloseTo(0, 12)
    expect(b).toBeCloseTo(0, 9)
  })

  test('undecided (null) until one second of envelope exists, and again after a gap', () => {
    const d = new SpeechActivityDetector(FS, BANDS)
    const m = d.windowFrames
    for (let n = 0; n < m - 1; n++) {
      expect(d.analyze(frame(n * HOP_SIZE, 0.1), -60).speechLike).toBeNull()
    }
    expect(d.analyze(frame((m - 1) * HOP_SIZE, 0.1), -60).speechLike).not.toBeNull()
    // A jump in startSample means a gap: the envelope is no longer evenly spaced.
    const after = d.analyze(frame((m + 10) * HOP_SIZE, 0.1), -60)
    expect(after.modulationDepth).toBeNull()
    expect(after.speechLike).toBeNull()
  })

  test('undecided without a noise floor', () => {
    const d = new SpeechActivityDetector(FS, BANDS)
    let r = d.analyze(frame(0, 0.1), null)
    for (let n = 1; n < 2 * d.windowFrames; n++) r = d.analyze(frame(n * HOP_SIZE, 0.1), null)
    expect(r.snrDb).toBeNull()
    expect(r.speechLike).toBeNull()
  })

  test('speech-band share: 250 Hz – 2 kHz bands over all available bands', () => {
    const d = new SpeechActivityDetector(FS, BANDS)
    // Bands 125, 250, 500, 1k, 2k, 4k, 8k with powers 1, 1, 1, 1, 1, 2, 3: speech 4 of 10.
    const r = d.analyze(frame(0, 0.1, [1, 1, 1, 1, 1, 2, 3]), -60)
    expect(r.speechBandShare).toBeCloseTo(0.4, 12)
    expect(r.speechBandShare! < SPEECH_MIN_BAND_SHARE).toBe(true)
    // Unavailable bands (null) are left out; no power at all gives null, not 0.
    expect(d.analyze(frame(HOP_SIZE, 0.1, [null, 1, 1, 1, 1, null, null]), -60).speechBandShare).toBe(1)
    expect(d.analyze(frame(2 * HOP_SIZE, 0.1, BANDS.map(() => 0)), -60).speechBandShare).toBeNull()
  })
})

/**
 * Synthetic mixtures (PRD §11). Each value is the fraction of decided frames (after the first
 * second) that were speech-like. Measured values at 48 kHz are recorded in DSP.md; the bounds
 * here leave a margin around them.
 */
describe('speech-like activity on synthetic mixtures', { timeout: 60_000 }, () => {
  const L = FS * 5
  const fraction = (signal: Float32Array, fs = FS) => runPipeline(signal, fs).summary.speechFraction
  let speech: Float32Array
  let noise: Float32Array

  beforeAll(() => {
    speech = syntheticSpeech(L, FS, 1)
    noise = speechShapedNoise(L, FS, 7)
  })

  test('synthetic speech is mostly speech-like; the pauses between syllables are not', () => {
    const f = fraction(speech)!
    expect(f).toBeGreaterThan(0.6)
    expect(f).toBeLessThan(0.9)
  })

  test('the same at 44.1 kHz (no sample-rate assumption)', () => {
    expect(fraction(syntheticSpeech(44_100 * 5, 44_100, 1), 44_100)).toBeGreaterThan(0.6)
  })

  test('steady sounds are never speech-like, even with a speech-shaped spectrum', () => {
    expect(fraction(noise)).toBe(0)
    expect(fraction(whiteNoise(L, 3, 0.05))).toBe(0)
    expect(fraction(sine(L, 1000, FS, 0.05))).toBe(0)
    expect(fraction(new Float32Array(L))).toBe(0)
  })

  test('speech in speech-shaped noise: detected down to about 0 dB SNR, not at −10 dB', () => {
    const plus10 = fraction(atSnr(speech, noise, 10))!
    const zero = fraction(atSnr(speech, noise, 0))!
    const minus10 = fraction(atSnr(speech, noise, -10))!
    expect(plus10).toBeGreaterThan(0.5)
    expect(zero).toBeGreaterThan(0.3)
    expect(minus10).toBeLessThan(0.05)
    expect(plus10).toBeGreaterThanOrEqual(zero)
    expect(zero).toBeGreaterThanOrEqual(minus10)
  })

  test('known limitation: noise or a tone switched at a syllable rate counts as speech-like', () => {
    expect(fraction(gated(noise, FS, 11))).toBeGreaterThan(0.6)
    expect(fraction(gated(sine(L, 1000, FS, 0.05), FS, 11))).toBeGreaterThan(0.6)
  })

  test('known limitation: crowd babble (6 talkers) reads substantially speech-like', () => {
    const f = fraction(babble(L, FS, 6, 50))!
    expect(f).toBeGreaterThan(0.2)
  })

  test('the first second is undecided, so the first segment has no speech fraction', () => {
    const { pipeline } = runPipeline(speech, FS)
    expect(pipeline.aggregator.segments[0].speechFraction).toBeNull()
    expect(pipeline.aggregator.segments[2].speechFraction).not.toBeNull()
  })
})
