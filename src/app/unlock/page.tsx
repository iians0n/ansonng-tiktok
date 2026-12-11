"use client";

/**
 * ============================================================================
 * FILE: src/app/unlock/page.tsx
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Passcode gate screen rendered at `/unlock` when `BATON_ACCESS_TOKEN` is
 *   configured on a hosted Baton deployment. Matches Baton's subtle TikTok
 *   chromatic accent palette (`#25F4EE` cyan + `#FE2C55` coral on crisp white).
 * ============================================================================
 */

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { BatonLogoMark } from "@/components/chat/AgentAvatar";
import { sanitizeNextPath } from "@/lib/auth";

export default function UnlockPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Incorrect passcode. Please try again.");
        setSubmitting(false);
        return;
      }

      const params = new URLSearchParams(window.location.search);
      const nextPath = sanitizeNextPath(params.get("next"));
      router.push(nextPath);
      router.refresh();
    } catch {
      setError("Could not reach Baton server. Please retry.");
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAFB] text-[#111114] flex flex-col">
      {/* Top chromatic brand hairline */}
      <div className="baton-chromatic-bar w-full shrink-0" />

      <main className="relative flex-1 flex items-center justify-center p-5 overflow-hidden">
        {/* Whisper-soft ambient chromatic tint behind card */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/3 left-1/3 -translate-x-1/2 -translate-y-1/2 w-[320px] h-[220px] rounded-full bg-[#25F4EE]/[0.12] blur-[90px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-1/3 translate-x-1/2 -translate-y-1/2 w-[320px] h-[220px] rounded-full bg-[#FE2C55]/[0.09] blur-[90px]"
        />

        <div className="relative w-full max-w-md rounded-3xl bg-white border border-black/[0.08] shadow-[0_20px_60px_rgba(17,17,20,0.08)] overflow-hidden">
          <div className="baton-chromatic-bar w-full" />

          <div className="p-7 sm:p-8">
            <div className="flex items-center gap-3 mb-5">
              <BatonLogoMark size="lg" />
              <div>
                <h1 className="text-[18px] font-semibold tracking-[-0.02em] text-[#111114]">
                  Unlock Baton Workspace
                </h1>
                <p className="text-xs text-[#6E6E77] mt-0.5">
                  Protected human + local agent collaboration hub
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="baton-passcode"
                  className="block text-xs font-medium text-[#52525B] mb-1.5"
                >
                  Workspace Passcode
                </label>
                <div className="composer-surface flex items-center gap-2 px-3 py-2.5">
                  <Lock className="w-4 h-4 text-[#9898A3] shrink-0" />
                  <input
                    id="baton-passcode"
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="Enter passcode…"
                    autoFocus
                    autoComplete="current-password"
                    className="flex-1 bg-transparent text-sm text-[#111114] placeholder:text-[#9898A3] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide passcode" : "Show passcode"}
                    className="text-[#9898A3] hover:text-[#111114] transition-colors cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl bg-[#FFF1F4] border border-[#FECDD3] px-3 py-2 text-xs text-[#E11D48] font-medium"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={!password.trim() || submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#111114] hover:bg-[#FE2C55] disabled:opacity-45 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                <span>{submitting ? "Verifying…" : "Unlock Workspace"}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="mt-5 pt-4 border-t border-[#EBEBEF] flex items-center justify-between text-xs text-[#6E6E77]">
              <Link
                href="/"
                className="inline-flex items-center gap-1 hover:text-[#111114] transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to overview</span>
              </Link>
              <span className="inline-flex items-center gap-1 text-[11px] text-[#00A8A3] font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>HttpOnly Session</span>
              </span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
