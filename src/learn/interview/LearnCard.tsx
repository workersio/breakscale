import { useEffect, useLayoutEffect, useRef } from 'react';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import type { SimSnapshot, Topology } from '../../sim/types';
import { toneClass } from '../../components/format';
import { figViews } from '../exampleTask';
import type { Learn, LearnState } from './useLearn';
import { breaksThings, cheerFor, pickedRight } from './session';
import { scoreOf } from './progress';
import { Disclosure } from './Disclosure';
import { namesOf, proveOptions } from './prove';
import { ProveProgress } from './ProveProgress';
import { questionAfter } from './questions';
import { ExtLink } from './ExtLink';
import { QuestionScreen } from './QuestionScreen';
import { useSheetHeight } from './useSheetHeight';
import '../TaskCard.css';
import './LearnCard.css';

/* ==========================================================================
   The interview card: one question, one step at a time.

   It sits where the task card sits, and speaks the same way: numbered marks,
   live figures in the same type, one button that does the work. Each step
   runs in the same order, so the student always knows what comes next:

     banner -> predict -> do -> watch -> why -> what if -> next

   The reader sets the pace. Nothing moves on by itself, and what a step says
   about the run is written once, when the engine's readings said it was so.
   ========================================================================== */

export interface LearnCardProps {
  state: LearnState;
  learn: Learn;
  topology: Topology;
  snapshot: SimSnapshot | null;
  /** Open the list of every question. */
  onOpenPicker: () => void;
  /** The card's height as it changes, null once it is gone. */
  onSheetResize?: (height: number | null) => void;
  /**
   * Folded to one line (the student asked, or a sheet is open over the
   * foot of the screen): the step and its name, and the diagram gets the
   * rest. Only a phone folds; see LearnCard.css.
   */
  folded?: boolean;
  /** The fold button, and the line when folded. */
  onFold?: (fold: boolean, byHand?: boolean) => void;
}

export function LearnCard({
  state,
  learn,
  topology,
  snapshot,
  onOpenPicker,
  onSheetResize,
  folded = false,
  onFold,
}: LearnCardProps) {
  const { question, session, step } = state;
  const intro = state.intro ? question.intro : undefined;
  const total = question.steps.length;
  const n = session.step;
  const lastStep = n === total - 1;
  const cardRef = useRef<HTMLElement | null>(null);
  useSheetHeight(cardRef, onSheetResize, `${!!intro}${folded}`);
  /* A new step opens the card, whatever it was folded to. */
  useEffect(() => {
    onFold?.(false);
    // The step is the trigger; the callback is stable enough not to matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, question.id]);

  /* A step opened from the keyboard keeps the keyboard's place: focus goes to
     the card, so a screen reader starts the new step at its title. A press
     elsewhere is left alone. */
  const refocus = useRef(false);
  useLayoutEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    cardRef.current?.focus({ preventScroll: true });
  }, [n, session.phase]);
  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true });
    // Once, when the card first opens.
  }, []);

  /* A sentence that lands below the fold (a phone's card scrolls) is brought
     into view, so the student does not have to hunt for what just ticked. */
  const liveRef = useRef<HTMLDivElement | null>(null);
  const spoken = session.said ?? session.why;
  const waiting =
    session.phase === 'watch' || session.phase === 'ask' || session.phase === 'prove';
  useEffect(() => {
    if (spoken || waiting) liveRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [spoken, waiting]);

  const phase = session.phase;
  const watching = phase === 'watch';
  const asking = phase === 'ask';
  const revealed = phase === 'why' || phase === 'ask' || phase === 'asked';
  /* Once the step has said its numbers, the sentence is the one set on the card. */
  const showFigs = watching || asking;
  const figs =
    snapshot && showFigs
      ? figViews((asking ? step.whatIf?.figs : step.figs) ?? [], topology, snapshot)
      : [];
  const score = scoreOf(state.guesses);
  const broke = breaksThings(step) && (asking || phase === 'asked');
  const right = pickedRight(session, step);
  const predict = step.predict;
  const choice = (i: number): string => predict?.choices[i] ?? '';
  const following = questionAfter(question.id);
  const nextName = lastStep ? null : question.steps[n + 1]?.name;

  const press = (fn: () => void) => (e: React.MouseEvent) => {
    // detail is 0 for a click made with Enter or Space.
    refocus.current = e.detail === 0;
    fn();
  };

  if (folded && !intro)
    return (
      <div className="task learn is-folded" data-chrome="learn">
        <section
          ref={cardRef}
          className="card-float task-card learn-card learn-peek"
          data-spot-avoid
          aria-label="Lesson"
        >
          <button
            type="button"
            className="learn-peek-btn"
            aria-expanded={false}
            onClick={() => onFold?.(false, true)}
          >
            <span className="learn-peek-step">
              step {n + 1} of {total}
            </span>
            <span className="learn-peek-title">{step.name}</span>
            <ChevronUp size={18} aria-hidden="true" />
          </button>
        </section>
      </div>
    );

  if (intro)
    return (
      <QuestionScreen
        name={question.name}
        intro={intro}
        learn={learn}
        onSheetResize={onSheetResize}
      />
    );

  return (
    <div className="task learn" data-chrome="learn">
      <section
        ref={cardRef}
        className="card-float task-card learn-card"
        data-spot-avoid
        aria-labelledby="learn-title"
        tabIndex={-1}
      >
        <div className="learn-top">
          <header className="card-float-head">
            <p className="task-count learn-head-title">
              <span className="task-count-n learn-head-step">
                step {n + 1} of {total}
              </span>
            </p>
            {score.made > 0 ? (
              <p
                className="learn-score num"
                aria-label={`${score.right} of ${score.made} right on the first try`}
              >
                {score.right}/{score.made} first try
              </p>
            ) : null}
            {onFold ? (
              <button
                type="button"
                className="btn btn-sm btn-ghost btn-icon learn-collapse"
                aria-label="Fold the lesson card"
                aria-expanded
                onClick={() => onFold(true)}
              >
                <ChevronDown size={18} aria-hidden="true" />
              </button>
            ) : null}
            <button type="button" className="btn btn-sm btn-ghost" onClick={learn.exit}>
              Leave lesson
            </button>
          </header>

          <ol className="learn-strip" aria-label="Steps">
            {question.steps.map((s, i) => {
              const at = i < n ? 'done' : i === n ? 'now' : 'next';
              return (
                <li
                  key={s.id}
                  className="learn-strip-item"
                  data-at={at}
                  aria-current={at === 'now' ? 'step' : undefined}
                >
                  <span className="task-mark" aria-hidden="true">
                    {at === 'done' ? <Check size={14} strokeWidth={2} /> : i + 1}
                  </span>
                  <span className="sr-only">
                    {s.name}
                    {at === 'done' ? ', done' : ''}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>

        <h2 id="learn-title" className="card-float-title">
          {step.name}
        </h2>
        <p className="learn-banner">{step.banner}</p>

        {predict ? (
          <fieldset
            className="learn-predict"
            disabled={phase !== 'predict' && phase !== 'do'}
          >
            <legend className="learn-ask">{predict.ask}</legend>
            <div className="learn-choices">
              {predict.choices.map((c, i) => (
                <button
                  key={c}
                  type="button"
                  className="btn btn-sm learn-choice"
                  disabled={phase !== 'predict' && phase !== 'do'}
                  aria-pressed={session.pick === i}
                  data-picked={session.pick === i || undefined}
                  data-answer={revealed && i === predict.answer ? 'right' : undefined}
                  data-pop={
                    (revealed && right === true && session.pick === i) || undefined
                  }
                  onClick={() => learn.choose(i)}
                >
                  {c}
                  {revealed && i === predict.answer ? (
                    <span className="sr-only"> (the answer)</span>
                  ) : null}
                </button>
              ))}
            </div>
          </fieldset>
        ) : null}

        {(step.act ?? step.prove) && (phase === 'predict' || phase === 'do') ? (
          <div className="card-float-actions">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={predict !== undefined && session.pick === null}
              aria-describedby={
                predict && session.pick === null ? 'learn-guess-hint' : undefined
              }
              onClick={press(step.prove ? learn.prove : learn.act)}
            >
              {(step.act ?? step.prove)?.label}
            </button>
            {predict && session.pick === null ? (
              <span id="learn-guess-hint" className="learn-hint">
                Pick a guess first.
              </span>
            ) : null}
          </div>
        ) : null}

        {phase === 'prove' && step.prove ? (
          <ProveProgress
            progress={state.progress}
            budget={proveOptions(step.prove).budget}
            names={namesOf(topology)}
          />
        ) : null}

        {figs.length > 0 ? (
          <ul className="task-figs" aria-label="Right now">
            {figs.map((f) => (
              <li key={f.label} className="task-fig" data-health={f.health}>
                <span className={`task-fig-v num ${toneClass(f.health) ?? ''}`}>
                  {f.value}
                  {f.unit ? <span className="unit">{f.unit}</span> : null}
                </span>{' '}
                <span className="task-fig-k">{f.label}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {/* Always mounted, so a screen reader hears the sentence arrive. */}
        <div
          ref={liveRef}
          className="learn-live"
          aria-live="polite"
          aria-atomic="false"
        >
          {broke ? (
            <p className="learn-broke">
              <span className="learn-broke-tag">You broke it</span>
              {asking && figs[0] ? (
                <span className="learn-broke-fig num">
                  {figs[0].value}
                  {figs[0].unit} {figs[0].label}
                </span>
              ) : null}
            </p>
          ) : null}
          {watching || asking ? (
            <p className="learn-watching">
              Watching the engine. The result appears here in a few seconds.
            </p>
          ) : null}
          {session.why ? (
            <>
              {right !== null && predict ? (
                <p className="learn-verdict" data-right={right}>
                  {right ? (
                    <>
                      <span className="learn-cheer">{cheerFor(n)}.</span> You guessed
                      &quot;{choice(session.pick ?? 0)}&quot;.
                    </>
                  ) : (
                    <>
                      <span className="learn-cheer">Not quite.</span> It was &quot;
                      {choice(predict.answer).replace(/\.$/, '')}&quot;.
                    </>
                  )}
                </p>
              ) : null}
              <p className="learn-why">{session.why}</p>
            </>
          ) : null}
          {session.said ? <p className="learn-why learn-said">{session.said}</p> : null}
        </div>
        {session.why ? (
          <p className="learn-note">
            Measured over the step, so the canvas can differ a little.
          </p>
        ) : null}

        {step.whatIf && phase === 'why' ? (
          <div className="card-float-actions">
            <button type="button" className="btn btn-sm" onClick={learn.whatIf}>
              {step.whatIf.label}
            </button>
          </div>
        ) : null}

        {step.interviewers && revealed && phase !== 'ask' ? (
          <Disclosure key={step.id} summary="Interview tip" look="chip">
            <p className="learn-interviewers">
              {step.interviewers.ask}{' '}
              <span className="learn-hintline">{step.interviewers.hint}</span>
            </p>
          </Disclosure>
        ) : null}

        {lastStep && revealed ? (
          <div className="learn-done">
            <span className="learn-burst" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
              <span className="learn-burst-check">
                <Check size={18} strokeWidth={2.5} />
              </span>
            </span>
            <p className="learn-done-text">
              <span className="learn-done-title">You built it.</span>
              {score.made > 0 ? (
                <span className="learn-done-score num">
                  {' '}
                  {score.right} of {score.made} right on the first try.
                </span>
              ) : null}
            </p>
          </div>
        ) : null}

        {lastStep && revealed && step.wrapUp ? (
          <>
            <Disclosure summary="What the simulator can't show">
              <ul className="learn-list">
                {step.wrapUp.cannotShow.map((c) => (
                  <li key={c.say}>
                    {c.say} (<ExtLink to={c.ref} />)
                  </li>
                ))}
              </ul>
            </Disclosure>
            <Disclosure summary="Further reading">
              <ul className="learn-list">
                {step.wrapUp.reading.map((r) => (
                  <li key={r.ref.href}>
                    <ExtLink to={r.ref} />. {r.note}
                  </li>
                ))}
              </ul>
            </Disclosure>
          </>
        ) : null}

        {lastStep && revealed ? (
          <div className="learn-more">
            {following ? (
              <button
                type="button"
                className="btn btn-primary learn-following"
                onClick={press(() => learn.nextQuestion(following.id))}
              >
                Next: {following.name}
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={press(onOpenPicker)}
            >
              All questions
            </button>
          </div>
        ) : null}

        <div className="card-float-actions learn-nav">
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            disabled={n === 0}
            onClick={press(learn.back)}
          >
            Back
          </button>
          {phase !== 'predict' && phase !== 'do' && !lastStep ? (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={press(learn.again)}
            >
              Start this step again
            </button>
          ) : null}
          <button
            type="button"
            className={`btn btn-sm learn-next ${nextName ? 'btn-primary' : 'btn-ghost'}`}
            disabled={!revealed || asking}
            aria-describedby={revealed ? undefined : 'learn-next-hint'}
            onClick={press(learn.next)}
          >
            {nextName ? `Next: ${nextName}` : 'Finish'}
          </button>
          {!revealed ? (
            <span id="learn-next-hint" className="sr-only">
              Watch the step finish first.
            </span>
          ) : null}
        </div>
      </section>
    </div>
  );
}
