import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import { usePresence } from '../../components/presence';
import { CloseButton } from '../../components/CloseButton';
import { trapTab } from '../../components/trapTab';
import { hasStarted, isFinished, reachedStep } from './progress';
import { QUESTIONS } from './questions';
import type { Question } from './types';
import '../../components/Examples.css';
import '../LearningPath.css';

/* ==========================================================================
   "Learn system design": the list of questions.

   The learning path dialog's shell and rows, because it is the same thing: an
   ordered list read top to bottom, each row with a word for where the student
   stands and one real button. The order runs from basics to harder ideas, but
   nothing is locked, so any row opens.
   ========================================================================== */

export interface LearnPickerProps {
  open: boolean;
  onClose: () => void;
  onOpenQuestion: (id: string) => void;
}

type Standing =
  | { readonly kind: 'new' }
  | { readonly kind: 'going'; readonly step: number }
  | { readonly kind: 'done' };

/** Where the student stands in one question, from what progress.ts keeps. */
export function standingOf(q: Question): Standing {
  if (isFinished(q.id)) return { kind: 'done' };
  if (hasStarted(q.id)) {
    return { kind: 'going', step: Math.min(reachedStep(q.id), q.steps.length - 1) + 1 };
  }
  return { kind: 'new' };
}

function wordsOf(s: Standing, total: number): string {
  if (s.kind === 'done') return 'Done';
  if (s.kind === 'going') return `Step ${s.step} of ${total}`;
  return 'Not started';
}

export function LearnPicker({ open, onClose, onOpenQuestion }: LearnPickerProps) {
  const { mounted, closing, unmount } = usePresence(open);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const firstRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const opener =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const card = cardRef.current;
    (firstRef.current ?? card)?.focus();
    return () => {
      const active = document.activeElement;
      const inside = card?.contains(active as Node) ?? false;
      if (inside || active === document.body || active === null) opener?.focus();
    };
  }, [open]);

  if (!mounted) return null;

  const standings = QUESTIONS.map(standingOf);
  const done = standings.filter((s) => s.kind === 'done').length;
  // Focus goes to the first question not yet finished.
  const focusAt = standings.findIndex((s) => s.kind !== 'done');

  return createPortal(
    <div
      className={`ex-root${closing ? ' is-closing' : ''}`}
      inert={closing || undefined}
    >
      <div className="ex-scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={cardRef}
        className="ex-card lp-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="learn-picker-title"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
            return;
          }
          trapTab(e, cardRef.current);
        }}
        onAnimationEnd={(e) => {
          if (closing && e.target === e.currentTarget) unmount();
        }}
      >
        <div className="ex-head">
          <div>
            <h2 id="learn-picker-title" className="ex-title">
              Learn system design
            </h2>
            <p className="ex-sub">
              The questions go from basics to harder ideas. Any of them can be opened.
            </p>
            <p className="lp-progress">
              {done} of {QUESTIONS.length} done
            </p>
            <div
              className="lp-bar"
              role="progressbar"
              aria-label="Questions done"
              aria-valuemin={0}
              aria-valuemax={QUESTIONS.length}
              aria-valuenow={done}
            >
              <span
                className="lp-bar-fill"
                style={{ width: `${(done / QUESTIONS.length) * 100}%` }}
              />
            </div>
          </div>
          <CloseButton onClick={onClose} />
        </div>

        <div className="lp-body">
          <ol className="lp-steps" aria-label="Questions, in order">
            {QUESTIONS.map((q, i) => {
              const s = standings[i]!;
              const words = wordsOf(s, q.steps.length);
              return (
                <li
                  key={q.id}
                  className="lp-step"
                  data-status={s.kind === 'new' ? 'todo' : s.kind}
                  data-next={i === focusAt || undefined}
                >
                  <span className="lp-mark" aria-hidden="true">
                    {s.kind === 'done' ? <Check size={14} strokeWidth={2} /> : i + 1}
                  </span>
                  <span className="lp-step-text">
                    <span className="lp-step-name">
                      <span className="lp-step-title">{q.name}</span>
                      <span className="lp-kind">{q.steps.length} steps</span>
                      <span className="lp-badge" data-badge={s.kind}>
                        {words}
                      </span>
                    </span>
                    <span className="lp-step-learn">{q.blurb}</span>
                  </span>
                  <button
                    ref={i === focusAt ? firstRef : undefined}
                    type="button"
                    className="btn btn-sm lp-step-go"
                    aria-label={`${
                      s.kind === 'going'
                        ? 'Continue'
                        : s.kind === 'done'
                          ? 'Open'
                          : 'Start'
                    } question ${i + 1}, ${q.name}`}
                    onClick={() => {
                      onOpenQuestion(q.id);
                      onClose();
                    }}
                  >
                    {s.kind === 'going'
                      ? 'Continue'
                      : s.kind === 'done'
                        ? 'Open'
                        : 'Start'}
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </div>
    </div>,
    document.body,
  );
}
