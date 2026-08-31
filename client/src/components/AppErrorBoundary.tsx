import { Component, type ErrorInfo, type ReactNode } from 'react';

export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Application render failed', error, info.componentStack);
  }

  render() {
    if (this.state.failed) {
      return <main><section className="empty"><h1>The squig got tangled.</h1><p>Refresh the page to try again. Your persisted collector data is safe.</p><button onClick={() => window.location.reload()}>Refresh</button></section></main>;
    }
    return this.props.children;
  }
}
