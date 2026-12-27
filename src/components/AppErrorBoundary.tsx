import { Component, ErrorInfo, ReactNode } from 'react';
import { BookOpen, RotateCcw, ShieldAlert } from 'lucide-react';

interface State {
  hasError: boolean;
}

export class AppErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('TADV interface error:', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="game-shell relative mx-auto flex h-dvh w-full max-w-[480px] flex-col items-center justify-center border-x border-white/[0.06] px-7 text-center">
        <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-200/20 bg-amber-200/[0.07] text-amber-200"><BookOpen size={28} /><ShieldAlert size={17} className="absolute -bottom-1 -right-1 text-rose-300" /></div>
        <h1 className="mt-5 font-serif text-2xl font-semibold text-white">The story paused unexpectedly</h1>
        <p className="mt-3 max-w-sm text-sm leading-6 text-slate-400">Your campaigns are stored locally and have not been cleared. Reload the interface to return to your latest saved turn.</p>
        <button type="button" onClick={() => window.location.reload()} className="pressable mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-amber-200/30 bg-gradient-to-b from-[#e2ba74] to-[#c99a50] px-5 text-sm font-bold text-[#19130b]"><RotateCcw size={16} />Reload TADV</button>
      </div>
    );
  }
}
