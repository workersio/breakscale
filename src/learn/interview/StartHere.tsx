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
  /** "Design a URL shortener" */
  questionName: string;
  onStart: () => void;
  /** Not now: carry on to the quick tour. */
  onSkip: () => void;
}

export function StartHere({ questionName, onStart, onSkip }: StartHereProps) {
  const ref = useRef<HTMLElement | null>(null);
  // Focus lands on the card so a screen reader starts at its title.
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <div className="task learn" data-chrome="start-here">
      <section
        ref={ref}
        className="card-float task-card"
        data-spot-avoid
        aria-labelledby="start-here-title"
        tabIndex={-1}
      >
        <h2 id="start-here-title" className="card-float-title">
          New to system design? Start here
        </h2>
        <p className="start-here-text">
          Build {questionName.replace(/^Design /, '')} one piece at a time. Each step
          adds one idea, and you watch what it fixes.
        </p>
        <div className="card-float-actions">
          <button type="button" className="btn btn-sm btn-primary" onClick={onStart}>
            Start: {questionName}
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onSkip}>
            Take the quick tour
          </button>
        </div>
      </section>
    </div>
  );
}
