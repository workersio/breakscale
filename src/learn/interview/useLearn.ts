import { useCallback, useEffect, useRef, useState } from 'react';
import type { FailureOpts, NodeConfig, SimSnapshot, Topology } from '../../sim/types';
import { trackLearn } from './analytics';
import {
  hasStarted,
  isFinished,
  reachedStep,
  rememberFinished,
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
  type Session,
} from './session';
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
}

export interface Learn {
  /** The question being worked, or null. */
  readonly active: LearnState | null;
  /** Open a question, where the student left it. */
  readonly start: (id: string) => void;
  /** Put the card away. The design stays on the canvas, and so does the progress. */
  readonly exit: () => void;
  readonly choose: (i: number) => void;
  readonly act: () => void;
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
    if (next !== run.session) setRun({ ...run, session: next });
  }

  // Storage and analytics are the external systems.
  const at = run?.session.step;
  const qid = run?.id;
  useEffect(() => {
    if (qid !== undefined && at !== undefined) rememberStep(qid, at);
  }, [qid, at]);
  const last = question ? question.steps.length - 1 : -1;
  const sentFinish = useRef<string | null>(null);
  const reachedEnd =
    run !== null && run.session.step === last && run.session.phase === 'why';
  useEffect(() => {
    if (!reachedEnd || qid === undefined || sentFinish.current === qid) return;
    sentFinish.current = qid;
    rememberFinished(qid);
    trackLearn('learn_finish', qid);
  }, [reachedEnd, qid]);

  const open = useCallback((q: Question, i: number, intro = false) => {
    hostRef.current.install(designAt(q, i));
    setRun({ id: q.id, session: enter(q, i), intro });
  }, []);

  const start = useCallback(
    (id: string) => {
      const q = questionById(id);
      if (!q) return;
      const saved = reachedStep(id);
      // A finished question starts over; one half done picks up where it was.
      const from = isFinished(id) ? 0 : Math.min(saved, q.steps.length - 1);
      if (!hasStarted(id)) trackLearn('learn_start', id);
      sentFinish.current = null;
      // A question with a screen of its own opens on it when it starts from the top.
      open(q, from, from === 0 && q.intro !== undefined);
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
  const next = useCallback(() => {
    if (!run || !question) return;
    if (run.session.step >= question.steps.length - 1) setRun(null);
    else go(run.session.step + 1);
  }, [run, question, go]);
  const back = useCallback(() => {
    if (run && run.session.step > 0) go(run.session.step - 1);
  }, [run, go]);
  const again = useCallback(() => {
    if (run) go(run.session.step);
  }, [run, go]);

  return {
    active:
      run && question && step
        ? { question, intro: run.intro, session: run.session, step }
        : null,
    start,
    exit,
    choose: pick,
    act,
    whatIf,
    begin,
    next,
    back,
    again,
  };
}
