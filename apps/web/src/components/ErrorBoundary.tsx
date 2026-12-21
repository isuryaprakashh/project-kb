import { Component, type ReactNode } from 'react';

/** Last line of defence: a render error shows a Reload button instead of a blank page. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="splash">
        <div className="alert alert--danger" role="alert">
          <span>Something went wrong showing the match.</span>
          <button type="button" className="btn btn--outline-danger" onClick={() => location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }
}
