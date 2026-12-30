import { t } from '@sang/words';
import { CircleAlert, CircleCheck, CirclePause, Clock, LoaderCircle, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button, IconButton } from './button.tsx';
import { cx } from './cx.ts';
import { Meter } from './notice.tsx';

/** Anything Sang is making or fetching: a copy, a smaller version, a zip, a download. */
export interface JobView {
  /** What it does now, in words: "Copying", "Making it smaller", "Putting it together". */
  doing: string;
  state: 'queued' | 'running' | 'waiting' | 'paused' | 'done' | 'failed' | 'cancelled';
  /** 0 to 1. */
  part?: number;
  /** Place in the queue. */
  place?: number;
  /** When it tries again, or why it failed, in words. */
  why?: ReactNode;
  /** "Plays up to 41 min": what there is can be watched already. Or how long it still takes. */
  partly?: string;
  onCancel?: () => void;
  /** It stops where it is, and can carry on from there. */
  onPause?: () => void;
  onRetry?: () => void;
  onCarryOn?: () => void;
}

// Rounded down: 100% is when all of it is there.
const percent = ({ part }: JobView) => part !== undefined && `${Math.floor(part * 100)}%`;
const WORDS = {
  queued: (j: JobView) =>
    j.place && j.place > 1 ? t('Waiting its turn, number {place}', { place: j.place }) : t('Next in line'),
  running: (j: JobView) => j.doing,
  waiting: () => t('Trying again soon'),
  paused: (j: JobView) => j.doing,
  done: (j: JobView) => j.doing,
  failed: () => t('It stopped'),
  cancelled: () => t('Cancelled'),
};
const ICON = {
  queued: Clock,
  running: LoaderCircle,
  waiting: Clock,
  paused: CirclePause,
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
      ? { label: t('Carry on'), run: job.onCarryOn, icon: Play }
      : job.onRetry
        ? { label: t('Try again'), run: job.onRetry, icon: RotateCcw }
        : null;
  // Under the bar: beside the words they take up to three lines on a phone, and read out loud they never stop.
  const far = [(job.state === 'running' || job.state === 'paused') && percent(job), job.partly].filter(Boolean);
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
        </p>
        {going && job.onPause && (
          <IconButton
            label={t('Pause: {doing}', { doing: job.doing || t('waiting') })}
            icon={Pause}
            onClick={job.onPause}
            className="-my-3 -mr-2"
          />
        )}
        {going && job.onCancel && (
          <IconButton
            label={t('Cancel: {doing}', { doing: job.doing || t('waiting') })}
            icon={X}
            onClick={job.onCancel}
            className="-my-3 -mr-2"
          />
        )}
      </div>
      {(going || job.state === 'paused') && (
        <Meter value={job.part ?? 0} label={job.doing || t('Waiting')} className="mt-1.5" />
      )}
      {far.length > 0 && <p className="numbers mt-1 text-muted text-small">{far.join(' · ')}</p>}
      {job.why && (
        <p className={cx('mt-0.5 text-small', job.state === 'failed' ? 'text-bad' : 'text-muted')}>{job.why}</p>
      )}
      {again && (
        <Button small icon={again.icon} onClick={again.run} className="mt-2">
          {again.label}
        </Button>
      )}
    </div>
  );
}
