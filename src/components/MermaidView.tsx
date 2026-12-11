"use client";

/**
 * ============================================================================
 * FILE: src/components/MermaidView.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Full-canvas Mermaid architecture diagram renderer displayed in the center
 *   stage when the user switches the left icon rail to `"mermaid"`. Renders
 *   the Brain's auto-generated `.mmd` source into a strict sandboxed SVG with
 *   zoom controls, a collapsible raw-source drawer, copy-to-clipboard, and
 *   `.svg` file export.
 *
 * KEY PROPS / STATE / HANDLERS:
 *   - diagram / contextVersion: Raw Mermaid flowchart syntax from `/api/state`
 *     and current PM Rules version displayed in the header & SVG filename.
 *   - svg / baseSize / zoom: Rendered SVG string, intrinsic `viewBox` width &
 *     height, and current zoom factor (`0.5` to `2.0`).
 *   - renderDiagram effect: Dynamically imports `mermaid`, initializes once in
 *     strict security mode (`htmlLabels: false`), renders with a unique DOM ID,
 *     and cleans up stray error nodes on failure.
 *   - handleCopy / handleDownloadSvg: Copies raw `.mmd` source or downloads the
 *     rendered SVG as `baton-architecture-v{contextVersion}.svg`.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Changing Mermaid theme/layout configuration, zoom bounds, SVG export
 *     naming, or the source-code inspection drawer UI.
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Changing what nodes/edges appear in the Mermaid syntax itself (that is
 *     generated server-side in `src/lib/*` and returned via `state.mermaidDiagram`).
 *   - Do NOT loosen `securityLevel: "strict"` or enable `htmlLabels: true`
 *     because the rendered SVG is injected via `dangerouslySetInnerHTML`.
 *
 * RENDERED BY / CALLS:
 *   - Rendered by: `src/components/BatonApp.tsx` (when `railMode === "mermaid"`).
 *   - Calls: Dynamic client-only `import("mermaid")`; no network API calls.
 * ============================================================================
 */

import React, { useEffect, useId, useRef, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  Download,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

/** Props supplied by `BatonApp` from `WorkspaceStateResponse`. */
interface MermaidViewProps {
  /** Mermaid flowchart DSL string generated from current Brain + pod state. */
  diagram: string;
  /** Active PM Rules version number, shown in header and export filename. */
  contextVersion: number;
}

/** Module-level guard so `mermaid.initialize` executes only once per page load. */
let mermaidInitialized = false;

/**
 * Parses the SVG `viewBox="minX minY width height"` attribute to extract the
 * diagram's intrinsic dimensions so zoom scales real layout width cleanly
 * (preserving native scrollbars instead of CSS-transform clipping).
 */
function extractSvgIntrinsicSize(svgMarkup: string): {
  width: number;
  height: number;
} | null {
  const vbMatch = svgMarkup.match(/viewBox="([\d.\-\s]+)"/i);
  if (vbMatch) {
    const parts = vbMatch[1].trim().split(/\s+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      return { width: parts[2], height: parts[3] };
    }
  }
  return null;
}

/**
 * Sandboxed live Mermaid diagram canvas with toolbar controls and optional
 * side-by-side `.mmd` source viewer.
 */
export function MermaidView({ diagram, contextVersion }: MermaidViewProps) {
  /** Alphanumeric-only React instance ID used to build valid Mermaid SVG DOM IDs. */
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, "");
  /** Sanitized SVG markup returned by `mermaid.render`. */
  const [svg, setSvg] = useState<string>("");
  /** Intrinsic width/height parsed from the rendered SVG `viewBox`. */
  const [baseSize, setBaseSize] = useState<{ width: number; height: number } | null>(null);
  /** Render/parse error message if Mermaid rejects the diagram string. */
  const [error, setError] = useState<string | null>(null);
  /** Toggles the right-hand `architecture.mmd` source drawer. */
  const [showSource, setShowSource] = useState(false);
  /** Temporary visual confirmation after copying `.mmd` source to clipboard. */
  const [copied, setCopied] = useState(false);
  /** Current zoom multiplier clamped between 0.5 (50%) and 2.0 (200%). */
  const [zoom, setZoom] = useState(1);
  /** Timeout handle used to reset the `copied` badge after 1800ms. */
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clean up clipboard confirmation timeout on unmount.
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Re-render SVG whenever `diagram` changes; cancels stale async renders on rapid updates.
  useEffect(() => {
    let cancelled = false;

    async function renderDiagram() {
      const uniqueId = `baton_mermaid_${reactId}_${Date.now()}`;
      try {
        // Lazy-load Mermaid on the client to avoid SSR DOM errors and shrink initial bundle.
        const mermaid = (await import("mermaid")).default;
        if (!mermaidInitialized) {
          mermaid.initialize({
            startOnLoad: false,
            theme: "neutral",
            securityLevel: "strict",
            htmlLabels: false,
            fontFamily: "Inter, -apple-system, sans-serif",
            flowchart: {
              useMaxWidth: false,
              curve: "basis",
              nodeSpacing: 44,
              rankSpacing: 60,
            },
          });
          mermaidInitialized = true;
        }

        const { svg: renderedSvg } = await mermaid.render(uniqueId, diagram);
        if (!cancelled) {
          setSvg(renderedSvg);
          setBaseSize(extractSvgIntrinsicSize(renderedSvg));
          setError(null);
        }
      } catch (err) {
        // Mermaid attaches a stray temporary error container (`d<uniqueId>`) to document.body on parse failure.
        const stray = document.getElementById(`d${uniqueId}`);
        stray?.remove();
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Failed to render Mermaid diagram"
          );
        }
      }
    }

    void renderDiagram();
    return () => {
      cancelled = true;
    };
  }, [diagram, reactId]);

  /** Copies the raw Mermaid `.mmd` source text to the user's clipboard. */
  const handleCopy = () => {
    navigator.clipboard
      ?.writeText(diagram)
      .then(() => {
        setCopied(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
      })
      .catch(() => {});
  };

  /** Exports the currently rendered SVG string as a downloadable `.svg` file. */
  const handleDownloadSvg = () => {
    if (!svg) return;
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `baton-architecture-v${contextVersion}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /** Computed pixel width driving SVG scaling while preserving aspect ratio. */
  const scaledWidth = baseSize ? Math.round(baseSize.width * zoom) : undefined;

  return (
    <div className="w-full h-full flex flex-col bg-[#FAFAFA]">
      {/* Top Toolbar: Diagram title/version + Zoom, Source Toggle, Copy, and Export SVG controls */}
      <div className="px-5 py-3 border-b border-[#E8E8EC] bg-white flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#111114]">
            Live Mermaid Architecture
          </h2>
          <p className="text-xs text-[#6E6E77]">
            Auto-generated from Baton Brain at{" "}
            <span className="font-mono text-[#111114]">Rules v{contextVersion}</span>{" "}
            (strict sandboxed SVG)
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Zoom Pill Controls (50% - 200% in 15% increments + 100% reset) */}
          <div className="flex items-center bg-[#F4F4F5] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() =>
                setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))
              }
              aria-label="Zoom out"
              className="p-1.5 rounded text-[#52525B] hover:text-[#111114] hover:bg-white cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-[11px] font-mono text-[#52525B]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() =>
                setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))
              }
              aria-label="Zoom in"
              className="p-1.5 rounded text-[#52525B] hover:text-[#111114] hover:bg-white cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              aria-label="Reset zoom"
              className="p-1.5 rounded text-[#52525B] hover:text-[#111114] hover:bg-white cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowSource((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4F4F5] hover:bg-[#EBEBEF] text-xs font-medium text-[#111114] cursor-pointer"
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>{showSource ? "Hide Source" : "Source"}</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F4F4F5] hover:bg-[#EBEBEF] text-xs font-medium text-[#111114] cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#10B981]" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-medium cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export SVG</span>
          </button>
        </div>
      </div>

      {/* Main Split Area: Scrollable SVG Canvas + Optional Raw `.mmd` Source Drawer */}
      <div className="flex-1 flex min-h-0">
        {/* Rendered SVG Viewport */}
        <div className="flex-1 overflow-auto p-6">
          <div className="min-w-fit mx-auto flex justify-center">
            {error ? (
              <div className="rounded-xl bg-[#FFF1F2] border border-[#FECDD3] p-4 max-w-lg text-xs text-[#9F1239] font-mono">
                Mermaid Render Error: {error}
              </div>
            ) : svg ? (
              <div
                className="[&_svg]:w-full [&_svg]:h-auto [&_svg]:max-w-none"
                style={scaledWidth ? { width: `${scaledWidth}px` } : undefined}
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            ) : (
              <div className="text-xs font-mono text-[#6E6E77]">
                Rendering architecture diagram…
              </div>
            )}
          </div>
        </div>

        {/* Collapsible Raw Mermaid Source Panel */}
        {showSource && (
          <div className="w-[400px] max-w-[45vw] border-l border-[#E8E8EC] bg-white flex flex-col">
            <div className="px-4 py-2.5 border-b border-[#E8E8EC] text-[11px] font-mono text-[#6E6E77]">
              architecture.mmd
            </div>
            <pre className="flex-1 overflow-auto p-4 text-[11.5px] font-mono text-[#18181B] whitespace-pre-wrap leading-relaxed">
              {diagram}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
