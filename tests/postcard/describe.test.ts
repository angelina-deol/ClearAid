import { describe, expect, it } from 'vitest'
import { buildColumns } from '../../src/postcard/columns.ts'
import { describeColumn, formatClock, minuteRows, speechSentence, topBands } from '../../src/postcard/describe.ts'
import { nextColumn, PAGE_STEP } from '../../src/postcard/keyboard.ts'
import { BAND_CENTERS, everyStateSegments, FS, segment } from '../helpers/segments.ts'

const columns = buildColumns(everyStateSegments(), FS)
const describeAt = (i: number) => describeColumn(columns[i], BAND_CENTERS, FS, columns.length)
const row = (i: number, name: string) => describeAt(i).rows.find((r) => r.name === name)?.value

describe('formatClock', () => {
  it('formats whole and partial seconds', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(65)).toBe('1:05')
    expect(formatClock(5.25)).toBe('0:05.25')
    expect(formatClock(3600)).toBe('60:00')
  })

  it('carries rounding into the seconds (found in the browser: 6.997 s showed as "0:06.100")', () => {
    expect(formatClock(6.997)).toBe('0:07')
    expect(formatClock(6.995)).toBe('0:07')
    expect(formatClock(59.999)).toBe('1:00')
    expect(formatClock(6.004)).toBe('0:06')
    expect(formatClock(6.05)).toBe('0:06.05')
  })
})

describe('describeColumn', () => {
  it('describes a normal second', () => {
    const d = describeAt(0)
    expect(d.heading).toBe('0:00–0:01')
    expect(row(0, 'Level (average)')).toBe('-20.0 dBFS')
    expect(row(0, 'Strongest frequency bands')).toBe('500 Hz 30%, 250 Hz 20%, 1 kHz 20%')
    expect(row(0, 'Speech-like activity')).toBe('80%')
    expect(row(0, 'Capture quality')).toBe('no problems detected')
    expect(d.announcement).toMatch(/^0:00–0:01, column 1 of 6\. level -20\.0 dBFS\. strongest 500 Hz 30%\. speech-like 80%\.$/)
  })

  it('says what is missing instead of showing 0', () => {
    expect(row(1, 'Level (average)')).toBe('not measured')
    expect(row(1, 'Strongest frequency bands')).toBe('not measured')
    expect(row(1, 'Speech-like activity')).toBe('not estimated')
    expect(row(1, 'Capture quality')).toBe('no audio was received')
  })

  it('reports loss, interruption, clipping and the partial second', () => {
    expect(row(2, 'Capture quality')).toBe('333 ms of audio lost (position within the second not recorded); the audio was interrupted here')
    expect(row(3, 'Capture quality')).toBe('clipping in 5 of 46 frames (level may be underestimated)')
    expect(row(5, 'Capture quality')).toBe('the recording ended part way through this second')
    expect(row(5, 'Level (average)')).toBe('below −90 dBFS')
    expect(describeAt(5).heading).toBe('0:05–0:05.25')
  })

  it('names binned columns', () => {
    const [bin] = buildColumns([segment(0), segment(1)], FS, 2)
    expect(describeColumn(bin, BAND_CENTERS, FS, 1).heading).toBe('0:00–0:02 (2 seconds combined)')
  })
})

describe('topBands', () => {
  it('ranks by share and breaks ties by frequency', () => {
    expect(topBands([0.5, 0.5, 0, 0, 0, 0, 0], BAND_CENTERS, 3)).toBe('125 Hz 50%, 250 Hz 50%')
    expect(topBands(null, BAND_CENTERS)).toBeNull()
    expect(topBands([0, 0, 0, 0, 0, 0, null], BAND_CENTERS)).toBeNull()
  })
})

describe('minuteRows (text alternative)', () => {
  it('has one row per minute, the last shorter', () => {
    const segments = Array.from({ length: 150 }, (_, i) => segment(i))
    const rows = minuteRows(buildColumns(segments, FS, 60), BAND_CENTERS, FS)
    expect(rows.map((r) => r.range)).toEqual(['0:00–1:00', '1:00–2:00', '2:00–2:30'])
    expect(rows[0]).toEqual({ range: '0:00–1:00', level: '-30.0 dBFS', bands: '500 Hz 30%, 250 Hz 20%', speech: '50%', quality: 'no problems detected' })
  })
})

describe('speechSentence (D61)', () => {
  it('uses the agreed wording, and says when there is no estimate', () => {
    expect(speechSentence(0.78)).toBe('Speech-like activity was detected in about 78% of the analysed audio.')
    expect(speechSentence(0)).toBe('Speech-like activity was detected in about 0% of the analysed audio.')
    expect(speechSentence(null)).toBe('Speech-like activity could not be estimated for this session.')
  })
})

describe('nextColumn (keyboard model)', () => {
  it('starts at the first column from no selection', () => {
    for (const key of ['ArrowRight', 'ArrowLeft', 'PageDown', 'PageUp', 'Home']) expect(nextColumn(key, null, 20)).toBe(0)
    expect(nextColumn('End', null, 20)).toBe(19)
  })

  it('moves by one, by a page, and to the ends, clamped', () => {
    expect(nextColumn('ArrowRight', 3, 20)).toBe(4)
    expect(nextColumn('ArrowLeft', 0, 20)).toBe(0)
    expect(nextColumn('ArrowRight', 19, 20)).toBe(19)
    expect(nextColumn('PageDown', 3, 20)).toBe(3 + PAGE_STEP)
    expect(nextColumn('PageDown', 15, 20)).toBe(19)
    expect(nextColumn('PageUp', 5, 20)).toBe(0)
    expect(nextColumn('Home', 7, 20)).toBe(0)
    expect(nextColumn('End', 7, 20)).toBe(19)
  })

  it('ignores other keys and empty soundscapes', () => {
    expect(nextColumn('Tab', 3, 20)).toBeUndefined()
    expect(nextColumn('Enter', 3, 20)).toBeUndefined()
    expect(nextColumn('ArrowRight', null, 0)).toBeUndefined()
  })
})
