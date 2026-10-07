import { IDBFactory } from 'fake-indexeddb'
import type { FinishedSession } from '../../src/storage/schema.ts'
import { runFixture } from './fixtureSession.ts'

/**
 * A fresh, empty in-memory IndexedDB for each test. `fake-indexeddb/auto` (imported by the test
 * file) installs the IDB globals idb needs; replacing `indexedDB` gives every test its own databases.
 */
export function freshIndexedDb(): void {
  globalThis.indexedDB = new IDBFactory()
}

/** A real finished session: the M3 fixture's summary and segments, with a known start time. */
export function finishedFixture(startedAt = '2026-10-01T18:30:00.000Z'): FinishedSession {
  const { pipeline, summary } = runFixture()
  return {
    id: crypto.randomUUID(),
    startedAt,
    stopReason: 'user',
    capture: {
      sampleRate: summary.sampleRate,
      channelCount: 1,
      processing: [{ setting: 'echoCancellation', requested: false, actual: false }],
    },
    summary,
    segments: pipeline.aggregator.segments,
  }
}
