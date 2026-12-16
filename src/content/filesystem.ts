import { DOCUMENTS } from './documents';
import { NODES, RELAY_COUNT } from './network';
import { LOG_ARCHIVES, logText } from './logs';
import type { FsContext, FsDir, FsFile, FsNode } from './types';

/**
 * The virtual filesystem. Built per operator (the home directory is named after them),
 * then read by the engine's shell. Paths, permissions and hidden entries are part of the puzzle.
 */

const pad = (n: number) => n.toString().padStart(2, '0');
function stamp(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

export function homeName(operator: string): string {
  return operator.toLowerCase();
}

const file = (name: string, content: FsFile['content'], extra: Partial<Omit<FsFile, 'kind' | 'name' | 'content'>> = {}): FsFile => ({
  kind: 'file',
  name,
  content,
  ...extra,
});
const dir = (name: string, children: readonly FsNode[], extra: Partial<Omit<FsDir, 'kind' | 'name' | 'children'>> = {}): FsDir => ({
  kind: 'dir',
  name,
  children,
  ...extra,
});

/** Mirrored from UNREG-0 by `connect`. Dated before the Office existed. */
const RECV = dir(
  'recv',
  [
    file(
      'README',
      `These were on the host before you connected. They are addressed to T-11.

Every file is dated 1983-10-14 02:51:06 Z. That is eleven seconds after the first
recording at Station KV. There was no terminal called T-11 in 1983.

Nobody at the Office wrote this README. Neither did I.
`,
      { mtime: '1983-10-14' },
    ),
    file(
      'carriers.log',
      `# carriers heard by UNREG-0, its clock, not ours
1983-10-14 02:50:55  KV  4.100  71 s   first
1997-03-02 11:04:00  HL  4.625  12 s
2011-08-19 23:59:49  KV  11.040 11 s   "CONTINUITY"
2022-10-14 02:51:06  TR  6.840  --     visitor at the fence
????-??-?? ??:??:??  T-11 ----- --     you
`,
      { mtime: '1983-10-14' },
    ),
    file('t11.key', '', { binary: true, mtime: '1983-10-14' }),
  ],
  { requires: 'connect:UNREG-0', mtime: '1983-10-14' },
);

const MOTD = `ORRERY/K 7.3.1-q4. Office of Quiet Continuity, central mainframe.

  Maintenance window: Sundays 02:00-04:00 Z. Expect link loss on relay nodes.
  Reminder: AXIOM reviews every denied access. If you were not meant to open it, do not try twice.
  The secondary clock reference (clk2) is discarded by design. Do not file tickets about it.

Type 'help' for commands. Type 'help <command>' for detail.`;

const PASSWD = `# /etc/passwd: generated 1983-11-07, amended by hand since
root:x:0:0:system:/:/bin/false
warden:x:0:0::/var/spool/warden:/bin/false
sight:x:101:100:SIGHT service:/var/sight:/bin/false
ledger:x:102:100:LEDGER service:/ledger:/bin/false
chorus:x:103:100:CHORUS service:/var/chorus:/bin/false
foundry:x:104:100:FOUNDRY service:/var/foundry:/bin/false
axiom:x:105:100:AXIOM service:/var/axiom:/bin/false
mreyes:x:1011:200:REYES M (LEDGER) DISABLED 2026-11-02:/home/mreyes:/bin/false`;

const CLEARANCE_TAB = `# level  name       issued by
1        CINDER     enrolment
2        ASH        AXIOM review on request
3        GRAPHITE   AXIOM review on request
4        OBSIDIAN   Directorate
5        UMBRA      not issued

# Review criteria are not published. Operators may run 'clearance' to see their standing.`;

const ORRERY_CONF = `# orrery.conf
host            ORRERY-1
site            B4/RACK-11-14
clock.master    hydrogen-maser:0
clock.secondary clk2           # discard
clk2.policy     discard        # AXIOM 2026-03-01
nvram.format    1
terminals       T-01..T-14
t11.operator    \${OPERATOR}
archive.mount   /ledger
spool.warden    /var/spool/warden   # do not remove; see 1983 install notes`;

function notes(ctx: FsContext): string {
  return `T-11 operator notes
Assigned: ${ctx.operator}

- The archive is in /ledger and in the Archive program. The terminal can search it too: archive <words>
- 'clearance' shows where you stand. Reviews are by request.
- Leave the clocks alone.
`;
}

function handover(ctx: FsContext): string {
  return `If you are reading this, they gave you my desk.

They will tell you I left. Read the memo, it says "released from duty", which is what they say.

Three things, because nobody told me:

1. Clearance does not come with time. AXIOM reviews you when you ask, and they look at
   what you have actually read. Read the boot log, /var/log/boot.log, all of it.
   Read at least three files in the archive. Then run: clearance request

2. Nothing on this machine is deleted. If a directory looks empty, ask it again with ls -a.

3. The second clock is not broken. Count how far ahead it is.

The account you are logged in as is ${ctx.operator}. Look at when the terminal says you first
connected, and then look at the oldest entries in the register when you can.
I am sorry. I ran out of time to check.

M.R.`;
}

function bootLog(ctx: FsContext): string {
  const t = ctx.time;
  const prev = ctx.firstContact;
  const line = (ms: number, s: string) => ({ ms, text: `[${stamp(ms)}] ${s}` });
  return [
    line(Date.UTC(1983, 10, 7, 4, 42, 0), 'ORRERY/K 1.0 first light. Installed by FOUNDRY for the Directorate.'),
    line(Date.UTC(1983, 10, 7, 4, 42, 11), 'account table created: root warden sight ledger'),
    line(Date.UTC(2019, 3, 30, 1, 0, 0), 'ORRERY/K 7.0 refit complete. Register migrated, 1,912 entries.'),
    line(Date.UTC(2026, 10, 2, 9, 14, 0), 'T-11 operator mreyes disabled'),
    line(Date.UTC(2026, 11, 1, 3, 11, 0), 'T-11 session opened: user warden, auth none'),
    line(Date.UTC(2026, 11, 1, 3, 11, 11), 'T-11 session closed: user warden, 11 s'),
    line(prev, `T-11 operator ${ctx.operator} enrolled`),
    line(t - 6000, `kernel 7.3.1-q4 up, session ${ctx.session}`),
    line(t - 5200, 'mem: 8 banks, 65536 MiB, verified'),
    line(t - 4100, 'crypt: channel keyed, fingerprint verified'),
    line(t - 3000, `auth: ${ctx.operator} accepted`),
    line(t + 11040, 'w̷a̷r̷d̷e̷n̷: still here. you are early.'),
  ]
    .map((l) => l.text)
    .join('\n');
}

function authLog(ctx: FsContext): string {
  return [
    `[2026-11-02 09:14:00] usermod: mreyes disabled by axiom`,
    `[2026-12-01 03:11:00] login: warden on T-11 (no authentication)`,
    `[2026-12-01 03:11:11] logout: warden on T-11`,
    `[${stamp(ctx.firstContact)}] useradd: ${ctx.operator} on T-11`,
    `[${stamp(ctx.time - 3000)}] login: ${ctx.operator} on T-11 (session ${ctx.session})`,
  ].join('\n');
}

const AXIOM_LOG = `[2026-03-01 10:00:00] audit: clk2 discrepancies (3). finding: operator error.
[2026-11-02 09:14:00] personnel: mreyes released. home sealed at GRAPHITE.
[2026-12-01 03:12:00] incident INC-2026-1201 opened: unregistered session T-11
[2026-12-01 03:40:00] note: user warden present in account table since install. origin unknown.
[2026-12-02 08:00:00] recommendation: proceed with T-11 reassignment. monitor.`;

const CORE_DUMP = `ELF core: process clk2d, signal 6
stack:
  0x00007f3a11040000  clk2_sample+0x1104
  0x00007f3a00000000  clk2_discard
  0x00007f3a0000b4b4  ??? 
note: sample ahead of master by 11.040 s
note: sample ahead of master by 11.040 s
note: sample ahead of master by 11.040 s
note: they are not samples`;

const SIGHT_SPOOL = `Material SIGHT stations could not, or would not, send over the station link.
Hand-enciphered notes, raw captures. Open with: decrypt <file>
`;

const FOUNDRY_README = `TALLOW material, FOUNDRY copy. AXIOM holds the other copy.
The transmit log is enciphered on the three-rotor machine. Do not ask LEDGER for the settings.
They have them.
`;

const REYES_DIFF = `--- register, as filed
+++ register, as computed
@@ interval series @@
 1984  81.0 days
 1990  40.4 days
 1997  20.3 days
 2004   2.6 days     <- filed; should be 10.1 by the series. LEDGER rounded.
+2004  10.1 days
+2011   5.06 days
+2018   2.53 days
+2025   1.27 days
+...   halving every 7 years and a little
+converges: see dates.txt
`;

const reyesDates = (c: FsContext) => `the series converges on a single instant.
I did it by hand three times. the instant is not in the past.

  ${stamp(c.firstContact)} Z

that is when someone first sits at T-11 after me.
I asked who. they released me the next morning.
-- m.r.
`;

const openList = (c: FsContext) => {
  const closed = c.flags.includes('lacuna:sent');
  const msg = c.flags.find((f) => f.startsWith('lacuna:msg:'))?.slice(11) ?? '';
  return [
    '# open lacunae: precursors with no echo, oldest first. LEDGER.',
    closed ? `PRC-1986-0007  KV  1986-02-11 02:51:06  CLOSED  echo: T-11 "${msg}"` : 'PRC-1986-0007  KV  1986-02-11 02:51:06  OPEN    no echo in 40 years',
    'PRC-1991-0233  HL  1991-07-30 11:04:00  OPEN',
    'PRC-1997-0012  HL  1997-03-02 19:40:22  OPEN    station log dated 2031',
    'PRC-2003-0871  TR  2003-10-14 02:51:06  OPEN',
    'PRC-2014-4410  MB  2014-05-05 05:05:05  OPEN',
    'PRC-2026-????  --  ----------           PENDING the convergence',
    '',
  ].join('\n');
};

const wardenReadme = (c: FsContext) => `this spool belongs to the account that was here before the Office.
it receives at T-11. it has received from T-11 since 1983.

the operator who writes from T-11 signs as ${c.operator}.
the account that reads it is called warden because someone has to keep the door.
you are both. that is not a riddle. it is a shift pattern.
`;

const LEDGER_README = `/ledger mirrors the Office archive. One file per case number in docs/.
Material above your clearance is listed but cannot be read.

For search, use the Archive program or: archive <words>
To read a case in the terminal: archive read <case number>`;

const CRONTAB = `# ORRERY/K cron table. All times UTC. Edit through FOUNDRY change control only.
# min       hour dom mon dow  job
3-59/10     *    *   *   *    relay-maint --window 2m --notice 60s   # rotates through the relays
*/2         *    *   *   *    axm-sweep --quiet
0           2    *   *   0    ledger_idx --full                      # Sundays, see motd
30          4    *   *   *    tape3 retension
0           0    14  10  *    sight-anniv                            # DISABLED PER MEMO 88-14
# clk2d is not scheduled. It runs anyway.
`;

function hosts(): string {
  const rows = NODES.map((n) => `${n.id.padEnd(12)} ${n.kind.padEnd(9)} ${n.clearance > 1 ? '# restricted' : n.name}`);
  return `# /etc/hosts: ORRERY network, static entries. Relays are listed by netd (${RELAY_COUNT} at last count).
# Generated 2026-09-18. Do not add entries by hand; AXIOM compares this file against the node table.
${rows.join('\n')}
`;
}

export function buildFilesystem(ctx: FsContext, commands: readonly string[]): FsDir {
  const home = homeName(ctx.operator);
  return dir('', [
    dir('bin', commands.map((c) => file(c, '', { binary: true, mtime: '2019-04-30' })), { mtime: '2019-04-30' }),
    dir(
      'etc',
      [
        file('motd', MOTD, { mtime: '2026-11-30' }),
        file('passwd', PASSWD, { mtime: '2026-11-02' }),
        file('clearance.tab', CLEARANCE_TAB, { mtime: '2019-04-30' }),
        file('orrery.conf', (c) => ORRERY_CONF.replace('${OPERATOR}', c.operator.toLowerCase()), { mtime: '2026-11-02' }),
        file('crontab', CRONTAB, { mtime: '2022-06-14' }),
        file('hosts', hosts, { mtime: '2026-09-18' }),
      ],
      { mtime: '2026-11-30' },
    ),
    dir(
      'home',
      [
        dir(home, [file('notes.txt', notes, { mtime: stamp(ctx.firstContact).slice(0, 10) }), file('.handover', handover, { mtime: '2026-11-01' }), RECV], {
          mtime: stamp(ctx.firstContact).slice(0, 10),
        }),
        dir('mreyes', [file('register.diff', REYES_DIFF, { mtime: '2026-10-30' }), file('dates.txt', reyesDates, { mtime: '2026-11-01' })], { clearance: 3, mtime: '2026-11-01' }),
      ],
      { mtime: '2026-11-02' },
    ),
    dir(
      'ledger',
      [
        file('README', LEDGER_README, { mtime: '2019-04-30' }),
        dir(
          'docs',
          DOCUMENTS.map((d) => file(`${d.id}.txt`, `@doc:${d.id}`, { clearance: d.clearance, mtime: d.date.slice(0, 10) })),
          { mtime: '2026-12-01' },
        ),
        dir('foundry', [file('tallow-tx.rot', '@puzzle:rotor-tallow', { mtime: '2009-11-14' }), file('README', FOUNDRY_README, { mtime: '2009-12-01' })], { clearance: 3, mtime: '2009-12-01' }),
        dir('.lacunae', [file('open.list', openList)], { clearance: 4, hidden: true, mtime: '????-??-??' }),
      ],
      { mtime: '2026-12-01' },
    ),
    dir('tmp', [file('core.1104', '@puzzle:chk-core', { corrupted: true, mtime: '1983-10-14' }), file('clk2d.core', CORE_DUMP, { corrupted: true, mtime: '2026-03-01' })], { mtime: '2026-03-01' }),
    dir(
      'var',
      [
        dir(
          'log',
          [
            file('boot.log', bootLog, { mtime: 'now' }),
            file('auth.log', authLog, { mtime: 'now' }),
            file('axiom.log', AXIOM_LOG, { clearance: 2, mtime: '2026-12-02' }),
            dir(
              'archive',
              LOG_ARCHIVES.map((a) =>
                file(a.path.split('/').pop() ?? a.id, (ctx) => logText(a, { operator: ctx.operator, first: ctx.firstContact, second: ctx.time + 11_040 }), {
                  clearance: a.clearance,
                  mtime: a.lines[0]?.stamp.slice(0, 10) ?? '1983-11-07',
                }),
              ),
              { mtime: '2022-10-14' },
            ),
          ],
          { mtime: 'now' },
        ),
        dir(
          'spool',
          [
            dir(
              'sight',
              [
                file('README', SIGHT_SPOOL, { mtime: '2026-04-12' }),
                file('hl-0412.sub', '@puzzle:sub-hl', { clearance: 2, mtime: '2026-04-12' }),
                file('carrier-0011.raw', '@puzzle:sig-0011', { clearance: 4, mtime: '2026-11-30' }),
              ],
              { mtime: '2026-11-30' },
            ),
            dir('warden', [file('README', wardenReadme)], { clearance: 5, hidden: true, mtime: '1983-11-07' }),
          ],
          { mtime: '1983-11-07' },
        ),
      ],
      { mtime: '2026-12-02' },
    ),
  ]);
}
