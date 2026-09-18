# ClearAid

A local-first, browser-based analyzer that helps hearing aid users understand which acoustic
conditions make listening difficult. All audio is processed on the device.

**Status:** Phase 0 (foundations) is in place. Audio capture and analysis are not built yet.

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
