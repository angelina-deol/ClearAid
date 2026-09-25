import { describe, expect, test } from 'vitest'
import { FrameAnalyzer } from '../../src/dsp/frameAnalyzer.ts'
import { hardClip, sine, whiteNoise } from '../helpers/signals.ts'

const N = 2048

describe('FrameAnalyzer', () => {
  test('rejects invalid configuration and frames of the wrong length', () => {
    expect(() => new FrameAnalyzer(0)).toThrow(RangeError)
    expect(() => new FrameAnalyzer(48_000, 1000)).toThrow(RangeError)
    expect(() => new FrameAnalyzer(48_000).analyze(new Float32Array(100), 0)).toThrow(RangeError)
  })

  test.each([44_100, 48_000])('measures a half-scale 1 kHz sine end to end (fs = %i)', (fs) => {
    const analyzer = new FrameAnalyzer(fs)
    const features = analyzer.analyze(sine(N, 1000, fs, 0.5), 4096)

    expect(features.startSample).toBe(4096)
    // 2,048 samples is not a whole number of cycles, so allow a small partial-cycle error.
    expect(Math.abs(features.levelDbfs - -9.0309)).toBeLessThan(0.05)
    expect(features.peak).toBeCloseTo(0.5, 2)
    expect(features.clipping.events).toBe(0)
    expect(Math.abs((features.dominantHz ?? 0) - 1000)).toBeLessThan(2)

    const powers = features.bandPowers.map((p) => p ?? 0)
    expect(powers.indexOf(Math.max(...powers))).toBe(3) // the 1 kHz band

    expect(analyzer.spectrumDbfs).toHaveLength(N / 2 + 1)
    const peakBin = Math.round(1000 / analyzer.binHz)
    // Off-bin, the displayed peak reads up to 1.42 dB low (scalloping).
    expect(analyzer.spectrumDbfs[peakBin]).toBeGreaterThan(-9.03 - 1.5)
    expect(analyzer.spectrumDbfs[peakBin]).toBeLessThan(-9.03 + 0.1)
  })

  test('silence: floor level, no dominant frequency, zero (not missing) band power', () => {
    const features = new FrameAnalyzer(48_000).analyze(new Float32Array(N), 0)
    expect(features.levelDbfs).toBe(-120)
    expect(features.dominantHz).toBeNull()
    expect(features.bandPowers.every((p) => p === 0)).toBe(true)
  })

  test('detects clipping in an overdriven frame', () => {
    const features = new FrameAnalyzer(48_000).analyze(hardClip(sine(N, 500, 48_000, 2)), 0)
    expect(features.clipping.events).toBeGreaterThan(0)
    expect(features.peak).toBe(1)
  })

  test('marks the 8 kHz band unavailable at a 16 kHz sample rate', () => {
    const features = new FrameAnalyzer(16_000).analyze(whiteNoise(N, 1, 0.3), 0)
    expect(features.bandPowers[6]).toBeNull()
    expect(features.bandPowers[5]).not.toBeNull()
  })

  test('is deterministic: the same frame gives identical features', () => {
    const analyzer = new FrameAnalyzer(48_000)
    const frame = whiteNoise(N, 9, 0.4)
    expect(analyzer.analyze(frame, 0)).toEqual(analyzer.analyze(frame, 0))
  })
})
