import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';
import { usePresence } from '../../components/presence';
import { CloseButton } from '../../components/CloseButton';
import { trapTab } from '../../components/trapTab';
import { hasStarted, isFinished, reachedStep } from './progress';
import { COURSES, QUESTIONS, questionsIn } from './questions';
import type { Course, Question } from './types';
import '../../components/Examples.css';
import '../LearningPath.css';

/* ==========================================================================
   The list of questions, one section per course.

   The learning path dialog's shell and rows, because it is the same thing: an
   ordered list read top to bottom, each row with a word for where the student
   stands and one real button. The order runs from basics to harder ideas, but
   nothing is locked, so any row opens.
   ========================================================================== */

export interface LearnPickerProps {
  open: boolean;
  onClose: () => void;
  onOpenQuestion: (id: string) => void;
  /** The course to bring into view and focus when the list opens. */
  course?: Course;
  /** The questions listed; every registered one when absent. */
  questions?: readonly Question[];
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

export function LearnPicker({
  open,
  onClose,
  onOpenQuestion,
  course = 'design',
  questions = QUESTIONS,
}: LearnPickerProps) {
  const { mounted, closing, unmount } = usePresence(open);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const firstRef = useRef<HTMLButtonElement | null>(null);
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const opener =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const card = cardRef.current;
    (firstRef.current ?? card)?.focus({ preventScroll: true });
    sectionRef.current?.scrollIntoView?.({ block: 'start' });
    return () => {
      const active = document.activeElement;
      const inside = card?.contains(active as Node) ?? false;
      if (inside || active === document.body || active === null) opener?.focus();
    };
  }, [open, course]);

  if (!mounted) return null;

  const sections = COURSES.map((c) => {
    const list = questionsIn(c.id, questions);
    const standings = list.map(standingOf);
    return {
      ...c,
      list,
      standings,
      done: standings.filter((s) => s.kind === 'done').length,
      // Focus goes to the first question not yet finished.
      focusAt: standings.findIndex((s) => s.kind !== 'done'),
    };
  });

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
          <h2 id="learn-picker-title" className="ex-title">
            Learn
          </h2>
          <CloseButton onClick={onClose} />
        </div>

        <div className="lp-body">
          {sections.map((sec) => (
            <section
              key={sec.id}
              ref={sec.id === course ? sectionRef : undefined}
              className="lp-course"
              data-course={sec.id}
              aria-labelledby={`learn-course-${sec.id}`}
            >
              <h3 id={`learn-course-${sec.id}`} className="lp-course-title">
                {sec.title}
              </h3>
              <p className="ex-sub">{sec.blurb}</p>
              <p className="lp-progress">
                {sec.done} of {sec.list.length} done
              </p>
              <div
                className="lp-bar"
                role="progressbar"
                aria-label={`${sec.title}, questions done`}
                aria-valuemin={0}
                aria-valuemax={sec.list.length}
                aria-valuenow={sec.done}
              >
                <span
                  className="lp-bar-fill"
                  style={{
                    width: `${sec.list.length > 0 ? (sec.done / sec.list.length) * 100 : 0}%`,
                  }}
                />
              </div>
              <ol className="lp-steps" aria-label={`${sec.title}, in order`}>
                {sec.list.map((q, i) => {
                  const s = sec.standings[i]!;
                  const words = wordsOf(s, q.steps.length);
                  const verb =
                    s.kind === 'going'
                      ? 'Continue'
                      : s.kind === 'done'
                        ? 'Open'
                        : 'Start';
                  return (
                    <li
                      key={q.id}
                      className="lp-step"
                      data-status={s.kind === 'new' ? 'todo' : s.kind}
                      data-next={i === sec.focusAt || undefined}
                    >
                      <span className="lp-mark" aria-hidden="true">
                        {s.kind === 'done' ? (
                          <Check size={14} strokeWidth={2} />
                        ) : (
                          i + 1
                        )}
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
                        ref={
                          sec.id === course && i === sec.focusAt ? firstRef : undefined
                        }
                        type="button"
                        className="btn btn-sm lp-step-go"
                        aria-label={`${verb} question ${i + 1}, ${q.name}`}
                        onClick={() => {
                          onOpenQuestion(q.id);
                          onClose();
                        }}
                      >
                        {verb}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
