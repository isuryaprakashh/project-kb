import { useState, type FormEvent } from 'react';
import type { PublicUser } from '@krikbuzz/shared';
import { api, session } from '../lib/api';
import { errorMessage, useAsync } from '../lib/useAsync';
import { Badge } from './Badge';
import { teamCode } from '../lib/format';

type Mode = 'signin' | 'signup';

function MiniScore({ onWatch }: { onWatch: () => void }) {
  const [result] = useAsync(api.match);
  if (result.state !== 'ready') return null;
  const { match, live } = result.data;
  return (
    <button type="button" className="mini" onClick={onWatch}>
      <Badge label={teamCode(live.battingTeam)} seed={live.battingTeam} />
      <span className="mini__body">
        <span className="mini__title">{match.title}</span>
        <span className="mini__score">
          {live.score ? `${live.score.runs}/${live.score.wickets} · ${live.score.overs} OV` : 'Starting soon'}
        </span>
      </span>
      <span className="mini__cta">Watch live →</span>
    </button>
  );
}

export function AuthScreen({ onAuthed, onWatch }: { onAuthed: (u: PublicUser) => void; onWatch: () => void }) {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = mode === 'signup' ? await api.signup(email, password, name) : await api.login(email, password);
      session.set(res.token);
      onAuthed(res.user);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const cta = mode === 'signup' ? 'Create account' : 'Sign in';

  return (
    <div className="auth">
      <header className="auth__hero">
        <div className="brand">
          <span className="wordmark wordmark--lg">KRIKBUZZ</span>
          <span className="live-badge">LIVE</span>
        </div>
        <h1 className="auth__headline">
          EVERY BALL.
          <br />
          <span className="accent">THE SECOND IT’S BOWLED.</span>
        </h1>
        <MiniScore onWatch={onWatch} />
      </header>

      <main className="auth__sheet">
        <div className="segmented" role="group" aria-label="Account">
          {(['signin', 'signup'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              className="segmented__item"
              onClick={() => {
                setMode(m);
                setError(null);
              }}
            >
              {m === 'signin' ? 'Sign in' : 'Create account'}
            </button>
          ))}
        </div>

        <form className="form" onSubmit={submit} aria-label={cta} noValidate>
          {mode === 'signup' && (
            <div className="field">
              <label htmlFor="name">Display name</label>
              <input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required placeholder="Shown in chat and on the leaderboard" />
            </div>
          )}
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              required
              placeholder="At least 8 characters"
            />
          </div>
          {error && (
            <p className="form__error" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn--lime" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : cta}
          </button>
        </form>

        <div className="auth__footer">
          <p>Sign in to predict, chat and ask. The scoreboard is open to all.</p>
          <button type="button" className="link-btn" onClick={onWatch}>
            Keep watching without an account
          </button>
        </div>
      </main>
    </div>
  );
}
