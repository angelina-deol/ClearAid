import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SoundscapeSvg } from '../../src/components/SoundscapeSvg.tsx'
import { buildScene } from '../../src/postcard/scene.ts'
import { BAND_CENTERS, everyStateSegments, FS } from '../helpers/segments.ts'

/** The renderer only translates shapes: every shape becomes one element, nothing is added or dropped. */
const scene = buildScene({ sessionId: 'svg-test', sampleRate: FS, bandCentersHz: BAND_CENTERS, segments: everyStateSegments() })
const render = (selected: number | null = null) => renderToStaticMarkup(createElement(SoundscapeSvg, { scene, idPrefix: 'pc', selected }))

describe('SoundscapeSvg', () => {
  it('renders layers as paths with their band and stretch', () => {
    const html = renderToStaticMarkup(createElement(SoundscapeSvg, { scene, idPrefix: 'pc' }))
    expect(html).toMatch(/<path data-tag="layer" data-stretch="0" data-band="0" d="M /)
  })

  it('renders one element per scene shape', () => {
    const html = render()
    expect(html.match(/data-tag="/g)).toHaveLength(scene.shapes.length)
  })

  it('renders the same markup for the same scene', () => {
    expect(render()).toBe(render())
  })

  it('uses prefixed pattern ids for hatching, and references them', () => {
    const html = render()
    expect(html).toContain('id="pc-lost"')
    expect(html).toContain('id="pc-unmeasured"')
    expect(html).toContain('fill="url(#pc-lost)"')
    expect(html).toContain('fill="url(#pc-unmeasured)"')
  })

  it('is hidden from assistive technology (the readout and the table carry the content) and export-safe', () => {
    const html = render()
    expect(html).toMatch(/^<svg[^>]*aria-hidden="true"/)
    expect(html).not.toContain('foreignObject')
    expect(html).toContain('viewBox="0 0 1000 470"')
  })

  it('draws the selection only when a column is selected', () => {
    expect(render()).not.toContain('data-tag="selection"')
    expect(render(2)).toContain('data-tag="selection"')
  })

  it('shows the legend text', () => {
    const html = render()
    for (const label of ['Measured value (shapes between are smoothed)', 'Speech-like activity', 'No audio measured', 'Not measured', 'Some audio lost in this second', 'Clipping', 'Interruption', 'Partial second', '125 Hz', '8 kHz']) {
      expect(html).toContain(label)
    }
  })
})
