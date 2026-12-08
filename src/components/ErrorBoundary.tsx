"use client";

import React from "react";
import { AlertOctagon, RotateCcw } from "lucide-react";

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
    this.state = { hasError: false, message: "" };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Unexpected rendering error.",
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="h-screen w-screen bg-[#010101] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-[#121212] border border-[#FE2C55]/60 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-2.5 text-[#FE2C55]">
              <AlertOctagon className="w-5 h-5 shrink-0" />
              <h1 className="text-sm font-bold">Baton UI Recovery</h1>
            </div>
            <p className="text-xs text-[#d4d4d4] leading-relaxed">
              An unexpected error interrupted rendering. Reloading will restore
              state cleanly from local SQLite.
            </p>
            <pre className="rounded-lg bg-[#080808] border border-[#2F2F2F] p-3 text-[11px] font-mono text-[#fecdd3] whitespace-pre-wrap break-words">
              {this.state.message}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-lg bg-[#25F4EE] text-[#010101] text-xs font-bold cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reload Dashboard</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
