# ClearAid

A local-first, browser-based tool that helps people with listening difficulties document hard
listening situations. It measures the acoustic environment, records how difficult it felt, and
produces a soundscape postcard and report to discuss with an audiologist. All audio is processed
on the device and never stored.

**Status:** Milestones M0–M5. Microphone capture with the browser's actual capture settings (M0);
a tested DSP engine for levels, spectrum, octave bands, dominant frequency and clipping (M1); a
real-time pipeline that feeds live audio through it, with live waveform, level, spectrum and band
views and counted, never silent, data loss (M2); an adaptive background-noise estimate, a
speech-like activity heuristic, one-second segments and a session summary with Leq, percentiles,
level variation and data-quality flags, including detection of interruptions in which the
browser produced no audio (M3); a review screen with an optional listening-feedback form,
sessions saved only on request in this browser's IndexedDB, a history list with a per-place
difficulty summary, reopening, autosaved edits and deletion (M4); a soundscape postcard drawn
deterministically as flowing frequency layers through the one-second measurements (smoothed only
between measured points, broken at lost audio and interruptions), inspectable by keyboard and pointer, with a
per-minute text alternative and a caption (M5). Add `?debug=capture` to the URL for timing and
capture diagnostics.

Microphone access needs a secure context: `localhost` works, but a phone on your network needs an
`https` URL (for example a Vercel preview deployment).

## Setup

Requires Node 22.13+ or 24+.

```sh
npm install
npm run dev
```

| Command | Purpose |
|---|---|
| `npm run dev` | Development server |
| `npm run check` | Lint, tests, type check and production build |
| `npm run lint` | ESLint with type-aware rules |
| `npm run typecheck` | TypeScript in strict mode |
| `npm test` / `npm run test:watch` | Vitest, once or in watch mode |
| `npm run build` / `npm run preview` | Production build, then serve it locally |

## Limitations

ClearAid is an informational accessibility tool, not a medical device. Uncalibrated microphones
cannot give absolute sound pressure levels, and the app cannot determine what a hearing aid user
actually hears.

Saved sessions live only in this browser's storage on this device: clearing site data, private
browsing or the browser evicting storage under pressure removes them, and there is no backup or
sync. A session that has not been saved is lost when the page reloads.
