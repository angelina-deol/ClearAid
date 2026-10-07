import type { DBSchema } from 'idb'
import type { StopReason } from '../audio/capture.ts'
import type { CaptureReport, ProcessingSetting } from '../audio/captureSettings.ts'
import type { Feedback } from '../types/feedback.ts'
import type { Segment, SessionSummary } from '../types/session.ts'

/**
 * Local persistence layout (PRD §5 F7, D55–D57).
 *
 * Two versions are kept separately:
 * - DB_VERSION is IndexedDB's own version: it changes only when object stores or indexes change,
 *   and the browser runs `upgrade` (db.ts) when it rises.
 * - SESSION_SCHEMA_VERSION is the shape of a stored session record. It changes when fields are
 *   added or change meaning; old records are upgraded when read (migrate.ts), not rewritten.
 */
export const DB_NAME = 'clearaid'
export const DB_VERSION = 1
export const SESSION_SCHEMA_VERSION = 2

/** Longest postcard caption, in characters: a line or two on the card. */
export const CAPTION_MAX_LENGTH = 280

/**
 * How the session was captured, without anything that identifies the device: the device label
 * from CaptureReport is deliberately not stored (it can contain a person's name, e.g. "Sam's AirPods").
 */
export interface CaptureConfig {
  sampleRate: number
  channelCount: number | null
  processing: { setting: ProcessingSetting; requested: boolean; actual: boolean | null }[]
}

/** One saved session, without its one-second segments (those are in the `segments` store). */
export interface SessionRecord {
  schemaVersion: number
  /**
   * Random, local to this device (crypto.randomUUID): it says nothing about the person. Assigned
   * when the session ends, so the postcard's seeded decoration is the same before and after saving.
   */
  id: string
  /** When capture started, ISO 8601 in UTC. */
  startedAt: string
  /** When the session was first saved, ISO 8601 in UTC. */
  savedAt: string
  /** Last time anything in the record changed, ISO 8601 in UTC. */
  updatedAt: string
  stopReason: StopReason
  capture: CaptureConfig
  summary: SessionSummary
  feedback: Feedback
  /** Short user text on the postcard front (since schema version 2); null when empty. */
  caption: string | null
}

/** The parts of a saved session the user can edit after saving. */
export interface EditableDetails {
  feedback: Feedback
  caption: string | null
}

export interface SegmentsRecord {
  sessionId: string
  segments: Segment[]
}

/**
 * Types for `idb`. Values are what we write; what we read may be older or damaged, so reads go
 * through migrateSessionRecord before use.
 */
export interface ClearAidDB extends DBSchema {
  sessions: { key: string; value: SessionRecord }
  segments: { key: string; value: SegmentsRecord }
}

/** What a finished capture hands to the review screen; becomes a SessionRecord when saved. */
export interface FinishedSession {
  /** The id the session keeps when saved (see SessionRecord.id). */
  id: string
  startedAt: string
  stopReason: StopReason
  capture: CaptureConfig
  summary: SessionSummary
  segments: Segment[]
}

export function toCaptureConfig(report: CaptureReport): CaptureConfig {
  return {
    sampleRate: report.sampleRate,
    channelCount: report.channelCount ?? null,
    processing: report.processing.map((p) => ({
      setting: p.setting,
      requested: p.requested,
      actual: p.actual ?? null,
    })),
  }
}
