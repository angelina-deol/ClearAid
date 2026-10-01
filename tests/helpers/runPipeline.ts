import { LivePipeline } from '../../src/analysis/livePipeline.ts'
import type { SessionSummary } from '../../src/types/session.ts'

/**
 * Feeds a signal through a LivePipeline in 2,048-sample batches, the way capture does, with a
 * wall clock that advances exactly with the audio (so no interruption is ever detected).
 */
export function runPipeline(signal: Float32Array, sampleRate: number, batchSize = 2048): { pipeline: LivePipeline; summary: SessionSummary } {
  let wall = 0
  const pipeline = new LivePipeline(sampleRate, { now: () => 0, wallClock: () => wall })
  for (let start = 0; start < signal.length; start += batchSize) {
    const batch = signal.subarray(start, Math.min(signal.length, start + batchSize))
    wall = ((start + batch.length) / sampleRate) * 1000
    pipeline.push(batch, start, 0)
  }
  return { pipeline, summary: pipeline.finish() }
}
