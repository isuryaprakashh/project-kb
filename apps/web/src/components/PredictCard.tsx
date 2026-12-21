import { useState } from 'react';
import { BALLS_PER_OVER, POINTS_ADJACENT, POINTS_EXACT, type Bucket, type LiveState, type PredictionView } from '@krikbuzz/shared';
import { ApiError, api } from '../lib/api';
import { bucketLabel } from '../lib/format';
import { errorMessage } from '../lib/useAsync';
import { BucketPicker } from './BucketPicker';
import { SignInPrompt } from './StateViews';

interface Props {
  live: LiveState;
  /** True once every over of the innings has been bowled or is in progress. */
  closed: boolean;
  /** Legal balls of the over being bowled that are already done (0-6). */
  bowled: number;
  signedIn: boolean;
  /** The user's existing pick for this over, if any. */
  existing?: PredictionView;
  /** `lime` is the compact desktop style. */
  tone?: 'white' | 'lime';
  onSignIn: () => void;
  onPredicted: () => void;
  /** The server said this over already started: our view of the match is stale. */
  onStale: () => Promise<void>;
}

/** Remounted per over (see `key` at the call site), so the choice and any error reset. */
export function PredictCard({ live, closed, bowled, signedIn, existing, tone = 'white', onSignIn, onPredicted, onStale }: Props) {
  const [bucket, setBucket] = useState<Bucket | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const over = live.nextOver;
  const locked = Boolean(existing) || !signedIn;

  async function submit() {
    if (!bucket) return;
    setBusy(true);
    setError(null);
    try {
      await api.predict(live.innings, over, bucket);
      setBucket(null);
      onPredicted();
    } catch (err) {
      setError(errorMessage(err));
      if (err instanceof ApiError && err.code === 'already_predicted') onPredicted();
      if (err instanceof ApiError && err.code === 'prediction_locked') {
        setBucket(null);
        try {
          await onStale();
        } catch {
          // The message above already tells the user; the next ball will refresh us anyway.
        }
      }
    } finally {
      setBusy(false);
    }
  }

  if (closed) {
    return (
      <section className={`card predict predict--${tone}`} aria-labelledby="predict-title">
        <span className="eyebrow eyebrow--ink">{live.battingTeam}</span>
        <h2 id="predict-title" className="predict__title">
          {live.innings === 1 ? 'Last over in progress' : 'Match complete'}
        </h2>
        {live.innings === 1 && <p className="muted">Predictions reopen for the chase.</p>}
      </section>
    );
  }

  return (
    <section className={`card predict predict--${tone}`} aria-labelledby="predict-title">
      <span className="eyebrow eyebrow--ink">
        Over {over} · {live.battingTeam} batting
      </span>
      <h2 id="predict-title" className="predict__title">
        How many runs in over {over}?
      </h2>
      <BucketPicker label={`Runs in over ${over}`} value={existing?.bucket ?? bucket} disabled={locked} onChange={setBucket} />
      <div className="locks">
        <span>Locks at over {over}</span>
        <span className="dots" role="img" aria-label={`${bowled} of ${BALLS_PER_OVER} balls bowled in the current over`}>
          {Array.from({ length: BALLS_PER_OVER }, (_, i) => (
            <span key={i} className={`dots__dot${i < bowled ? ' dots__dot--on' : ''}`} />
          ))}
        </span>
      </div>
      {error && (
        <p className="form__error" role="alert">
          {error}
        </p>
      )}
      {existing ? (
        <p className="notice">Pick locked in: {bucketLabel(existing.bucket)} runs</p>
      ) : !signedIn ? (
        <SignInPrompt text="Sign in to predict" onSignIn={onSignIn} />
      ) : (
        <button type="button" className="btn btn--night btn--block" disabled={!bucket || busy} onClick={() => void submit()}>
          {busy ? 'Locking in…' : bucket ? `Lock in ${bucketLabel(bucket)}` : 'Choose a range'}
        </button>
      )}
      <p className="predict__rule">
        Right bucket {POINTS_EXACT} pts · the bucket next to it {POINTS_ADJACENT} pts · extras count
      </p>
    </section>
  );
}
