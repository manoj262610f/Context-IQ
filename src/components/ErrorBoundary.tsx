import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: null,
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('View render failure:', error, info.componentStack);
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: null });
    }
  }

  private handleReset = () => {
    this.setState({ hasError: false, errorMessage: null });
  };

  private handleReload = () => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <section
          role="alert"
          className="max-w-xl py-16 space-y-5 border-t border-b border-line"
        >
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-ink-muted">
              Display interrupted
            </p>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
              This view could not be displayed
            </h1>
            <p className="text-sm text-ink-muted leading-relaxed">
              Your investigation records remain intact. Try rendering this view again or reload the page.
            </p>
            {this.state.errorMessage && (
              <p className="font-mono text-xs text-[#8c2323] dark:text-[#e07a7a] pt-1">
                {this.state.errorMessage}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={this.handleReset} className="btn-primary">
              Try again
            </button>
            <button type="button" onClick={this.handleReload} className="btn-secondary">
              Reload page
            </button>
          </div>
        </section>
      );
    }

    return this.props.children;
  }
}
