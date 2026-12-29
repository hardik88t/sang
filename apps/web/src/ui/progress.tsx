import { CircleAlert, CircleCheck, Clock, LoaderCircle, RotateCcw, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, IconButton } from './button.tsx';
import { cx } from './cx.ts';
import { Meter } from './notice.tsx';

/** Anything Sang is making or fetching: a copy, a smaller version, a zip, a download. */
export interface JobView {
  /** What it does now, in words: "Copying", "Making it smaller", "Putting it together". */
  doing: string;
  state: 'queued' | 'running' | 'waiting' | 'done' | 'failed' | 'cancelled';
  /** 0 to 1. */
  part?: number;
  /** Place in the queue. */
  place?: number;
  /** When it tries again, or why it failed, in words. */
  why?: ReactNode;
  /** "Plays up to 41 min": what there is can be watched already. */
  partly?: string;
  onCancel?: () => void;
  onRetry?: () => void;
  onCarryOn?: () => void;
}

const WORDS = {
  queued: (j: JobView) => (j.place && j.place > 1 ? `Waiting its turn, number ${j.place}` : 'Next in line'),
  running: (j: JobView) => `${j.doing}${j.part === undefined ? '' : ` · ${Math.round(j.part * 100)}%`}`,
  waiting: () => 'Trying again soon',
  done: (j: JobView) => j.doing,
  failed: () => 'It stopped',
  cancelled: () => 'Cancelled',
};
const ICON = {
  queued: Clock,
  running: LoaderCircle,
  waiting: Clock,
  done: CircleCheck,
  failed: CircleAlert,
  cancelled: CircleAlert,
};

export function JobLine({ job, className }: { job: JobView; className?: string }) {
  const IconOf = ICON[job.state];
  const going = job.state === 'queued' || job.state === 'running' || job.state === 'waiting';
  const again = going
    ? null
    : job.onCarryOn
      ? { label: 'Carry on', run: job.onCarryOn }
      : job.onRetry
        ? { label: 'Try again', run: job.onRetry }
        : null;
  return (
    <div className={cx('min-w-0', className)}>
      <div className="flex items-center gap-2 text-small">
        <IconOf
          size={16}
          aria-hidden
          className={cx(
            'shrink-0',
            job.state === 'running' && 'animate-spin',
            job.state === 'failed' ? 'text-bad' : job.state === 'done' ? 'text-ok' : 'text-muted',
          )}
        />
        <p role="status" className="numbers min-w-0 flex-1 text-pretty">
          {WORDS[job.state](job)}
          {job.partly && <span className="text-muted"> · {job.partly}</span>}
        </p>
        {going && job.onCancel && (
          <IconButton
            label={`Cancel: ${job.doing || 'waiting'}`}
            icon={X}
            onClick={job.onCancel}
            className="-my-3 -mr-2"
          />
        )}
      </div>
      {going && <Meter value={job.part ?? 0} label={job.doing || 'Waiting'} className="mt-1.5" />}
      {job.why && (
        <p className={cx('mt-0.5 text-small', job.state === 'failed' ? 'text-bad' : 'text-muted')}>{job.why}</p>
      )}
      {again && (
        <Button small icon={RotateCcw} onClick={again.run} className="mt-2">
          {again.label}
        </Button>
      )}
    </div>
  );
}
