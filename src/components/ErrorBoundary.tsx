import React from 'react';
import {AlertTriangle, RotateCcw} from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {hasError: false, message: ''};
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Si è verificato un errore imprevisto.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] bg-[#0E1012] text-[#ECECE8] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-white/10 bg-[#15181C] p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-[#C94A4A]/15 border border-[#C94A4A]/35 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6 text-[#F2A7A7]" />
            </div>
            <h1 className="font-display text-xl font-semibold text-white">
              Interruzione della sessione
            </h1>
            <p className="text-xs text-[#A2A7B0] leading-relaxed">
              Si è verificato un problema imprevisto con la connessione o lo stato della partita.
              Ricarica l’applicazione per riprendere.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#C9A45C] text-[#0E1012] font-semibold text-sm inline-flex items-center gap-2 hover:bg-[#D6B46E] transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Ricarica Applicazione</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
