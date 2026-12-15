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

## Phase 2: The first five minutes (2026-12-15)

**Built**

- Boot sequence on one timeline: memory walk, module load (clk2d discarded, a WARDEN line that glitches past), encrypted channel, operator identification with a seeded fingerprint, stamp, link. About 25 s on first contact or after a recovered record; a short boot for returning operators. Any key skips to identification, then to the desktop. `?noboot` skips it for tests.
- Shell as a pure function of input and environment, returning lines, intents for the engine, and UI effects. About 30 commands: the documented set (help, man, ls, cd, cat, sysinfo, clearance, archive, open, reboot and more), gated stubs for `connect`, `trace`, `decrypt` and `override`, and undocumented ones for the curious. Tokenizer with quotes, tab completion for commands, paths, apps and case numbers.
- Virtual filesystem built from content: `/etc`, the operator's home and a handover note from the previous occupant, a sealed `/home/mreyes`, `/ledger` with every case as a file, hidden directories, a corrupted core dump that reads the same every time, and a boot log containing a line stamped eleven seconds in the future.
- Archive (ledgerd): 15 cases across 9 types. Search, type filters, read markers, references with a back trail. Redactions are resolved before render, so text above the operator's clearance never reaches the DOM. Sealed cases show a red denial stamp, and every denial is logged by AXIOM.
- Clearance progression: C2 ASH is earned by reading specific material, then requested. AXIOM reviews take about 20 s and re-check the criteria when they close.
- Terminal: streamed output, 1000-line scrollback, persistent history, Up/Down, Tab, Ctrl+L/C/U, a cursor that stutters when integrity drops. Several terminals can run at once.
- Mobile: a dedicated handheld terminal with a verb bar and HIST/TAB/RUN keys. The shell knows the console width, so wide layouts such as `sysinfo` fold into a single column.

**Tests**

- 69 unit tests (15 new for the shell), including a proof that C2 is reachable from a fresh record through the shell alone, review re-checking, redaction safety, corrupted-file determinism, completion, and garbage input.
- 12 browser tests (5 new): full boot and skip, returning short boot, terminal history and completion, earning ASH end to end, archive denial and logging. Two consecutive full runs passed.

**Found and fixed during visual review**

- Boot widgets rendered out of order; the boot became one sorted timeline.
- `sysinfo` boxes were misaligned, and on mobile they wrapped into noise.
- Search excerpts started mid-word; boot log lines were out of time order; sealed cases hid their titles (a real register shows the title and withholds the body).
- A desktop arrival sweep made pointer tests flaky; tests now wait for it.
- The earn-ASH test exceeded the default timeout because the AXIOM review is deliberately slow; it now has its own budget.

**Next: Phase 3**, the living network: relay nodes, the intelligence map, the network monitor, satellites, and real `connect` and `trace`.

## Phase 3: The living network (2026-12-15)

**Built**

- Network: 18 authored sites (the core, facilities, SIGHT stations KV, HL, TR, MB and three newer ones, CHORUS bases, satellite uplinks) plus 34 relays generated along real great-circle routes from a fixed seed, so every operator sees the same 52-node, 89-link network. Stations the lore says are reached only by satellite stay that way.
- Traffic as flows, not random numbers: every site sends its department's traffic to ORRERY-1, AXIOM polls every node, the core feeds FOUNDRY and LEDGER. Flows are routed by shortest latency; link load is the sum of what is routed over it; latency is propagation (fibre, cable, microwave, or a geostationary hop) plus a queue that grows with load; node load is the traffic it switches. Packets shown anywhere are samples of the same flows. Rare precursor captures (PRC) arrive from stations with a register number and an 11.040 s lead.
- Scheduled maintenance on a global 10-minute cycle, announced a minute ahead by cron; traffic reroutes around the relay.
- Processes: 27 resident processes with owners, PIDs, demand curves and memory. Host CPU and memory are now the sum of the process table, so `ps`, Diagnostics and the core meters always agree. Processes that serve a department slow down when its traffic does. `wardend` has no owner, cannot be stopped, and wakes for three quarters of a second once every 11.04 s.
- Consequences: killing a service drops its traffic everywhere at once until the watchdog restarts it; killing `axiomd` is a critical event that costs integrity; `isolate` cuts a node off permanently and the decision survives every later session. Below ASH these are refused and AXIOM logs the attempt.
- Satellites: six fictional satellites on circular orbits computed from sim time (epoch: the first KV recording), with ground tracks and downlinks to uplinks in view. The map shows the day/night terminator from the sun's sub-point.
- Terminal: `ps`, `kill`, `netstat` (summary, `-n` nodes, `-l` links), and real `connect`, `trace` and `isolate`. `status` reports the network and watchdog. `open <program> <subject>` opens a program on a case or node. `/etc/crontab` and `/etc/hosts` describe the real schedule and node table. Narrow consoles get compact tables.
- Intelligence Network map: dot-matrix land rasterised at build time from Natural Earth 110m (no runtime dependency, nothing fetched), link dashes that run at a speed set by load, packets travelling their routes, satellite tracks, node inspection gated at ASH (designators only for restricted sites), route highlighting, case links that open the archive, label collision avoidance, and a stacked layout in tall windows.
- Network Monitor (ASH): canvas packet capture with a filter language (`src:SIGHT-* proto:PRC !flag:KA size:>4000`), hold, per-packet route detail, link load and latency history, departmental bandwidth, and a force-laid topology view. PRC rows open the case on the 11.04 second lead.
- Diagnostics: integrity, load, memory, per-core traces, a 128 MiB-block memory map by owner, a sortable process table with two-step KILL, site health, and the watchdog's state.

**Tests**

- 93 unit tests (25 new): topology reachability and satellite-only stations, network invariants checked across a simulated day (department totals equal the total, link load equals its traffic, latency never below propagation, dark nodes carry nothing, packet paths valid, process CPU sums to host CPU, memory covers the process table), the kill and watchdog cycle, refusals, isolation persisting to a new session, maintenance timing, precursor capture, a 30-minute catch-up budget, the filter language, and the network commands.
- 16 browser tests (4 new): map selection and clearance gating; killing `sightrecv` in Diagnostics and seeing it on the monitor, the map and the kernel log together; isolation visible everywhere and surviving reload; monitor filter. Two consecutive full runs passed.

**Found and fixed during review**

- The flags array was copied every tick, so the host rewrote the operator record four times a second. Flags are now copy-on-write; a test pins it.
- Network ticks first cost 42 us; scratch buffers and cached flow plans brought a 30-minute catch-up to about 180 ms.
- Antimeridian rings smeared across the land mask; they are unwrapped and Antarctica is closed through the pole.
- Map labels collided in Europe; the map wasted height in tall windows; night shading was too subtle; the link latency trace exaggerated jitter; `ps` and `netstat` wrapped on phones.

**Next: Phase 4**, events and operations: the event scheduler and its event types, Operations Center with the alert rail, WARDEN messages, internal messaging, and a believable record of what happened while the operator was away.
