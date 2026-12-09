import { useEffect, useRef } from 'react';
import '../TaskCard.css';
import './LearnCard.css';

/* ==========================================================================
   "New to system design? Start here"

   Said to a first-time visitor before the tour, in the tour's corner. The
   tour teaches the controls; this teaches the subject, and most people who
   land here came for the subject. One clear way in, and one way to the
   canvas as it is.
   ========================================================================== */

export interface StartHereProps {
  /** "Scale from zero to millions of users" */
  questionName: string;
  /** How many questions the course holds. */
  questionCount: number;
  onStart: () => void;
  /** Look at the whole list first. */
  onBrowse: () => void;
  /** Not now: carry on to the quick tour. */
  onSkip: () => void;
  /** Open the verification course in the list. */
  onVerify: () => void;
}

export function StartHere({
  questionName,
  questionCount,
  onStart,
  onBrowse,
  onSkip,
  onVerify,
}: StartHereProps) {
  const ref = useRef<HTMLElement | null>(null);
  // Focus lands on the card so a screen reader starts at its title.
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <div className="task learn start-welcome" data-chrome="start-here">
      <section
        ref={ref}
        className="card-float task-card start-here"
        data-spot-avoid
        aria-labelledby="start-here-title"
        tabIndex={-1}
      >
        <h2 id="start-here-title" className="card-float-title">
          New to system design? Start here
        </h2>
        <p className="start-here-text">
          Learn it by building it. Each of the {questionCount} questions adds one idea
          at a time, and you watch what it fixes. The first, {questionName}, needs no
          background.
        </p>
        <div className="card-float-actions">
          <button type="button" className="btn btn-sm btn-primary" onClick={onStart}>
            Start: {questionName}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onBrowse}>
            See all {questionCount} questions
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onSkip}>
            Take the quick tour
          </button>
        </div>
        <p className="start-here-verify">
          Or{' '}
          <button type="button" className="start-here-link" onClick={onVerify}>
            learn to catch the bugs tests miss
          </button>
        </p>
      </section>
    </div>
  );
}
