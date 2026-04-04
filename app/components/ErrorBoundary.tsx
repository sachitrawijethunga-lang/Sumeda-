import React, { ReactNode, Component, ErrorInfo } from 'react';
import { AlertTriangle } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: (error: Error, retry: () => void) => ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * ErrorBoundary: Catches React component errors and prevents full app crash
 * 
 * Usage:
 *   <ErrorBoundary>
 *     <YourComponent />
 *   </ErrorBoundary>
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught error:', error);
    console.error('Error Info:', errorInfo.componentStack);
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null } as ErrorBoundaryState);
  };

  render(): ReactNode {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback(this.state.error!, this.handleRetry);
      }

      return (
        <div className="flex items-center justify-center min-h-screen bg-red-50 p-6">
          <div className="max-w-md w-full bg-white rounded-2xl shadow-lg border border-red-200 p-8">
            <div className="flex items-center justify-center w-12 h-12 rounded-full bg-red-100 mb-4 mx-auto">
              <AlertTriangle size={24} className="text-red-600" />
            </div>
            
            <h2 className="text-center text-lg font-black text-red-800 mb-2 tracking-tight">
              Something Went Wrong
            </h2>
            
            <p className="text-center text-sm text-red-700 mb-4 leading-relaxed">
              An unexpected error occurred in this component. Our team has been notified.
            </p>
            
            {this.state.error && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3 mb-6 max-h-32 overflow-auto">
                <p className="text-[11px] font-mono text-red-600 break-words">
                  {this.state.error.message}
                </p>
              </div>
            )}
            
            <button
              onClick={this.handleRetry}
              className="w-full px-4 py-3 bg-red-600 text-white font-bold rounded-xl hover:bg-red-700 transition-all active:scale-95 text-sm tracking-wider uppercase"
            >
              Try Again
            </button>

            <button
              onClick={() => window.location.reload()}
              className="w-full px-4 py-3 mt-3 border border-red-200 text-red-700 font-bold rounded-xl hover:bg-red-50 transition-all text-sm tracking-wider uppercase"
            >
              Reload Page
            </button>

            <button
              onClick={() => window.location.assign('/')}
              className="w-full px-4 py-3 mt-3 border border-slate-200 text-slate-700 font-bold rounded-xl hover:bg-slate-50 transition-all text-sm tracking-wider uppercase"
            >
              Return to Dashboard
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
