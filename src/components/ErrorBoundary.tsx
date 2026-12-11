"use client";

/**
 * ============================================================================
 * FILE: src/components/ErrorBoundary.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Top-level React class Error Boundary wrapping the `/dashboard` workspace.
 *   Catches uncaught client-side rendering exceptions in `BatonApp` (or any
 *   child pane/graph view) and presents a full-screen recovery card with the
 *   error message and a one-click page reload action.
 *
 * KEY PROPS / STATE / HANDLERS:
 *   - props.children: The guarded React subtree (mounted with `<BatonApp />`).
 *   - state.hasError / state.message: Tracks whether a render crash occurred
 *     and captures `error.message` via `getDerivedStateFromError`.
 *   - Reload button handler: Invokes `window.location.reload()` so the app
 *     re-hydrates cleanly from local SQLite via `/api/state`.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Customizing the crash fallback UI, copy, or adding error telemetry /
 *     `componentDidCatch` logging.
 *   - Aligning the fallback card palette if migrating it from its legacy
 *     high-contrast dark recovery surface to the Fluid Functionalism light theme.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Expected network/API errors inside forms, handoff compilation, or chat
 *     actions (handle those inline with error banners or toasts in `BatonApp`
 *     and individual modals/tabs rather than throwing to the boundary).
 *   - Must remain a React class component: React does not support error
 *     boundaries in function components.
 *
 * RENDERED BY / CALLS:
 *   - Rendered by: `src/app/dashboard/page.tsx` (wraps `<BatonApp />`).
 *   - Calls: `window.location.reload()` on user recovery click; no API calls.
 * ============================================================================
 */

import React from "react";
import { AlertOctagon, RotateCcw } from "lucide-react";

/** Internal error boundary state toggled when a descendant throws during render. */
interface ErrorBoundaryState {
  /** True once a descendant render error has been caught. */
  hasError: boolean;
  /** Human-readable error message displayed in the recovery card. */
  message: string;
}

/**
 * React class Error Boundary guarding the Baton dashboard shell so an
 * unexpected component crash renders a clean reload prompt instead of a blank screen.
 */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    // Start in healthy state until a child throws during render/lifecycle.
    this.state = { hasError: false, message: "" };
  }

  /**
   * React lifecycle hook invoked synchronously after a descendant throws.
   * Transitions state into fallback mode with a safe fallback message string.
   */
  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || "Unexpected rendering error.",
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        /* Full-viewport recovery backdrop (legacy high-contrast dark surface) */
        <div className="h-screen w-screen bg-[#010101] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-[#121212] border border-[#FE2C55]/60 p-6 space-y-4 shadow-2xl">
            {/* Recovery card header */}
            <div className="flex items-center gap-2.5 text-[#FE2C55]">
              <AlertOctagon className="w-5 h-5 shrink-0" />
              <h1 className="text-sm font-bold">Baton UI Recovery</h1>
            </div>
            {/* Reassurance copy explaining persistence in local SQLite */}
            <p className="text-xs text-[#d4d4d4] leading-relaxed">
              An unexpected error interrupted rendering. Reloading will restore
              state cleanly from local SQLite.
            </p>
            {/* Raw caught error message box */}
            <pre className="rounded-lg bg-[#080808] border border-[#2F2F2F] p-3 text-[11px] font-mono text-[#fecdd3] whitespace-pre-wrap break-words">
              {this.state.message}
            </pre>
            {/* Full-reload recovery action */}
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
