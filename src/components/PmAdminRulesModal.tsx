"use client";

import React, { useState } from "react";
import {
  Check,
  Loader2,
  Pencil,
  Plus,
  Radio,
  Shield,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { PRESET_PM_RULES } from "@/lib/seed";
import type { GlobalConstraint, GlobalContext } from "@/lib/types";

interface PmAdminRulesModalProps {
  open: boolean;
  onClose: () => void;
  globalContext: GlobalContext;
  totalPods: number;
  onAddRule: (rule: string, severity: "hard" | "soft", adminName: string) => Promise<void>;
  onUpdateRule: (
    ruleId: string,
    rule: string,
    severity: "hard" | "soft",
    adminName: string
  ) => Promise<void>;
  onDeleteRule: (ruleId: string, adminName: string) => Promise<void>;
}

export function PmAdminRulesModal({
  open,
  onClose,
  globalContext,
  totalPods,
  onAddRule,
  onUpdateRule,
  onDeleteRule,
}: PmAdminRulesModalProps) {
  const [adminName, setAdminName] = useState("Alex (PM / Admin)");
  const [newRule, setNewRule] = useState("");
  const [newSeverity, setNewSeverity] = useState<"hard" | "soft">("hard");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editRuleText, setEditRuleText] = useState("");
  const [editSeverity, setEditSeverity] = useState<"hard" | "soft">("hard");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRule.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await onAddRule(newRule.trim(), newSeverity, adminName.trim() || "PM / Admin");
      setNewRule("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add PM rule.");
    } finally {
      setSubmitting(false);
    }
  };

  const handlePresetAdd = async (rule: string, severity: "hard" | "soft") => {
    setSubmitting(true);
    setError(null);
    try {
      await onAddRule(rule, severity, adminName.trim() || "PM / Admin");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to broadcast preset rule.");
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (c: GlobalConstraint) => {
    setEditingId(c.id);
    setEditRuleText(c.rule);
    setEditSeverity(c.severity);
  };

  const handleSaveEdit = async (ruleId: string) => {
    if (!editRuleText.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await onUpdateRule(
        ruleId,
        editRuleText.trim(),
        editSeverity,
        adminName.trim() || "PM / Admin"
      );
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update PM rule.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (ruleId: string) => {
    setSubmitting(true);
    setError(null);
    try {
      await onDeleteRule(ruleId, adminName.trim() || "PM / Admin");
      if (editingId === ruleId) setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to retire PM rule.");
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
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-[#101010] border border-[#2F2F2F] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#2F2F2F] bg-[#141414] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#F59E0B]/15 border border-[#F59E0B]/40 flex items-center justify-center text-[#F59E0B] shrink-0">
              <Shield className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold text-white">
                  PM / Admin Global Rules
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#F59E0B]/15 text-[#F59E0B] border border-[#F59E0B]/40">
                  ADMIN ACCESS
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#1E1E1E] text-[#25F4EE] border border-[#2F2F2F]">
                  v{globalContext.contextVersion}
                </span>
              </div>
              <p className="text-[11.5px] text-[#A3A3A3] mt-0.5">
                Any rule change increments the Brain to{" "}
                <span className="font-mono text-[#25F4EE]">
                  v{globalContext.contextVersion + 1}
                </span>{" "}
                and broadcasts to all {totalPods} connected agent pod(s) on their
                next autonomous MCP sync.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close PM Rules modal"
            className="p-1.5 rounded-lg hover:bg-[#222222] text-[#A3A3A3] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div className="rounded-xl bg-[#220e13] border border-[#FE2C55]/60 px-3.5 py-2.5 text-xs text-[#fecdd3]">
              {error}
            </div>
          )}

          {/* Admin Identity + Add Rule Form */}
          <form
            onSubmit={handleAdd}
            className="rounded-xl bg-[#161616] border border-[#2F2F2F] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[11px] font-mono uppercase tracking-wider text-[#25F4EE] font-semibold">
                Add & Broadcast New Global Rule
              </label>
              <div className="flex items-center gap-2">
                <span className="text-[10.5px] font-mono text-[#A3A3A3]">
                  Author:
                </span>
                <input
                  type="text"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="bg-[#0B0B0B] border border-[#2F2F2F] rounded-md px-2 py-1 text-[11px] text-white focus:outline-none focus:border-[#25F4EE] w-40"
                />
              </div>
            </div>

            <textarea
              rows={2}
              value={newRule}
              onChange={(e) => setNewRule(e.target.value)}
              placeholder="e.g. All EU user PII must be persisted in eu-central-1 with X-Tenant-Region routing headers..."
              className="w-full rounded-lg bg-[#0B0B0B] border border-[#2F2F2F] focus:border-[#25F4EE] focus:outline-none p-2.5 text-xs text-white placeholder-[#666666] resize-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setNewSeverity("hard")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold border cursor-pointer transition-colors ${
                    newSeverity === "hard"
                      ? "bg-[#F59E0B]/20 text-[#F59E0B] border-[#F59E0B]/50"
                      : "bg-[#0B0B0B] text-[#A3A3A3] border-[#2F2F2F] hover:text-white"
                  }`}
                >
                  HARD RULE
                </button>
                <button
                  type="button"
                  onClick={() => setNewSeverity("soft")}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold border cursor-pointer transition-colors ${
                    newSeverity === "soft"
                      ? "bg-[#25F4EE]/15 text-[#25F4EE] border-[#25F4EE]/45"
                      : "bg-[#0B0B0B] text-[#A3A3A3] border-[#2F2F2F] hover:text-white"
                  }`}
                >
                  SOFT ADVISORY
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting || !newRule.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#F59E0B] hover:bg-[#fbbf24] text-black text-xs font-bold transition-colors cursor-pointer disabled:opacity-45"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Radio className="w-3.5 h-3.5" />
                )}
                <span>Broadcast Rule v{globalContext.contextVersion + 1}</span>
              </button>
            </div>
          </form>

          {/* 1-Click PM Preset Rules */}
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#A3A3A3] mb-2">
              <Sparkles className="w-3.5 h-3.5 text-[#25F4EE]" />
              <span>1-Click PM Rule Presets</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PRESET_PM_RULES.map((preset) => {
                const alreadyActive = globalContext.constraints.some(
                  (c) => c.rule.toLowerCase() === preset.rule.toLowerCase()
                );
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={submitting || alreadyActive}
                    onClick={() => void handlePresetAdd(preset.rule, preset.severity)}
                    className={`text-left rounded-xl p-3 border transition-all cursor-pointer disabled:cursor-not-allowed ${
                      alreadyActive
                        ? "bg-[#121212] border-[#25F4EE]/25 opacity-60"
                        : "bg-[#161616] hover:bg-[#1e1e1e] border-[#2F2F2F] hover:border-[#F59E0B]/55"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-semibold text-white">
                        {preset.label}
                      </span>
                      <span
                        className={`px-1.5 py-0.2 rounded text-[9.5px] font-mono font-bold ${
                          alreadyActive
                            ? "bg-[#25F4EE]/15 text-[#25F4EE]"
                            : preset.severity === "hard"
                              ? "bg-[#F59E0B]/15 text-[#F59E0B]"
                              : "bg-[#25F4EE]/15 text-[#25F4EE]"
                        }`}
                      >
                        {alreadyActive ? "ACTIVE" : preset.severity.toUpperCase()}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#A3A3A3] leading-relaxed line-clamp-2">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Global Rules List */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#A3A3A3]">
                Active Rules in Orchestrator Brain ({globalContext.constraints.length})
              </span>
              <span className="text-[10.5px] font-mono text-[#737373]">
                Agents fetch these via baton_sync_context
              </span>
            </div>

            <div className="space-y-2">
              {globalContext.constraints.map((c) => {
                const isEditing = editingId === c.id;
                return (
                  <div
                    key={c.id}
                    className="rounded-xl bg-[#161616] border border-[#2F2F2F] p-3"
                  >
                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={editRuleText}
                          onChange={(e) => setEditRuleText(e.target.value)}
                          className="w-full rounded-lg bg-[#0B0B0B] border border-[#25F4EE]/50 p-2 text-xs text-white focus:outline-none resize-none"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditSeverity("hard")}
                              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                                editSeverity === "hard"
                                  ? "bg-[#F59E0B]/20 text-[#F59E0B]"
                                  : "bg-[#0B0B0B] text-[#737373]"
                              }`}
                            >
                              HARD
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditSeverity("soft")}
                              className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer ${
                                editSeverity === "soft"
                                  ? "bg-[#25F4EE]/15 text-[#25F4EE]"
                                  : "bg-[#0B0B0B] text-[#737373]"
                              }`}
                            >
                              SOFT
                            </button>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2.5 py-1 rounded-md bg-[#222222] text-[11px] text-[#A3A3A3] hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={submitting || !editRuleText.trim()}
                              onClick={() => void handleSaveEdit(c.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#25F4EE] text-black text-[11px] font-bold cursor-pointer disabled:opacity-45"
                            >
                              <Check className="w-3 h-3" />
                              Save & Broadcast
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 mb-1">
                            <span
                              className={`px-1.5 py-0.2 rounded text-[9.5px] font-mono font-bold ${
                                c.severity === "hard"
                                  ? "bg-[#F59E0B]/15 text-[#F59E0B] border border-[#F59E0B]/40"
                                  : "bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/35"
                              }`}
                            >
                              {c.severity.toUpperCase()}
                            </span>
                            {c.updatedBy && (
                              <span className="text-[10.5px] text-[#737373] font-mono">
                                by {c.updatedBy}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#E5E5E5] leading-relaxed">
                            {c.rule}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => startEdit(c)}
                            title="Edit rule"
                            aria-label="Edit rule"
                            className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-[#25F4EE] hover:bg-[#222222] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleDelete(c.id)}
                            title="Retire rule"
                            aria-label="Retire rule"
                            className="p-1.5 rounded-lg text-[#A3A3A3] hover:text-[#FE2C55] hover:bg-[#222222] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {globalContext.constraints.length === 0 && (
                <div className="rounded-xl border border-dashed border-[#2F2F2F] p-5 text-center text-xs text-[#737373]">
                  <Plus className="w-4 h-4 mx-auto mb-1 text-[#A3A3A3]" />
                  No active PM rules yet. Add one above to broadcast across all pods.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
