"use client";

import React, { useState } from "react";
import {
  Check,
  Loader2,
  Pencil,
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
  onAddRule: (
    rule: string,
    severity: "hard" | "soft",
    adminName: string
  ) => Promise<void>;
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
      await onAddRule(
        newRule.trim(),
        newSeverity,
        adminName.trim() || "PM / Admin"
      );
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
      setError(
        err instanceof Error ? err.message : "Failed to broadcast preset rule."
      );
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
      setError(err instanceof Error ? err.message : "Failed to update rule.");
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
      setError(err instanceof Error ? err.message : "Failed to delete rule.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="PM Admin Global Rules"
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-white border border-black/[0.1] shadow-[0_24px_64px_rgba(0,0,0,0.16)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#E8E8EC] bg-[#FAFAFB] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#FEF3C7] border border-[#FDE68A] flex items-center justify-center text-[#B45309] shrink-0">
              <Shield className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-[14.5px] font-semibold text-[#111114]">
                  PM / Admin Global Rules
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#FEF3C7] text-[#B45309]">
                  ADMIN
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-[#F4F4F5] text-[#52525B]">
                  v{globalContext.contextVersion}
                </span>
              </div>
              <p className="text-[11.5px] text-[#6E6E77] mt-0.5">
                Changes bump the Brain to{" "}
                <span className="font-mono font-semibold text-[#111114]">
                  v{globalContext.contextVersion + 1}
                </span>
                , post to the Space, and sync to all {totalPods} connected pods
                over MCP.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close PM Rules modal"
            className="p-1.5 rounded-lg hover:bg-black/[0.05] text-[#6E6E77] hover:text-[#111114] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div className="rounded-xl bg-[#FFF1F2] border border-[#FECDD3] px-3.5 py-2.5 text-xs text-[#9F1239]">
              {error}
            </div>
          )}

          {/* Add New Rule */}
          <form
            onSubmit={handleAdd}
            className="rounded-2xl bg-[#F7F7F8] border border-black/[0.06] p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#111114]">
                Add &amp; Broadcast New Global Rule
              </label>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-[#6E6E77]">Author:</span>
                <input
                  type="text"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  className="bg-white border border-black/[0.1] rounded-lg px-2 py-1 text-[11.5px] text-[#111114] focus:outline-none focus:border-[#2563EB] w-40"
                />
              </div>
            </div>

            <textarea
              rows={2}
              value={newRule}
              onChange={(e) => setNewRule(e.target.value)}
              placeholder="e.g. All EU user PII must be persisted exclusively in eu-central-1 with X-Tenant-Region headers..."
              className="w-full rounded-xl bg-white border border-black/[0.1] focus:border-[#2563EB] focus:outline-none p-2.5 text-xs text-[#111114] placeholder-[#9898A3] resize-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setNewSeverity("hard")}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                    newSeverity === "hard"
                      ? "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]"
                      : "bg-white text-[#6E6E77] border-black/[0.08]"
                  }`}
                >
                  Hard Rule
                </button>
                <button
                  type="button"
                  onClick={() => setNewSeverity("soft")}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                    newSeverity === "soft"
                      ? "bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]"
                      : "bg-white text-[#6E6E77] border-black/[0.08]"
                  }`}
                >
                  Soft Advisory
                </button>
              </div>

              <button
                type="submit"
                disabled={submitting || !newRule.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#18181B] hover:bg-[#27272A] text-white text-xs font-medium cursor-pointer disabled:opacity-40"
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

          {/* 1-Click Presets */}
          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#52525B] mb-2">
              <Sparkles className="w-3.5 h-3.5 text-[#2563EB]" />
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
                    onClick={() =>
                      void handlePresetAdd(preset.rule, preset.severity)
                    }
                    className={`text-left rounded-xl p-3 border transition-all cursor-pointer disabled:cursor-not-allowed ${
                      alreadyActive
                        ? "bg-[#F7F7F8] border-black/[0.06] opacity-55"
                        : "bg-white hover:bg-[#F7F7F8] border-black/[0.08] hover:border-[#2563EB]/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-xs font-semibold text-[#111114]">
                        {preset.label}
                      </span>
                      <span
                        className={`px-1.5 py-[1px] rounded text-[10px] font-mono font-semibold ${
                          alreadyActive
                            ? "bg-[#ECFDF5] text-[#047857]"
                            : preset.severity === "hard"
                              ? "bg-[#FEF3C7] text-[#B45309]"
                              : "bg-[#EFF6FF] text-[#1D4ED8]"
                        }`}
                      >
                        {alreadyActive ? "ACTIVE" : preset.severity.toUpperCase()}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#6E6E77] leading-relaxed line-clamp-2">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Rules */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#52525B]">
              Active Global Rules ({globalContext.constraints.length})
            </div>
            {globalContext.constraints.map((c) => {
              const isEditing = editingId === c.id;
              return (
                <div
                  key={c.id}
                  className="rounded-xl bg-[#F7F7F8] border border-black/[0.06] p-3"
                >
                  {isEditing ? (
                    <div className="space-y-2">
                      <textarea
                        rows={2}
                        value={editRuleText}
                        onChange={(e) => setEditRuleText(e.target.value)}
                        className="w-full rounded-lg bg-white border border-[#2563EB] p-2 text-xs text-[#111114] focus:outline-none resize-none"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditSeverity("hard")}
                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold cursor-pointer ${
                              editSeverity === "hard"
                                ? "bg-[#FEF3C7] text-[#B45309]"
                                : "bg-white text-[#6E6E77]"
                            }`}
                          >
                            HARD
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditSeverity("soft")}
                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold cursor-pointer ${
                              editSeverity === "soft"
                                ? "bg-[#EFF6FF] text-[#1D4ED8]"
                                : "bg-white text-[#6E6E77]"
                            }`}
                          >
                            SOFT
                          </button>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-2.5 py-1 rounded-lg bg-white border border-black/[0.08] text-[11px] text-[#52525B] cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={submitting || !editRuleText.trim()}
                            onClick={() => void handleSaveEdit(c.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#18181B] text-white text-[11px] font-medium cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            Save &amp; Broadcast
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 mb-1">
                          <span
                            className={`px-1.5 py-[1px] rounded text-[10px] font-mono font-semibold ${
                              c.severity === "hard"
                                ? "bg-[#FEF3C7] text-[#B45309]"
                                : "bg-[#EFF6FF] text-[#1D4ED8]"
                            }`}
                          >
                            {c.severity.toUpperCase()}
                          </span>
                          {c.updatedBy && (
                            <span className="text-[10.5px] text-[#6E6E77]">
                              by {c.updatedBy}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#111114] leading-relaxed">
                          {c.rule}
                        </p>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => startEdit(c)}
                          aria-label="Edit rule"
                          className="p-1.5 rounded-lg text-[#6E6E77] hover:text-[#111114] hover:bg-black/[0.05] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleDelete(c.id)}
                          aria-label="Retire rule"
                          className="p-1.5 rounded-lg text-[#6E6E77] hover:text-[#E11D48] hover:bg-[#FFF1F2] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
