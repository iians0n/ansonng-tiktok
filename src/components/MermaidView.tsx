"use client";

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

interface MermaidViewProps {
  diagram: string;
  contextVersion: number;
}

let mermaidInitialized = false;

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

export function MermaidView({ diagram, contextVersion }: MermaidViewProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9]/g, "");
  const [svg, setSvg] = useState<string>("");
  const [baseSize, setBaseSize] = useState<{ width: number; height: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showSource, setShowSource] = useState(false);
  const [copied, setCopied] = useState(false);
  const [zoom, setZoom] = useState(1);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function renderDiagram() {
      const uniqueId = `baton_mermaid_${reactId}_${Date.now()}`;
      try {
        const mermaid = (await import("mermaid")).default;
        if (!mermaidInitialized) {
          mermaid.initialize({
            startOnLoad: false,
            theme: "dark",
            securityLevel: "strict",
            fontFamily: "Inter, -apple-system, sans-serif",
            flowchart: {
              useMaxWidth: false,
              htmlLabels: false,
              curve: "basis",
              nodeSpacing: 44,
              rankSpacing: 60,
            },
            themeVariables: {
              darkMode: true,
              fontSize: "14px",
              background: "#010101",
              primaryColor: "#181818",
              primaryTextColor: "#FFFFFF",
              primaryBorderColor: "#25F4EE",
              lineColor: "#25F4EE",
              secondaryColor: "#222222",
              tertiaryColor: "#121212",
              edgeLabelBackground: "#121212",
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
        // Clean up any stray error SVG Mermaid may have injected into document.body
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

  const handleCopy = () => {
    navigator.clipboard
      ?.writeText(diagram)
      .then(() => {
        setCopied(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
      })
      .catch(() => {
        // clipboard unavailable
      });
  };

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

  const scaledWidth = baseSize ? Math.round(baseSize.width * zoom) : undefined;

  return (
    <div className="w-full h-full flex flex-col bg-[#010101]">
      {/* Toolbar */}
      <div className="px-5 py-3 border-b border-[#2F2F2F] bg-[#0B0B0B] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-white">
            Auto-Generated Mermaid Architecture
          </h2>
          <p className="text-[11.5px] text-[#A3A3A3]">
            Synthesized live from Orchestrator Brain Context{" "}
            <span className="font-mono text-[#25F4EE]">v{contextVersion}</span>{" "}
            (strict sandboxed SVG) — exportable for PRs, RFCs, and docs.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center bg-[#121212] border border-[#2F2F2F] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() =>
                setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))
              }
              className="p-1.5 rounded text-[#A3A3A3] hover:text-white hover:bg-[#222222] cursor-pointer"
              title="Zoom out"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 text-[11px] font-mono text-[#A3A3A3]">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() =>
                setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))
              }
              className="p-1.5 rounded text-[#A3A3A3] hover:text-white hover:bg-[#222222] cursor-pointer"
              title="Zoom in"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="p-1.5 rounded text-[#A3A3A3] hover:text-white hover:bg-[#222222] cursor-pointer"
              title="Reset zoom"
              aria-label="Reset zoom"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowSource((s) => !s)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
              showSource
                ? "bg-[#222222] border-[#25F4EE]/50 text-[#25F4EE]"
                : "bg-[#121212] border-[#2F2F2F] text-[#A3A3A3] hover:text-white"
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>{showSource ? "Hide Source" : "View Source"}</span>
          </button>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#121212] hover:bg-[#222222] border border-[#2F2F2F] text-xs font-medium text-white transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#25F4EE]" />
                <span className="text-[#25F4EE]">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-[#25F4EE]" />
                <span>Copy Mermaid</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#25F4EE] hover:bg-[#52f8f3] text-[#010101] text-xs font-bold transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export SVG</span>
          </button>
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex-1 flex min-h-0">
        <div className="flex-1 overflow-auto p-6 bg-[#010101]">
          <div className="min-w-fit mx-auto flex justify-center">
            {error ? (
              <div className="rounded-xl bg-[#220e13] border border-[#FE2C55] p-4 max-w-lg text-xs text-[#fecdd3] font-mono">
                Mermaid Render Error: {error}
              </div>
            ) : svg ? (
              <div
                className="[&_svg]:w-full [&_svg]:h-auto [&_svg]:max-w-none"
                style={scaledWidth ? { width: `${scaledWidth}px` } : undefined}
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            ) : (
              <div className="text-xs font-mono text-[#A3A3A3]">
                Rendering live architecture diagram...
              </div>
            )}
          </div>
        </div>

        {showSource && (
          <div className="w-[420px] max-w-[45vw] border-l border-[#2F2F2F] bg-[#0B0B0B] flex flex-col">
            <div className="px-4 py-2.5 border-b border-[#2F2F2F] text-[11px] font-mono text-[#A3A3A3]">
              mermaid.flowchart.mmd
            </div>
            <pre className="flex-1 overflow-auto p-4 text-[11.5px] font-mono text-[#d4d4d4] whitespace-pre-wrap leading-relaxed">
              {diagram}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
