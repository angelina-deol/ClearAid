/** Keyboard model of the soundscape (PRD §6.2): one tab stop with a roving selection. */

/** Columns moved by PageUp / PageDown. */
export const PAGE_STEP = 10

/** Next selected column for a key, or undefined if the key is not ours. Exported for tests. */
export function nextColumn(key: string, current: number | null, count: number): number | undefined {
  if (count === 0) return undefined
  const from = current ?? -1
  const clamp = (i: number) => Math.min(count - 1, Math.max(0, i))
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown':
      return clamp(current === null ? 0 : from + 1)
    case 'ArrowLeft':
    case 'ArrowUp':
      return clamp(current === null ? 0 : from - 1)
    case 'PageDown':
      return clamp(current === null ? 0 : from + PAGE_STEP)
    case 'PageUp':
      return clamp(current === null ? 0 : from - PAGE_STEP)
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return undefined
  }
}
