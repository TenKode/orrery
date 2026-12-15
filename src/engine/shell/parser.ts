/** Tokenises a command line: whitespace-separated words, single or double quotes, backslash escapes. */

export interface Parsed {
  readonly argv: readonly string[];
  /** Set when a quote was left open; the command is rejected with this message. */
  readonly error: string | null;
}

export function tokenize(line: string): Parsed {
  const argv: string[] = [];
  let cur = '';
  let inWord = false;
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i] as string;
    if (quote) {
      if (c === quote) quote = null;
      else if (c === '\\' && quote === '"' && i + 1 < line.length) cur += line[++i];
      else cur += c;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      inWord = true;
    } else if (c === '\\' && i + 1 < line.length) {
      cur += line[++i];
      inWord = true;
    } else if (/\s/.test(c)) {
      if (inWord) argv.push(cur);
      cur = '';
      inWord = false;
    } else {
      cur += c;
      inWord = true;
    }
  }
  if (quote) return { argv: [], error: `unterminated ${quote === '"' ? 'double' : 'single'} quote` };
  if (inWord) argv.push(cur);
  return { argv, error: null };
}

/** Splits argv into flags (-a, --purge, -al expands to -a -l) and positional arguments. */
export function splitFlags(args: readonly string[]): { flags: Set<string>; rest: string[] } {
  const flags = new Set<string>();
  const rest: string[] = [];
  let literal = false;
  for (const a of args) {
    if (literal || !a.startsWith('-') || a === '-') rest.push(a);
    else if (a === '--') literal = true;
    else if (a.startsWith('--')) flags.add(a.slice(2));
    else for (const ch of a.slice(1)) flags.add(ch);
  }
  return { flags, rest };
}
