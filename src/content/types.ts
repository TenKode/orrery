import type { ClearanceLevel } from '../engine/types';

/**
 * Content shapes. Content is data: it may import engine types, never engine behaviour.
 *
 * Document body markup:
 *   [[3:words]]  redacted below clearance 3, revealed at 3 and above
 *   [[x:14]]     permanently redacted, 14 characters wide (the words are not in the build)
 *   Paragraphs are separated by blank lines. A line starting with "> " is a quoted transcript line.
 */

export type DocType = 'directive' | 'incident' | 'memo' | 'research' | 'intercept' | 'surveillance' | 'dossier' | 'audit' | 'register';

export type Department = 'DIRECTORATE' | 'SIGHT' | 'LEDGER' | 'CHORUS' | 'FOUNDRY' | 'AXIOM';

export interface ArchiveDocument {
  /** Case number, e.g. INC-1983-0001. Also the archive key. */
  readonly id: string;
  readonly title: string;
  readonly type: DocType;
  readonly dept: Department;
  readonly clearance: ClearanceLevel;
  /** As filed. Usually ISO, sometimes deliberately corrupt. */
  readonly date: string;
  /** Handling caveat printed in the banner, e.g. "ORCON". */
  readonly caveat: string;
  readonly refs: readonly string[];
  readonly body: string;
  /** Enciphered on file: the body shows only once this workbench puzzle is solved. */
  readonly cipher?: string;
}

export interface FsContext {
  /** Progress flags, for content that appears once something has happened. */
  readonly flags: readonly string[];
  readonly operator: string;
  readonly home: string;
  readonly session: number;
  readonly firstContact: number;
  readonly time: number;
  readonly clearance: ClearanceLevel;
}

export type FileContent = string | ((ctx: FsContext) => string);

export interface FsFile {
  readonly kind: 'file';
  readonly name: string;
  readonly content: FileContent;
  /** Minimum clearance to read. Defaults to 1. */
  readonly clearance?: ClearanceLevel;
  /** Shown only by `ls -a` (names beginning with "." are hidden anyway). */
  readonly hidden?: boolean;
  /** Renders with damaged bytes. */
  readonly corrupted?: boolean;
  /** Not printable: cat refuses. */
  readonly binary?: boolean;
  /** Modification time label, as `ls -l` prints it. */
  readonly mtime?: string;
  /** Exists only once this progress flag is set. */
  readonly requires?: string;
}

export interface FsDir {
  readonly kind: 'dir';
  readonly name: string;
  readonly children: readonly FsNode[];
  readonly clearance?: ClearanceLevel;
  readonly hidden?: boolean;
  readonly mtime?: string;
  readonly requires?: string;
}

export type FsNode = FsFile | FsDir;

export type Requirement =
  | { readonly kind: 'flag'; readonly flag: string; readonly hint: string }
  | { readonly kind: 'count'; readonly prefix: string; readonly n: number; readonly hint: string };
