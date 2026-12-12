import { faultPhrase, phaseLine } from '../../components/breakCopy';
import type { Names } from '../../components/breakCopy';
import type { SearchProgress } from '../../sim/breakit';
import '../../components/Challenge.css';
import '../../components/BreakIt.css';

/* The Prove it search, while it runs: the Break it panel's own lines and bar
   (phase, schedules tried against the budget, the faults being played), so
   a lesson and the panel say the same thing about the same search. */

export function ProveProgress({
  progress,
  budget,
  names,
}: {
  progress: SearchProgress | null;
  /** The budget the search was started with, shown before its first report. */
  budget: number;
  names: Names;
}) {
  const tried = progress?.tried ?? 0;
  const total = progress?.budget ?? budget;
  return (
    <div className="learn-prove" data-prove="running">
      <p className="chal-note">{progress ? phaseLine(progress.phase) : 'Starting'}</p>
      <div
        className="chal-progress"
        role="progressbar"
        aria-label="Fault schedules tried"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={tried}
        aria-valuetext={`${tried} of ${total} tried`}
      >
        <span
          className="chal-progress-fill"
          style={{
            transform: `scaleX(${total > 0 ? Math.min(1, tried / total) : 0})`,
          }}
        />
      </div>
      <p className="brk-count">
        <span className="num">{tried}</span> of <span className="num">{total}</span>{' '}
        tried
      </p>
      {progress && progress.current.length > 0 ? (
        <p className="chal-note brk-now" aria-hidden="true">
          Now: {progress.current.map((a) => faultPhrase(a, names)).join(' and ')}
        </p>
      ) : null}
    </div>
  );
}
