import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { describeColumn } from '../postcard/describe.ts'
import { nextColumn, PAGE_STEP } from '../postcard/keyboard.ts'
import type { Scene } from '../postcard/scene.ts'
import { SoundscapeSvg } from './SoundscapeSvg.tsx'

/** Wait after the last key press before announcing, so holding an arrow announces once. */
export const ANNOUNCE_DELAY_MS = 300
export interface SoundscapeProps {
  scene: Scene
  sampleRate: number
}

/**
 * The interactive soundscape (PRD §6.2): one tab stop with a roving selection. Arrow keys move one
 * column, PageUp/PageDown ten, Home/End to the ends; pointer hover and click select too. The
 * selection is always shown as text below, and announced through a polite live region after
 * keyboard moves settle (pointer moves update the text only: hovering should not talk).
 */
export function Soundscape({ scene, sampleRate }: SoundscapeProps) {
  const id = useId()
  const [selected, setSelected] = useState<number | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const count = scene.columns.length

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    [],
  )

  const describe = (index: number) => describeColumn(scene.columns[index], scene.bandCentersHz, sampleRate, count)

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = nextColumn(e.key, selected, count)
    if (next === undefined) return
    e.preventDefault()
    setSelected(next)
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = setTimeout(() => setAnnouncement(describe(next).announcement), ANNOUNCE_DELAY_MS)
  }

  const columnAt = (e: PointerEvent<HTMLDivElement>): number | null => {
    const box = e.currentTarget.getBoundingClientRect()
    if (box.width === 0) return null
    const x = ((e.clientX - box.left) / box.width) * scene.width
    const hit = scene.columns.find((c) => x >= c.x && x < c.x + c.w)
    return hit ? hit.index : null
  }
  const onPointer = (e: PointerEvent<HTMLDivElement>) => {
    const hit = columnAt(e)
    if (hit !== null) setSelected(hit)
  }

  const description = selected === null ? null : describe(selected)
  const binNote =
    scene.binSeconds > 1 ? ` Each column combines ${scene.binSeconds} seconds, because the session is longer than four minutes.` : ''

  return (
    <div>
      <div
        tabIndex={count > 0 ? 0 : undefined}
        role="group"
        aria-roledescription="soundscape"
        aria-label={`Soundscape over time, ${count} columns`}
        aria-describedby={`${id}-help`}
        onKeyDown={onKeyDown}
        onPointerMove={onPointer}
        onPointerDown={onPointer}
        className="cursor-crosshair rounded-md focus-visible:outline-3 focus-visible:outline-offset-4 focus-visible:outline-teal-700"
        data-soundscape
      >
        <SoundscapeSvg scene={scene} idPrefix={`${id}-svg`} selected={selected} className="block h-auto w-full" />
      </div>
      <p id={`${id}-help`} className="mt-2 text-base text-stone-600">
        Select a moment with the arrow keys (Page Up and Page Down jump {PAGE_STEP} columns, Home and End go to the ends), or
        point at the soundscape.{binNote}
      </p>
      <div className="mt-2 rounded-md border border-stone-300 bg-white p-3" data-readout>
        {description === null ? (
          <p className="text-stone-700">No moment selected.</p>
        ) : (
          <>
            <p className="font-semibold">{description.heading}</p>
            <dl className="mt-1">
              {description.rows.map((row) => (
                <div key={row.name} className="flex flex-wrap justify-between gap-x-4 border-b border-stone-200 py-1 last:border-0">
                  <dt className="text-stone-700">{row.name}</dt>
                  <dd className="text-right tabular-nums">{row.value}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </div>
      <p role="status" className="sr-only" data-announcement>
        {announcement}
      </p>
    </div>
  )
}
