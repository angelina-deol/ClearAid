import { FRAME_SIZE } from '../dsp/constants.ts'
import type { FrameFeatures } from '../dsp/frameAnalyzer.ts'
import { bandShares, type FrequencyBand } from '../dsp/frequencyBands.ts'
import { amplitudeToDbfs, powerToDbfs } from '../dsp/rms.ts'
import {
  FEATURE_ALGORITHM_VERSION,
  type Segment,
  type SessionSummary,
} from '../types/session.ts'
import type { Interruption } from './interruptionDetector.ts'
import { LevelHistogram } from './levelHistogram.ts'

/**
 * Running sums for one segment or for the whole session. Levels are summed as power (Leq), band
 * powers are summed and normalised at the end, never averaged in dB (PRD §5 F2).
 */
class Accumulator {
  frames = 0
  powerSum = 0
  peak = 0
  clippedFrames = 0
  /** Frames without clipping: the only ones used for band shares and dominant frequency (D50). */
  unclippedFrames = 0
  readonly bandPowerSums: (number | null)[]
  tonalFrames = 0
  speechDecided = 0
  speechFrames = 0

  constructor(bands: FrequencyBand[]) {
    this.bandPowerSums = bands.map((b) => (b.available ? 0 : null))
  }

  add(f: FrameFeatures, speechLike: boolean | null): void {
    this.frames += 1
    this.powerSum += f.rms * f.rms
    if (f.peak > this.peak) this.peak = f.peak
    if (speechLike !== null) {
      this.speechDecided += 1
      if (speechLike) this.speechFrames += 1
    }
    if (f.clipping.events > 0) {
      this.clippedFrames += 1
      return
    }
    this.unclippedFrames += 1
    for (let i = 0; i < f.bandPowers.length; i++) {
      const p = f.bandPowers[i]
      const sum = this.bandPowerSums[i]
      if (p !== null && sum !== null) this.bandPowerSums[i] = sum + p
    }
    if (f.dominantHz !== null) this.tonalFrames += 1
  }

  leq(): number | null {
    return this.frames > 0 ? powerToDbfs(this.powerSum / this.frames) : null
  }

  peakDbfs(): number | null {
    return this.frames > 0 ? amplitudeToDbfs(this.peak) : null
  }

  speechFraction(): number | null {
    return this.speechDecided > 0 ? this.speechFrames / this.speechDecided : null
  }

  tonalFraction(): number | null {
    return this.unclippedFrames > 0 ? this.tonalFrames / this.unclippedFrames : null
  }
}

interface OpenSegment {
  acc: Accumulator
  dominant: number[]
  gapSamples: number
  interrupted: boolean
}

/**
 * Turns analysed frames into one-second segments and session aggregates (PRD §5 F2, D49–D51).
 * Pure TypeScript. Frames must arrive in stream order, which the framer guarantees.
 *
 * Segments are closed as soon as a frame belongs to a later one; finish() closes the rest and
 * marks the last one partial if the stream ends mid-second. Segments with no frames (inside a
 * long gap) still exist, with null measurements and their gap recorded.
 */
export class SessionAggregator {
  readonly sampleRate: number
  readonly bands: FrequencyBand[]
  /** Closed segments, in order; segments[k].index === k. */
  readonly segments: Segment[] = []

  private readonly open = new Map<number, OpenSegment>()
  private readonly session: Accumulator
  private readonly histogram = new LevelHistogram()
  /** Dominant-frequency frames per octave band (unclipped frames only). */
  private readonly dominantBandCounts: number[]
  private readonly interruptions: Interruption[] = []
  private gaps = 0
  private gapSamples = 0
  private finished = false

  constructor(sampleRate: number, bands: FrequencyBand[]) {
    if (!(sampleRate > 0)) throw new RangeError(`sampleRate must be positive, got ${sampleRate}`)
    this.sampleRate = sampleRate
    this.bands = bands
    this.session = new Accumulator(bands)
    this.dominantBandCounts = bands.map(() => 0)
  }

  /** The most recently closed segment (the last complete second), or null. */
  get lastSegment(): Segment | null {
    return this.segments.length > 0 ? this.segments[this.segments.length - 1] : null
  }

  segmentOf(sample: number): number {
    return Math.floor(sample / this.sampleRate)
  }

  addFrame(features: FrameFeatures, speechLike: boolean | null): void {
    this.assertOpen()
    const k = this.segmentOf(features.startSample + FRAME_SIZE / 2)
    this.closeBefore(k)
    const seg = this.openSegment(k)
    seg.acc.add(features, speechLike)
    this.session.add(features, speechLike)
    this.histogram.add(features.levelDbfs)
    const hz = features.dominantHz
    if (features.clipping.events === 0 && hz !== null) {
      seg.dominant.push(hz)
      const band = this.bands.findIndex((b) => b.available && hz >= b.lowHz && hz < b.highHz)
      if (band >= 0) this.dominantBandCounts[band] += 1
    }
  }

  /** Samples [from, to) are missing from the stream. */
  addGap(from: number, to: number): void {
    this.assertOpen()
    if (!(to > from)) return
    this.gaps += 1
    this.gapSamples += to - from
    for (let k = this.segmentOf(from); k <= this.segmentOf(to - 1); k++) {
      const overlap =
        Math.min(to, (k + 1) * this.sampleRate) - Math.max(from, k * this.sampleRate)
      const closed = this.segments[k]
      if (closed) closed.quality.gapSamples += overlap
      else this.openSegment(k).gapSamples += overlap
    }
  }

  /** Interruptions are confirmed about a second late, so their segment may already be closed. */
  addInterruption(interruption: Interruption): void {
    this.assertOpen()
    this.interruptions.push(interruption)
    const k = this.segmentOf(interruption.atSample)
    const closed = this.segments[k]
    if (closed) closed.quality.interrupted = true
    else this.openSegment(k).interrupted = true
  }

  /** Closes every segment up to endSample and returns the session aggregates. */
  finish(endSample: number, wallClockMs: number | null): SessionSummary {
    this.assertOpen()
    const count = endSample > 0 ? Math.ceil(endSample / this.sampleRate) : 0
    this.closeBefore(count, endSample)
    this.finished = true

    const s = this.session
    const l10 = this.histogram.percentile(90)
    const l50 = this.histogram.percentile(50)
    const l90 = this.histogram.percentile(10)
    let dominantBand = -1
    this.dominantBandCounts.forEach((n, i) => {
      if (n > 0 && (dominantBand < 0 || n > this.dominantBandCounts[dominantBand])) dominantBand = i
    })
    const interruptedMs = this.interruptions.reduce((sum, i) => sum + i.durationMs, 0)
    const last = this.lastSegment

    return {
      featureAlgorithmVersion: FEATURE_ALGORITHM_VERSION,
      sampleRate: this.sampleRate,
      wallClockMs,
      streamSeconds: endSample / this.sampleRate,
      receivedSeconds: (endSample - this.gapSamples) / this.sampleRate,
      frames: s.frames,
      segments: this.segments.length,
      partialFinalSegment: last !== null && last.quality.partial,
      leqDbfs: s.leq(),
      peakDbfs: s.peakDbfs(),
      l10Dbfs: l10,
      l50Dbfs: l50,
      l90Dbfs: l90,
      levelVariationDb: l10 !== null && l90 !== null ? l10 - l90 : null,
      bandCentersHz: this.bands.map((b) => b.centerHz),
      bandShares: s.unclippedFrames > 0 ? bandShares(s.bandPowerSums) : null,
      speechFraction: s.speechFraction(),
      tonalFraction: s.tonalFraction(),
      dominantBandHz: dominantBand >= 0 ? this.bands[dominantBand].centerHz : null,
      quality: {
        lostMs: (this.gapSamples / this.sampleRate) * 1000,
        gaps: this.gaps,
        clippedFrames: s.clippedFrames,
        clippedFrameFraction: s.frames > 0 ? s.clippedFrames / s.frames : null,
        interruptions: [...this.interruptions],
        interruptedMs,
      },
    }
  }

  private openSegment(k: number): OpenSegment {
    let seg = this.open.get(k)
    if (!seg) {
      seg = { acc: new Accumulator(this.bands), dominant: [], gapSamples: 0, interrupted: false }
      this.open.set(k, seg)
    }
    return seg
  }

  /** Closes segments segments.length … end − 1, in order. */
  private closeBefore(end: number, endSample?: number): void {
    for (let k = this.segments.length; k < end; k++) {
      const seg = this.openSegment(k)
      this.open.delete(k)
      const start = k * this.sampleRate
      const full = this.sampleRate
      const duration = endSample === undefined ? full : Math.min(full, endSample - start)
      const acc = seg.acc
      this.segments.push({
        index: k,
        startSample: start,
        durationSamples: duration,
        frames: acc.frames,
        leqDbfs: acc.leq(),
        peakDbfs: acc.peakDbfs(),
        bandShares: acc.unclippedFrames > 0 ? bandShares(acc.bandPowerSums) : null,
        speechFraction: acc.speechFraction(),
        dominantHz: median(seg.dominant),
        tonalFraction: acc.tonalFraction(),
        quality: {
          partial: duration < full,
          gapSamples: seg.gapSamples,
          clippedFrames: acc.clippedFrames,
          interrupted: seg.interrupted,
        },
      })
    }
  }

  private assertOpen(): void {
    if (this.finished) throw new Error('SessionAggregator: session already finished')
  }
}

function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}
