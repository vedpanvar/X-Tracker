import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = 'Something went wrong. Please reload the page.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed.error && parsed.error.toLowerCase().includes('quota exceeded')) {
        message = 'Daily database quota exceeded. Changes stay saved locally until tomorrow.';
      }
    } catch {
      // Keep plain user-friendly fallback message
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error) {
    console.error('Application error boundary caught:', error.message);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#0e1317] text-[#F5F5F5] p-6">
          <div className="max-w-sm w-full glass-panel rounded-2xl p-6 text-center space-y-4">
            <h1 className="font-display text-lg font-semibold">Unable to load</h1>
            <p className="text-xs text-[#A1A1AA] leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-[#8BDBA5] text-[#0f1712] hover:opacity-90 transition-opacity"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
