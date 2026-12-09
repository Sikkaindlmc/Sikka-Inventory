"use client";

import { Component, ErrorInfo, ReactNode } from "react";

type Props = { children: ReactNode; onClose: () => void };
type State = { hasError: boolean };

export default class StackCardPreviewErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[stack-card-preview] Rendering failed:", error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return <div className="fixed inset-0 z-[80] grid place-items-center bg-white p-5" role="alert">
      <section className="max-w-md text-center">
        <h2 className="text-lg font-semibold text-ink">Stack Card preview</h2>
        <p className="mt-2 text-sm text-slate-600">Preview could not load, please try again.</p>
        <button type="button" onClick={this.props.onClose} className="mt-5 min-h-11 rounded-xl bg-forest px-5 text-sm font-semibold text-white">Close preview</button>
      </section>
    </div>;
  }
}
