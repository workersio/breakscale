import { useCallback, useEffect, useRef, useState } from 'react';
import { searchDesign } from '../../sim/breakit';
import type { SearchProgress } from '../../sim/breakit';
import type { FailureOpts, NodeConfig, SimSnapshot, Topology } from '../../sim/types';
import { Runner } from '../../useBreakSearch';
import { trackLearn } from './analytics';
import {
  clearGuesses,
  guessesOf,
  hasStarted,
  isFinished,
  reachedStep,
  rememberFinished,
  rememberGuesses,
  rememberStep,
} from './progress';
import { questionById } from './questions';
import {
  acted,
  advanceSession,
  applyChange,
  asked,
  choose,
  designAt,
  enter,
  pickedRight,
  proved,
  proving,
  type Session,
} from './session';
import { namesOf, proveLine, proveMark, proveOptions } from './prove';
import type { LearnStep, NodeFault, Question } from './types';

/** What the interview card asks of the app that holds the engine. */
export interface LearnHost {
  /** Put a whole design on the canvas and start its run again. */
  readonly install: (t: Topology) => void;
  /** Change one part's settings, and carry the run on. */
  readonly config: (node: string, patch: Partial<NodeConfig>) => void;
  /** The same path the inspector's fault buttons take. */
  readonly inject: (node: string, kind: NodeFault, opts?: FailureOpts) => void;
}

export interface LearnState {
  readonly question: Question;
  /** The question's own screen is showing, before step one. */
  readonly intro: boolean;
  readonly session: Session;
  readonly step: LearnStep;
  /** Guesses made so far in this question: step index to whether it was right. */
  readonly guesses: Readonly<Record<number, boolean>>;
  /**
   * While a Prove it search runs (phase 'prove'): how far it has got, or null
   * before its first report.
   */
  readonly progress: SearchProgress | null;
}

export interface Learn {
  /** The question being worked, or null. */
  readonly active: LearnState | null;
  /** Open a question, where the student left it. */
  readonly start: (id: string) => void;
  /** Open a question straight on one of its steps, with no intro screen. */
  readonly startAt: (id: string, stepId: string) => boolean;
  /** Count the question as done, then open another. */
  readonly nextQuestion: (id: string) => void;
  /** Put the card away. The design stays on the canvas, and so does the progress. */
  readonly exit: () => void;
  readonly choose: (i: number) => void;
  readonly act: () => void;
  /** Run the step's Prove it search on the design as it stands. */
  readonly prove: () => void;
  readonly whatIf: () => void;
  /** Leave the question's screen for the first step. */
  readonly begin: () => void;
  readonly next: () => void;
  readonly back: () => void;
  /** Open this step again from its start. */
  readonly again: () => void;
}

interface Run {
  readonly id: string;
  readonly session: Session;
  readonly intro: boolean;
  readonly guesses: Readonly<Record<number, boolean>>;
  readonly progress: SearchProgress | null;
}

/**
 * The interview card's state, held in App because it drives the canvas.
 *
 * `away` is true once something else owns the canvas (an example, a brief, an
 * outage): the card goes, and the progress it made is already stored.
 */
export function useLearn(
  host: LearnHost,
  topology: Topology,
  snapshot: SimSnapshot | null,
  away: boolean,
): Learn {
  const [run, setRun] = useState<Run | null>(null);
  const runnerRef = useRef<Runner | null>(null);
  const hostRef = useRef(host);
  useEffect(() => {
    hostRef.current = host;
  });

  const question = run ? questionById(run.id) : undefined;
  const step = question && run ? question.steps[run.session.step] : undefined;

  /* Made while rendering, from the props this render has, as useExampleTask
     does. It returns to rest after one pass: advanceSession hands back the
     same session when nothing changed. */
  if (run && away) setRun(null);
  else if (run && step && snapshot) {
    const next = advanceSession(run.session, step, topology, snapshot);
    if (next !== run.session) {
      // A guess counts the moment the engine has answered it.
      const judged = run.session.phase !== 'why' && next.phase === 'why';
      const right = pickedRight(next, step);
      const guesses =
        judged && right !== null
          ? { ...run.guesses, [run.session.step]: right }
          : run.guesses;
      setRun({ ...run, session: next, guesses });
    }
  }

  // Storage and analytics are the external systems.
  const at = run?.session.step;
  const qid = run?.id;
  useEffect(() => {
    if (qid !== undefined && at !== undefined) rememberStep(qid, at);
  }, [qid, at]);
  const guessed = run?.guesses;
  useEffect(() => {
    if (qid !== undefined && guessed !== undefined) rememberGuesses(qid, guessed);
  }, [qid, guessed]);
  const sentFinish = useRef<string | null>(null);

  /* The search is an external system: it stops with the card, and with the
     component. */
  const carded = run !== null;
  useEffect(() => {
    if (!carded) runnerRef.current?.stop();
  }, [carded]);
  useEffect(
    () => () => {
      runnerRef.current?.dispose();
      runnerRef.current = null;
    },
    [],
  );

  const open = useCallback((q: Question, i: number, intro = false, fresh = false) => {
    runnerRef.current?.stop();
    hostRef.current.install(designAt(q, i));
    setRun((r) => ({
      id: q.id,
      session: enter(q, i, r && r.id === q.id ? r.session : undefined),
      progress: null,
      intro,
      // Moving between steps of one question keeps its guesses.
      guesses: r && r.id === q.id && !fresh ? r.guesses : guessesOf(q.id),
    }));
  }, []);

  const start = useCallback(
    (id: string) => {
      const q = questionById(id);
      if (!q) return;
      const saved = reachedStep(id);
      // A finished question starts over; one half done picks up where it was.
      const from = isFinished(id) ? 0 : Math.min(saved, q.steps.length - 1);
      if (!hasStarted(id)) trackLearn('learn_start', id);
      // Starting a finished question over starts its score over.
      const over = isFinished(id);
      if (over) clearGuesses(id);
      sentFinish.current = null;
      // A question with a screen of its own opens on it when it starts from the top.
      open(q, from, from === 0 && q.intro !== undefined, over);
    },
    [open],
  );

  const startAt = useCallback(
    (id: string, stepId: string) => {
      const q = questionById(id);
      const i = q ? q.steps.findIndex((s) => s.id === stepId) : -1;
      if (!q || i < 0) return false;
      if (!hasStarted(id)) trackLearn('learn_start', id);
      sentFinish.current = null;
      open(q, i);
      return true;
    },
    [open],
  );

  const exit = useCallback(() => setRun(null), []);

  const pick = useCallback((i: number) => {
    setRun((r) => (r ? { ...r, session: choose(r.session, i) } : r));
  }, []);

  const act = useCallback(() => {
    if (!run || !question || !step?.act) return;
    const c = step.act.change;
    if (c.kind === 'config') hostRef.current.config(c.node, c.patch);
    // From the step's own design, so the result never depends on what was dragged.
    else hostRef.current.install(applyChange(designAt(question, run.session.step), c));
    setRun({ ...run, session: acted(run.session) });
  }, [run, step, question]);

  const prove = useCallback(() => {
    if (!run || !question || !step?.prove) return;
    if (run.session.phase !== 'do' && run.session.phase !== 'predict') return;
    const p = step.prove;
    const at = run.session.step;
    const qid = run.id;
    const design = searchDesign(topology);
    const names = namesOf(design);
    const still = (r: Run | null): r is Run =>
      r !== null &&
      r.id === qid &&
      r.session.step === at &&
      r.session.phase === 'prove';
    setRun({ ...run, session: proving(run.session), progress: null });
    const runner = (runnerRef.current ??= new Runner());
    runner.start(
      { kind: 'search', design, goal: p.goal, opts: proveOptions(p), remembered: [] },
      (progress) => setRun((r) => (still(r) ? { ...r, progress } : r)),
      (done) => {
        if (done.kind !== 'search') return;
        setRun((r) => {
          if (!still(r)) return r;
          const session = proved(
            r.session,
            proveLine(done.result, names),
            proveMark(done.result, design),
          );
          // A guess counts the moment the search has answered it.
          const right = pickedRight(session, step);
          const guesses = right !== null ? { ...r.guesses, [at]: right } : r.guesses;
          return { ...r, session, progress: null, guesses };
        });
      },
    );
  }, [run, step, question, topology]);

  const whatIf = useCallback(() => {
    if (!run || !step?.whatIf || run.session.phase !== 'why') return;
    const w = step.whatIf;
    if (w.patch) hostRef.current.config(w.node, w.patch);
    else if (w.fault) hostRef.current.inject(w.node, w.fault, w.opts);
    setRun({ ...run, session: asked(run.session) });
  }, [run, step]);

  const begin = useCallback(() => {
    setRun((r) => (r && r.intro ? { ...r, intro: false } : r));
  }, []);

  const go = useCallback(
    (i: number) => {
      if (question) open(question, i);
    },
    [question, open],
  );
  /** A question counts as done when the student presses Finish, not on reaching the last step. */
  const markFinished = useCallback((id: string) => {
    if (sentFinish.current === id) return;
    sentFinish.current = id;
    rememberFinished(id);
    trackLearn('learn_finish', id);
  }, []);
  const next = useCallback(() => {
    if (!run || !question) return;
    if (run.session.step >= question.steps.length - 1) {
      markFinished(question.id);
      setRun(null);
    } else go(run.session.step + 1);
  }, [run, question, go, markFinished]);
  const nextQuestion = useCallback(
    (id: string) => {
      if (question && run && run.session.step >= question.steps.length - 1) {
        markFinished(question.id);
      }
      start(id);
    },
    [run, question, markFinished, start],
  );
  const back = useCallback(() => {
    if (run && run.session.step > 0) go(run.session.step - 1);
  }, [run, go]);
  const again = useCallback(() => {
    if (run) go(run.session.step);
  }, [run, go]);

  return {
    active:
      run && question && step
        ? {
            question,
            intro: run.intro,
            session: run.session,
            step,
            guesses: run.guesses,
            progress: run.progress,
          }
        : null,
    start,
    startAt,
    nextQuestion,
    exit,
    choose: pick,
    act,
    prove,
    whatIf,
    begin,
    next,
    back,
    again,
  };
}
