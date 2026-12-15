import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { OutLine, ShellEnv } from '../../engine/shell';
import { COMMAND_NAMES, complete, execute } from '../../engine/shell';
import { tilde, Vfs } from '../../engine/vfs';
import { useOs, useSim, useSystem } from '../../os/system';
import './terminal.css';

const SCROLLBACK = 1000;
const vfsCache = new Map<string, Vfs>();
function vfsFor(operator: string): Vfs {
  let v = vfsCache.get(operator);
  if (!v) {
    v = new Vfs(operator, COMMAND_NAMES);
    vfsCache.set(operator, v);
  }
  return v;
}

interface Line extends OutLine {
  readonly id: number;
  readonly cmd?: boolean;
}

export interface TerminalHandle {
  insert(text: string): void;
  submit(): void;
  tab(): void;
  historyUp(): void;
}

/**
 * The terminal: an interpreter session over the shared engine. Output streams in
 * a few lines per frame so long listings scroll like a real teletype.
 */
export function TerminalView({ focused, onReady }: { focused: boolean; onReady?: (h: TerminalHandle) => void }) {
  const { engine, nvram } = useSystem();
  const os = useOs();
  const operator = useSim((s) => s.operator);
  const integrity = useSim((s) => s.integrity);
  const vfs = vfsFor(operator);
  const [cwd, setCwd] = useState(vfs.home);
  const nextId = useRef(0);
  // Greeting: the message of the day, present from the first frame.
  const [lines, setLines] = useState<Line[]>(() => {
    const s = engine.getState();
    const motd = vfs.lookup('/etc/motd', s.clearance);
    const text =
      motd.ok && motd.node.kind === 'file'
        ? vfs.read(motd.node, { operator, home: vfs.home, session: s.session, firstContact: s.firstContact, time: s.time, clearance: s.clearance, flags: s.flags })
        : '';
    return [...text.split('\n'), ''].map((t, i) => ({ id: -1 - i, text: t, tone: 'dim' as const }));
  });
  const [input, setInput] = useState('');
  const [caret, setCaret] = useState(0);
  const [streaming, setStreaming] = useState(false);
  const queue = useRef<OutLine[]>([]);
  const histIdx = useRef<number | null>(null);
  const draft = useRef('');
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);

  const apps = useMemo(() => os.apps.map((a) => ({ id: a.id, exec: a.exec, title: a.title, minClearance: a.minClearance })), [os.apps]);

  const env = useCallback(
    (): ShellEnv => ({ state: engine.getState(), cwd, history: nvram.get().history, vfs, apps, cols: columnsOf(scrollRef.current) }),
    [engine, nvram, cwd, vfs, apps],
  );

  const push = useCallback((out: readonly OutLine[]) => {
    queue.current.push(...out);
    setStreaming(true);
  }, []);

  // Stream queued output: a handful of lines per frame, faster when the backlog is long.
  useEffect(() => {
    if (!streaming) return;
    let raf = 0;
    const step = () => {
      const q = queue.current;
      if (q.length === 0) {
        setStreaming(false);
        return;
      }
      const n = Math.max(1, Math.ceil(q.length / 12));
      const batch = q.splice(0, n);
      setLines((prev) => {
        const next = prev.concat(batch.map((l) => ({ ...l, id: nextId.current++ })));
        return next.length > SCROLLBACK ? next.slice(next.length - SCROLLBACK) : next;
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [streaming]);

  const flush = useCallback(() => {
    const q = queue.current.splice(0);
    if (q.length === 0) return;
    setLines((prev) => prev.concat(q.map((l) => ({ ...l, id: nextId.current++ }))).slice(-SCROLLBACK));
  }, []);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [lines, input]);

  useEffect(() => {
    if (focused) inputRef.current?.focus({ preventScroll: true });
  }, [focused]);

  const run = useCallback(
    (raw: string) => {
      flush();
      const prompt = `${operator.toLowerCase()}@t11:${tilde(cwd, vfs.home)}$ ${raw}`;
      setLines((prev) => prev.concat({ id: nextId.current++, text: prompt, tone: 'hi', cmd: true }).slice(-SCROLLBACK));
      histIdx.current = null;
      const trimmed = raw.trim();
      if (!trimmed) return;
      nvram.update((d) => (d.history.at(-1) === trimmed ? d : { ...d, history: [...d.history, trimmed].slice(-200) }));
      const r = execute(trimmed, env());
      for (const i of r.intents) engine.dispatch(i);
      engine.dispatch({ type: 'flag', flag: `ran:${trimmed.split(/\s+/)[0]?.toLowerCase() ?? ''}` });
      setCwd(r.cwd);
      let cleared = false;
      for (const e of r.effects) {
        if (e.type === 'clear') cleared = true;
        else if (e.type === 'open') os.openApp(e.appId, e.arg);
        else if (e.type === 'reboot') window.setTimeout(() => os.reboot(), 600);
        else if (e.type === 'purge') window.setTimeout(() => os.purge(), 900);
        else if (e.type === 'lacuna') window.setTimeout(() => os.lacuna(), 700);
      }
      if (cleared) {
        queue.current = [];
        setLines([]);
      } else {
        push(r.lines);
      }
    },
    [cwd, engine, env, flush, nvram, operator, os, push, vfs.home],
  );

  const setText = (t: string) => {
    setInput(t);
    setCaret(t.length);
    requestAnimationFrame(() => inputRef.current?.setSelectionRange(t.length, t.length));
  };

  const recall = (dir: -1 | 1) => {
    const h = nvram.get().history;
    if (h.length === 0) return;
    if (histIdx.current === null) {
      if (dir === 1) return;
      draft.current = input;
      histIdx.current = h.length;
    }
    const i = Math.max(0, Math.min(h.length, histIdx.current + dir));
    histIdx.current = i;
    setText(i === h.length ? draft.current : (h[i] ?? ''));
  };

  const tab = () => {
    const c = complete(input, env());
    if (c.input !== input) setText(c.input);
    if (c.options.length > 0) {
      flush();
      push([{ text: `${operator.toLowerCase()}@t11:${tilde(cwd, vfs.home)}$ ${input}`, tone: 'dim' }, { text: c.options.join('  '), tone: 'normal' }]);
    }
  };

  const handleRef = useRef<TerminalHandle | null>(null);
  useLayoutEffect(() => {
    handleRef.current = {
      insert: (t) => {
        setText(input + t);
        inputRef.current?.focus({ preventScroll: true });
      },
      submit: () => {
        run(input);
        setText('');
      },
      tab,
      historyUp: () => recall(-1),
    };
  });
  useEffect(() => {
    onReady?.({
      insert: (t) => handleRef.current?.insert(t),
      submit: () => handleRef.current?.submit(),
      tab: () => handleRef.current?.tab(),
      historyUp: () => handleRef.current?.historyUp(),
    });
  }, [onReady]);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.altKey || e.metaKey) return;
    if (e.ctrlKey) {
      const k = e.key.toLowerCase();
      if (k === 'l') {
        e.preventDefault();
        queue.current = [];
        setLines([]);
      } else if (k === 'c') {
        e.preventDefault();
        queue.current = [];
        setStreaming(false);
        setLines((prev) => prev.concat({ id: nextId.current++, text: `${operator.toLowerCase()}@t11:${tilde(cwd, vfs.home)}$ ${input}^C`, tone: 'dim' }));
        setText('');
      } else if (k === 'u') {
        e.preventDefault();
        setText('');
      }
      return;
    }
    switch (e.key) {
      case 'Enter':
        e.preventDefault();
        run(input);
        setText('');
        break;
      case 'Tab':
        e.preventDefault();
        tab();
        break;
      case 'ArrowUp':
        e.preventDefault();
        recall(-1);
        break;
      case 'ArrowDown':
        e.preventDefault();
        recall(1);
        break;
    }
  };

  const prompt = `${operator.toLowerCase()}@t11:${tilde(cwd, vfs.home)}$`;
  const stutter = integrity < 90;

  return (
    <div
      className="term"
      onMouseUp={() => {
        if (!window.getSelection()?.toString()) inputRef.current?.focus({ preventScroll: true });
      }}
    >
      <div
        ref={scrollRef}
        className="term-scroll selectable"
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
        }}
      >
        <div className="term-lines" role="log" aria-live="polite" aria-relevant="additions">
          {lines.map((l) => (
            <div key={l.id} className={`term-line t-${l.tone}${l.cmd ? ' cmd' : ''}`}>
              {l.text || ' '}
            </div>
          ))}
        </div>
        <div className={streaming ? 'term-input busy' : 'term-input'}>
          <span className="term-prompt">{prompt}</span>
          <span className="term-typed">
            {input.slice(0, caret)}
            <span key={input} className={`term-cursor${stutter ? ' stutter' : ''}${focused ? '' : ' idle'}`}>
              {input[caret] ?? ' '}
            </span>
            {input.slice(caret + 1)}
          </span>
          <input
            ref={inputRef}
            className="term-capture"
            value={input}
            aria-label="Command input"
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
            onChange={(e) => {
              setInput(e.target.value);
              setCaret(e.target.selectionStart ?? e.target.value.length);
              histIdx.current = null;
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? input.length)}
            onKeyDown={onKeyDown}
          />
        </div>
      </div>
    </div>
  );
}

/** Character columns that fit in the scrollback (monospace advance is 0.6em). */
function columnsOf(el: HTMLElement | null): number {
  if (!el) return 80;
  const style = getComputedStyle(el);
  const inner = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const advance = parseFloat(style.fontSize) * 0.6;
  return advance > 0 ? Math.floor(inner / advance) : 80;
}
