# ORRERY for Roblox (terminal only)

A Luau port of the ORRERY terminal: the shell, the filesystem, the archive, mail and
clearance progression, the ciphers, the signal story and the TALLOW and LACUNA ending.
No CRT, windows or sound: one full-screen terminal per player.

The simulation runs on the server. The client only draws text and sends what the player
types, so sealed archive text and puzzle answers never reach a player's machine.

## Quickest way to try it

1. Download `build/ORRERY.rbxlx` from this folder.
2. Open it in Roblox Studio (File > Open from File).
3. Press **Play**. The terminal fills the screen; type `help`.

Progress is saved in a DataStore. In Studio that only works once the place is published
and **Game Settings > Security > Enable Studio Access to API Services** is on. Without it
the game still runs and says `nvram: record store unavailable` at the top; your progress
lasts until you stop the session.

## Putting it in your own place

### With Rojo (recommended)

```sh
cd roblox
rojo serve            # then press Connect in the Rojo Studio plugin
# or build a place file:
rojo build -o ORRERY.rbxlx
```

`default.project.json` maps:

| Folder | Becomes |
| --- | --- |
| `src/server` | `ServerScriptService.OrreryServer` (Script `Main`, Folder `Orrery` of ModuleScripts) |
| `src/client` | `StarterPlayer.StarterPlayerScripts.OrreryClient` (LocalScript `Terminal`) |

### Without Rojo

Open `build/ORRERY.rbxlx` in Studio, then copy and paste into your own place:

- `ServerScriptService > OrreryServer` (the whole folder) into your `ServerScriptService`
- `StarterPlayer > StarterPlayerScripts > OrreryClient` into your `StarterPlayerScripts`

Nothing else is needed. The server creates `ReplicatedStorage.OrreryRemotes` when it starts.

Note that the server sets `Players.CharacterAutoLoads = false` and the client hides the
default Roblox UI, because the terminal is the whole game. Remove those two lines
(top of `Main.server.luau` and `Terminal.client.luau`) if you embed it in a larger game.

## Testing checklist for Studio

1. Play. A boot sequence runs (any key skips it) and ends with `IDENTITY ACCEPTED`,
   `link: ORRERY-1 central mainframe ... CONNECTED`, the message of the day and a prompt
   like `oqc-kv-417-66@T-11:~$`.
2. `help`, `ls -a`, `cat .handover`, `cat /var/log/boot.log`. Up/Down recall history,
   Tab completes commands and paths, Ctrl+L clears.
3. Read three cases (`archive orientation`, `archive read GEN-0000-0001`, ...), then
   `clearance` and `clearance request`. About 20 seconds later AXIOM grants C2 ASH and a
   line appears in the terminal.
4. Wait a few minutes: mail arrives (`mail`), a transmission is intercepted
   (`archive read INT-...`), the status bar shows MSG and ALR.
5. Stop and Play again (with API access on): same operator, `session 002`.

### Studio shortcuts for checking the ending

In Studio only (they are refused on live servers), the terminal accepts `:qa` lines:

| Line | Does |
| --- | --- |
| `:qa clearance 5` | sets clearance now, so `tallow` (C4) and `lacuna` (C5) can be tried at once |
| `:qa event lockdown` | forces an event: `anomaly breach comms instability intruder lockdown transmission unknown-node unseal` |
| `:qa skip 30` | runs the world forward up to 60 minutes |

`:qa clearance` does not fill in the story flags, so WARDEN's letters and similar story mail
still need the normal path. A full playthrough is in `tests/story.luau`.

## Commands

Everything the web terminal had, plus text versions of the graphical programs:

| Command | What it does |
| --- | --- |
| `help`, `man` | list commands, or describe one |
| `ls`, `cd`, `pwd`, `cat`, `dir` | the filesystem (`ls -a` for hidden files, `ls -l` for clearance) |
| `archive <words>`, `archive read <case>` | search and read the archive, with redaction by clearance |
| `clearance [request]` | your standing and AXIOM's criteria; reviews take about 20 s |
| `mail`, `mail <handle>`, `mail reply <handle> <text>`, `mail -a`, `mail -s` | mail, copied traffic, replies |
| `ops [codename]` | live operations and alerts |
| `klog [-n N] [source]` | the kernel log (was the Kernel Log program) |
| `status`, `whoami`, `sysinfo`, `uptime`, `date`, `history`, `echo`, `clear` | the basics |
| `ps`, `kill` | the process table; `1nk0` and `ecc_retry` appear during events |
| `netstat [-n\|-l]`, `connect`, `trace`, `isolate` | the network (C2) |
| `decrypt` | the decryption bench (C2), see below |
| `sigan` | signal analysis (C3): waveforms, `sigan fix` direction finding, `sigan drift` (C4) |
| `override <code>` | ends an AXIOM lockdown (the code is in one intercept) |
| `open <program>` | maps the old program names to their commands |
| `reboot`, `reboot --purge <operator>` | new session; or erase the record and re-enrol |
| secrets | `ping`, `listen`, `who`, `date --clk2`, `tallow` (C4), `lacuna` (C5) |

### The decryption bench in text

| Tool | Use |
| --- | --- |
| `decrypt` | list enciphered material |
| `decrypt <file>` | the brief and the ciphertext |
| `decrypt <file> --freq` | letter counts (substitution, Vigenere, rotor) |
| `decrypt <file> --try <candidate>` | preview a candidate without submitting it |
| `decrypt <file> --scope <filter> <threshold>` | the raw carrier as an ASCII oscilloscope, and what the keying reads as |
| `decrypt <file> --sums` | per-block checksums for the core dump |
| `decrypt <file> --hint` | AXIOM's hint (slows your next review) |
| `decrypt <file> <answer>` | submit: 26 cipher letters, a key, three rotor numbers, a word, or a block number |

## Layout

```
roblox/
  default.project.json       Rojo project
  build/ORRERY.rbxlx         ready-to-open place (rojo build output)
  src/server/Main.server.luau        players, remotes, DataStore, the 250 ms clock
  src/server/Orrery/                 the game, free of Roblox services (testable outside Studio)
    Session.luau   one operator's link: engine state, cwd, history, notices
    Engine.luau    tick, intents, clearance reviews, operator ids
    Net.luau Procs.luau World.luau   network, processes, events/mail/ops/story
    Shell.luau     tokeniser, permissions, lockdown, tab completion
    Commands/      the commands
    Vfs.luau Archive.luau Ciphers.luau Signals.luau Util.luau Data.luau
    Persistence.luau   DataStore with retries and a per-server session lock
    Content/       GENERATED from the web build's src/content (do not edit)
  src/client/Terminal.client.luau    the screen
  tests/           Luau tests: a full CINDER-to-LACUNA playthrough, the server wiring, and the
                   terminal client running against the server in a stand-in engine, and
                   parity with the web build (fixtures/parity.luau is generated)
  tools/           content and parity exporters, test bundler
```

## Keeping it in step with the web build

Story text lives in the web build's `src/content`. After changing it:

```sh
npm run roblox:export     # regenerates roblox/src/server/Orrery/Content/*.luau
npm run roblox:parity     # re-records the web build's output for tests/parity.luau
npm run roblox:test       # needs the luau CLI on PATH (or LUAU=/path/to/luau)
cd roblox && rojo build -o build/ORRERY.rbxlx
```

The tests bundle the scripts with a small stand-in for `script`/`require` and run them under
the stock `luau` binary, so they need neither Studio nor Lune. `tests/client.luau` runs the
real client and server together against fake instances, remotes and a virtual clock: it
catches runtime faults and wiring mistakes, but it cannot tell you how the screen looks.
`tests/parity.luau` checks that 226 commands (every archive case, file and man page) print
exactly what the web build prints, apart from a short list of deliberate differences.
