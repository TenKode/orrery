import { useMemo, useState } from 'react';
import type { Mail } from '../../engine';
import { sender } from '../../engine/shell/worldcommands';
import type { AppProps } from '../../os/apps';
import { useAppRequest } from '../../os/requests';
import { useSim, useSystem } from '../../os/system';
import './mail.css';

type Folder = 'inbox' | 'traffic';

const stamp = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const short = (ms: number) => new Date(ms).toISOString().slice(5, 16).replace('T', ' ');

/** MAILD: mail addressed to the operator, and departmental traffic they were copied on. */
export function MailApp(_props: AppProps) {
  const { engine } = useSystem();
  const mail = useSim((s) => s.world.mail);
  const read = useSim((s) => s.world.read);
  const operator = useSim((s) => s.operator);
  const [folder, setFolder] = useState<Folder>('inbox');
  const [openId, setOpenId] = useState<string | null>(null);

  const req = useAppRequest('mail');
  const [seenReq, setSeenReq] = useState(0);
  if (req && req.seq !== seenReq) {
    setSeenReq(req.seq);
    const id = req.arg.toLowerCase().startsWith('m') ? req.arg.toLowerCase() : `m${req.arg}`;
    const hit = mail.find((m) => m.id.toLowerCase() === id);
    if (hit) {
      setOpenId(hit.id);
      setFolder(hit.direct ? 'inbox' : 'traffic');
      if (!read.includes(hit.id)) engine.dispatch({ type: 'mail/read', id: hit.id });
    }
  }

  const rows = useMemo(() => mail.filter((m) => (folder === 'inbox' ? m.direct : !m.direct)).slice().reverse(), [mail, folder]);
  const unread = useMemo(() => mail.filter((m) => m.direct && !read.includes(m.id)).length, [mail, read]);
  const msg = mail.find((m) => m.id === openId);

  const open = (m: Mail) => {
    setOpenId(m.id);
    if (!read.includes(m.id)) engine.dispatch({ type: 'mail/read', id: m.id });
  };

  return (
    <div className="mail">
      <aside className="mail-index">
        <div className="mail-folders" role="tablist" aria-label="Folders">
          <button type="button" role="tab" aria-selected={folder === 'inbox'} className={folder === 'inbox' ? 'on' : ''} onClick={() => setFolder('inbox')}>
            INBOX{unread ? ` · ${unread}` : ''}
          </button>
          <button type="button" role="tab" aria-selected={folder === 'traffic'} className={folder === 'traffic' ? 'on' : ''} onClick={() => setFolder('traffic')}>
            COPIED
          </button>
        </div>
        <ul className="mail-list" role="listbox" aria-label="Messages">
          {rows.length === 0 ? <li className="mail-none">{folder === 'inbox' ? 'Nothing addressed to you yet.' : 'No traffic copied to you yet.'}</li> : null}
          {rows.map((m) => {
            const isUnread = !read.includes(m.id);
            return (
              <li key={m.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={m.id === openId}
                  className={`mail-row${m.id === openId ? ' sel' : ''}${isUnread ? ' unread' : ''}${m.kind === 'warden' ? ' warden' : ''}`}
                  onClick={() => open(m)}
                >
                  <span className="mail-dot" aria-label={isUnread ? 'unread' : undefined}>
                    {isUnread ? '▪' : ''}
                  </span>
                  <span className="mail-from">{sender(m)}</span>
                  <span className="mail-when">{short(m.stamp)}</span>
                  <span className="mail-subj">{m.subject}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      <section className="mail-read" aria-label="Message">
        {msg ? (
          <article className="mail-paper">
            <dl className="mail-head">
              <div>
                <dt>From</dt>
                <dd className={msg.kind === 'warden' ? 'warden' : ''}>
                  {sender(msg)}
                  {msg.kind === 'warden' ? <span className="mail-note"> no route recorded</span> : <span className="mail-note"> &lt;{msg.from}&gt;</span>}
                </dd>
              </div>
              <div>
                <dt>To</dt>
                <dd>{msg.to === 'all' ? 'all staff' : msg.to === operator.toLowerCase() ? operator : msg.to}</dd>
              </div>
              <div>
                <dt>Date</dt>
                <dd>
                  {stamp(msg.stamp)} Z{msg.stamp > msg.time ? <span className="mail-note"> header is {((msg.stamp - msg.time) / 1000).toFixed(2)} s later than delivery</span> : null}
                </dd>
              </div>
              <div>
                <dt>Subject</dt>
                <dd className="mail-subject">{msg.subject}</dd>
              </div>
            </dl>
            <div className="mail-body selectable">{msg.body}</div>
            {!msg.direct ? <div className="mail-note">Copied to {operator} by distribution list.</div> : null}
          </article>
        ) : (
          <div className="mail-empty">
            <div className="label">maild / T-11</div>
            <p>Select a message. Staff traffic is copied to this terminal by distribution list; you are not expected to reply.</p>
          </div>
        )}
      </section>
    </div>
  );
}
