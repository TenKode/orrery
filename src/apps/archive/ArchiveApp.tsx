import { useEffect, useMemo, useRef, useState } from 'react';
import type { ArchiveDocument, DocType } from '../../content/types';
import type { ArchiveScope, Paragraph } from '../../engine/archive';
import { allDocuments, getDocument, readLevel, renderBody, search } from '../../engine/archive';
import { CLEARANCE_NAMES } from '../../engine';
import type { AppProps } from '../../os/apps';
import { useAppRequest } from '../../os/requests';
import { useOs, useSim, useSystem } from '../../os/system';
import './archive.css';

const TYPES: readonly (DocType | 'all')[] = ['all', 'incident', 'directive', 'memo', 'research', 'intercept', 'surveillance', 'register', 'audit', 'dossier'];

/** LEDGERD: the Office archive. Search, filter, read; sealed material shows its header and nothing else. */
/** Authored cases plus what the running world has filed, and anything LEDGER released early. */
function useScope(): ArchiveScope {
  const incidents = useSim((s) => s.world.incidents);
  const intercepts = useSim((s) => s.world.intercepts);
  const flags = useSim((s) => s.flags);
  const operator = useSim((s) => s.operator);
  const firstContact = useSim((s) => s.firstContact);
  return useMemo(() => ({ world: { incidents, intercepts }, flags, self: { operator, firstContact } }), [incidents, intercepts, flags, operator, firstContact]);
}

export function ArchiveApp(_props: AppProps) {
  const clearance = useSim((s) => s.clearance);
  const flags = useSim((s) => s.flags);
  const scope = useScope();
  const [query, setQuery] = useState('');
  const [type, setType] = useState<DocType | 'all'>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [trail, setTrail] = useState<string[]>([]);

  // A case number passed by another program or `open archive <case>` opens that case.
  const req = useAppRequest('archive');
  const [seenReq, setSeenReq] = useState(0);
  if (req && req.seq !== seenReq) {
    setSeenReq(req.seq);
    if (getDocument(req.arg, scope)) {
      setOpenId(req.arg);
      setTrail([]);
      setQuery('');
      setType('all');
    }
  }

  const rows = useMemo(() => {
    const base = query.trim() ? search(query, clearance, scope).map((h) => h.doc) : [...allDocuments(scope)].sort((a, b) => a.id.localeCompare(b.id));
    return type === 'all' ? base : base.filter((d) => d.type === type);
  }, [query, type, clearance, scope]);

  const read = useMemo(() => new Set(flags.filter((f) => f.startsWith('doc:')).map((f) => f.slice(4))), [flags]);
  const doc = openId ? getDocument(openId, scope) : undefined;

  const open = (id: string, fromRef = false) => {
    setTrail((t) => (fromRef && openId ? [...t, openId] : t));
    setOpenId(id);
  };

  return (
    <div className="arc">
      <aside className="arc-index" aria-label="Archive index">
        <div className="arc-search">
          <span className="label">find</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false} aria-label="Search the archive" placeholder="case, title, words" />
        </div>
        <div className="arc-types" role="toolbar" aria-label="Filter by type">
          {TYPES.map((t) => (
            <button key={t} type="button" className={t === type ? 'on' : ''} aria-pressed={t === type} onClick={() => setType(t)}>
              {t === 'all' ? 'ALL' : t.slice(0, 4).toUpperCase()}
            </button>
          ))}
        </div>
        <div className="arc-count label">
          {rows.length} cases · {read.size} read
        </div>
        <ul className="arc-list" role="listbox" aria-label="Cases">
          {rows.map((d) => {
            const sealed = d.clearance > readLevel(d, clearance, flags);
            return (
              <li key={d.id} role="none">
                <button
                  type="button"
                  role="option"
                  aria-selected={d.id === openId}
                  className={`arc-row${d.id === openId ? ' sel' : ''}${sealed ? ' sealed' : ''}`}
                  onClick={() => open(d.id)}
                >
                  <span className="arc-row-id">{d.id}</span>
                  <span className="arc-row-c">C{d.clearance}</span>
                  <span className="arc-row-mark" aria-label={read.has(d.id) ? 'read' : undefined}>
                    {read.has(d.id) ? '▪' : ''}
                  </span>
                  <span className="arc-row-title">{d.title}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      <section className="arc-doc" aria-label="Document">
        {doc ? (
          <DocumentView
            key={doc.id}
            doc={doc}
            scope={scope}
            onRef={(id) => open(id, true)}
            onBack={
              trail.length
                ? () => {
                    setOpenId(trail.at(-1) ?? null);
                    setTrail((t) => t.slice(0, -1));
                  }
                : null
            }
          />
        ) : (
          <div className="arc-empty">
            <div className="label">LEDGER / central archive</div>
            <p>Select a case. Material above {`C${clearance} ${CLEARANCE_NAMES[clearance]}`} is listed and sealed.</p>
          </div>
        )}
      </section>
    </div>
  );
}

function DocumentView({ doc, scope, onRef, onBack }: { doc: ArchiveDocument; scope: ArchiveScope; onRef: (id: string) => void; onBack: (() => void) | null }) {
  const { engine } = useSystem();
  const clearance = useSim((s) => s.clearance);
  const level = readLevel(doc, clearance, scope.flags);
  const released = level > clearance;
  const flags = scope.flags;
  const body = useMemo(() => renderBody(doc, level, flags), [doc, level, flags]);
  const locked = doc.cipher !== undefined && !(flags ?? []).includes(`solved:${doc.cipher}`);
  const os = useOs();
  const readable = body !== null;
  const reported = useRef(false);

  useEffect(() => {
    if (readable) engine.dispatch({ type: 'flag', flag: `doc:${doc.id}` });
    else if (!reported.current) {
      reported.current = true;
      engine.dispatch({ type: 'access/denied', target: doc.id });
    }
  }, [doc.id, readable, engine]);

  const banner = `C${doc.clearance} ${CLEARANCE_NAMES[doc.clearance]} // ${doc.dept} // ${doc.caveat}`;
  return (
    <article className="arc-paper">
      {onBack ? (
        <button type="button" className="arc-back" onClick={onBack}>
          &lt; back
        </button>
      ) : null}
      <div className="arc-banner">{banner}</div>
      {released ? <div className="arc-released">RELEASED TO C{clearance} BY LEDGER · REASON FIELD EMPTY</div> : null}
      <header className="arc-head">
        <dl>
          <div>
            <dt>Case</dt>
            <dd>{doc.id}</dd>
          </div>
          <div>
            <dt>Filed</dt>
            <dd className={/\?/.test(doc.date) ? 'corrupt' : ''}>{doc.date}</dd>
          </div>
          <div>
            <dt>Origin</dt>
            <dd>{doc.dept}</dd>
          </div>
          <div>
            <dt>Type</dt>
            <dd>{doc.type.toUpperCase()}</dd>
          </div>
        </dl>
        <div className="arc-caveat">{doc.caveat}</div>
      </header>
      <h2 className="arc-title phosphor">{doc.title}</h2>
      {body && locked ? (
        <div className="arc-cipher">
          <Body paras={body} />
          <button type="button" className="ui-btn" onClick={() => os.openApp('decrypt', doc.cipher)}>
            Open in workbench
          </button>
        </div>
      ) : body ? (
        <Body paras={body} />
      ) : (
        <div className="arc-denied" role="alert">
          <div className="arc-denied-stamp">ACCESS DENIED</div>
          <p>
            Requires C{doc.clearance} {CLEARANCE_NAMES[doc.clearance]}. This attempt has been recorded by AXIOM.
          </p>
        </div>
      )}
      <footer className="arc-refs">
        <span className="label">References</span>
        {doc.refs.map((r) => {
          const target = getDocument(r, scope);
          return (
            <button key={r} type="button" className="arc-ref" onClick={() => onRef(r)} disabled={!target}>
              {r}
            </button>
          );
        })}
      </footer>
      <div className="arc-banner">{banner}</div>
    </article>
  );
}

function Body({ paras }: { paras: readonly Paragraph[] }) {
  return (
    <div className="arc-body selectable">
      {paras.map((p, i) => (
        <p key={i} className={p.quote ? 'quote' : ''}>
          {p.segments.map((s, j) =>
            s.kind === 'text' ? (
              <span key={j}>{s.text}</span>
            ) : s.kind === 'redacted' ? (
              <span
                key={j}
                className="redact"
                style={{ width: `${Math.max(3, s.length)}ch` }}
                title={s.level ? `Redacted below C${s.level}` : 'Redacted'}
                aria-label="redacted"
              />
            ) : (
              <span key={j} className="revealed" title={`Released at C${s.level}`}>
                {s.text}
              </span>
            ),
          )}
        </p>
      ))}
    </div>
  );
}
