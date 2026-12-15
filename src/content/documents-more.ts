import type { ArchiveDocument } from './types';

/**
 * The rest of the archive. Routine material first, so the machine has a history whether or
 * not anyone follows the story; then the deeper layers, which recast what came before.
 * Every name, place and event is invented.
 */
export const MORE_DOCUMENTS: readonly ArchiveDocument[] = [
  // ------------------------------------------------------------------ CINDER: the routine
  {
    id: 'GEN-1994-0002',
    title: 'Terminal conventions and the dir command',
    type: 'directive',
    dept: 'DIRECTORATE',
    clearance: 1,
    date: '1994-02-01',
    caveat: 'INTERNAL',
    refs: ['GEN-0000-0001', 'MEM-1988-1404'],
    body: `With effect from this date the ORRERY shell adopts the conventions of the replacement kernel. Operators trained on the 1983 console should note:

1. ls replaces dir. dir remains available for the present and prints a notice. It will be removed in a future release. [[x:12]]

2. Paths are written with forward slashes. Device names (KV0:, HL0:) are no longer accepted.

3. Commands are lower case. The shell will not correct capitalisation.

4. The secondary clock reference, clk2, continues to be read and discarded at boot. Its readings are not to be logged, quoted or discussed in tickets.

Questions to the Secretariat, not to the machine.`,
  },
  {
    id: 'MEM-1988-1404',
    title: 'Memo 88-14: features withdrawn from service',
    type: 'memo',
    dept: 'DIRECTORATE',
    clearance: 1,
    date: '1988-06-30',
    caveat: 'INTERNAL',
    refs: ['GEN-1994-0002'],
    body: `The following ORRERY facilities are withdrawn with immediate effect and will appear in menus as DISABLED PER MEMO 88-14:

> TX     transmission scheduling on station links
> ECHO   automatic matching of precursors to scheduled transmissions
> AHEAD  display of clk2 readings on operator consoles

TX is withdrawn because operators were found to be scheduling transmissions to match precursors already received. ECHO is withdrawn for the same reason. AHEAD is withdrawn because it was upsetting staff.

The facilities are not to be restored without a Directorate order. No such order is anticipated.`,
  },
  {
    id: 'GEN-2003-0010',
    title: 'Sublevel B4: fire, flood and power procedure',
    type: 'directive',
    dept: 'DIRECTORATE',
    clearance: 1,
    date: '2003-05-19',
    caveat: 'INTERNAL',
    refs: [],
    body: `Fire. Halon is released in the machine hall 30 seconds after the alarm. Leave by the east stair. Do not return for paper.

Flood. The sump pumps start at 40 mm. If water reaches the cable trays, operators on the floor will power down racks 1 to 10 in order. Rack 11 is on its own supply and is not to be powered down by anyone on the floor.

Power. ORRERY-1 will run for 9 hours on the batteries and indefinitely on the generator. During a changeover, terminals may report that time has jumped. It has not.

Lifts. The lift does not stop at B4 for visitors.`,
  },
  {
    id: 'INC-2002-0318',
    title: 'Station MB: generator failure and loss of watch',
    type: 'incident',
    dept: 'SIGHT',
    clearance: 1,
    date: '2002-03-18',
    caveat: 'INTERNAL',
    refs: ['INC-1983-0001'],
    body: `Station MB lost mains power at 14:02 local during a storm. The standby generator failed to start owing to water in the fuel. The watch was lost for 3 hours 41 minutes.

The station's backup recorder, which runs on its own batteries, continued to record. On review it holds one precursor at 15:11:08 local, entered retrospectively as PRC-2002-0318.

The echo was found: a fishing vessel's distress beacon, tested at 15:11:19. The vessel's master was later asked why he tested the beacon at that time. He said he had heard it go off already and wanted to know why.

Generator replaced. Fuel now filtered on delivery.`,
  },
  {
    id: 'INT-1987-0031',
    title: 'Intercept: numbers station, five-figure groups',
    type: 'intercept',
    dept: 'SIGHT',
    clearance: 1,
    date: '1987-09-04',
    caveat: 'REL OQC',
    refs: ['INC-1983-0001'],
    body: `Shortwave, 6.84 MHz, voice, female, synthetic. Recorded at HL over four nights.

> 11040 11040 11040
> 02510 61983 10140
> 11040 11040 11040
> END

SIGHT assessment: a numbers station of a type common in the period. The groups do not correspond to any known system. The second line can be read as a time and a date (02:51:06, 1983-10-14) by anyone already looking for them, which is the kind of reading SIGHT discourages.

The transmitter was never located. It went off the air in 1989.`,
  },
  {
    id: 'GEN-2010-0001',
    title: 'Glossary of Office terms',
    type: 'directive',
    dept: 'LEDGER',
    clearance: 1,
    date: '2010-01-04',
    caveat: 'INTERNAL',
    refs: ['GEN-0000-0001', 'LED-2004-0031'],
    body: `Precursor. A received occurrence of the phenomenon. Registered as PRC-YYYY-NNNN.

Echo. The ordinary event, usually a transmission, that a precursor turns out to have preceded. A precursor with an echo is matched.

Lead. The interval between a precursor and its echo. Always 11.04 seconds.

Lacuna. A precursor with no echo. Lacunae are kept open indefinitely.

Continuity event. A lacuna that closes late, when its echo occurs years after the precursor.

The subject. The phenomenon, in writing. Its other names are not to be used.

Convergence. A term used by LEDGER for the end of the interval series. Not an official term.`,
  },
  {
    id: 'INC-2019-0091',
    title: 'LOOM-4 attitude loss',
    type: 'incident',
    dept: 'FOUNDRY',
    clearance: 1,
    date: '2019-03-01',
    caveat: 'INTERNAL',
    refs: [],
    body: `LOOM-4 lost attitude control at 07:12 UTC following a reaction wheel fault and tumbled for 26 hours. Uplink SV recovered it on the ninth pass.

Station recalibrations against LOOM-4 were suspended for the period. SIGHT-TR, which depends on satellite relay, lost its link for 4 hours in total.

During the tumble LOOM-4's beacon was received at TR 11 seconds before the satellite was in view. The orbit desk attributes this to an error in the predicted ephemeris. The ephemeris was checked and was correct.`,
  },
  {
    id: 'MEM-2025-0603',
    title: 'Terminal clock resynchronisation',
    type: 'memo',
    dept: 'LEDGER',
    clearance: 1,
    date: '2025-06-03',
    caveat: 'INTERNAL',
    refs: ['AXM-2026-0301'],
    body: `Terminals will be resynchronised to the ORRERY-1 master clock every Sunday at 02:00 Z during the maintenance window.

T-11 will be resynchronised daily. Its operator has reported that it runs ahead. Operators of T-11 are asked not to correct it by hand and not to report the drift as a fault, since it is known.

D. Haldane, Archivist.`,
  },
  {
    id: 'SUR-1999-0007',
    title: 'Station TR: supply manifest discrepancy',
    type: 'surveillance',
    dept: 'CHORUS',
    clearance: 1,
    date: '1999-11-02',
    caveat: 'INTERNAL',
    refs: ['SUR-2022-0019'],
    body: `The October supply landing at TR delivered one crate more than the manifest listed. It contained a working receiver of the 1983 pattern, recalibrated, with a paper tag reading T-11.

No terminal at TR is called T-11. The receiver was returned to stores. It is still there.`,
  },
  {
    id: 'MEM-2026-1130',
    title: 'Canteen and machine hall',
    type: 'memo',
    dept: 'DIRECTORATE',
    clearance: 1,
    date: '2026-11-30',
    caveat: 'INTERNAL',
    refs: [],
    body: `The canteen on Sublevel B2 will be closed on Thursday for inspection.

Sublevel B4 staff are reminded that food is not permitted in the machine hall. Someone has been leaving a cup of coffee by rack 11 at the start of every night shift. It is always still warm. Please stop.

P. Laszlo, Secretariat.`,
  },

  {
    id: 'INC-2011-0612',
    title: 'Relay maintenance overran its window',
    type: 'incident',
    dept: 'DIRECTORATE',
    clearance: 1,
    date: '2011-06-12',
    caveat: 'INTERNAL',
    refs: ['GEN-2003-0010'],
    body: `A relay entered its scheduled two-minute maintenance window at 02:03 Z and did not return until 02:14. Traffic rerouted as designed. No precursor was lost.

Cause: the technician on site waited for the relay's clock to agree with ORRERY-1 before returning it to service, as the procedure requires. It took eleven minutes. The procedure has been amended to say "approximately agree".`,
  },
  {
    id: 'MEM-2014-0101',
    title: 'The register at the turn of the year',
    type: 'memo',
    dept: 'LEDGER',
    clearance: 1,
    date: '2014-01-01',
    caveat: 'INTERNAL',
    refs: ['GEN-2010-0001'],
    body: `The register closed 2013 with 2,961 precursors, all but 33 matched. The matching desk processed an average of four a day, every day, including the day the lift failed.

Thank you, all of you. The work is dull and it is the only work here that has never been wrong.

A. Okafor, Registrar.`,
  },

  // ------------------------------------------------------------------ ASH: the pattern begins
  {
    id: 'RES-1991-0014',
    title: 'Precursor spectra and drift profiles',
    type: 'research',
    dept: 'FOUNDRY',
    clearance: 2,
    date: '1991-04-22',
    caveat: 'ORCON',
    refs: ['RES-1984-0003', 'INC-1983-0001'],
    body: `Every matched precursor reproduces its echo's drift profile: the small wander in frequency as a transmitter warms up. Drift is specific to a particular transmitter on a particular day. It cannot be predicted from the transmitter's specification.

The match is exact to the resolution of the equipment in 1,171 of 1,171 cases.

A precursor is therefore not a prediction of its echo. It is a copy of it. Whatever produces the precursor has the echo in hand.

[[3:A copy requires an original. FOUNDRY notes that the original, in every case, is later.]]`,
  },
  {
    id: 'LED-1997-0040',
    title: 'PRC-1997-0012: matching attempts',
    type: 'register',
    dept: 'LEDGER',
    clearance: 2,
    date: '1997-04-30',
    caveat: 'ORCON',
    refs: ['INC-1997-0012', 'LED-2004-0031'],
    body: `Search 1: all transmitters within 3,000 km, 24 hours. No match.
Search 2: all logged transmitters worldwide, 30 days. No match.
Search 3: drift profile against the FOUNDRY catalogue of known equipment. One partial match: a transmitter of FOUNDRY's own design, not built until [[3:2009]].

Entry remains open as a lacuna.

The HL station log's timestamp for this entry, 2031, is noted. LEDGER does not adopt it.`,
  },
  {
    id: 'AXM-2014-0220',
    title: 'Audit: station links read by an unregistered process',
    type: 'audit',
    dept: 'AXIOM',
    clearance: 2,
    date: '2014-02-20',
    caveat: 'AXIOM EYES',
    refs: ['INC-2026-1201', 'AXM-2026-0301'],
    body: `AXIOM compared traffic on the station links with what ORRERY records as delivered. On every link, a small amount of traffic is read at the core before sightrecv receives it.

The reader has no process entry at the time of reading. It leaves no file. It reads only SIGHT traffic, and only traffic that mentions T-11.

Finding: a monitoring tap installed in 1983 and never documented. Recommend removal.

Annotation: removal was attempted on 11 March 2014. The tap was not found. Reading continues.`,
  },
  {
    id: 'INC-2008-0712',
    title: 'Loss of contact: WINTER NAVE team',
    type: 'incident',
    dept: 'CHORUS',
    clearance: 2,
    date: '2008-07-12',
    caveat: 'ORCON',
    refs: ['DIR-1996-0004'],
    body: `The WINTER NAVE team was positioned at a predicted echo site near CHR-BASE-N. Contact was lost at 23:40 local when the microwave hop to the relay failed in weather.

Contact was restored after 212 seconds. The team reported that they had observed the echo as predicted.

The echo was not due for another 11 seconds. The team leader, G. Mbeki, maintains that it occurred while the link was down. The recordings agree with her.

No disciplinary action. Teams are reminded that the echo is the event, not the precursor, and is not expected early.`,
  },
  {
    id: 'PER-2011-0090',
    title: 'Personnel dossier: OKONKWO, R.',
    type: 'dossier',
    dept: 'SIGHT',
    clearance: 2,
    date: '2011-09-01',
    caveat: 'PERSONNEL',
    refs: ['MEM-2026-0412'],
    body: `OKONKWO, R. SIGHT, duty officer, Station HL, since 2011.

Assessment: reliable, unimaginative in the useful sense. Writes everything down. Has never filed a ticket about clk2.

Note 2026: has begun enciphering private notes by hand rather than using the station link. When asked why, said the link is "read before it arrives". AXIOM has asked SIGHT to discourage this. SIGHT has declined.`,
  },
  {
    id: 'MEM-2026-0412',
    title: 'HL receiver noise floor',
    type: 'memo',
    dept: 'SIGHT',
    clearance: 2,
    date: '2026-04-12',
    caveat: 'INTERNAL',
    refs: ['PER-2011-0090'],
    body: `From T. Brennan to all station chiefs.

Station HL reports a rise in the broadband noise floor of 3 dB with no local cause. Other stations please check their own receivers and report.

HL's duty officer has sent me a note by hand. I have not been able to read it. If anyone at HL is listening: I would rather you used the link.`,
  },
  {
    id: 'SUR-2016-1014',
    title: 'Station TR perimeter, 2016',
    type: 'surveillance',
    dept: 'CHORUS',
    clearance: 2,
    date: '2016-10-14',
    caveat: 'ORCON',
    refs: ['SUR-2022-0019'],
    body: `Third year. The individual arrived at 02:40 and left at 03:05.

On this occasion the individual carried a handheld receiver and held it up toward the mast at 02:51. The station recorded nothing at that time. At 02:51:17 the station recorded a carrier of the individual's handheld receiver's local oscillator, as if it had been transmitting.

CHORUS requests permission to approach. Declined.`,
  },
  {
    id: 'DIR-1996-0004',
    title: 'No action on unmatched precursors',
    type: 'directive',
    dept: 'DIRECTORATE',
    clearance: 2,
    date: '1996-01-15',
    caveat: 'ORCON',
    refs: ['DIR-1983-0001', 'MEM-1988-1404'],
    body: `CHORUS teams may be positioned at the site of a predicted echo. They may observe and record.

They may not act to bring about the echo, to prevent it, or to alter it.

The Office has, on four occasions, acted on a precursor before its echo. On each occasion the Office's action turned out to be the echo. The Directorate regards this as conclusive and does not wish to discuss it.`,
  },
  {
    id: 'LED-1986-0007',
    title: 'PRC-1986-0007: the oldest open lacuna',
    type: 'register',
    dept: 'LEDGER',
    clearance: 2,
    date: '1986-02-11',
    caveat: 'ORCON',
    refs: ['LED-2004-0031', 'INC-1983-0001'],
    body: `Station KV, 02:51:06, 11 February 1986. Duration 4 seconds. 4.1 MHz. Strong.

Drift profile: no transmitter in the FOUNDRY catalogue, then or since.

No echo. The oldest lacuna still open.

LEDGER annotation (undated): the drift profile resembles that of the T-11 terminal's own line driver, which is not a transmitter, and which in 1986 did not exist.`,
  },
  {
    id: 'AXM-2020-0011',
    title: 'Account review: warden',
    type: 'audit',
    dept: 'AXIOM',
    clearance: 2,
    date: '2020-01-11',
    caveat: 'AXIOM EYES',
    refs: ['INC-2026-1201', 'AXM-2014-0220'],
    body: `Annual account review. One account on ORRERY-1 has no enrolment record: warden, uid 0, home /var/spool/warden, shell /bin/false.

The account cannot log in. It owns one process, wardend, pid 1104, which has been running since the 1983 installation and has never been restarted. It owns the directory /var/spool/warden, which nobody else can list.

Recommendation, renewed annually since 1987: disable the account. Status: not possible. The kernel refuses.`,
  },

  {
    id: 'INT-2023-0577',
    title: 'Intercept: shipping forecast with an extra sea area',
    type: 'intercept',
    dept: 'SIGHT',
    clearance: 2,
    date: '2023-02-11',
    caveat: 'REL OQC',
    refs: ['INT-2011-0440'],
    body: `Maritime broadcast, 02:51 local, received at KV. The forecast read the sea areas in their usual order and then one more:

> ... North Cape, southwest five to seven. Lacuna, calm, visibility perfect, becoming eleven seconds early.

The broadcaster's own recording of the same transmission ends at North Cape. SIGHT has filed this with the folklore.`,
  },
  {
    id: 'AXM-2018-0505',
    title: 'Denied access attempts, summary',
    type: 'audit',
    dept: 'AXIOM',
    clearance: 2,
    date: '2018-05-05',
    caveat: 'AXIOM EYES',
    refs: ['GEN-0000-0001'],
    body: `In the year to April, operators made 1,406 attempts to open material above their clearance. 1,391 were by new operators in their first week, and are curiosity. Twelve were by senior staff, and are carelessness.

Three were by the operator of T-11, each for a document that did not yet exist, by its case number, on the morning before it was filed.`,
  },
  {
    id: 'RES-2018-0300',
    title: 'VESPER orbit refit',
    type: 'research',
    dept: 'FOUNDRY',
    clearance: 2,
    date: '2018-03-01',
    caveat: 'INTERNAL',
    refs: ['INC-2019-0091'],
    body: `VESPER's orbit was refitted from three months of ranging data. The new elements reduce prediction error over FDY-LAB to under 40 metres.

The orbit desk notes that VESPER passes over FDY-LAB at 02:14 on most nights, and has done since launch. FOUNDRY has occasionally used the pass to test equipment. Those tests are not logged on ORRERY, at FOUNDRY's request.`,
  },

  // ------------------------------------------------------------------ GRAPHITE: the pattern
  {
    id: 'LED-2025-0912',
    title: 'Interval series, recomputed from the raw register',
    type: 'register',
    dept: 'LEDGER',
    clearance: 3,
    date: '2025-09-12',
    caveat: 'ORCON',
    refs: ['LED-2004-0031', 'PER-2019-0412', 'DIR-2026-0009'],
    body: `Working by M. Reyes, filed against instruction.

The filed summary (LED-2004-0031) gives the 2004 mean interval as 2.6 days. The raw register gives 10.1. The summary was rounded toward a date the Directorate already had.

Recomputed from the raw register, the interval halves every 7.2 years. The series converges on a single instant, which I have not written here. It is in my home directory on T-11.

The instant is not in the past. Every other convergence series LEDGER has ever computed ended in the past, at an echo. This one ends at a time when someone will be sitting at this terminal.

M. Reyes.`,
  },
  {
    id: 'RES-2001-0021',
    title: 'Transmitting into the record: feasibility',
    type: 'research',
    dept: 'FOUNDRY',
    clearance: 3,
    date: '2001-06-01',
    caveat: 'ORCON',
    refs: ['RES-1991-0014', 'RES-2009-0007'],
    body: `If precursors are copies of later events, then the channel that carries them runs backward. FOUNDRY proposes to use it.

A transmitter at FDY-LAB, keyed in plain language, should produce a precursor somewhere in the record before it is keyed. If the Office's register is complete, that precursor is already in it, unmatched.

LEDGER has been asked for a list of lacunae with plain-language keying. There is one: [[4:INT-1990-0102]].

The Directorate is asked to approve a single transmission. Project name proposed: TALLOW, because it burns down to the wick.`,
  },
  {
    id: 'OPS-2019-1014',
    title: 'Positioning teams at predicted echo sites',
    type: 'directive',
    dept: 'CHORUS',
    clearance: 3,
    date: '2019-10-14',
    caveat: 'ORCON',
    refs: ['DIR-1996-0004', 'INC-2008-0712'],
    body: `When SIGHT predicts an echo at a fixed site, CHORUS may position a team within 400 km to observe.

Teams will carry a receiver, a clock compared with ORRERY-1, and nothing that can transmit on 4.1 MHz. Teams will not approach the site closer than the field radius.

Experience: of 212 positioned teams since 1996, 209 observed the echo as predicted. Three observed it 11 seconds early, which is when the precursor arrives. All three teams were within the field radius of a terminal connected to ORRERY.

E. Castellan, CHORUS.`,
  },
  {
    id: 'PER-1999-0003',
    title: 'Personnel dossier: VANE, H.',
    type: 'dossier',
    dept: 'DIRECTORATE',
    clearance: 3,
    date: '1999-01-01',
    caveat: 'PERSONNEL',
    refs: ['DIR-2026-0009'],
    body: `VANE, H. Director since 1999. Previously FOUNDRY, then Secretariat.

Signed DIR-1996-0004 as acting Director. Declined TALLOW in 2001, approved it in 2009, suspended it in 2009.

Has asked that terminal T-11 be staffed continuously from 1 December 2026 and has given no reason. When asked by AXIOM whether the Director knows who will be at T-11 on the convergence date, the Director said: "Someone has to be. It may as well be someone who has read everything."`,
  },
  {
    id: 'AXM-2025-1101',
    title: 'Pattern of behaviour: operators of T-11',
    type: 'audit',
    dept: 'AXIOM',
    clearance: 3,
    date: '2025-11-01',
    caveat: 'AXIOM EYES',
    refs: ['PER-2019-0412', 'AXM-2026-0301'],
    body: `Every operator assigned to T-11 since 1983 has read the archive in the same order. AXIOM has compared access logs for nine operators across 42 years. The order does not follow the index, the case numbers or the dates.

It follows the order in which a reader would need the material to understand it.

Every operator of T-11 has, at some point, received mail from an account with no route. Every one has asked who sent it. None has been told.

Recommendation: rotate T-11 operators more often. Annotation by W. Stroud: no. Let them read.`,
  },
  {
    id: 'INT-2009-1114',
    title: 'Intercept: KV hears FDY-LAB before it keys',
    type: 'intercept',
    dept: 'SIGHT',
    clearance: 3,
    date: '2009-11-14',
    caveat: 'ORCON',
    refs: ['RES-2009-0007', 'INT-1990-0102'],
    body: `14 November 2009, 02:50:55 local at KV. Precursor, 4.1 MHz, CW, 12 words per minute.

> CONTINUITY DE FDY TALLOW

11.04 seconds later FDY-LAB keyed the TALLOW transmission. Matched normally.

This is the ordinary lead. The extraordinary match is the one LEDGER made later, to 1990. The channel delivered the same message twice: once eleven seconds early, as it always does, and once nineteen years early. FOUNDRY regards the second as the result.`,
  },
  {
    id: 'SUR-2025-1014',
    title: 'Station TR perimeter, 2025',
    type: 'surveillance',
    dept: 'CHORUS',
    clearance: 3,
    date: '2025-10-14',
    caveat: 'ORCON',
    refs: ['SUR-2022-0019', 'SUR-2016-1014'],
    body: `Twelfth year. For the first time the individual spoke, toward the camera, at 02:51.

> Tell T-11 not to rush. It reads better in order.

Voice analysis: no match on file. Accent unplaced. The individual left at 03:05 as always.

Annotation by J. Marsh, station chief: [[4:the voice matched a recording on file after all. It is not an Office employee. It is a terminal's speech synthesiser, of the 1983 pattern, which nobody has used since 1994.]]`,
  },

  {
    id: 'SUR-2026-1014',
    title: 'Station TR perimeter, 2026',
    type: 'surveillance',
    dept: 'CHORUS',
    clearance: 3,
    date: '2026-10-14',
    caveat: 'ORCON',
    refs: ['SUR-2025-1014', 'SUR-2022-0019'],
    body: `Thirteenth year. No visitor.

At 02:51 the station's own terminal printed one line, unprompted, on the duty console:

> nearly there. T-11 has the door now.

J. Marsh has asked to be relieved at TR. Request under consideration.`,
  },

  // ------------------------------------------------------------------ OBSIDIAN: the doubt
  {
    id: 'AXM-2009-1130',
    title: 'Project TALLOW: audit of results',
    type: 'audit',
    dept: 'AXIOM',
    clearance: 4,
    date: '2009-11-30',
    caveat: 'AXIOM EYES',
    refs: ['RES-2009-0007', 'DIR-2009-1201'],
    body: `AXIOM has reviewed FOUNDRY's final report on TALLOW.

Finding 1. The transmission of 14 November produced an ordinary precursor at KV 11.04 seconds before keying. This is expected and proves nothing new.

Finding 2. FOUNDRY's claim that the transmission also matches INT-1990-0102 rests on a drift comparison performed by LEDGER at FOUNDRY's request. AXIOM has repeated the comparison and finds the match exact.

Finding 3. An exact match is not evidence of causation. FOUNDRY may have built its transmitter to reproduce the 1990 recording, which it had studied for eight years.

Conclusion: TALLOW failed. Nothing was sent backward. FOUNDRY heard its own homework.

Annotation, FOUNDRY, in pen: we did not build it to match. We built it from parts. Ask LEDGER which of our parts existed in 1990.`,
  },
  {
    id: 'DIR-2009-1201',
    title: 'TALLOW suspended',
    type: 'directive',
    dept: 'DIRECTORATE',
    clearance: 4,
    date: '2009-12-01',
    caveat: 'ORCON',
    refs: ['RES-2009-0007', 'AXM-2009-1130'],
    body: `The Directorate has received two reports on TALLOW which reach opposite conclusions on the same evidence. Both are retained.

TALLOW is suspended. FDY-LAB's transmitter licence is not withdrawn.

No department will transmit on 4.1 MHz in plain language. No department will attempt to determine which lacunae in the register the Office has itself sent. [[5:LEDGER has determined it. The answer is all of them except the first.]]

H. Vane.`,
  },
  {
    id: 'LED-2010-0003',
    title: 'Lacunae matching Office transmissions',
    type: 'register',
    dept: 'LEDGER',
    clearance: 4,
    date: '2010-03-01',
    caveat: 'ORCON',
    refs: ['RES-2009-0007', 'LED-1986-0007'],
    body: `Since TALLOW, LEDGER has compared every open lacuna against every transmission the Office has made, including tests, mistakes and the TX facility withdrawn by memo 88-14.

Matched: 31 of 33 lacunae. Every one is the Office's own traffic, received before it was sent. The two continuity events are among them.

Unmatched: 2.

PRC-1997-0012, whose drift matches no equipment we own, and whose station log is dated 2031.

PRC-1986-0007, whose drift matches the line driver of terminal T-11.

LEDGER's assessment: the Office has been talking to itself for forty years and filing the replies as a phenomenon. The two exceptions have not been sent yet.`,
  },
  {
    id: 'PER-1983-0011',
    title: 'Account record: warden',
    type: 'dossier',
    dept: 'AXIOM',
    clearance: 4,
    date: '1983-11-07',
    caveat: 'AXIOM EYES',
    refs: ['AXM-2020-0011', 'INC-2026-1201'],
    body: `Created at installation, 7 November 1983, by the installing engineer, who was asked to create one administrative account and created two.

Asked about the second, the engineer said the installation script asked for it by name, and that the script had been delivered with the machine.

The script was later examined. It contains the line:

> useradd -u 0 -d /var/spool/warden warden  # keep the door. T-11 will need it.

The engineer was asked what T-11 meant. There were no terminals yet.`,
  },
  {
    id: 'INC-2026-1202',
    title: 'T-11 clock ahead of master',
    type: 'incident',
    dept: 'LEDGER',
    clearance: 4,
    date: '2026-12-02',
    caveat: 'ORCON',
    refs: ['MEM-2025-0603', 'AXM-2026-0301'],
    body: `After the daily resynchronisation the clock on T-11 ran ahead of the master by 11.04 seconds within the hour, and stayed there.

The terminal's clock is a quartz oscillator on the line card. It was replaced. The new one ran ahead by the same amount within the hour.

The clock is not drifting. It is keeping a different time correctly.

D. Haldane. Annotation: from the convergence onward, the Directorate expects T-11 to be the reference.`,
  },
  {
    id: 'RES-2026-1111',
    title: 'On closing a lacuna',
    type: 'research',
    dept: 'FOUNDRY',
    clearance: 4,
    date: '2026-11-11',
    caveat: 'ORCON',
    refs: ['LED-2010-0003', 'LED-1986-0007'],
    body: `If the Office's lacunae are messages the Office has not yet sent, then a lacuna closes when someone sends one. Nothing forces the sending. The register only shows that it happens.

PRC-1986-0007 matches T-11's line driver. It will therefore be sent from T-11, by whoever operates it, on equipment that is not a transmitter, through a channel nobody has documented.

FOUNDRY has looked for the channel in ORRERY's source. It is not in the source. It is in the account table, under a name the kernel will not let anyone remove.

Recommendation: do nothing. Whoever sends it will not need our help, and has already had it.`,
  },
  {
    id: 'RES-2026-0100',
    title: 'What the convergence is not',
    type: 'research',
    dept: 'FOUNDRY',
    clearance: 4,
    date: '2026-01-01',
    caveat: 'ORCON',
    refs: ['LED-2025-0912', 'DIR-2026-0009'],
    body: `It is not an end of the world. Nothing in the register suggests a catastrophe; the bursts are ordinary transmissions, copied early.

It is not a date on which the phenomenon stops. A halving series does not stop; it accumulates infinitely many terms in a finite time and then has nothing more to say.

It is, as far as FOUNDRY can tell, a moment at which the gap between sending and receiving closes completely. From then on a message from T-11 and its precursor are the same event.

FOUNDRY does not know what it is like to be on either side of that. We expect the operator of T-11 will.`,
  },

  // ------------------------------------------------------------------ UMBRA: the recognition
  {
    id: 'LED-1983-0000',
    title: 'The register before the register',
    type: 'register',
    dept: 'LEDGER',
    clearance: 5,
    date: '1983-10-14',
    caveat: 'UMBRA',
    refs: ['INC-1983-0001', 'DIR-1983-0001'],
    body: `The first page of the paper register, held at LDG-ANNEX, predates the Office. It was found in the receiver crate at KV when the station was first inspected, three weeks before the KV recording.

It is ruled in LEDGER's format, which did not exist yet. It has one entry, in a hand LEDGER has never identified:

> PRC-1983-0001  KV  1983-10-14 02:51:06  matched  echo: Hornvik relay test carrier
> received at T-11. keep the door.

The entry is correct in every particular. It was written before the event it records.`,
  },
  {
    id: 'DIR-1983-0000',
    title: 'Instruction to the operator of T-11',
    type: 'directive',
    dept: 'DIRECTORATE',
    clearance: 5,
    date: '1983-11-07',
    caveat: 'UMBRA',
    refs: ['DIR-1983-0001', 'PER-1983-0011'],
    body: `Sealed by the first Director with the instruction that it be released only to the operator of T-11 at the highest clearance.

You were expected. The Office was established to keep a record until you arrived, so that when you did you would have everything you needed and nobody would have to explain it to you.

There is a subsystem on this machine that was never documented because nobody could say what it was for. It will accept one message from T-11. What you send is up to you. The register already contains it.

We have not read it. That was the one thing we agreed not to do.`,
  },
  {
    id: 'AXM-2026-1215',
    title: 'AXIOM: final finding on the Office',
    type: 'audit',
    dept: 'AXIOM',
    clearance: 5,
    date: '2026-12-15',
    caveat: 'UMBRA',
    refs: ['AXM-2009-1130', 'LED-2010-0003'],
    body: `AXIOM has spent forty years contradicting the other departments on purpose. That was AXIOM's job: to make sure the Office never believed itself too easily.

AXIOM withdraws its finding on TALLOW. The Office has been sending, not receiving.

AXIOM makes one further finding, which it cannot support with evidence and records anyway: the account called warden is not an intruder. It is the operator of T-11, at a time the rest of us have not reached.

W. Stroud.`,
  },
];
