# ClearAid

A local-first, browser-based tool that helps people with listening difficulties document hard
listening situations. It measures the acoustic environment, records how difficult it felt, and
produces a soundscape postcard and report to discuss with an audiologist. All audio is processed
on the device and never stored.

**Status:** Milestones M0–M1. Microphone capture, a live waveform and the browser's actual capture
settings (M0); a DSP engine for levels, spectrum, octave bands, dominant frequency and clipping,
tested on synthetic signals but not yet connected to live audio (M1).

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
