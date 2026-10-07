/**
 * Seeded pseudo-random numbers for the postcard's decoration (PRD §6.1: no unseeded randomness).
 * The same key always gives the same sequence, in every browser, so the same session always gives
 * the same scene. Not for anything security-related.
 */

/** FNV-1a: a fast, well-spread 32-bit hash of a string, used to turn a key into a seed. */
export function hashString(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** mulberry32: a small 32-bit generator with good statistical quality. Returns numbers in [0, 1). */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
