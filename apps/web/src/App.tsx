import { useEffect, useState } from 'react';
import type { PublicUser } from '@krikbuzz/shared';
import { AuthScreen } from './components/AuthScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MatchCentre } from './components/MatchCentre';
import { ApiError, api, session } from './lib/api';

type View = { kind: 'loading' } | { kind: 'auth' } | { kind: 'match'; user: PublicUser | null };

export function App() {
  const [view, setView] = useState<View>({ kind: 'loading' });

  useEffect(() => {
    if (!session.token) {
      setView({ kind: 'auth' });
      return;
    }
    api
      .me()
      .then(({ user }) => {
        session.setUser(user);
        setView({ kind: 'match', user });
      })
      .catch((err) => {
        // Only a rejected token signs the user out; offline or a server hiccup keeps them in.
        if (err instanceof ApiError && err.status === 401) {
          session.clear();
          setView({ kind: 'auth' });
        } else {
          setView({ kind: 'match', user: session.user });
        }
      });
  }, []);

  if (view.kind === 'loading') {
    return (
      <div className="splash" role="status">
        <span className="wordmark">KRIKBUZZ</span>
        <span className="visually-hidden">Loading</span>
      </div>
    );
  }
  if (view.kind === 'auth') {
    return (
      <AuthScreen
        onAuthed={(user) => {
          session.setUser(user);
          setView({ kind: 'match', user });
        }}
        onWatch={() => setView({ kind: 'match', user: null })}
      />
    );
  }
  return (
    <ErrorBoundary>
      <MatchCentre
        user={view.user}
        onSignOut={() => {
          session.clear();
          setView({ kind: 'auth' });
        }}
        onSignIn={() => setView({ kind: 'auth' })}
      />
    </ErrorBoundary>
  );
}
