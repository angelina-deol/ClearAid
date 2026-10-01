import { DBFS_FLOOR } from '../dsp/constants.ts'
import { amplitudeToDbfs } from '../dsp/rms.ts'
import type { LivePipeline } from './livePipeline.ts'

/**
 * A plain snapshot of the live state for the text panels, taken a few times per second (D41).
 * Pure: built from the pipeline, so it is testable without a browser.
 */
export interface LiveSummary {
  /** Smoothed level (dBFS); null before the first frame. */
  levelDbfs: number | null
  /** Peak of the latest frame (dBFS); null before the first frame. */
  peakDbfs: number | null
  /** Hz of the latest frame's clear peak; null if none or no frame yet. */
  dominantHz: number | null
  /** Centre frequency of the loudest available octave band (smoothed); null if silent or no frame. */
  loudestBandHz: number | null
  frames: number
  /** Audio missing from the stream (all gaps), in milliseconds. */
  lostMs: number
  gaps: number
  /** Of the lost audio, how much the worklet dropped because its pool was exhausted (ms). */
  workletDroppedMs: number
  framesWithClipping: number
  clippingRecent: boolean
  /** Mean and maximum analysis time per frame (ms); null before the first frame. */
  analysisMeanMs: number | null
  analysisMaxMs: number | null
  longTasks: number | null
  /** Audio time received so far, including lost audio (s); null before a session. */
  durationSeconds: number | null
  /** Adaptive noise-floor estimate (rolling L90, dBFS); null in the first second. */
  noiseFloorDbfs: number | null
  /** Speech-like fraction of the last complete one-second segment; null if undecided. */
  speechLastSecond: number | null
  /** Inputs of the latest speech-like decision, for the debug view. */
  speechSnrDb: number | null
  speechBandShare: number | null
  modulationDepth: number | null
  /** Confirmed interruptions (audio not produced, D51). */
  interruptions: number
}

export function summarizeLive(pipeline: LivePipeline | null, longTasks: number | null): LiveSummary {
  if (pipeline === null) {
    return {
      levelDbfs: null,
      peakDbfs: null,
      dominantHz: null,
      loudestBandHz: null,
      frames: 0,
      lostMs: 0,
      gaps: 0,
      workletDroppedMs: 0,
      framesWithClipping: 0,
      clippingRecent: false,
      analysisMeanMs: null,
      analysisMaxMs: null,
      longTasks,
      durationSeconds: null,
      noiseFloorDbfs: null,
      speechLastSecond: null,
      speechSnrDb: null,
      speechBandShare: null,
      modulationDepth: null,
      interruptions: 0,
    }
  }
  const c = pipeline.counters
  const latest = pipeline.latest
  const toMs = (samples: number) => (samples / pipeline.sampleRate) * 1000

  let loudestBandHz: number | null = null
  let loudest = -Infinity
  for (let i = 0; i < pipeline.displayBandDbfs.length; i++) {
    const db = pipeline.displayBandDbfs[i]
    // Bands at the floor carry no information: a silent frame has no loudest band.
    if (db !== null && db > loudest && db > DBFS_FLOOR) {
      loudest = db
      loudestBandHz = pipeline.analyzer.bands[i].centerHz
    }
  }

  return {
    levelDbfs: latest ? pipeline.displayLevelDbfs : null,
    peakDbfs: latest ? amplitudeToDbfs(latest.peak) : null,
    dominantHz: latest ? latest.dominantHz : null,
    loudestBandHz: latest ? loudestBandHz : null,
    frames: c.frames,
    lostMs: toMs(c.gapSamples),
    gaps: c.gaps,
    workletDroppedMs: toMs(c.droppedSamples),
    framesWithClipping: c.framesWithClipping,
    clippingRecent: pipeline.clippingRecent,
    analysisMeanMs: c.frames > 0 ? c.analysisMsTotal / c.frames : null,
    analysisMaxMs: c.frames > 0 ? c.analysisMsMax : null,
    longTasks,
    durationSeconds: pipeline.samplesReceived / pipeline.sampleRate,
    noiseFloorDbfs: pipeline.noiseFloorDbfs,
    speechLastSecond: pipeline.aggregator.lastSegment?.speechFraction ?? null,
    speechSnrDb: pipeline.latestSpeech?.snrDb ?? null,
    speechBandShare: pipeline.latestSpeech?.speechBandShare ?? null,
    modulationDepth: pipeline.latestSpeech?.modulationDepth ?? null,
    interruptions: c.interruptions,
  }
}

export const ANNOUNCEMENTS = {
  clipping: 'Clipping detected: the sound is too loud for the microphone, so measurements are distorted.',
  lost: 'Some audio was lost because the page could not keep up. The gap is recorded.',
  interrupted: 'Audio from the microphone was interrupted for a while. The interruption is recorded.',
} as const

/**
 * What a screen reader should announce when the summary changes (D41): only state changes that
 * need attention, never routine values. Returns null when there is nothing to announce.
 */
export function announcementFor(previous: LiveSummary, next: LiveSummary): string | null {
  if (next.interruptions > previous.interruptions) return ANNOUNCEMENTS.interrupted
  if (next.gaps > previous.gaps) return ANNOUNCEMENTS.lost
  if (next.clippingRecent && !previous.clippingRecent) return ANNOUNCEMENTS.clipping
  return null
}
