import { describe, expect, test } from 'vitest'
import { DominantFrequencyDetector } from '../../src/dsp/dominantFrequency.ts'
import { spectra } from '../helpers/analysis.ts'
import { binFrequency, mix, sine, whiteNoise } from '../helpers/signals.ts'

const FS = 48_000
const N = 2048 // bin width 23.4375 Hz
const detector = () => new DominantFrequencyDetector(N, FS)

function detect(frame: Float32Array, levelDbfs = -20) {
  return detector().detect(spectra(frame).power, levelDbfs)
}

describe('DominantFrequencyDetector', () => {
  test('a tone exactly on a bin is found within 0.5 Hz', () => {
    const f = binFrequency(43, FS, N) // 1,007.8 Hz
    expect(Math.abs((detect(sine(N, f, FS, 0.5)) ?? 0) - f)).toBeLessThan(0.5)
  })

  test.each([1234.5, 440, 3141.6])(
    'a tone between bins (%s Hz) is refined to within 2 Hz by parabolic interpolation',
    (f) => {
      expect(Math.abs((detect(sine(N, f, FS, 0.5)) ?? 0) - f)).toBeLessThan(2)
    },
  )

  test('with two tones, the louder one is reported', () => {
    const frame = mix(sine(N, 440, FS, 0.5), sine(N, 2000, FS, 0.1))
    expect(Math.abs((detect(frame) ?? 0) - 440)).toBeLessThan(2)
  })

  test('a tone well above background noise is still found', () => {
    const frame = mix(sine(N, 1000, FS, 0.1), whiteNoise(N, 11, 0.1))
    expect(Math.abs((detect(frame) ?? 0) - 1000)).toBeLessThan(2)
  })

  test('white noise has no dominant frequency (20 seeded frames)', () => {
    for (let seed = 0; seed < 20; seed++) expect(detect(whiteNoise(N, seed, 0.5))).toBeNull()
  })

  test('near-silent frames report nothing, whatever the spectrum looks like', () => {
    expect(detect(sine(N, 1000, FS, 0.5), -80)).toBeNull()
    expect(detect(new Float32Array(N), -120)).toBeNull()
  })

  test('a tone below the 50 Hz search floor is not reported as its leakage skirt', () => {
    // Without the local-maximum check, the lowest searched bin (~70 Hz) would win.
    expect(detect(sine(N, 30, FS, 0.5))).toBeNull()
  })

  test('a DC offset alone is not reported as a frequency', () => {
    expect(detect(new Float32Array(N).fill(0.3))).toBeNull()
  })
})
