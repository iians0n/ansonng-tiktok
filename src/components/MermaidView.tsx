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
      .catch(() => {});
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
    <div className="w-full h-full flex flex-col bg-[#FAFAFA]">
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

      <div className="flex-1 flex min-h-0">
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
