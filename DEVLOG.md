# Development log

## Phase 1: Foundation (2026-12-15)

**Built**

- Vite + React 19 + TypeScript (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`). Runtime dependencies: React, Zustand, JetBrains Mono.
- Engine: fixed 250 ms tick, mulberry32 RNG held in state, value noise for smooth metrics. Host CPU (16 cores), memory, integrity, and a kernel log whose lines describe the real state. One minute of history is pre-rolled so graphs are full at connection.
- Engine clock: real time to whole ticks; pauses while the tab is hidden and replays up to 30 minutes on return, logged in-fiction.
- Operator IDs (`OQC-KV-417-08`) with ISO 7064 mod 97 check digits.
- NVRAM persistence: versioned, checksummed, field-by-field validation, backup and salvage of damaged records, in-memory fallback when storage is refused, debounced writes, flush on hide and unload. A hand-edited record is accepted but flagged (`sys.nvram-tampered`) for later story consequences.
- Window manager: pure model (open, focus, cascade, clamp, snap, cycle, min/max, layout round-trip) with a Zustand store. Pointer drag and 8-way resize write straight to the DOM and commit on release. Edge snapping with preview. Layout persists.
- Desktop: system bar (identity, clearance, focused task, LNK/NVR/INT lights, CPU load, local and UTC clocks, fullscreen), taskbar (windows with PIDs, uptime, session, memory), RUN menu with clearance gating and shortcut reference, wireframe orrery wallpaper driven by sim time.
- CRT overlay in WebGL: scanlines, grain, refresh band, mains flicker, vignette that deepens in fullscreen. Static and off modes; CSS fallback without WebGL; honours reduced motion.
- Apps: Session (sysstat), Kernel Log (klogd), Config (sysconf, display settings, NVRAM view, purge with typed confirmation).
- Per-window fault isolation: a crashing app shows a process fault with restart instead of taking down the OS.
- Narrow screens get an in-fiction handheld placeholder; the touch terminal arrives in Phase 2.

**Tests**

- 54 unit and architecture tests, including: RNG, operator IDs, engine determinism across batching, invariants over a simulated 24 hours, clock pause/replay, persistence round trip, nine kinds of corrupted record, tampering, storage that throws, purge, window model.
- Architecture tests: engine and ui isolation, apps never import each other, os reaches apps only via the registry, no network calls in source.
- 7 browser tests (Playwright, Chrome): first link, drag + persistence across reload, minimum size, keyboard launch/close, edge snap, corrupted-record recovery, no foreign network requests.

**Found and fixed during visual review**

- Windows are not hit-testable during their 150 ms draw-in (clip-path); browser tests now wait for animations.
- First-run windows overlapped at the centre; they now open in a deliberate arrangement.
- Empty sparkline and log on first link; fixed by pre-rolling history.
- Purge button used red; red is reserved for critical security states, so it is now a double-ruled monochrome control.

**Next: Phase 2**, the first five minutes: boot sequence, terminal and filesystem, clearance progression, archive.
