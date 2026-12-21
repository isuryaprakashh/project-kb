import { useEffect, useState } from 'react';
import { api, type SimulatorAction, type SimulatorStatus } from '../lib/api';
import { errorMessage } from '../lib/useAsync';

/** Admin-only controls for the demo simulator. */
export function SimulatorCard() {
  const [status, setStatus] = useState<SimulatorStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .simulatorStatus()
      .then((res) => setStatus(res.status))
      .catch((err) => setError(errorMessage(err)));
  }, []);

  async function run(action: SimulatorAction) {
    if (action === 'restart' && !window.confirm('Restart the demo? A new match starts. The previous match’s balls are kept for replay; older ones are deleted.')) return;
    setBusy(true);
    setError(null);
    try {
      setStatus((await api.simulate(action)).status);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const paused = status ? !status.running : false;
  return (
    <section className="card card--night" aria-labelledby="sim-title">
      <h2 id="sim-title" className="card__title">
        Simulator · Admin only
      </h2>
      {status && (
        <p className="muted muted--night" role="status">
          {status.running ? 'Running' : 'Paused'} · {status.intervalMs} ms per ball · edition {status.edition ?? '–'}
        </p>
      )}
      {error && (
        <p className="form__error" role="alert">
          {error}
        </p>
      )}
      <div className="sim__buttons">
        <button type="button" className="btn btn--lime btn--sm" disabled={busy} onClick={() => void run(paused ? 'resume' : 'pause')}>
          {paused ? 'Resume' : 'Pause'}
        </button>
        <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void run('ball')}>
          Bowl one ball
        </button>
        <button type="button" className="btn btn--ghost btn--sm" disabled={busy} onClick={() => void run('restart')}>
          Restart match
        </button>
      </div>
    </section>
  );
}
