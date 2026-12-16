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

## Phase 4: Events, operations and messages (2026-12-15)

**Built**

- Event system: a scheduler rolls every one to three minutes and picks what fits the moment. Major events (memory fault, breach, second session on T-11, lockdown) never start within four minutes of each other, and nothing starts in the first three minutes of a first session. Each event changes the simulation itself, so every view reports it without being told:
  - transmission: XMT traffic from a SIGHT station; when the carrier ends an intercept is filed (plain, ROT13, base64 or Morse). If `sightrecv` is down, nothing is recorded.
  - memory fault: `ecc_retry` appears in `ps` and Diagnostics, drains integrity, makes the terminal stutter and the picture tear. Killing it ends the fault.
  - breach: `1nk0` (owner unknown) and red foreign traffic enter at a relay or base. Field teams nearby are pulled out. Kill the process or isolate the node, or lose integrity and have it remembered.
  - comms loss: two or three links near a field team are cut. The op's log stops mid-sentence, routes go around the cut, and isolated stations go dark.
  - lockdown (C3 and up, once a session): every program but the terminal is suspended under a red wash. `override <code>` ends it; the code exists in exactly one intercept.
  - unregistered node: UNREG-0 appears in the routing table. `connect` to it while it speaks and it leaves files in `~/recv`.
  - early release: LEDGER releases one document above your clearance, for good.
  - anomalies: rare, unexplained, once per operator.
- Operations: five to eight live operations move through PLANNING, STAGING, ACTIVE, EXTRACTION and CLOSED on their own clocks. They tick off objectives, talk on comms logs and are replaced as they close.
- Incident reports: every major event closes into an INC case built from its own timeline. Intercepts become INT cases. Both are real archive documents, searchable and readable in the Archive and the terminal. A few older incidents are on file before the operator arrives.
- Mail: a welcome from the Secretariat, staff traffic copied to T-11, AXIOM circulars, and WARDEN. WARDEN's letters are dated 11.04 s ahead of delivery, wait for the last one to be read, and lead to its visit on T-11 five minutes after the first. Story mail and what was read survive sessions.
- Absence: on return, up to 30 minutes of missed time is replayed before the link opens, and the Operations Center opens on a summary of what happened. Hiding the tab does the same on resume.
- Programs: Operations Center (alert rail, operations board with phase tracks, comms, incident reports, activity) and Messages (inbox and copied traffic). The map shows operation zones, cut links, a red breach ring and red foreign packets. Notices appear briefly above the taskbar; ALR and MSG lights in the system bar open the right program. The handheld terminal gets a notice line and `mail` and `ops` keys.
- Terminal: `mail`, `ops`, `override` (any clearance during a lockdown), `who` shows the second session, `status` counts open incidents and unread mail, `netstat` shows traffic with no owner.

**Tests**

- 120 unit tests (27 new): each event type's effect and resolution, pacing over two simulated hours, the first transmission, story mail and its memory across sessions, WARDEN's visit and pacing, a ten-minute absence producing a believable ops log, determinism of the whole world under different batching, encodings, and the new commands.
- 20 browser tests (4 new): a breach turning the alert rail red and closing into a readable incident report; mail announced and read from the MSG light; returning after ten minutes opening the Operations Center on what happened; a lockdown suspending programs until the override.

**Found and fixed during review**

- World arrays were rebuilt every tick, so views keyed on them re-rendered four times a second. Unchanged arrays now keep their identity.
- The Operations Center's bottom panes collapsed when no absence banner was shown; the layout is now a column.
- All four WARDEN letters arrived within twenty minutes; each now waits for the last to be read and for ten minutes to pass.
- Field teams repeated the same line back to back; the ops board wrapped on phones.

**Next: Phase 5**, puzzles and the deeper story: the Decryption workbench, more documents, criteria for C3 to C5, LACUNA, and Signal Analysis.

## Phase 5: Puzzles and the deeper story (2026-12-15)

**What changed**

- Clearance to UMBRA: C3 GRAPHITE, C4 OBSIDIAN and C5 UMBRA now have criteria, each pointing at something in the world: a substitution cipher from Station HL, a session on a listening station, a trace, the previous operator's file, FOUNDRY's transmit log, the 1990 intercept, a contained breach, both accounts of TALLOW, the keyed carrier, the core dump in /tmp, and an answer to WARDEN. Each hint taken adds 10 s to the next review.
- Archive: 60 static cases from 1983 to 2026 across all five clearances, plus the operator's own file (LED-2026-0001 at C4, a dossier at C5) built from their enrolment.
- Decryption workbench (C2, `cryptd`): five tools on one bench, every one checked by the engine: frequency bars and a letter mapper for substitution, a running key for Vigenere, three rotor drums, an oscilloscope with filter and threshold for the carrier, and a hex table with per-block checksums for the core dump. Sealed material says so. From the terminal alone, `decrypt <file> <answer>` and `decrypt <file> --hint` do the same, so the handheld link can finish the story.
- Signal Analysis (C3, `sigan`): eight archived precursor captures plus live ones from the packet stream. Each has a waveform with the 11.04 s lead marked and a spectrogram of its drift. Direction finding plots the stations' bearings as great circles; the least-squares fix lands on ORRERY-1, 14 km from rack 11. At OBSIDIAN the drift match names the T-11 line driver; one capture, PRC-1997-0012, matches nothing.
- Log Archive (`logview`): six archived logs from 1983 to the present, mostly routine noise, with damaged and impossible timestamps marked rather than fixed. The 1983 clock log records the operator's own login. Also readable under /var/log/archive.
- Messages: replies. Staff replies are filed in a SENT folder. WARDEN's channel only opens at OBSIDIAN, and its last letter answers yours. `mail reply <message> <text>` and `mail -s` in the terminal.
- Secrets: `tallow` (C4) prints FOUNDRY's suspended harness and its note about the line driver. `lacuna` (C5) hands the whole screen to LACUNA: the master clock, the Second Clock 11.04 s ahead, and one line. What the operator types is what Station KV heard in 1986. The Second Clock falls back into step, the oldest lacuna closes, and one register stays open. It can be sent once.

**Tests**

- 147 unit tests (27 new): all five cipher kinds and their checks, the content graph (unique ids, references resolve, redaction marks valid), bearings, triangulation and drift matching, and one test that plays a GRAPHITE operator through to UMBRA and LACUNA using only terminal commands and the passage of time.
- 26 browser tests (6 new): decrypting the Reyes dossier in the workbench, sealed material staying sealed, a staff reply landing in SENT, LACUNA sending once and letting the operator out, the direction-finding fix landing on T-11, and the log archive marking bad stamps.

**Found and fixed during review**

- The workbench index squeezed puzzle titles beside their kind labels; rows now stack.
- Capture registers wrapped in Signal Analysis; routine log lines repeated their daemon's name in two columns.
- Notices could appear over LACUNA, and LACUNA had no way out on a phone; it now sits above the desktop and has a return button.
- A secret command above the operator's clearance used to say "permission denied", which told them it existed. It now says "command not found".

**Next: Phase 6**, sound, settings, accessibility and performance, then Cloudflare Pages.

## Phase 6: Sound, accessibility, performance and hosting (2026-12-16)

**What changed**

- Sound, off by default and entirely synthesised (no audio files): a master and four buses. Interface: key clicks, Enter, window open and close. Machine room: mains hum, its harmonics and a fan with old bearings. Signals: precursor keying, transmissions, WARDEN's letters, and a slow beating drone under LACUNA. Alerts: breach, lockdown and denied access. The audio context starts on the first keypress or click after sound is turned on, pauses with a hidden tab, and every sound comes from a pure state-change mapping that is unit tested. An SND light in the system bar toggles it; Config has a level for each bus.
- Accessibility: an automated audit (axe) of every program, now a browser test. Fixed list semantics in the archive and mail, labelled landmarks, keyboard-focusable log panes, kill buttons whose names match what they show, and a header for the action column. Secondary text was brightened from 3.9:1 to 4.8:1 contrast; only decorative process ids and disabled controls stay dimmer. LACUNA has a button to leave, not only Esc. The phone terminal lists enciphered material on two lines.
- Performance: an eight-hour idle run at UMBRA (115,200 ticks) stays bounded in every collection and takes about 0.03 ms a tick. In the browser, opening and closing every program sixty times levels off at about 8 MB of heap with no steady growth, and the map and monitor together hold 60 fps. The bundle is split into framework, content and OS chunks (68, 31 and 88 KB gzipped).
- Hosting: `public/_headers` for Cloudflare Pages. The Content-Security-Policy allows only the site's own files and no network connections at all, so nothing in the simulation can reach a real system. Fonts now ship as files so the policy needs no exceptions; the built site was run under the policy with no violations. Also `noindex`, long-lived caching for hashed assets and a restrictive Permissions-Policy. `.node-version` pins Node 22 for the Pages build. The README has the dashboard settings.

**Tests**

- 151 unit tests (4 new): audio cues for quiet ticks, breaches, lockdowns, mail and denials; the eight-hour session.
- 28 browser tests (2 new): the SND light and sound settings; an accessibility audit with every program open.

**Not done here**

- The Cloudflare Pages project itself has to be created from the owner's Cloudflare account: connect the GitHub repository once and every push to `main` deploys.
