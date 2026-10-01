import { DBFS_FLOOR, FRAME_SIZE, HOP_SIZE } from '../dsp/constants.ts'
import { FrameAnalyzer, type FrameFeatures } from '../dsp/frameAnalyzer.ts'
import { Framer } from '../dsp/framing.ts'
import { powerToDbfs } from '../dsp/rms.ts'
import type { SessionSummary } from '../types/session.ts'
import { InterruptionDetector } from './interruptionDetector.ts'
import { RollingPercentile } from './rollingPercentile.ts'
import { SessionAggregator } from './sessionAggregator.ts'
import { SpeechActivityDetector, type SpeechFrameResult } from './speechActivity.ts'

/** Time constant of the display smoothing (D40). Measurements themselves are never smoothed. */
export const DISPLAY_SMOOTHING_SECONDS = 0.125
/** Clipping counts as "recent" (for the live warning) for this long after the last clipped frame. */
export const RECENT_CLIPPING_SECONDS = 2
/**
 * Adaptive noise floor (D47): the rolling L90 (10th percentile) of frame levels over the last
 * 10 seconds. Reported only after 1 second of frames, so the first frames are not compared with
 * a "floor" made of themselves.
 */
export const NOISE_FLOOR_WINDOW_SECONDS = 10
export const NOISE_FLOOR_PERCENTILE = 10
export const NOISE_FLOOR_MIN_SECONDS = 1

export interface PipelineCounters {
  batches: number
  frames: number
  /** Samples the worklet dropped because its buffer pool was exhausted (reported by the worklet). */
  droppedSamples: number
  /** Discontinuities in the sample stream seen by the framer, whatever the cause. */
  gaps: number
  /** Samples missing at those discontinuities. */
  gapSamples: number
  /** Buffered samples discarded at gaps because they could not complete a frame. */
  discardedSamples: number
  /** Analysis frames containing at least one clipping run. Frames overlap, see clipping.ts. */
  framesWithClipping: number
  /** Total and maximum wall time spent in analysis, for profiling (D42). */
  analysisMsTotal: number
  analysisMsMax: number
  /** Confirmed interruptions: time in which the AudioContext produced no audio (D51). */
  interruptions: number
}

export interface LivePipelineOptions {
  smoothingSeconds?: number
  /** Clock for profiling; injected so tests are deterministic. */
  now?: () => number
  /** Wall clock (ms) for interruption detection, read once per batch; injected in tests. */
  wallClock?: () => number
}

/**
 * Batches in, live measurements out. Glue between capture and the M1 DSP engine:
 * Framer → FrameAnalyzer for every frame, plus the state the live views read.
 *
 * Pure TypeScript with no browser APIs, so it runs in Node tests (and in a worker, if
 * profiling ever requires one). push() copies what it needs, so the caller may return the batch
 * buffer to the worklet as soon as push() returns.
 *
 * Display smoothing (D40) is an exponential moving average in LINEAR power, applied once per
 * analysis frame (not per animation frame), so it is deterministic:
 *   smoothed = α · smoothed + (1 − α) · current,  α = exp(−hop / (sampleRate · τ))
 * Averaging in dB would bias quiet bins upwards in noise; power is what adds physically.
 */
export class LivePipeline {
  readonly sampleRate: number
  readonly analyzer: FrameAnalyzer
  readonly counters: PipelineCounters = {
    batches: 0,
    frames: 0,
    droppedSamples: 0,
    gaps: 0,
    gapSamples: 0,
    discardedSamples: 0,
    framesWithClipping: 0,
    analysisMsTotal: 0,
    analysisMsMax: 0,
    interruptions: 0,
  }

  /** Features of the most recent frame (unsmoothed), or null before the first frame. */
  latest: FrameFeatures | null = null
  /** Increments with every analysed frame, so drawing loops can skip unchanged data. */
  version = 0
  /** Smoothed per-bin levels for the spectrum view (dBFS, length frameSize/2 + 1). */
  readonly displaySpectrumDbfs: Float64Array
  /** Smoothed octave-band levels (dBFS), in analyzer.bands order; null = unavailable band. */
  readonly displayBandDbfs: (number | null)[]
  /** Smoothed overall level (dBFS). */
  displayLevelDbfs = DBFS_FLOOR
  /** Speech-like decision and its inputs for the latest frame, or null before the first frame. */
  latestSpeech: SpeechFrameResult | null = null
  /** One-second segments and session aggregates (M3). */
  readonly aggregator: SessionAggregator
  /** Set by finish(); null while the session runs. */
  summary: SessionSummary | null = null

  private readonly framer: Framer
  private readonly alpha: number
  private readonly now: () => number
  private readonly wallClock: () => number
  private readonly noiseFloor: RollingPercentile
  private readonly noiseFloorMinFrames: number
  private readonly speech: SpeechActivityDetector
  private readonly interruptions: InterruptionDetector
  /** Stream index the next batch should start at; null before the first batch. */
  private expectedNext: number | null = null
  /** Wall-clock arrival of the first and latest batch, and the audio length of the first (ms). */
  private firstArrivalMs: number | null = null
  private lastArrivalMs = 0
  private firstBatchMs = 0
  private readonly binPower: Float64Array
  private readonly bandPower: Float64Array
  private levelPower = 0
  private smoothingStarted = false
  private streamEnd = 0
  private lastClippedSample: number | null = null

  constructor(sampleRate: number, options: LivePipelineOptions = {}) {
    const tau = options.smoothingSeconds ?? DISPLAY_SMOOTHING_SECONDS
    if (!(tau >= 0)) throw new RangeError(`smoothingSeconds must be >= 0, got ${tau}`)
    this.sampleRate = sampleRate
    this.analyzer = new FrameAnalyzer(sampleRate, FRAME_SIZE)
    this.framer = new Framer(FRAME_SIZE, HOP_SIZE, (frame, start) => this.analyzeFrame(frame, start))
    this.alpha = tau === 0 ? 0 : Math.exp(-HOP_SIZE / (sampleRate * tau))
    this.now = options.now ?? (() => performance.now())
    this.wallClock = options.wallClock ?? (() => performance.now())
    const framesPerSecond = sampleRate / HOP_SIZE
    this.noiseFloor = new RollingPercentile(
      Math.round(NOISE_FLOOR_WINDOW_SECONDS * framesPerSecond),
      NOISE_FLOOR_PERCENTILE,
    )
    this.noiseFloorMinFrames = Math.round(NOISE_FLOOR_MIN_SECONDS * framesPerSecond)
    this.speech = new SpeechActivityDetector(sampleRate, this.analyzer.bands)
    this.aggregator = new SessionAggregator(sampleRate, this.analyzer.bands)
    this.interruptions = new InterruptionDetector(sampleRate)
    const bins = FRAME_SIZE / 2 + 1
    this.binPower = new Float64Array(bins)
    this.displaySpectrumDbfs = new Float64Array(bins).fill(DBFS_FLOOR)
    this.bandPower = new Float64Array(this.analyzer.bands.length)
    this.displayBandDbfs = this.analyzer.bands.map((band) => (band.available ? DBFS_FLOOR : null))
  }

  /** Smoothing factor per analysis frame (0 = no smoothing). */
  get smoothingFactor(): number {
    return this.alpha
  }

  /** Stream index just past the newest sample received, counting dropped samples. */
  get samplesReceived(): number {
    return this.streamEnd
  }

  /** Adaptive noise-floor estimate (dBFS): rolling L90 of frame levels; null in the first second. */
  get noiseFloorDbfs(): number | null {
    return this.noiseFloor.count >= this.noiseFloorMinFrames ? this.noiseFloor.value() : null
  }

  /** True if a frame within the last RECENT_CLIPPING_SECONDS contained clipping. */
  get clippingRecent(): boolean {
    return (
      this.lastClippedSample !== null &&
      this.streamEnd - this.lastClippedSample <= RECENT_CLIPPING_SECONDS * this.sampleRate
    )
  }

  /**
   * Adds one batch. `workletDroppedSamples` is the worklet's running total (BatchMessage);
   * the matching gap in startSample is detected by the framer.
   */
  push(samples: Float32Array, startSample: number, workletDroppedSamples: number): void {
    if (this.summary !== null) throw new Error('LivePipeline: push after finish')
    this.counters.batches += 1
    this.counters.droppedSamples = workletDroppedSamples
    this.streamEnd = startSample + samples.length
    if (this.expectedNext !== null && startSample > this.expectedNext) {
      this.aggregator.addGap(this.expectedNext, startSample)
    }
    this.expectedNext = this.streamEnd
    const arrival = this.wallClock()
    if (this.firstArrivalMs === null) {
      this.firstArrivalMs = arrival
      this.firstBatchMs = (samples.length / this.sampleRate) * 1000
    }
    this.lastArrivalMs = arrival
    const interruption = this.interruptions.update(arrival, startSample, this.streamEnd)
    if (interruption) {
      this.aggregator.addInterruption(interruption)
      this.counters.interruptions += 1
    }
    this.framer.push(samples, startSample)
    this.counters.gaps = this.framer.gapCount
    this.counters.gapSamples = this.framer.gapSamples
    this.counters.discardedSamples = this.framer.discardedSamples
  }

  private analyzeFrame(frame: Float32Array, startSample: number): void {
    const t0 = this.now()
    const features = this.analyzer.analyze(frame, startSample)
    this.updateDisplay(features)
    this.latest = features
    this.noiseFloor.add(features.levelDbfs)
    this.latestSpeech = this.speech.analyze(features, this.noiseFloorDbfs)
    this.aggregator.addFrame(features, this.latestSpeech.speechLike)
    this.version += 1

    const c = this.counters
    c.frames += 1
    if (features.clipping.events > 0) {
      c.framesWithClipping += 1
      this.lastClippedSample = startSample + frame.length
    }
    const elapsed = this.now() - t0
    c.analysisMsTotal += elapsed
    if (elapsed > c.analysisMsMax) c.analysisMsMax = elapsed
  }

  /**
   * Ends the session: closes the last segment and computes the session aggregates. Idempotent.
   *
   * Wall-clock duration runs from the first audio to the last: arrival of the last batch minus
   * arrival of the first, plus the first batch's own length (it was recorded before it arrived).
   * Microphone start-up (up to 2 s with Chrome's fake device) is therefore not counted, and
   * wall-clock duration − stream duration ≈ the interruptions (D51).
   */
  finish(): SessionSummary {
    if (this.summary !== null) return this.summary
    const pending = this.interruptions.finish()
    if (pending) {
      this.aggregator.addInterruption(pending)
      this.counters.interruptions += 1
    }
    const wallClockMs =
      this.firstArrivalMs === null ? null : this.lastArrivalMs - this.firstArrivalMs + this.firstBatchMs
    this.summary = this.aggregator.finish(this.streamEnd, wallClockMs)
    return this.summary
  }

  private updateDisplay(features: FrameFeatures): void {
    // The first frame initialises the averages, so the display does not ramp up from silence.
    const a = this.smoothingStarted ? this.alpha : 0
    this.smoothingStarted = true

    const levels = this.analyzer.spectrumDbfs
    for (let k = 0; k < levels.length; k++) {
      const p = 10 ** (levels[k] / 10)
      this.binPower[k] = a * this.binPower[k] + (1 - a) * p
      this.displaySpectrumDbfs[k] = powerToDbfs(this.binPower[k])
    }

    features.bandPowers.forEach((p, i) => {
      if (p === null) return // unavailable band stays null
      this.bandPower[i] = a * this.bandPower[i] + (1 - a) * p
      this.displayBandDbfs[i] = powerToDbfs(this.bandPower[i])
    })

    this.levelPower = a * this.levelPower + (1 - a) * features.rms * features.rms
    this.displayLevelDbfs = powerToDbfs(this.levelPower)
  }
}
