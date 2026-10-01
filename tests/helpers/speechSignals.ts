/**
 * Synthetic signals for testing the speech-like heuristic (PRD §11: "synthetic mixtures for
 * testing the limitations of speech-like activity heuristics"). None of this is real speech:
 * it imitates the two properties the heuristic looks at, a speech-like spectrum and a syllable
 * rhythm, so the tests show exactly which properties trigger it and which do not.
 * Deterministic: every generator takes a seed.
 */
import { mulberry32 } from './signals.ts'

/** Rough vowel-like spectral envelope: formant peaks near 500, 1,500 and 2,500 Hz. */
export function formantEnvelope(f: number): number {
  return (
    Math.exp(-(((f - 500) / 250) ** 2)) +
    0.6 * Math.exp(-(((f - 1500) / 350) ** 2)) +
    0.3 * Math.exp(-(((f - 2500) / 450) ** 2)) +
    0.05
  )
}

/**
 * Syllable gate in [0, 1]: "on" stretches of 120–220 ms and pauses of 60–160 ms (about 4
 * syllables per second), with 20 ms raised-cosine ramps so the switching itself adds no clicks.
 * Also returns which syllable each sample belongs to (−1 in pauses), for per-syllable pitch.
 */
export function syllableGate(length: number, sampleRate: number, seed: number): { gate: Float32Array; syllable: Int32Array } {
  const rand = mulberry32(seed)
  const gate = new Float32Array(length)
  const syllable = new Int32Array(length).fill(-1)
  const ramp = Math.round(0.02 * sampleRate)
  let n = 0
  let index = 0
  while (n < length) {
    const on = Math.round((0.12 + 0.1 * rand()) * sampleRate)
    const off = Math.round((0.06 + 0.1 * rand()) * sampleRate)
    for (let i = 0; i < on && n + i < length; i++) {
      const edge = Math.min(i, on - 1 - i)
      gate[n + i] = edge >= ramp ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * edge) / ramp)
      syllable[n + i] = index
    }
    n += on + off
    index += 1
  }
  return { gate, syllable }
}

/** Scales a signal in place to the given RMS level (dBFS). */
export function normalize(signal: Float32Array, levelDbfs: number): Float32Array {
  let sum = 0
  for (const v of signal) sum += v * v
  const rms = Math.sqrt(sum / signal.length)
  const gain = rms > 0 ? 10 ** (levelDbfs / 20) / rms : 0
  for (let i = 0; i < signal.length; i++) signal[i] *= gain
  return signal
}

/**
 * "Speech": a harmonic series (pitch 110–160 Hz, new pitch per syllable) shaped by the formant
 * envelope and switched by the syllable gate.
 */
export function syntheticSpeech(length: number, sampleRate: number, seed: number, levelDbfs = -26): Float32Array {
  const rand = mulberry32(seed ^ 0x9e3779b9)
  const { gate, syllable } = syllableGate(length, sampleRate, seed)
  const out = new Float32Array(length)
  let current = -2
  let f0 = 130
  let phases: number[] = []
  for (let n = 0; n < length; n++) {
    const s = syllable[n]
    if (s < 0) continue
    if (s !== current) {
      current = s
      f0 = 110 + 50 * rand()
      phases = Array.from({ length: Math.floor(4000 / f0) }, () => 2 * Math.PI * rand())
    }
    let v = 0
    const t = n / sampleRate
    for (let h = 1; h <= phases.length; h++) {
      const f = h * f0
      v += formantEnvelope(f) * Math.sin(2 * Math.PI * f * t + phases[h - 1])
    }
    out[n] = gate[n] * v
  }
  return normalize(out, levelDbfs)
}

/**
 * Steady noise with the same spectral envelope as the synthetic speech ("speech-shaped noise",
 * as used in audiology): random-phase sinusoids every 20 Hz from 100 Hz to 4 kHz, offset by a
 * seeded fraction so they are not harmonics of one pitch.
 */
export function speechShapedNoise(length: number, sampleRate: number, seed: number, levelDbfs = -26): Float32Array {
  const rand = mulberry32(seed)
  const out = new Float32Array(length)
  for (let f = 100 + 20 * rand(); f < 4000; f += 20) {
    const a = formantEnvelope(f)
    const phase = 2 * Math.PI * rand()
    const w = (2 * Math.PI * f) / sampleRate
    for (let n = 0; n < length; n++) out[n] += a * Math.sin(w * n + phase)
  }
  return normalize(out, levelDbfs)
}

/** Multiplies a signal by a syllable gate: steady sound switched on and off at a syllable rate. */
export function gated(signal: Float32Array, sampleRate: number, seed: number, levelDbfs = -26): Float32Array {
  const { gate } = syllableGate(signal.length, sampleRate, seed)
  const out = new Float32Array(signal.length)
  for (let i = 0; i < out.length; i++) out[i] = signal[i] * gate[i]
  return normalize(out, levelDbfs)
}

/** Several independent synthetic talkers mixed: crowd babble. */
export function babble(length: number, sampleRate: number, talkers: number, seed: number, levelDbfs = -26): Float32Array {
  const out = new Float32Array(length)
  for (let t = 0; t < talkers; t++) {
    const talker = syntheticSpeech(length, sampleRate, seed + 101 * t, -26)
    for (let i = 0; i < length; i++) out[i] += talker[i]
  }
  return normalize(out, levelDbfs)
}

/** Adds noise to speech at a given speech-to-noise ratio (dB), both measured over the whole signal. */
export function atSnr(speech: Float32Array, noise: Float32Array, snrDb: number, levelDbfs = -26): Float32Array {
  const s = normalize(Float32Array.from(speech), levelDbfs)
  const n = normalize(Float32Array.from(noise), levelDbfs - snrDb)
  const out = new Float32Array(s.length)
  for (let i = 0; i < out.length; i++) out[i] = s[i] + n[i]
  return out
}
