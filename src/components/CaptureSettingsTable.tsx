import type { CaptureReport, ProcessingStatus } from '../audio/captureSettings.ts'

const STATUS_TEXT: Record<ProcessingStatus, string> = {
  honoured: '✓ As requested',
  'not-honoured': '⚠ Not honoured: measurements may be altered',
  unreported: '? Not reported by this browser',
}

function onOff(value: boolean | undefined): string {
  if (value === undefined) return 'Not reported'
  return value ? 'On' : 'Off'
}

/** Shows what the browser actually applied, not what was requested. */
export function CaptureSettingsTable({ report }: { report: CaptureReport }) {
  return (
    <section aria-labelledby="settings-heading" className="mt-10">
      <h2 id="settings-heading" className="text-xl font-semibold">
        Capture settings reported by the browser
      </h2>
      <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
        <dt className="text-stone-700">Microphone</dt>
        <dd>{report.deviceLabel}</dd>
        <dt className="text-stone-700">Sample rate</dt>
        <dd>{report.sampleRate.toLocaleString()} Hz</dd>
        <dt className="text-stone-700">Channels</dt>
        <dd>{report.channelCount ?? 'Not reported'} (analysed as mono)</dd>
      </dl>
      <table className="mt-4 w-full text-left">
        <caption className="sr-only">Browser audio processing: requested and actual</caption>
        <thead>
          <tr className="border-b border-stone-300">
            <th scope="col" className="py-2 pr-4 font-semibold">
              Processing
            </th>
            <th scope="col" className="py-2 pr-4 font-semibold">
              Requested
            </th>
            <th scope="col" className="py-2 pr-4 font-semibold">
              Actual
            </th>
            <th scope="col" className="py-2 font-semibold">
              Status
            </th>
          </tr>
        </thead>
        <tbody>
          {report.processing.map((row) => (
            <tr key={row.setting} className="border-b border-stone-200">
              <th scope="row" className="py-2 pr-4 font-normal">
                {row.label}
              </th>
              <td className="py-2 pr-4">{onOff(row.requested)}</td>
              <td className="py-2 pr-4">{onOff(row.actual)}</td>
              <td className={row.status === 'not-honoured' ? 'py-2 text-amber-800' : 'py-2'}>
                {STATUS_TEXT[row.status]}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}
