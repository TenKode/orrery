# ORRERY

A fictional classified mainframe operating system that runs entirely in the browser: cinematic interactive fiction, not a hacking tool.

Everything here is invented and simulated locally. The site makes no network requests beyond loading its own assets, collects nothing, and touches no real system. A test enforces that.

## Running it

```sh
npm install
npm run dev          # http://localhost:5173
npm run check        # typecheck + lint + unit tests
npm run test:e2e     # browser tests (builds, serves on :4173, drives Chrome)
npm run build        # static site in dist/
```

Browser tests use the system Chrome at `/usr/bin/google-chrome`; set `CHROME_PATH` to use another binary.

## Architecture

```
src/
  engine/   the simulation: fixed 250 ms tick, seeded RNG, subsystems, NVRAM persistence. No React, no DOM.
  os/       the operating system shell: host wiring, window manager, desktop, CRT layer, shortcuts.
  apps/     applications, one folder each, registered in apps/index.ts. Apps never import each other.
  ui/       presentation primitives (meters, fields, glyphs, sparklines). Depend on nothing but React.
  mobile/   the handheld (narrow screen) shell.
  styles/   tokens and base CSS.
```

Rules that keep the fiction consistent:

- **One simulation.** Apps read engine state through `useSim(selector)` and change it only by dispatching intents. Nothing invents its own numbers.
- **Deterministic.** The world is a pure function of the operator's seed and the tick count. Replaying 30 minutes after the tab was hidden produces the same result as living through it.
- **Persistence is defensive.** `orrery.nvram` is versioned and checksummed. A damaged record is backed up, the operator identity salvaged if it still validates, and the event is reported in the kernel log rather than crashing.

These boundaries are checked by `src/architecture.test.ts` and ESLint rules.

## Deploying

ORRERY is a static site on Cloudflare Pages. It has no server, no API and no secrets; every page load is self-contained.

Connect the repository once in the Cloudflare dashboard (Workers & Pages, Create, Pages, Connect to Git) with:

| Setting | Value |
| --- | --- |
| Framework preset | None |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Node version | from `.node-version` (22) |

Every push to `main` then deploys, and every other branch gets a preview URL.

Cloudflare's Create screen now starts with Workers, which asks for a build command and a deploy command instead of an output directory. That works too: `wrangler.jsonc` tells it to serve `dist` as static files. Use build command `npm run build` and deploy command `npx wrangler deploy`. `_headers` applies either way.

`public/_headers` ships with the build. Its Content-Security-Policy lets the page load only its own files and connect to nothing (`connect-src 'none'`), so the simulation cannot reach any real system even by mistake. It also sets `noindex`, long-lived caching for hashed assets, and denies camera, microphone and location.

To deploy by hand instead: `npx wrangler pages deploy dist --project-name orrery`.

See `DEVLOG.md` for progress by phase.
