import type { ReactNode } from 'react';
import type { Async } from '../lib/useAsync';

export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="skeleton skeleton--light" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="skeleton__line skeleton__line--row" />
      ))}
    </div>
  );
}

export function ErrorAlert({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="alert alert--danger" role="alert">
      <span>{message}</span>
      <button type="button" className="btn btn--outline-danger" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children && <p>{children}</p>}
    </div>
  );
}

/** Renders skeleton / error + Retry / the loaded data. */
export function Loadable<T>({ result, onRetry, children }: { result: Async<T>; onRetry: () => void; children: (data: T) => ReactNode }) {
  if (result.state === 'loading') return <Skeleton />;
  if (result.state === 'error') return <ErrorAlert message={result.message} onRetry={onRetry} />;
  return <>{children(result.data)}</>;
}

export function Card({ title, aside, className = '', children }: { title: string; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={`card ${className}`}>
      <header className="card__head">
        <h2 className="card__title">{title}</h2>
        {aside && <span className="card__aside">{aside}</span>}
      </header>
      {children}
    </section>
  );
}

export function SignInPrompt({ text, onSignIn }: { text: string; onSignIn: () => void }) {
  return (
    <button type="button" className="btn btn--lime btn--block" onClick={onSignIn}>
      {text}
    </button>
  );
}
