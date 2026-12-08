"use client";

import React, { useState } from "react";
import { AlertTriangle, Loader2, Radio, ShieldAlert, X, Zap } from "lucide-react";
import { PRESET_REQUIREMENT_PIVOTS } from "@/lib/seed";
import type { ExecutionMode, LlmStatus } from "@/lib/types";

interface InjectRequirementModalProps {
  open: boolean;
  onClose: () => void;
  executionMode: ExecutionMode;
  llmStatus: LlmStatus;
  onSwitchToReplay: () => void;
  onInject: (rule: string, severity: "hard" | "soft") => Promise<void>;
}

export function InjectRequirementModal({
  open,
  onClose,
  executionMode,
  llmStatus,
  onSwitchToReplay,
  onInject,
}: InjectRequirementModalProps) {
  const [rule, setRule] = useState(PRESET_REQUIREMENT_PIVOTS[0].rule);
  const [severity, setSeverity] = useState<"hard" | "soft">("hard");
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    PRESET_REQUIREMENT_PIVOTS[0].id
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const liveKeyMissing = executionMode === "live" && !llmStatus.configured;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rule.trim()) return;
    setError(null);
    setSubmitting(true);
    try {
      await onInject(rule.trim(), severity);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to compute blast radius"
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Inject Global Requirement Change"
        className="w-full max-w-xl rounded-2xl bg-[#121212] border border-[#2F2F2F] shadow-[0_24px_80px_rgba(0,0,0,0.85)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#2F2F2F] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-[#FE2C55]/15 border border-[#FE2C55]/45 flex items-center justify-center text-[#FE2C55]">
              <Zap className="w-4 h-4 fill-current" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-white">
                Inject Global Requirement Change
              </h2>
              <p className="text-[11.5px] text-[#A3A3A3]">
                Orchestrator traverses dependency edges, flags broken ADRs, and
                auto-pauses affected agents.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-white hover:bg-[#222222] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Preset Realistic Requirement Pivots */}
          <div>
            <label className="block text-[10.5px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3] mb-2">
              Realistic Requirement Pivots (1-Click Presets)
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PRESET_REQUIREMENT_PIVOTS.map((preset) => {
                const active = selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setSelectedPresetId(preset.id);
                      setRule(preset.rule);
                      setSeverity(preset.severity);
                      setError(null);
                    }}
                    className={`text-left rounded-xl p-3 border transition-all cursor-pointer ${
                      active
                        ? "bg-[#221015] border-[#FE2C55] shadow-[0_0_16px_rgba(254,44,85,0.18)]"
                        : "bg-[#191919] border-[#2F2F2F] hover:border-[#4A4A4A]"
                    }`}
                  >
                    <div className="text-xs font-semibold text-white mb-0.5">
                      {preset.label}
                    </div>
                    <div className="text-[11px] text-[#A3A3A3] leading-snug line-clamp-2">
                      {preset.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Requirement Text */}
          <div>
            <label className="block text-[10.5px] font-mono font-bold uppercase tracking-wider text-[#A3A3A3] mb-1.5">
              Global Constraint Rule
            </label>
            <textarea
              rows={3}
              value={rule}
              onChange={(e) => {
                setRule(e.target.value);
                setSelectedPresetId("");
              }}
              placeholder="e.g., All PII and session telemetry must remain strictly within EU regions..."
              className="w-full rounded-xl bg-[#0A0A0A] border border-[#2F2F2F] focus:border-[#FE2C55] outline-none px-3.5 py-2.5 text-xs text-white placeholder:text-[#666] leading-relaxed resize-none"
            />
          </div>

          {/* Severity + Execution Mode Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 bg-[#0A0A0A] border border-[#2F2F2F] rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setSeverity("hard")}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  severity === "hard"
                    ? "bg-[#FE2C55]/20 text-[#FE2C55] border border-[#FE2C55]/40"
                    : "text-[#A3A3A3] hover:text-white border border-transparent"
                }`}
              >
                Hard Constraint (Auto-Pause)
              </button>
              <button
                type="button"
                onClick={() => setSeverity("soft")}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  severity === "soft"
                    ? "bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/40"
                    : "text-[#A3A3A3] hover:text-white border border-transparent"
                }`}
              >
                Soft Constraint (Flag)
              </button>
            </div>

            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1A1A1A] border border-[#2F2F2F] text-[11px] font-mono">
              <Radio
                className={`w-3 h-3 ${
                  executionMode === "live"
                    ? "text-[#25F4EE]"
                    : "text-[#F59E0B]"
                }`}
              />
              <span className="text-[#d4d4d4]">
                {executionMode === "live"
                  ? `LIVE API (${llmStatus.provider || "unconfigured"})`
                  : "RECORDED REAL RUN"}
              </span>
            </div>
          </div>

          {/* Warning if Live API has no key */}
          {liveKeyMissing && (
            <div className="rounded-xl bg-[#241b09] border border-[#F59E0B]/50 p-3 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2 text-xs text-[#fde68a]">
                <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
                <span>
                  No server LLM API key is configured. Add{" "}
                  <code className="font-mono">OPENAI_API_KEY</code>,{" "}
                  <code className="font-mono">GEMINI_API_KEY</code>, or{" "}
                  <code className="font-mono">ANTHROPIC_API_KEY</code> to{" "}
                  <code className="font-mono">.env.local</code>, or switch to
                  Recorded Real Run.
                </span>
              </div>
              <button
                type="button"
                onClick={onSwitchToReplay}
                className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[#F59E0B] text-black text-[11px] font-bold cursor-pointer"
              >
                Use Replay
              </button>
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-[#220e13] border border-[#FE2C55]/60 p-3 flex items-start gap-2 text-xs text-[#fecdd3]">
              <ShieldAlert className="w-4 h-4 text-[#FE2C55] shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#242424]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg text-xs font-medium text-[#A3A3A3] hover:text-white hover:bg-[#222222] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !rule.trim() || liveKeyMissing}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#FE2C55] hover:bg-[#ff3e64] text-white text-xs font-bold shadow-[0_0_20px_rgba(254,44,85,0.35)] transition-all cursor-pointer disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Computing Blast Radius...</span>
                </>
              ) : (
                <>
                  <Zap className="w-3.5 h-3.5 fill-current" />
                  <span>Inject & Analyze Blast Radius</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
