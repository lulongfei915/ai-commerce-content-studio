import { Component, type ReactNode } from 'react';

export class CanvasLoadBoundary extends Component<{
  children: ReactNode;
  fallback?: ReactNode;
}, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.fallback != null) return this.props.fallback;

    return (
      <p role="alert" className="canvas-entry-message work-error">
        画布加载失败。{' '}
        <button type="button" onClick={() => window.location.reload()}>
          刷新页面
        </button>
      </p>
    );
  }
}
