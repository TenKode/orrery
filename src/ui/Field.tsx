import type { ReactNode } from 'react';
import './ui.css';

/** A label/value row with a dotted leader, as on printed system reports. */
export function Field({ label, children, hi }: { label: string; children: ReactNode; hi?: boolean }) {
  return (
    <div className="ui-field">
      <span className="ui-field-label">{label}</span>
      <span className="ui-field-leader" aria-hidden="true" />
      <span className={hi ? 'ui-field-value hi' : 'ui-field-value'}>{children}</span>
    </div>
  );
}

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="ui-section">
      <header className="ui-section-head">
        <span className="ui-section-title">{title}</span>
        <span className="ui-section-rule" aria-hidden="true" />
        {aside ? <span className="ui-section-aside">{aside}</span> : null}
      </header>
      {children}
    </section>
  );
}
