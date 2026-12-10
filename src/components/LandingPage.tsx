"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertOctagon,
  ArrowRight,
  Ban,
  Bot,
  Brain,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  GitBranch,
  Layers,
  Lock,
  Network,
  PauseOctagon,
  Play,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
  User,
  Zap,
} from "lucide-react";

type SimStep = 0 | 1 | 2;
type CliTabKey = "join" | "watch" | "check" | "handoff" | "mcp";

const SIM_STEPS: {
  id: SimStep;
  badge: string;
  label: string;
  actor: string;
  accent: "cyan" | "red" | "purple";
  caption: string;
}[] = [
  {
    id: 0,
    badge: "01",
    label: "Agent 1 Joins via CLI",
    actor: "AGENT 1 • CLAUDE CODE",
    accent: "cyan",
    caption:
      "One command extracts @intent, @contract & @ruled-out comments in <50ms and syncs CLAUDE.md, AGENTS.md & Cursor rules.",
  },
  {
    id: 1,
    badge: "02",
    label: "Inject GDPR Pivot (Blast Radius)",
    actor: "HUMAN LEAD • HARD CONSTRAINT",
    accent: "red",
    caption:
      "Outward #FE2C55 shockwaves auto-pause ONLY the 3 affected services + lock Terminal 1. Unaffected pods stay cyan and keep shipping.",
  },
  {
    id: 2,
    badge: "03",
    label: "Approve & Pass Baton to Agent 2",
    actor: "AGENT 2 • CURSOR COMPOSER",
    accent: "purple",
    caption:
      "Human approves custom EU-Central v2 ADR, unpausing Agent 1. Agent 2 pulls Context v5 + strict DO NOT REPEAT dead-end guardrails.",
  },
];

const CLI_TABS: Record<
  CliTabKey,
  {
    label: string;
    cmd: string;
    tag: string;
    lines: { text: string; tone: "cmd" | "cyan" | "red" | "amber" | "purple" | "white" | "dim" }[];
  }
> = {
  join: {
    label: "baton join --hook",
    cmd: 'baton join --owner "Maya Lin" --agent "Claude Code (Local)" --hook',
    tag: "Zero-Config Sync",
    lines: [
      { text: '$ baton join --owner "Maya Lin" --agent "Claude Code (Local)" --hook', tone: "cmd" },
      { text: "", tone: "dim" },
      { text: "⚡ BATON Living Context Sync", tone: "cyan" },
      { text: "Extracted: 5 paths • 1 manifests • 1 docs • 3 @intent annotations (33ms)", tone: "dim" },
      { text: "  Domain Node:   Session Vault (session-vault)", tone: "white" },
      { text: "  Status:        SYNCED (REAL CLI SYNC)", tone: "cyan" },
      { text: "  ADRs / Dead:   2 Living ADR(s) • 1 Ruled-Out Dead End • 1 Dependency", tone: "white" },
      { text: "  Agent Sync:    .baton/CURRENT_CONTEXT.md • CLAUDE.md • AGENTS.md • .cursor/rules/baton.mdc", tone: "cyan" },
      { text: "  Git Guard:     Installed (.git/hooks/pre-commit)", tone: "cyan" },
    ],
  },
  watch: {
    label: "baton watch",
    cmd: "baton watch",
    tag: "Live Auto-Pause",
    lines: [
      { text: "$ baton watch", tone: "cmd" },
      { text: "[09:14:02] Connected to Session Vault • SYNCED • Context v4", tone: "dim" },
      { text: "", tone: "dim" },
      { text: "╔══════════════════════════════════════════════════════════════╗", tone: "red" },
      { text: "║  ⛔  AGENT AUTO-PAUSED — BLAST RADIUS DETECTED (CONTEXT v5)  ║", tone: "red" },
      { text: "╚══════════════════════════════════════════════════════════════╝", tone: "red" },
      { text: "  • Conflicted ADR: INTENT — store.ts (v1) [us-east-1 PII violates GDPR]", tone: "white" },
      { text: "  Lock File:  .baton/PAUSE.lock written (blocks pre-commit)", tone: "red" },
      { text: "  Reconcile:  http://localhost:3000/dashboard?node=session-vault", tone: "cyan" },
      { text: "", tone: "dim" },
      { text: "✓  AGENT RESUMED — RE-ALIGNMENT APPROVED (v2 EU-Central Aurora)", tone: "cyan" },
    ],
  },
  check: {
    label: "baton check --staged",
    cmd: "baton check --staged",
    tag: "Physical Guard",
    lines: [
      { text: "$ git commit -m 'quick localStorage token cache'", tone: "cmd" },
      { text: "⚡ BATON CHECK — Architectural Alignment Guard (session-vault)", tone: "cyan" },
      { text: "", tone: "dim" },
      { text: "  ✖ BLOCKED: Diff appears to re-introduce ruled-out dead end", tone: "red" },
      { text: '    "Storing raw session tokens in client localStorage"', tone: "white" },
      { text: "    Matched token: 'localStorage'", tone: "amber" },
      { text: "    Previously rejected: Failed security XSS pen-test (Maya Lin)", tone: "dim" },
      { text: "", tone: "dim" },
      { text: "  Baton alignment check FAILED (1 blocker). Commit aborted (exit 1).", tone: "red" },
    ],
  },
  handoff: {
    label: "baton handoff",
    cmd: "baton handoff session-vault --agent --copy",
    tag: "Lossless Transfer",
    lines: [
      { text: "$ baton handoff session-vault --agent --copy", tone: "cmd" },
      { text: "✓ Copied Agent Context Payload (1,482 chars) to clipboard!", tone: "cyan" },
      { text: "", tone: "dim" },
      { text: "# BATON AGENT CONTEXT PAYLOAD — SESSION VAULT (v5)", tone: "purple" },
      { text: "## 2. MANDATORY CONSTRAINTS (HARD GUARDRAILS)", tone: "white" },
      { text: "- [HARD] All PII must remain strictly within EU regions (eu-central-1).", tone: "red" },
      { text: "## 3. DO NOT REPEAT — RULED-OUT DEAD ENDS", tone: "white" },
      { text: "- ❌ Storing raw session tokens in client localStorage (XSS pen-test)", tone: "amber" },
      { text: "- ❌ Cross-region read-replica write forwarding (190ms p99 jitter)", tone: "amber" },
    ],
  },
  mcp: {
    label: "baton mcp",
    cmd: "baton mcp-config",
    tag: "5 Native MCP Tools",
    lines: [
      { text: "$ baton mcp-config", tone: "cmd" },
      { text: '{ "mcpServers": { "baton": {', tone: "purple" },
      { text: '    "command": "node", "args": ["./cli/baton-mcp.mjs"]', tone: "white" },
      { text: "} } }", tone: "purple" },
      { text: "", tone: "dim" },
      { text: "Autonomous Agent Tools (Zero-Dep JSON-RPC 2.0 over stdio):", tone: "cyan" },
      { text: "  • baton_list_services   • baton_get_context", tone: "white" },
      { text: "  • baton_check_status    • baton_get_handoff", tone: "white" },
      { text: "  • baton_log_dead_end", tone: "white" },
    ],
  },
};

function renderCodeSpans(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.2 rounded bg-[#0a0a0a] border border-[#2F2F2F] font-mono text-[11.5px] text-[#25F4EE]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function BatonLogoMark() {
  return (
    <div className="relative w-8 h-8 rounded-lg bg-[#121212] border border-[#2F2F2F] flex items-center justify-center overflow-hidden shrink-0">
      <span
        className="absolute inset-0 opacity-25"
        style={{
          background:
            "linear-gradient(135deg, #25F4EE 0%, transparent 50%, #FE2C55 100%)",
        }}
      />
      <svg
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="relative z-10"
      >
        <path
          d="M14.5 2L5.5 13H12L10.5 22L19.5 11H13L14.5 2Z"
          stroke="#25F4EE"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M16 3.5L7 14.5H13.5L12 22.5"
          stroke="#FE2C55"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.8"
        />
      </svg>
    </div>
  );
}

export function LandingPage() {
  const [simStep, setSimStep] = useState<SimStep>(1);
  const [autoPlay, setAutoPlay] = useState(false);
  const [activeCliTab, setActiveCliTab] = useState<CliTabKey>("watch");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!autoPlay) return;
    const timer = setInterval(() => {
      setSimStep((prev) => ((prev + 1) % 3) as SimStep);
    }, 3600);
    return () => clearInterval(timer);
  }, [autoPlay]);

  const copyCommand = (id: string, text: string) => {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedId(id);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedId(null), 1800);
      })
      .catch(() => {
        // clipboard unavailable
      });
  };

  const currentSim = SIM_STEPS[simStep];
  const isBlastActive = simStep === 1;
  const isHandoffActive = simStep === 2;

  return (
    <div className="min-h-screen bg-[#010101] text-white relative overflow-x-clip">
      {/* Subtle Ambient Telemetry Grid + Dual-Chromatic Corner Glows */}
      <div
        className="pointer-events-none fixed inset-0 opacity-[0.16]"
        style={{
          backgroundImage:
            "radial-gradient(#2a2a2a 1px, transparent 1px)",
          backgroundSize: "28px 28px",
        }}
      />
      <div
        className="pointer-events-none fixed -top-48 -left-48 w-[540px] h-[540px] rounded-full blur-[140px] opacity-[0.14]"
        style={{ background: "#25F4EE" }}
      />
      <div
        className="pointer-events-none fixed top-[22%] -right-48 w-[520px] h-[520px] rounded-full blur-[150px] opacity-[0.12]"
        style={{ background: "#FE2C55" }}
      />

      {/* Sticky Glass Navigation */}
      <header className="sticky top-0 z-40 h-16 bg-[#010101]/80 backdrop-blur-xl border-b border-[#222222]">
        <div className="max-w-7xl mx-auto h-full px-5 sm:px-8 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5 group">
            <BatonLogoMark />
            <span className="font-bold tracking-tight text-white text-base">
              BATON
            </span>
            <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-[#141414] border border-[#2F2F2F] text-[#25F4EE]">
              v2.0
            </span>
          </Link>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-7 text-[13px] font-medium text-[#A3A3A3]"
          >
            <a href="#simulator" className="hover:text-white transition-colors">
              Interactive Preview
            </a>
            <a href="#features" className="hover:text-white transition-colors">
              Capabilities
            </a>
            <a href="#cli-mcp" className="hover:text-white transition-colors">
              CLI &amp; MCP
            </a>
            <a href="#architecture" className="hover:text-white transition-colors">
              Architecture
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <a
              href="https://github.com/iians0n/ansonng-tiktok"
              target="_blank"
              rel="noreferrer"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#121212] hover:bg-[#1e1e1e] border border-[#2F2F2F] text-xs font-medium text-[#d4d4d4] hover:text-white transition-colors"
            >
              <GitBranch className="w-3.5 h-3.5 text-[#25F4EE]" />
              <span>GitHub</span>
            </a>

            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#FE2C55] hover:bg-[#ff3e64] active:scale-[0.98] text-white text-xs font-bold shadow-[0_0_24px_rgba(254,44,85,0.38)] transition-all"
            >
              <span>Launch Live Workspace</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* ================================================================ */}
        {/* HERO SECTION                                                     */}
        {/* ================================================================ */}
        <section className="max-w-7xl mx-auto px-5 sm:px-8 pt-10 sm:pt-14 pb-14">
          <div className="max-w-5xl mx-auto text-center">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#101919] border border-[#25F4EE]/35 text-[11px] font-mono font-semibold text-[#25F4EE] mb-6">
              <span className="w-2 h-2 rounded-full bg-[#25F4EE] animate-pulse" />
              <span>LIVING CONTEXT &amp; ARCHITECTURE HUB FOR HUMAN + AGENT TEAMS</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-extrabold tracking-[-0.03em] leading-[1.1] text-white mb-5">
              Git tracks <span className="text-[#A3A3A3]">what</span> changed in code.
              <br />
              Baton tracks{" "}
              <span className="text-[#25F4EE]">why</span> — and{" "}
              <span className="text-[#FE2C55]">what breaks</span>.
            </h1>

            <p className="text-base sm:text-lg text-[#A3A3A3] max-w-2xl mx-auto leading-relaxed mb-7">
              Keep <strong className="text-white">Claude Code</strong>,{" "}
              <strong className="text-white">Cursor</strong>,{" "}
              <strong className="text-white">Codex</strong>, and human engineers
              aligned on architectural intent, ruled-out dead ends, and real-time
              blast radius — with zero stale wikis and zero Vector RAG bloat.
            </p>

            {/* Primary CTAs */}
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5 mb-7">
              <Link
                href="/dashboard"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#FE2C55] hover:bg-[#ff3e64] active:scale-[0.98] text-white text-sm font-bold shadow-[0_0_32px_rgba(254,44,85,0.4)] transition-all"
              >
                <Zap className="w-4 h-4 fill-current" />
                <span>Launch Live Workspace</span>
                <ArrowRight className="w-4 h-4" />
              </Link>

              <button
                type="button"
                onClick={() =>
                  copyCommand(
                    "hero-cli",
                    'baton join --agent "Claude Code (Local)" --hook'
                  )
                }
                className="w-full sm:w-auto inline-flex items-center justify-between gap-3 px-4 py-3.5 rounded-xl bg-[#111111] hover:bg-[#191919] border border-[#2F2F2F] hover:border-[#25F4EE]/50 font-mono text-xs text-[#25F4EE] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2 truncate">
                  <Terminal className="w-3.5 h-3.5 text-[#A3A3A3] shrink-0" />
                  <span className="text-[#737373]">$</span>
                  <span>baton join --agent &quot;Claude Code&quot; --hook</span>
                </span>
                {copiedId === "hero-cli" ? (
                  <Check className="w-3.5 h-3.5 text-[#25F4EE] shrink-0" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#A3A3A3] shrink-0" />
                )}
              </button>
            </div>

            {/* Proof / Telemetry Strip */}
            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-[11.5px] font-mono text-[#737373]">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#25F4EE]" />
                <span>Works offline — Recorded Real Run + Live API</span>
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#25F4EE]" />
                <span>Auto-syncs CLAUDE.md, AGENTS.md &amp; Cursor rules</span>
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#25F4EE]" />
                <span>5 Native MCP Tools • Local SQLite WAL</span>
              </span>
            </div>
          </div>

          {/* ============================================================== */}
          {/* INTERACTIVE HERO SIMULATOR (GRAPH + LIVE TERMINAL LOOP)        */}
          {/* ============================================================== */}
          <div id="simulator" className="mt-10 scroll-mt-24">
            <div className="rounded-2xl bg-[#0D0D0D] border border-[#2F2F2F] shadow-[0_24px_90px_rgba(0,0,0,0.85)] overflow-hidden">
              {/* Simulator Control Header */}
              <div className="px-4 sm:px-6 py-3.5 bg-[#121212] border-b border-[#262626] flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  {SIM_STEPS.map((step) => {
                    const active = simStep === step.id;
                    const activeStyles =
                      step.accent === "red"
                        ? "bg-[#FE2C55]/20 text-[#FE2C55] border-[#FE2C55]/60"
                        : step.accent === "purple"
                          ? "bg-[#A855F7]/20 text-[#d8b4fe] border-[#A855F7]/60"
                          : "bg-[#25F4EE]/15 text-[#25F4EE] border-[#25F4EE]/55";
                    return (
                      <button
                        key={step.id}
                        type="button"
                        onClick={() => {
                          setAutoPlay(false);
                          setSimStep(step.id);
                        }}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-all cursor-pointer ${
                          active
                            ? activeStyles
                            : "bg-[#181818] text-[#A3A3A3] border-[#2A2A2A] hover:text-white"
                        }`}
                      >
                        <span className="font-mono text-[10.5px] opacity-80">
                          {step.badge}
                        </span>
                        <span>{step.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAutoPlay((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-mono transition-colors cursor-pointer ${
                      autoPlay
                        ? "bg-[#25F4EE]/15 border-[#25F4EE]/45 text-[#25F4EE]"
                        : "bg-[#181818] border-[#2F2F2F] text-[#A3A3A3] hover:text-white"
                    }`}
                  >
                    <Play className="w-3 h-3" />
                    <span>{autoPlay ? "Auto-Playing" : "Auto-Play"}</span>
                  </button>
                  <Link
                    href="/dashboard"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#222222] hover:bg-[#2c2c2c] border border-[#2F2F2F] text-[11px] font-mono text-[#25F4EE] transition-colors"
                  >
                    <span>Open Real App</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
              </div>

              {/* Split Live Visual: Mini Hub-and-Spoke Graph (Left) + Terminal Sync (Right) */}
              <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[390px]">
                {/* Left: Interactive Telemetry Graph Visualization */}
                <div className="lg:col-span-7 p-5 sm:p-6 bg-[#050505] border-b lg:border-b-0 lg:border-r border-[#242424] flex flex-col justify-between relative overflow-hidden">
                  {/* Top status pill */}
                  <div className="flex items-center justify-between gap-2 mb-4 relative z-10">
                    <span className="text-[11px] font-mono text-[#A3A3A3] flex items-center gap-2">
                      <Network className="w-3.5 h-3.5 text-[#25F4EE]" />
                      <span>PulseCommerce Core</span>
                      <span className="px-1.5 py-0.2 rounded bg-[#181818] border border-[#2F2F2F] text-[#25F4EE]">
                        {simStep === 0 ? "CTX v4" : "CTX v5"}
                      </span>
                    </span>

                    {isBlastActive ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#FE2C55]/20 text-[#FE2C55] border border-[#FE2C55]/50">
                        <AlertOctagon className="w-3 h-3" />
                        BLAST RADIUS: 3/6 AUTO-PAUSED
                      </span>
                    ) : isHandoffActive ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#A855F7]/20 text-[#d8b4fe] border border-[#A855F7]/50">
                        <Sparkles className="w-3 h-3" />
                        AGENT 2 CONNECTED • v5 SYNCED
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/40">
                        <CheckCircle2 className="w-3 h-3" />
                        ALL CONTRACTS ALIGNED
                      </span>
                    )}
                  </div>

                  {/* Visual Hub-and-Spoke Topology */}
                  <div className="relative my-auto py-3">
                    <div className="grid grid-cols-3 gap-3 items-center relative z-10">
                      {/* Left Column: Session Vault (Agent 1) & Telemetry */}
                      <div className="space-y-3">
                        <div
                          className={`rounded-xl border p-3 transition-all duration-300 ${
                            isBlastActive
                              ? "bg-[#1f0c11] border-[#FE2C55] shadow-[0_0_24px_rgba(254,44,85,0.28)]"
                              : "bg-[#141919] border-[#25F4EE]/60 shadow-[0_0_18px_rgba(37,244,238,0.12)]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span className="text-xs font-bold text-white truncate">
                              Session Vault
                            </span>
                            <span
                              className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-full ${
                                isBlastActive
                                  ? "bg-[#FE2C55]/25 text-[#FE2C55]"
                                  : "bg-[#25F4EE]/15 text-[#25F4EE]"
                              }`}
                            >
                              {isBlastActive ? "PAUSED" : isHandoffActive ? "v2 SYNCED" : "CLI SYNC"}
                            </span>
                          </div>
                          <div className="text-[10.5px] font-mono text-[#A3A3A3] flex items-center gap-1">
                            <Bot
                              className={`w-3 h-3 ${
                                isBlastActive ? "text-[#FE2C55]" : "text-[#25F4EE]"
                              }`}
                            />
                            <span className="truncate">
                              {isBlastActive ? "Claude Code HALTED" : "Claude Code"}
                            </span>
                          </div>
                        </div>

                        <div
                          className={`rounded-xl border p-3 transition-all duration-300 ${
                            isBlastActive
                              ? "bg-[#1f0c11] border-[#FE2C55]"
                              : "bg-[#141414] border-[#2F2F2F]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span className="text-xs font-semibold text-white truncate">
                              PII Telemetry
                            </span>
                            <span
                              className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-full ${
                                isBlastActive
                                  ? "bg-[#FE2C55]/25 text-[#FE2C55]"
                                  : "bg-[#25F4EE]/15 text-[#25F4EE]"
                              }`}
                            >
                              {isBlastActive ? "PAUSED" : "SYNCED"}
                            </span>
                          </div>
                          <div className="text-[10.5px] font-mono text-[#737373] truncate">
                            Antigravity Agent
                          </div>
                        </div>
                      </div>

                      {/* Center Column: Orchestrator Brain */}
                      <div className="flex flex-col items-center justify-center">
                        <div
                          className={`w-full rounded-2xl p-[1.5px] transition-all duration-300 ${
                            isBlastActive
                              ? "shadow-[0_0_32px_rgba(254,44,85,0.35)]"
                              : "shadow-[0_0_28px_rgba(37,244,238,0.18)]"
                          }`}
                          style={{
                            background: isBlastActive
                              ? "linear-gradient(135deg, #FE2C55, #691024, #FE2C55)"
                              : "linear-gradient(135deg, #25F4EE, #2F2F2F, #FE2C55)",
                          }}
                        >
                          <div className="rounded-[14.5px] bg-[#101010] p-3.5 text-center">
                            <div className="flex items-center justify-center gap-1.5 mb-1.5">
                              <Brain
                                className={`w-4 h-4 ${
                                  isBlastActive
                                    ? "text-[#FE2C55]"
                                    : "text-[#25F4EE]"
                                }`}
                              />
                              <span className="text-[9.5px] font-mono font-bold tracking-wider uppercase text-[#A3A3A3]">
                                Brain
                              </span>
                            </div>
                            <div className="text-xs font-bold text-white mb-1">
                              Orchestrator
                            </div>
                            <div
                              className={`text-[10px] font-mono font-semibold ${
                                isBlastActive
                                  ? "text-[#FE2C55]"
                                  : "text-[#25F4EE]"
                              }`}
                            >
                              {isBlastActive
                                ? "GDPR v5 BLAST"
                                : isHandoffActive
                                  ? "CTX v5 ALIGNED"
                                  : "CTX v4 SYNCED"}
                            </div>
                          </div>
                        </div>

                        {/* Directional flow cue */}
                        <div
                          className={`mt-2.5 px-2.5 py-0.5 rounded-full text-[9.5px] font-mono border ${
                            isBlastActive
                              ? "bg-[#240a10] border-[#FE2C55]/50 text-[#FE2C55]"
                              : isHandoffActive
                                ? "bg-[#1a1126] border-[#A855F7]/50 text-[#d8b4fe]"
                                : "bg-[#0d1c1c] border-[#25F4EE]/40 text-[#25F4EE]"
                          }`}
                        >
                          {isBlastActive
                            ? "OUTWARD SHOCKWAVE"
                            : isHandoffActive
                              ? "HANDOFF COMPILED"
                              : "INWARD INTENT SYNC"}
                        </div>
                      </div>

                      {/* Right Column: Auth Service & Unaffected Payment Ledger / Agent 2 */}
                      <div className="space-y-3">
                        <div
                          className={`rounded-xl border p-3 transition-all duration-300 ${
                            isBlastActive
                              ? "bg-[#1f0c11] border-[#FE2C55]"
                              : "bg-[#141414] border-[#2F2F2F]"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <span className="text-xs font-semibold text-white truncate">
                              Auth &amp; Identity
                            </span>
                            <span
                              className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-full ${
                                isBlastActive
                                  ? "bg-[#FE2C55]/25 text-[#FE2C55]"
                                  : "bg-[#25F4EE]/15 text-[#25F4EE]"
                              }`}
                            >
                              {isBlastActive ? "PAUSED" : "SYNCED"}
                            </span>
                          </div>
                          <div className="text-[10.5px] font-mono text-[#737373] truncate">
                            Maya Lin
                          </div>
                        </div>

                        {isHandoffActive ? (
                          <div className="rounded-xl border p-3 bg-[#181122] border-[#A855F7] shadow-[0_0_24px_rgba(168,85,247,0.28)] transition-all duration-300">
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="text-xs font-bold text-white truncate">
                                Checkout Notifier
                              </span>
                              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-full bg-[#A855F7]/25 text-[#d8b4fe]">
                                AGENT 2
                              </span>
                            </div>
                            <div className="text-[10.5px] font-mono text-[#d8b4fe] flex items-center gap-1">
                              <Bot className="w-3 h-3" />
                              <span className="truncate">Cursor Composer</span>
                            </div>
                          </div>
                        ) : (
                          <div className="rounded-xl border p-3 bg-[#111919] border-[#25F4EE]/40 transition-all duration-300">
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className="text-xs font-semibold text-white truncate">
                                Payment Ledger
                              </span>
                              <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-full bg-[#25F4EE]/15 text-[#25F4EE]">
                                SYNCED
                              </span>
                            </div>
                            <div className="text-[10.5px] font-mono text-[#25F4EE] truncate">
                              Unaffected • Shipping
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Caption Bar */}
                  <div className="mt-4 pt-3 border-t border-[#1F1F1F] flex items-start gap-2.5 text-xs">
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded font-mono text-[10px] font-bold border ${
                        currentSim.accent === "red"
                          ? "bg-[#FE2C55]/15 text-[#FE2C55] border-[#FE2C55]/40"
                          : currentSim.accent === "purple"
                            ? "bg-[#A855F7]/15 text-[#d8b4fe] border-[#A855F7]/40"
                            : "bg-[#25F4EE]/15 text-[#25F4EE] border-[#25F4EE]/40"
                      }`}
                    >
                      {currentSim.actor}
                    </span>
                    <span className="text-[#c8c8c8] leading-relaxed">
                      {currentSim.caption}
                    </span>
                  </div>
                </div>

                {/* Right: Synchronized Agent Terminal Output */}
                <div className="lg:col-span-5 bg-[#0A0A0A] flex flex-col">
                  <div className="px-4 py-2.5 bg-[#141414] border-b border-[#242424] flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full bg-[#FE2C55]" />
                      <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B]" />
                      <span className="w-2.5 h-2.5 rounded-full bg-[#25F4EE]" />
                      <span className="ml-2 text-[11px] font-mono text-[#A3A3A3]">
                        {simStep === 0
                          ? "terminal 1 — Claude Code (session-vault)"
                          : simStep === 1
                            ? "terminal 1 — baton watch (LIVE GUARD)"
                            : "terminal 2 — Cursor Composer (checkout-notifier)"}
                      </span>
                    </div>
                  </div>

                  <div className="p-5 font-mono text-[11.5px] leading-relaxed flex-1 space-y-1.5 overflow-x-auto">
                    {simStep === 0 && (
                      <>
                        <div className="text-[#25F4EE]">
                          $ baton join --owner &quot;Maya Lin&quot; --agent &quot;Claude Code&quot; --hook
                        </div>
                        <div className="text-[#737373] pt-1">
                          Extracted 5 paths • 3 @intent/@ruled-out annotations (33ms)
                        </div>
                        <div className="text-white pt-1">
                          Domain Node: <span className="text-[#25F4EE] font-bold">Session Vault</span>
                        </div>
                        <div className="text-white">
                          Dead Ends:   <span className="text-[#F59E0B]">1 (@ruled-out localStorage XSS)</span>
                        </div>
                        <div className="text-white">
                          Dependency:  <span className="text-[#25F4EE]">→ Auth &amp; Identity Service</span>
                        </div>
                        <div className="pt-2 text-[#25F4EE]">
                          ✓ Synced CLAUDE.md, AGENTS.md &amp; .cursor/rules/baton.mdc
                        </div>
                        <div className="text-[#25F4EE]">
                          ✓ Installed Git pre-commit guard (baton check --staged)
                        </div>
                      </>
                    )}

                    {simStep === 1 && (
                      <>
                        <div className="text-[#737373]">
                          $ baton watch
                        </div>
                        <div className="mt-2 rounded-lg bg-[#240a10] border border-[#FE2C55] p-3 text-[#FE2C55] font-bold">
                          ⛔ AGENT AUTO-PAUSED — BLAST RADIUS (CTX v5)
                        </div>
                        <div className="text-[#fecdd3] pt-1">
                          • Broken ADR: Persist buyer PII in us-east-1 Postgres
                        </div>
                        <div className="text-[#A3A3A3]">
                          • New [HARD] Rule: All PII must remain in eu-central-1
                        </div>
                        <div className="text-[#FE2C55] pt-1">
                          • Lock written: .baton/PAUSE.lock
                        </div>
                        <div className="text-[#737373] pt-2">$ baton check</div>
                        <div className="text-[#FE2C55] font-bold">
                          ✖ BLOCKED (exit 1): Service is AUTO-PAUSED. Approve in UI.
                        </div>
                      </>
                    )}

                    {simStep === 2 && (
                      <>
                        <div className="text-[#d8b4fe]">
                          $ baton handoff session-vault --agent --copy
                        </div>
                        <div className="text-[#25F4EE]">
                          ✓ Copied strict Agent Payload (Context v5 • v2 ADR)
                        </div>
                        <div className="mt-2 rounded-lg bg-[#14101c] border border-[#A855F7]/45 p-3 space-y-1 text-[11px]">
                          <div className="text-[#d8b4fe] font-bold">
                            ## DO NOT REPEAT — RULED-OUT DEAD ENDS
                          </div>
                          <div className="text-[#fecdd3]">
                            ✕ Storing session tokens in client localStorage
                          </div>
                          <div className="text-[#fecdd3]">
                            ✕ Cross-region read-replica write forwarding
                          </div>
                          <div className="text-[#25F4EE] pt-1 font-bold">
                            ## APPROVED CONTRACT (v2)
                          </div>
                          <div className="text-white">
                            ✓ EU buyer session logs isolated in eu-central-1 Aurora
                          </div>
                        </div>
                        <div className="text-[#25F4EE] pt-1">
                          ✓ Cursor auto-loaded .cursor/rules/baton.mdc (v5)
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* PROBLEM VS. BATON COMPARISON                                     */}
        {/* ================================================================ */}
        <section className="max-w-7xl mx-auto px-5 sm:px-8 py-16">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="rounded-2xl bg-[#110b0c] border border-[#3a1f24] p-7">
              <div className="inline-flex items-center gap-2 text-xs font-mono font-bold text-[#FE2C55] uppercase tracking-wider mb-3">
                <ShieldAlert className="w-4 h-4" />
                <span>Without Baton • Silent Drift</span>
              </div>
              <h2 className="text-xl font-bold text-white mb-4">
                Multi-agent teams lose the &ldquo;why&rdquo; every handoff
              </h2>
              <ul className="space-y-3 text-sm text-[#c4b5b8]">
                <li className="flex items-start gap-2.5">
                  <span className="text-[#FE2C55] font-mono font-bold mt-0.5">
                    ✕
                  </span>
                  <span>
                    Architectural intent &amp; hard constraints stay trapped in
                    local terminals, Slack threads, and stale Confluence pages.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="text-[#FE2C55] font-mono font-bold mt-0.5">
                    ✕
                  </span>
                  <span>
                    When Agent 2 takes over from Agent 1, it wastes hours
                    re-attempting dead ends that were already proven broken.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="text-[#FE2C55] font-mono font-bold mt-0.5">
                    ✕
                  </span>
                  <span>
                    Requirement pivots go unnoticed until an agent opens a
                    2,000-line PR built on yesterday&apos;s assumptions.
                  </span>
                </li>
              </ul>
            </div>

            <div className="rounded-2xl bg-[#0b1313] border border-[#25F4EE]/35 p-7">
              <div className="inline-flex items-center gap-2 text-xs font-mono font-bold text-[#25F4EE] uppercase tracking-wider mb-3">
                <ShieldCheck className="w-4 h-4" />
                <span>With Baton • Living Context Loop</span>
              </div>
              <h2 className="text-xl font-bold text-white mb-4">
                Every human, agent &amp; terminal shares live truth
              </h2>
              <ul className="space-y-3 text-sm text-[#d4e8e8]">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#25F4EE] shrink-0 mt-0.5" />
                  <span>
                    Zero-config <code className="font-mono text-[#25F4EE]">baton join</code>{" "}
                    extracts intent in &lt;50ms and syncs{" "}
                    <code className="font-mono text-white">CLAUDE.md</code>,{" "}
                    <code className="font-mono text-white">AGENTS.md</code> &amp;
                    Cursor rules automatically.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#25F4EE] shrink-0 mt-0.5" />
                  <span>
                    Requirement shifts compute the exact blast radius,
                    auto-pause only affected agents, and block drifted commits
                    via <code className="font-mono text-[#25F4EE]">baton check</code>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-[#25F4EE] shrink-0 mt-0.5" />
                  <span>
                    Dual-Mode Handoff compiles a 30-second Human Brief and a
                    strict copyable Agent Payload packed with{" "}
                    <code className="font-mono text-[#FE2C55]">DO NOT REPEAT</code>{" "}
                    dead ends.
                  </span>
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* 6-PILLAR BENTO FEATURE GRID                                      */}
        {/* ================================================================ */}
        <section id="features" className="max-w-7xl mx-auto px-5 sm:px-8 py-16 scroll-mt-20">
          <div className="max-w-2xl mb-10">
            <div className="text-[11px] font-mono font-bold uppercase tracking-[0.16em] text-[#25F4EE] mb-2">
              CORE CAPABILITIES
            </div>
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white mb-3">
              Governance at the intent layer — before code drifts.
            </h2>
            <p className="text-sm sm:text-base text-[#A3A3A3]">
              Designed specifically for pods where human architects and multiple
              coding agents collaborate across service boundaries.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              {
                icon: <Network className="w-5 h-5 text-[#25F4EE]" />,
                title: "2-Layer Hub-and-Spoke Graph",
                desc: "Layer 1 maps services, dependency contracts, and inward/outward flow around the Orchestrator Brain. Layer 2 opens active Human + Agent pods and versioned ADRs one click away.",
                tag: "MACRO + MICRO",
                tone: "cyan",
              },
              {
                icon: <PauseOctagon className="w-5 h-5 text-[#FE2C55]" />,
                title: "Surgical Blast Radius & Auto-Pause",
                desc: "Hard constraints traverse dependency edges, pause only invalidated services, flash red in `baton watch`, and drop `.baton/PAUSE.lock` so unaffected teams never lose momentum.",
                tag: "PHYSICAL GUARD",
                tone: "red",
              },
              {
                icon: <User className="w-5 h-5 text-[#25F4EE]" />,
                title: "Human-in-the-Loop Reconciliation",
                desc: "AI explains why an ADR broke and drafts a migration plan, but humans edit and approve the re-alignment—superseding vN and promoting vN+1 cleanly.",
                tag: "APPROVAL GATE",
                tone: "cyan",
              },
              {
                icon: <Ban className="w-5 h-5 text-[#FE2C55]" />,
                title: "Ruled-Out Dead-End Memory",
                desc: "Capture failed approaches via `@ruled-out:` comments or `baton dead-end`. Baton injects them as DO NOT REPEAT guardrails and blocks regressions in `baton check --staged`.",
                tag: "DO NOT REPEAT",
                tone: "red",
              },
              {
                icon: <Sparkles className="w-5 h-5 text-[#A855F7]" />,
                title: "Dual-Mode Handoff Compiler",
                desc: "Compile live service state into a scannable <30s Human Takeover Brief AND a strict Markdown Agent Context Payload ready to paste or pipe into Claude Code / Cursor.",
                tag: "HUMAN + AGENT",
                tone: "purple",
              },
              {
                icon: <Activity className="w-5 h-5 text-[#25F4EE]" />,
                title: "Live Mermaid SVG & Audit Ledger",
                desc: "Strict-sandboxed Mermaid architecture diagrams auto-update on every CLI join or reconciliation, paired with an immutable Activity Ledger of every pause and approval.",
                tag: "ZERO STALE DOCS",
                tone: "cyan",
              },
            ].map((card) => (
              <div
                key={card.title}
                className="rounded-2xl bg-[#111111] hover:bg-[#151515] border border-[#262626] hover:border-[#383838] p-6 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <span className="w-10 h-10 rounded-xl bg-[#1A1A1A] border border-[#2F2F2F] flex items-center justify-center">
                      {card.icon}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${
                        card.tone === "red"
                          ? "bg-[#FE2C55]/10 text-[#FE2C55] border-[#FE2C55]/30"
                          : card.tone === "purple"
                            ? "bg-[#A855F7]/10 text-[#d8b4fe] border-[#A855F7]/30"
                            : "bg-[#25F4EE]/10 text-[#25F4EE] border-[#25F4EE]/30"
                      }`}
                    >
                      {card.tag}
                    </span>
                  </div>
                  <h3 className="text-base font-bold text-white mb-2">
                    {card.title}
                  </h3>
                  <p className="text-xs sm:text-[13px] text-[#A3A3A3] leading-relaxed">
                    {renderCodeSpans(card.desc)}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ================================================================ */}
        {/* INTERACTIVE CLI v2 & MCP SHOWCASE                                */}
        {/* ================================================================ */}
        <section id="cli-mcp" className="max-w-7xl mx-auto px-5 sm:px-8 py-16 scroll-mt-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-5">
              <div className="text-[11px] font-mono font-bold uppercase tracking-[0.16em] text-[#25F4EE]">
                CLI v2 + NATIVE MCP SERVER
              </div>
              <h2 className="text-3xl font-extrabold tracking-tight text-white leading-tight">
                Effortless in the terminal. Autonomous over MCP.
              </h2>
              <p className="text-sm text-[#A3A3A3] leading-relaxed">
                Developer tools die when engineers have to maintain a second
                wiki. Baton meets humans and coding agents right inside their
                repositories — syncing native instruction files automatically
                and exposing 5 stdio MCP tools with zero third-party
                dependencies.
              </p>

              <div className="space-y-2.5 pt-1">
                {[
                  {
                    icon: <Terminal className="w-4 h-4 text-[#25F4EE]" />,
                    title: "Auto-Syncs Native Agent Files",
                    text: "Managed blocks inside CLAUDE.md, AGENTS.md & .cursor/rules/baton.mdc without touching your existing rules.",
                  },
                  {
                    icon: <Lock className="w-4 h-4 text-[#FE2C55]" />,
                    title: "Git Pre-Commit Enforcement",
                    text: "`baton check --staged` physically blocks commits while paused or re-introducing ruled-out dead ends.",
                  },
                  {
                    icon: <Cpu className="w-4 h-4 text-[#A855F7]" />,
                    title: "Zero-Dependency MCP Server",
                    text: "`baton mcp` lets Claude Code, Cursor & Antigravity query constraints and log dead ends autonomously.",
                  },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="rounded-xl bg-[#111111] border border-[#242424] p-3.5 flex items-start gap-3"
                  >
                    <span className="mt-0.5 shrink-0">{item.icon}</span>
                    <div>
                      <div className="text-xs font-bold text-white mb-0.5">
                        {item.title}
                      </div>
                      <div className="text-xs text-[#A3A3A3] leading-relaxed">
                        {renderCodeSpans(item.text)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="rounded-2xl bg-[#0B0B0B] border border-[#2F2F2F] overflow-hidden shadow-2xl">
                {/* Command Tabs */}
                <div className="px-3 py-2.5 bg-[#121212] border-b border-[#242424] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {(Object.keys(CLI_TABS) as CliTabKey[]).map((key) => {
                      const active = activeCliTab === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => setActiveCliTab(key)}
                          className={`px-2.5 py-1.5 rounded-lg font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                            active
                              ? "bg-[#222222] text-[#25F4EE] border border-[#25F4EE]/40"
                              : "text-[#A3A3A3] hover:text-white border border-transparent"
                          }`}
                        >
                          {CLI_TABS[key].label}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      copyCommand("cli-tab", CLI_TABS[activeCliTab].cmd)
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#1A1A1A] hover:bg-[#242424] border border-[#2F2F2F] text-[11px] font-mono text-[#d4d4d4] cursor-pointer"
                  >
                    {copiedId === "cli-tab" ? (
                      <>
                        <Check className="w-3 h-3 text-[#25F4EE]" />
                        <span className="text-[#25F4EE]">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3 text-[#A3A3A3]" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Terminal Output Body */}
                <div className="p-5 font-mono text-xs leading-relaxed min-h-[290px] overflow-x-auto space-y-1">
                  <div className="flex items-center justify-between mb-3 pb-2 border-b border-[#1E1E1E]">
                    <span className="text-[10.5px] text-[#737373]">
                      zsh — /tmp/baton-demo/session-vault
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[#181818] border border-[#2A2A2A] text-[10px] text-[#25F4EE]">
                      {CLI_TABS[activeCliTab].tag}
                    </span>
                  </div>
                  {CLI_TABS[activeCliTab].lines.map((line, i) => {
                    const colorClass =
                      line.tone === "cmd"
                        ? "text-[#25F4EE] font-semibold"
                        : line.tone === "cyan"
                          ? "text-[#25F4EE]"
                          : line.tone === "red"
                            ? "text-[#FE2C55] font-semibold"
                            : line.tone === "amber"
                              ? "text-[#F59E0B]"
                              : line.tone === "purple"
                                ? "text-[#d8b4fe]"
                                : line.tone === "dim"
                                  ? "text-[#737373]"
                                  : "text-[#e5e5e5]";
                    return (
                      <div key={i} className={`${colorClass} whitespace-pre`}>
                        {line.text || " "}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* ENGINEERING PRINCIPLES & DELIBERATE NON-GOALS                    */}
        {/* ================================================================ */}
        <section id="architecture" className="max-w-7xl mx-auto px-5 sm:px-8 py-16 scroll-mt-20">
          <div className="rounded-2xl bg-[#0F0F0F] border border-[#262626] p-7 sm:p-10">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-8">
              <div>
                <div className="text-[11px] font-mono font-bold uppercase tracking-[0.16em] text-[#25F4EE] mb-2">
                  OPINIONATED ARCHITECTURE
                </div>
                <h2 className="text-2xl sm:text-3xl font-extrabold text-white">
                  Built for clean-machine reliability &amp; honest AI trade-offs.
                </h2>
              </div>
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#181818] border border-[#2F2F2F] text-xs font-mono text-[#d4d4d4]">
                <Radio className="w-3.5 h-3.5 text-[#25F4EE]" />
                <span>Dual Mode: Live API (OpenAI / Gemini / Anthropic) + Recorded Real Run</span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                {
                  num: "NON-GOAL 01",
                  title: "No Full-Codebase Vector RAG",
                  body: "Indexing raw code chunks floods context with noisy, half-finished implementations. Baton harvests high-signal intent (skeleton, manifests, docs, @intent comments & git momentum) in <50ms.",
                },
                {
                  num: "NON-GOAL 02",
                  title: "No Free-Form Team Chat",
                  body: "Chat streams are where decisions go to die. Every update is structured into versioned ADRs, Ruled-Out Dead Ends, Conflict Diffs, and Dual-Mode Handoffs.",
                },
                {
                  num: "NON-GOAL 03",
                  title: "Zero Cloud DB / OAuth Friction",
                  body: "Runs on any clean machine with one command (`npm install && npm run dev`) backed by local SQLite in WAL mode, plus an 11-test automated regression suite (`npm test`).",
                },
              ].map((item) => (
                <div
                  key={item.num}
                  className="rounded-xl bg-[#151515] border border-[#262626] p-5"
                >
                  <div className="text-[10px] font-mono font-bold text-[#FE2C55] mb-2">
                    {item.num}
                  </div>
                  <h3 className="text-sm font-bold text-white mb-2">
                    {item.title}
                  </h3>
                  <p className="text-xs text-[#A3A3A3] leading-relaxed">
                    {renderCodeSpans(item.body)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ================================================================ */}
        {/* FINAL CTA BANNER                                                 */}
        {/* ================================================================ */}
        <section className="max-w-7xl mx-auto px-5 sm:px-8 pt-6 pb-20">
          <div
            className="rounded-3xl p-[1.5px]"
            style={{
              background:
                "linear-gradient(135deg, #25F4EE 0%, #2F2F2F 50%, #FE2C55 100%)",
            }}
          >
            <div className="rounded-[22.5px] bg-[#0B0B0B] px-6 sm:px-12 py-12 text-center relative overflow-hidden">
              <div
                className="pointer-events-none absolute inset-0 opacity-[0.08]"
                style={{
                  background:
                    "radial-gradient(circle at 20% 50%, #25F4EE, transparent 45%), radial-gradient(circle at 80% 50%, #FE2C55, transparent 45%)",
                }}
              />
              <div className="relative z-10 max-w-2xl mx-auto">
                <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white mb-3">
                  Ready to stop silent architectural drift?
                </h2>
                <p className="text-sm sm:text-base text-[#A3A3A3] mb-7 leading-relaxed">
                  Explore the live 5-service PulseCommerce Core workspace right
                  now — inject a GDPR requirement pivot, inspect the blast
                  radius, and compile a Dual-Mode Handoff in seconds.
                </p>
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <Link
                    href="/dashboard"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#FE2C55] hover:bg-[#ff3e64] text-white text-sm font-bold shadow-[0_0_28px_rgba(254,44,85,0.4)] transition-all"
                  >
                    <Zap className="w-4 h-4 fill-current" />
                    <span>Open Live Dashboard</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <a
                    href="https://github.com/iians0n/ansonng-tiktok"
                    target="_blank"
                    rel="noreferrer"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#161616] hover:bg-[#222222] border border-[#2F2F2F] text-white text-sm font-semibold transition-colors"
                  >
                    <Layers className="w-4 h-4 text-[#25F4EE]" />
                    <span>View Source on GitHub</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Clean Telemetry Footer */}
      <footer className="border-t border-[#1F1F1F] bg-[#060606] py-8 px-5 sm:px-8">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#737373]">
          <div className="flex items-center gap-2.5">
            <BatonLogoMark />
            <span className="font-bold text-white">BATON</span>
            <span>•</span>
            <span>Living Context &amp; Architecture Hub</span>
          </div>
          <div className="font-mono text-[11px] flex flex-wrap items-center gap-3">
            <span>Next.js 15</span>
            <span>•</span>
            <span>React Flow</span>
            <span>•</span>
            <span>Mermaid Strict SVG</span>
            <span>•</span>
            <span>SQLite WAL</span>
            <span>•</span>
            <span>Stdio MCP</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
