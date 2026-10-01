import type { SessionSummary } from '../types/session.ts'
import { formatHz, formatPercent } from '../utils/format.ts'
import { sessionSummaryRows, type SummaryRow } from './sessionSummaryRows.ts'

function Rows({ rows }: { rows: SummaryRow[] }) {
  return (
    <dl>
      {rows.map((row) => (
        <div key={row.metric} className="flex justify-between gap-4 border-b border-stone-200 py-1.5">
          <dt className="text-stone-700">{row.name}</dt>
          <dd data-summary={row.metric} className="text-right text-stone-900 tabular-nums">
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/**
 * Plain-text session summary shown after a session ends (M3). The designed review screen comes
 * with M4 and M5; this view exists so the aggregates can be checked by hand.
 */
export function SessionSummaryView({ summary }: { summary: SessionSummary }) {
  const { sound, quality } = sessionSummaryRows(summary)
  return (
    <section aria-labelledby="summary-heading" className="mt-8 rounded-lg border border-stone-300 bg-white p-4">
      <h2 id="summary-heading" className="text-xl font-semibold">
        Session summary
      </h2>
      <p className="mt-1 text-base text-stone-600">
        Not saved: it is replaced when you start a new session.
      </p>

      <div className="mt-3 grid gap-x-10 sm:grid-cols-2">
        <div>
          <h3 className="font-semibold">Sound</h3>
          <Rows rows={sound} />
        </div>
        <div>
          <h3 className="font-semibold">Duration and data quality</h3>
          <Rows rows={quality} />
        </div>
      </div>

      <h3 className="mt-4 font-semibold">Share of energy by octave band</h3>
      {summary.bandShares === null ? (
        <p className="mt-1">Not available: no unclipped sound was measured.</p>
      ) : (
        <table className="mt-1 w-full text-left">
          <thead>
            <tr>
              {summary.bandCentersHz.map((hz) => (
                <th key={hz} scope="col" className="pr-2 font-normal text-stone-700">
                  {formatHz(hz)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {summary.bandShares.map((share, i) => (
                <td key={summary.bandCentersHz[i]} data-summary={`band-${summary.bandCentersHz[i]}`} className="pr-2 font-mono">
                  {share === null ? 'n/a' : formatPercent(share)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      )}

      <p className="mt-4 text-base text-stone-600">
        Levels are relative to the microphone's digital full scale (dBFS), not calibrated sound
        pressure, and are averaged as energy. The background is an estimate: the level exceeded
        90% of the time. Speech-like activity is a heuristic based on loudness, spectrum and
        rhythm: it does not recognise speakers or measure how well speech can be understood, and
        sounds switched on and off at a syllable-like rate can count as speech-like. Clipped audio
        is left out of the band shares and tone figures.
      </p>
    </section>
  )
}
