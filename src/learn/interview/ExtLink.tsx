import type { Ref } from './types';

/** A link out. It opens in a new tab, and says so to a screen reader. */
export function ExtLink({ to, children }: { to: Ref; children?: React.ReactNode }) {
  return (
    <a className="learn-link" href={to.href} target="_blank" rel="noopener noreferrer">
      {children ?? to.text}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
