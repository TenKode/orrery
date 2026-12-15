import type { ArchiveDocument } from './types';

/**
 * The archive, in story order. Phase 2 ships the opening chapter: everything a C1 or C2
 * operator can read, plus the headers of what lies above them.
 */
export const DOCUMENTS: readonly ArchiveDocument[] = [
  {
    id: 'GEN-0000-0001',
    title: 'Operator orientation',
    type: 'directive',
    dept: 'DIRECTORATE',
    clearance: 1,
    date: '2019-04-30',
    caveat: 'INTERNAL',
    refs: ['DIR-1983-0001'],
    body: `Welcome to the Office. You have been issued an operator number and a terminal. Both are recorded. Neither is yours.

The archive holds the Office's record of continuity: incidents, research, directives and the registers kept by LEDGER. Material is graded in five clearances, CINDER through UMBRA. You will see the existence of material above your clearance. You will not see its contents. Attempts to open it are logged by AXIOM and reviewed.

Clearance is not granted by tenure. It is granted when an operator demonstrates that they have read what is in front of them. Read carefully. Reviewers can tell.

Departments you will encounter: SIGHT (listening stations), LEDGER (records), CHORUS (field), FOUNDRY (research) and AXIOM (internal security). The Directorate does not take questions.

Do not refer to the subject of the Office's work by name outside a room cleared for ASH or above. In correspondence, use "the subject" or the register prefix PRC.`,
  },
  {
    id: 'DIR-1983-0001',
    title: 'Establishing directive (extract)',
    type: 'directive',
    dept: 'DIRECTORATE',
    clearance: 1,
    date: '1983-11-07',
    caveat: 'ORCON',
    refs: ['INC-1983-0001', 'GEN-0000-0001'],
    body: `1. An office is established for the continuity of record, to be known for administrative purposes as the Office of Quiet Continuity.

2. The Office shall maintain a permanent watch on the phenomenon first recorded at Station KV on 14 October 1983 and on any phenomenon of the same class.

3. The Office shall keep a register of each occurrence and of each event subsequently matched to it. The register shall be kept in a form that survives the Office.

4. No occurrence shall be acted upon until it has been matched. [[x:41]]

5. The existence of the Office is not secret. Its purpose is.

Signed for the Directorate, [[x:18]], 7 November 1983.`,
  },
  {
    id: 'INC-1983-0001',
    title: 'Station KV: carrier anomaly',
    type: 'incident',
    dept: 'SIGHT',
    clearance: 1,
    date: '1983-10-14',
    caveat: 'ORCON',
    refs: ['DIR-1983-0001', 'RES-1984-0003'],
    body: `At 02:51:06 local the duty operator at Station KV recorded a four-second unmodulated carrier on 4.1 MHz at a signal strength consistent with a nearby source.

No transmitter was scheduled. The duty operator logged the event as interference and continued the watch.

At 02:51:17 local a transmitter at [[3:the Hornvik naval relay]] keyed up on 4.1 MHz for a routine four-second test carrier. Recordings of both carriers were compared the following morning. They are identical in duration, frequency and drift profile to the limit of the equipment.

The first carrier preceded the second by 11.04 seconds.

The duty operator was asked to account for the timing. The station clock was checked against the national time signal and found correct to within 0.2 seconds.

Recommendation: retain recordings. Do not report externally pending review.`,
  },
  {
    id: 'MEM-2026-1102',
    title: 'Terminal reassignment: T-11',
    type: 'memo',
    dept: 'LEDGER',
    clearance: 1,
    date: '2026-11-02',
    caveat: 'INTERNAL',
    refs: ['PER-2019-0412', 'INC-2026-1201'],
    body: `Terminal T-11 (Sublevel B4, rack 11) is reassigned to a new operator with effect from the next enrolment.

The previous operator, REYES, M. (LEDGER), has been released from duty. Her working files have been sealed under her home directory and are not to be opened below GRAPHITE.

Any personal notes left on T-11 outside the sealed directory are to be reported to AXIOM on discovery. Do not delete them.

The terminal's clock has been resynchronised twice this month. If it drifts again, log it and carry on; do not attempt correction locally.`,
  },
  {
    id: 'INC-1997-0012',
    title: 'Station HL: precursor without echo',
    type: 'incident',
    dept: 'SIGHT',
    clearance: 1,
    date: '1997-03-02',
    caveat: 'ORCON',
    refs: ['LED-2004-0031', 'INC-1983-0001'],
    body: `Station HL recorded a precursor at 19:40:22 local, register PRC-1997-0012: 2.3 seconds, 7.6 MHz, strong.

The standard matching window (11.04 seconds, then a widening search over 24 hours) produced no echo. No transmitter on or near 7.6 MHz keyed in the window. No transmitter keyed with a matching drift profile in the following 30 days.

The occurrence is entered in the register as a lacuna, the fourth since establishment.

Note by the duty officer: the station log for this entry carries a timestamp of 2031-0?-?? 19:40:22, which the logging terminal could not have produced. The terminal was replaced. The entry has been left as written at LEDGER's request.`,
  },
  {
    id: 'INT-2011-0440',
    title: 'Intercept: maritime band, North Cape',
    type: 'intercept',
    dept: 'SIGHT',
    clearance: 1,
    date: '2011-08-19',
    caveat: 'REL OQC',
    refs: ['INC-1983-0001'],
    body: `Routine intercept, maritime VHF, two fishing vessels. Transcribed for the folklore file. Speakers identified by call sign only.

> VESSEL A: ... you hear it again last night?
> VESSEL B: the beep before the beep.
> VESSEL A: my father called it the echo that comes first.
> VESSEL B: you log it?
> VESSEL A: who would I log it with.
> VESSEL B: they know. there's a station up on the point that hears everything.
> VESSEL A: then they can keep it.

SIGHT assessment: the vessels' radios would not have resolved a precursor at that range. The reference is to local tradition. Retained because the tradition predates 1983.`,
  },
  {
    id: 'LED-2004-0031',
    title: 'Register summary, 1983 to 2004',
    type: 'register',
    dept: 'LEDGER',
    clearance: 2,
    date: '2004-12-31',
    caveat: 'ORCON',
    refs: ['INC-1997-0012', 'RES-2009-0007', 'RES-1984-0003'],
    body: `Precursors registered since establishment: 1,204. Matched to an echo: 1,171. Lacunae (no echo found): 33.

Of the 33 lacunae, 2 have since closed: an echo matching in every particular was recorded 6 and 14 years after its precursor. These are now classed as continuity events. The Office has no explanation for the delay.

The lead time has not varied. Every matched echo followed its precursor by 11.04 seconds, within the error of the equipment.

The interval between precursors has varied. In 1984 the mean interval was 81 days. In 2004 it is 2.6 days. Plotted against date, the interval halves at regular spacing. [[3:Extrapolated, the series converges on a single date.]] [[4:LEDGER has computed the date and lodged it with the Directorate.]]

Recommendation: the register should be kept on a system that does not depend on the Office.`,
  },
  {
    id: 'RES-1984-0003',
    title: 'On the 11.04 second lead',
    type: 'research',
    dept: 'FOUNDRY',
    clearance: 2,
    date: '1984-06-12',
    caveat: 'ORCON',
    refs: ['INC-1983-0001', 'LED-2004-0031'],
    body: `Between October 1983 and May 1984 the precursor phenomenon was recorded on 41 occasions at four stations: KV, HL, TR and MB.

For each matched pair the lead was measured against a common time reference. The mean lead is 11.040 seconds with a standard deviation under 10 microseconds. The lead does not depend on the distance between the station and the eventual transmitter, which ranged from 3 to 2,900 kilometres.

The phenomenon is therefore not a propagation effect. Nothing travels from the transmitter to the station.

Three hypotheses were considered: instrument artefact, deliberate deception by an outside party, and [[3:a signal that does not travel through space but through the record itself]].

The first is excluded by the use of independent equipment. The second is not excluded but requires a party with prior knowledge of every scheduled and unscheduled transmission on the planet. FOUNDRY does not recommend pursuing the third in writing.`,
  },
  {
    id: 'AXM-2026-0301',
    title: 'Audit note: clock discrepancies on ORRERY',
    type: 'audit',
    dept: 'AXIOM',
    clearance: 2,
    date: '2026-03-01',
    caveat: 'AXIOM EYES',
    refs: ['INC-1997-0012', 'INC-2026-1201'],
    body: `Routine audit of ORRERY kernel logs, January and February 2026.

Three entries carry timestamps later than the time at which they were written: by 11 seconds, 11 seconds and 4 years respectively. All three originate from the secondary clock reference (clk2), which ORRERY normally discards.

LEDGER asserts that clk2 should be logged in full rather than discarded, citing the 1997 HL station log. AXIOM does not agree. A clock that reports the future is a faulty clock.

Finding: operator error in clock configuration. No further action.

Annotation, hand-entered, unsigned: it has never been configured.`,
  },
  {
    id: 'SUR-2022-0019',
    title: 'Surveillance record: Station TR perimeter',
    type: 'surveillance',
    dept: 'CHORUS',
    clearance: 2,
    date: '2022-10-14',
    caveat: 'ORCON',
    refs: ['INC-1983-0001'],
    body: `For the ninth consecutive year a single individual was observed at the outer fence of Station TR on 14 October, the anniversary of the KV recording.

Arrival 02:40, departure 03:05. The individual stands facing the mast, does not attempt entry, and leaves on foot. No vehicle has been identified.

Camera record attached: 25 minutes, one figure, face not resolved. Height and gait are consistent across all nine years.

CHORUS proposed an approach in 2019 and 2021. Both were declined by the Directorate with the instruction "observe only".

Identity: [[4:assessed as a former member of the Office]].`,
  },
  {
    id: 'INC-2026-1201',
    title: 'Unregistered session on terminal T-11',
    type: 'incident',
    dept: 'AXIOM',
    clearance: 2,
    date: '2026-12-01',
    caveat: 'AXIOM EYES',
    refs: ['MEM-2026-1102', 'AXM-2026-0301'],
    body: `At 03:11:00 a session was opened on terminal T-11, which had no assigned operator at the time.

Session user field: WARDEN. No such operator is enrolled. Authentication record: none. Duration: 11 seconds. Commands issued: one, not recorded.

The session's source could not be traced. The terminal was physically inspected; the room was sealed and the seal intact.

AXIOM notes the user name also appears, with administrative privileges, in the system's own account table, where it has been since the 1983 installation. Nobody has been able to say who created it.

Recommendation: reassign T-11 as planned. Monitor.`,
  },
  {
    id: 'PER-2019-0412',
    title: 'Personnel dossier: REYES, Mira',
    type: 'dossier',
    dept: 'LEDGER',
    clearance: 3,
    date: '2019-04-12',
    caveat: 'PERSONNEL',
    refs: ['MEM-2026-1102'],
    body: `Sealed until GRAPHITE.`,
  },
  {
    id: 'INT-1990-0102',
    title: 'Intercept: unidentified operator, 4.1 MHz',
    type: 'intercept',
    dept: 'SIGHT',
    clearance: 3,
    date: '1990-01-02',
    caveat: 'ORCON',
    refs: ['INC-1983-0001'],
    body: `Sealed until GRAPHITE.`,
  },
  {
    id: 'DIR-2026-0009',
    title: 'Standing order: convergence preparations',
    type: 'directive',
    dept: 'DIRECTORATE',
    clearance: 3,
    date: '2026-09-09',
    caveat: 'ORCON',
    refs: ['LED-2004-0031'],
    body: `Sealed until GRAPHITE.`,
  },
  {
    id: 'RES-2009-0007',
    title: 'Project TALLOW: final report',
    type: 'research',
    dept: 'FOUNDRY',
    clearance: 4,
    date: '2009-11-30',
    caveat: 'ORCON',
    refs: ['LED-2004-0031'],
    body: `Sealed until OBSIDIAN.`,
  },
];
