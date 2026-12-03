import type { ReactNode } from 'react';

/* A detail kept behind one tap. Native <details>, so the keyboard (Enter and
   Space on the summary) and screen readers work with nothing added. */

export interface DisclosureProps {
  summary: string;
  /** "chip" is a small pill; the default is a plain row. */
  look?: 'chip' | 'row';
  children: ReactNode;
}

export function Disclosure({ summary, look = 'row', children }: DisclosureProps) {
  return (
    <details className="learn-disclosure" data-look={look}>
      <summary className="learn-disclosure-summary">{summary}</summary>
      <div className="learn-disclosure-body">{children}</div>
    </details>
  );
}
