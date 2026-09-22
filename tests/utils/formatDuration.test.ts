import { expect, test } from 'vitest'
import { formatDuration } from '../../src/utils/formatDuration.ts'

test.each<[number, string]>([
  [0, '0:00'],
  [0.999, '0:00'],
  [59.999, '0:59'],
  [60, '1:00'],
  [3599, '59:59'],
  [3600, '1:00:00'],
  [3661, '1:01:01'],
  [-5, '0:00'],
  [Number.NaN, '0:00'],
  [Number.POSITIVE_INFINITY, '0:00'],
])('formatDuration(%s) = %s', (seconds, expected) => {
  expect(formatDuration(seconds)).toBe(expected)
})
