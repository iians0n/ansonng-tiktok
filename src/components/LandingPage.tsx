"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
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
  MessageSquare,
  Network,
  Radio,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sparkles,
  Terminal,
  User,
  Users,
  Zap,
} from "lucide-react";

type SimStep = 0 | 1 | 2;
type McpTabKey = "init" | "sync" | "peer" | "handoff";

function renderCodeSpans(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-[#151515] border border-[#2F2F2F] font-mono text-[0.88em] text-[#25F4EE]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

const SIM_STEPS: {
  id: SimStep;
  badge: string;
  label: string;
  actor: string;
  accent: "cyan" | "purple" | "amber";
  caption: string;
}[] = [
  {
    id: 0,
    badge: "01",
    label: "Autonomous MCP Brain Loop",
    actor: "ZERO HUMAN COMMANDS • SKILL + MCP",
    accent: "cyan",
    caption:
      "After a one-time `baton init`, every coding agent automatically calls `baton_sync_context` before coding and `baton_publish_update` as it builds.",
  },
  {
    id: 1,
    badge: "02",
    label: "Live Cross-User Agent Q&A",
    actor: "PRIYA'S CURSOR ↔ MAYA'S CLAUDE",
    accent: "purple",
    caption:
      "Two different human+agent pairs work in parallel. Priya's agent asks Maya's agent for the exact EU JWT claim via `baton_ask_peer` and gets a verified answer live.",
  },
  {
    id: 2,
    badge: "03",
    label: "PM Rules Broadcast + Handoff",
    actor: "PM ADMIN v5 → ALL PODS AUTO-ACK",
    accent: "amber",
    caption:
      "PM updates a global rule in the Orchestrator Brain (`v4 → v5`). Every active pod auto-ACKs on its next MCP sync, and handoffs stay ready in `<30s`.",
  },
];

const MCP_TABS: Record<
  McpTabKey,
  {
    label: string;
    cmd: string;
    tag: string;
    lines: {
      text: string;
      tone: "cmd" | "cyan" | "purple" | "amber" | "white" | "dim";
    }[];
  }
> = {
  init: {
    label: "1. baton init (Once)",
    cmd: "baton init .",
    tag: "Zero-Friction Setup",
    lines: [
      { text: "$ baton init .", tone: "cmd" },
      { text: "", tone: "dim" },
      { text: "⚡ Baton Init — Zero-Friction Autonomous MCP Setup", tone: "cyan" },
      { text: "   Pod Pair:    Maya Lin + Claude Code (MCP) (branch: main)", tone: "white" },
      { text: "   Harvested:   18 paths · 2 manifests · 4 @intent annotations", tone: "dim" },
      { text: "", tone: "dim" },
      { text: "✓ Pod Registered & Autonomous MCP Wired!", tone: "cyan" },
      { text: "   Pod Node ID: auth-service   PM Rules: v4", tone: "white" },
      { text: "   Installed:   .mcp.json, .cursor/mcp.json, .baton/SKILL.md,", tone: "cyan" },
      { text: "                CLAUDE.md, AGENTS.md, .cursor/rules/baton.mdc", tone: "cyan" },
      { text: "", tone: "dim" },
      { text: "You are done — zero more CLI commands required!", tone: "white" },
    ],
  },
  sync: {
    label: "2. Autonomous Sync & Update",
    cmd: 'MCP -> baton_sync_context({ nodeId: "auth-service" })',
    tag: "Real-Time Brain Loop",
    lines: [
      { text: '→ Claude Code calls MCP tool: baton_sync_context({ nodeId: "auth-service",', tone: "cmd" },
      { text: '    currentTask: "Exposing tenant_region JWT claim in jwt-issuer.ts" })', tone: "cmd" },
      { text: "", tone: "dim" },
      { text: '← { "status": "SYNCED_AND_ACKED", "pmRuleVersion": 4,', tone: "cyan" },
      { text: '    "openPeerInboxQuestions": [ { "messageId": "msg-7f2a",', tone: "purple" },
      { text: '      "fromPod": "Priya Nair + Cursor Composer (MCP)",', tone: "purple" },
      { text: '      "subject": "Exact JWT claim name for EU tenant residency?" } ] }', tone: "purple" },
      { text: "", tone: "dim" },
      { text: '→ Claude Code calls MCP tool: baton_publish_update({ nodeId: "auth-service",', tone: "cmd" },
      { text: '    exposedContract: "JWT Claims: { sub, tenant_region: us-east-1 | eu-central-1 }" })', tone: "cmd" },
      { text: '← { "status": "PUBLISHED_TO_BRAIN", "broadcastedToPeers": true }', tone: "cyan" },
    ],
  },
  peer: {
    label: "3. Live Peer Agent Q&A",
    cmd: 'MCP -> baton_ask_peer({ fromNodeId: "checkout-engine", toNodeId: "auth-service" })',
    tag: "Multi-User Parallel Pods",
    lines: [
      { text: "/* User 2 (Priya + Cursor Composer) needs Auth's JWT claim while building Checkout */", tone: "dim" },
      { text: '→ baton_ask_peer({ fromNodeId: "checkout-engine", toNodeId: "auth-service",', tone: "purple" },
      { text: '    subject: "Exact JWT claim name for EU tenant residency routing?",', tone: "white" },
      { text: '    body: "What key & enum values does Auth emit in RS256 access tokens?" })', tone: "white" },
      { text: "", tone: "dim" },
      { text: "/* User 1 (Maya + Claude Code) reads real jwt-issuer.ts & replies autonomously */", tone: "dim" },
      { text: '→ baton_reply_peer({ messageId: "msg-7f2a",', tone: "cyan" },
      { text: '    reply: "Claim key is `tenant_region` (us-east-1 | eu-central-1). Dual JWKS active.",', tone: "white" },
      { text: '    exposedContract: "JWT Claim: tenant_region = us-east-1 | eu-central-1" })', tone: "cyan" },
      { text: "", tone: "dim" },
      { text: "✓ Priya's Cursor Composer pulls verified answer on next MCP sync — zero Slack delay!", tone: "cyan" },
    ],
  },
  handoff: {
    label: "4. PM Rules + Handoff",
    cmd: 'MCP -> baton_get_handoff({ nodeId: "checkout-engine" })',
    tag: "Admin Rules & <30s Brief",
    lines: [
      { text: "/* PM updates Global Rule in Orchestrator Brain (Admin Access) */", tone: "dim" },
      { text: "★ PM RULE v5 BROADCAST -> All 5 Active Agent Pods queued for auto-ACK", tone: "amber" },
      { text: '  [HARD] "All EU user PII must persist in eu-central-1 with X-Tenant-Region headers."', tone: "amber" },
      { text: "", tone: "dim" },
      { text: '→ baton_get_handoff({ nodeId: "checkout-engine" })', tone: "cmd" },
      { text: "# BATON AGENT HANDOFF PAYLOAD — CHECKOUT ENGINE (PM Rules v5)", tone: "cyan" },
      { text: "## LIVE CROSS-AGENT Q&A CONTEXT", tone: "purple" },
      { text: "  - Q (checkout -> auth): Exact JWT claim name for EU tenant residency?", tone: "white" },
      { text: "  - A (Claude Code • Auth): `tenant_region` (us-east-1 | eu-central-1)", tone: "cyan" },
      { text: "## DO NOT REPEAT — RULED-OUT DEAD ENDS", tone: "white" },
      { text: "  - ❌ Direct SQL join against Payment Ledger PostgreSQL", tone: "amber" },
    ],
  },
};

export function LandingPage() {
  const [simStep, setSimStep] = useState<SimStep>(0);
  const [mcpTab, setMcpTab] = useState<McpTabKey>("init");
  const [copiedCmd, setCopiedCmd] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopy = (text: string) => {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedCmd(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedCmd(false), 1800);
      })
      .catch(() => {
        // ignore clipboard failure
      });
  };

  const activeSim = SIM_STEPS[simStep];
  const activeMcpTab = MCP_TABS[mcpTab];

  return (
    <div className="min-h-screen bg-[#010101] text-white overflow-x-clip">
      {/* Subtle Ambient Background Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            "radial-gradient(60% 40% at 50% 0%, rgba(37,244,238,0.09) 0%, rgba(168,85,247,0.05) 45%, rgba(1,1,1,0) 75%)",
        }}
      />

      {/* Sticky Top Navbar */}
      <header className="sticky top-0 z-40 border-b border-[#242424] bg-[#010101]/85 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="relative w-8 h-8 rounded-lg bg-[#121212] border border-[#2F2F2F] flex items-center justify-center overflow-hidden">
              <span
                className="absolute inset-0 opacity-25"
                style={{
                  background:
                    "linear-gradient(135deg, #25F4EE 0%, transparent 50%, #A855F7 100%)",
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
                  stroke="#A855F7"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity="0.85"
                />
              </svg>
            </div>
            <span className="font-bold tracking-tight text-white text-base">
              BATON
            </span>
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-[#161616] text-[#25F4EE] border border-[#2F2F2F]">
              MCP v3
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-[#A3A3A3]">
            <a href="#problem" className="hover:text-white transition-colors">
              Why Baton
            </a>
            <a href="#pillars" className="hover:text-white transition-colors">
              Core Capabilities
            </a>
            <a href="#mcp-flow" className="hover:text-white transition-colors">
              Autonomous MCP
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <a
              href="#mcp-flow"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#121212] hover:bg-[#1e1e1e] border border-[#2F2F2F] text-xs font-mono text-[#D4D4D4] transition-colors"
            >
              <Terminal className="w-3.5 h-3.5 text-[#25F4EE]" />
              <span>baton init</span>
            </a>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#25F4EE] hover:bg-[#5df7f2] text-black text-xs font-bold shadow-[0_0_20px_rgba(37,244,238,0.28)] transition-all"
            >
              <span>Open Live Hub</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* HERO SECTION */}
      <section className="max-w-6xl mx-auto px-5 pt-14 pb-16">
        <div className="max-w-3xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#121212] border border-[#2F2F2F] text-[11px] font-mono text-[#25F4EE] mb-5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#25F4EE] animate-pulse" />
            <span>AUTONOMOUS MCP SERVER • PARALLEL MULTI-AGENT HUB</span>
          </div>

          <h1 className="text-4xl sm:text-5xl md:text-[56px] font-extrabold tracking-tight leading-[1.08] text-white mb-5">
            Parallel agents that talk
            <br />
            <span className="bg-gradient-to-r from-[#25F4EE] via-[#8be9fd] to-[#A855F7] bg-clip-text text-transparent">
              and stay synced automatically.
            </span>
          </h1>

          <p className="text-sm sm:text-base text-[#B5B5B5] leading-relaxed max-w-2xl mx-auto mb-7">
            Wire your repository once with{" "}
            {renderCodeSpans("`baton init`")}. Every Claude Code, Cursor, Codex,
            and Antigravity agent autonomously pulls the latest PM rules from the
            Brain, asks parallel peers live questions across users via MCP,
            updates shared context in real time, and hands off in{" "}
            {renderCodeSpans("`<30s`")}—with{" "}
            <strong className="text-white">zero CLI commands</strong> for humans.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 mb-10">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#25F4EE] hover:bg-[#5df7f2] text-black text-sm font-bold shadow-[0_0_28px_rgba(37,244,238,0.3)] transition-all"
            >
              <Network className="w-4 h-4" />
              <span>Launch Live Orchestrator Hub</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <a
              href="#mcp-flow"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#121212] hover:bg-[#1c1c1c] border border-[#2F2F2F] text-white text-sm font-semibold transition-colors"
            >
              <Cpu className="w-4 h-4 text-[#A855F7]" />
              <span>Inspect 7 MCP Tools</span>
            </a>
          </div>
        </div>

        {/* INTERACTIVE 3-STEP PARALLEL AGENT SIMULATOR */}
        <div className="rounded-3xl bg-[#0B0B0B] border border-[#2A2A2A] p-4 sm:p-6 shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
          {/* Step Switcher Pills */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 mb-5">
            {SIM_STEPS.map((step) => {
              const active = simStep === step.id;
              const borderHighlight =
                step.accent === "purple"
                  ? "border-[#A855F7]/70 bg-[#170f21]"
                  : step.accent === "amber"
                    ? "border-[#F59E0B]/70 bg-[#1d1609]"
                    : "border-[#25F4EE]/70 bg-[#0d1c1c]";
              const badgeColor =
                step.accent === "purple"
                  ? "text-[#D8B4FE]"
                  : step.accent === "amber"
                    ? "text-[#F59E0B]"
                    : "text-[#25F4EE]";

              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => setSimStep(step.id)}
                  className={`text-left rounded-2xl border p-3.5 transition-all cursor-pointer ${
                    active
                      ? borderHighlight
                      : "border-[#242424] bg-[#121212] hover:border-[#383838]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span
                      className={`text-[10.5px] font-mono font-bold ${badgeColor}`}
                    >
                      STEP {step.badge}
                    </span>
                    <span className="text-[10px] font-mono text-[#737373]">
                      {step.actor}
                    </span>
                  </div>
                  <div className="text-xs sm:text-[13px] font-bold text-white">
                    {step.label}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Interactive Topology + Live Feed Canvas */}
          <div className="rounded-2xl bg-[#050505] border border-[#222222] p-5 relative overflow-hidden">
            <div
              className="pointer-events-none absolute inset-0 opacity-[0.12]"
              style={{
                backgroundImage:
                  "radial-gradient(#3f3f46 1px, transparent 1px)",
                backgroundSize: "20px 20px",
              }}
            />

            <div className="relative z-10 grid grid-cols-1 lg:grid-cols-3 gap-4 items-center">
              {/* Left Pod: User 1 + Claude Code */}
              <div
                className={`rounded-2xl border p-4 transition-all ${
                  simStep === 1
                    ? "bg-[#150f20] border-[#A855F7]/70 shadow-[0_0_24px_rgba(168,85,247,0.18)]"
                    : simStep === 2
                      ? "bg-[#191409] border-[#F59E0B]/65"
                      : "bg-[#121212] border-[#25F4EE]/55"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[10px] font-mono font-bold text-[#25F4EE]">
                    USER 1 POD • AUTH SERVICE
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono font-bold ${
                      simStep === 2
                        ? "bg-[#25F4EE]/15 text-[#25F4EE]"
                        : simStep === 1
                          ? "bg-[#A855F7]/20 text-[#D8B4FE]"
                          : "bg-[#25F4EE]/15 text-[#25F4EE]"
                    }`}
                  >
                    {simStep === 2
                      ? "ACKED v5"
                      : simStep === 1
                        ? "REPLYING LIVE"
                        : "MCP v4 SYNCED"}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-white font-semibold mb-2">
                  <User className="w-3.5 h-3.5 text-[#25F4EE]" />
                  <span>Maya Lin</span>
                  <span className="text-[#525252]">+</span>
                  <Bot className="w-3.5 h-3.5 text-[#25F4EE]" />
                  <span className="font-mono text-[#D4D4D4]">Claude Code</span>
                </div>
                <div className="rounded-xl bg-[#0A0A0A] border border-[#262626] p-2.5 font-mono text-[11px] leading-relaxed">
                  {simStep === 0 && (
                    <span className="text-[#25F4EE]">
                      → baton_publish_update()
                      <br />
                      <span className="text-[#B5B5B5]">
                        Exposed JWT claim: tenant_region
                      </span>
                    </span>
                  )}
                  {simStep === 1 && (
                    <span className="text-[#25F4EE]">
                      → baton_reply_peer(&quot;msg-7f2a&quot;)
                      <br />
                      <span className="text-[#E9D5FF]">
                        &quot;Confirmed in jwt-issuer.ts: key is `tenant_region`
                        (us-east-1 | eu-central-1)&quot;
                      </span>
                    </span>
                  )}
                  {simStep === 2 && (
                    <span className="text-[#F59E0B]">
                      → baton_sync_context()
                      <br />
                      <span className="text-[#25F4EE]">
                        ✓ Auto-ACKed PM Rules v5 (EU PII eu-central-1)
                      </span>
                    </span>
                  )}
                </div>
              </div>

              {/* Center: Orchestrator Brain */}
              <div className="flex flex-col items-center">
                <div
                  className={`w-full rounded-2xl p-[1.5px] transition-all ${
                    simStep === 2
                      ? "bg-gradient-to-br from-[#F59E0B] via-[#784805] to-[#25F4EE]"
                      : simStep === 1
                        ? "bg-gradient-to-br from-[#25F4EE] via-[#6b21a8] to-[#A855F7]"
                        : "bg-gradient-to-br from-[#25F4EE] via-[#2F2F2F] to-[#A855F7]"
                  }`}
                >
                  <div className="rounded-[14.5px] bg-[#101010] p-4 text-center">
                    <div className="w-9 h-9 rounded-xl bg-[#25F4EE]/15 border border-[#25F4EE]/45 text-[#25F4EE] flex items-center justify-center mx-auto mb-2">
                      <Brain className="w-5 h-5" />
                    </div>
                    <div className="text-[10px] font-mono uppercase tracking-widest text-[#A3A3A3]">
                      Baton MCP Orchestrator Brain
                    </div>
                    <div className="text-sm font-bold text-white mt-0.5">
                      PulseCommerce Core{" "}
                      <span className="font-mono text-[#25F4EE]">
                        v{simStep === 2 ? 5 : 4}
                      </span>
                    </div>
                    <div className="mt-2.5 flex flex-wrap justify-center gap-1.5 text-[10px] font-mono">
                      <span className="px-2 py-0.5 rounded-full bg-[#1a1a1a] border border-[#2F2F2F] text-[#25F4EE]">
                        7 MCP Tools
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#1a1a1a] border border-[#2F2F2F] text-[#D8B4FE]">
                        Live Peer Relay
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#1a1a1a] border border-[#2F2F2F] text-[#F59E0B]">
                        PM Admin Rules
                      </span>
                    </div>
                  </div>
                </div>

                {/* Flow Caption Strip */}
                <div className="mt-3 text-center text-xs text-[#C7C7C7] leading-relaxed px-2">
                  {renderCodeSpans(activeSim.caption)}
                </div>
              </div>

              {/* Right Pod: User 2 + Cursor Composer */}
              <div
                className={`rounded-2xl border p-4 transition-all ${
                  simStep === 1
                    ? "bg-[#150f20] border-[#A855F7]/70 shadow-[0_0_24px_rgba(168,85,247,0.18)]"
                    : simStep === 2
                      ? "bg-[#191409] border-[#F59E0B]/65"
                      : "bg-[#121212] border-[#25F4EE]/55"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[10px] font-mono font-bold text-[#25F4EE]">
                    USER 2 POD • CHECKOUT ENGINE
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono font-bold ${
                      simStep === 2
                        ? "bg-[#25F4EE]/15 text-[#25F4EE]"
                        : simStep === 1
                          ? "bg-[#A855F7]/20 text-[#D8B4FE]"
                          : "bg-[#25F4EE]/15 text-[#25F4EE]"
                    }`}
                  >
                    {simStep === 2
                      ? "HANDOFF READY"
                      : simStep === 1
                        ? "PEER Q&A"
                        : "BUILDING LIVE"}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-xs text-white font-semibold mb-2">
                  <User className="w-3.5 h-3.5 text-[#25F4EE]" />
                  <span>Priya Nair</span>
                  <span className="text-[#525252]">+</span>
                  <Bot className="w-3.5 h-3.5 text-[#A855F7]" />
                  <span className="font-mono text-[#D4D4D4]">
                    Cursor Composer
                  </span>
                </div>
                <div className="rounded-xl bg-[#0A0A0A] border border-[#262626] p-2.5 font-mono text-[11px] leading-relaxed">
                  {simStep === 0 && (
                    <span className="text-[#25F4EE]">
                      → baton_sync_context()
                      <br />
                      <span className="text-[#B5B5B5]">
                        Pulled Rules v4 + Auth&apos;s contracts automatically
                      </span>
                    </span>
                  )}
                  {simStep === 1 && (
                    <span className="text-[#D8B4FE]">
                      → baton_ask_peer(&quot;auth-service&quot;)
                      <br />
                      <span className="text-[#B5B5B5]">
                        &quot;What exact JWT claim name holds EU tenant region?&quot;
                      </span>
                    </span>
                  )}
                  {simStep === 2 && (
                    <span className="text-[#25F4EE]">
                      → baton_get_handoff()
                      <br />
                      <span className="text-[#B5B5B5]">
                        Compiled &lt;30s Brief + v5 Rules + Peer Q&amp;A + Dead Ends
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* PROBLEM VS SOLUTION */}
      <section
        id="problem"
        className="max-w-6xl mx-auto px-5 py-16 border-t border-[#1D1D1D]"
      >
        <div className="text-center max-w-2xl mx-auto mb-10">
          <div className="text-[11px] font-mono font-bold uppercase tracking-widest text-[#25F4EE] mb-2">
            Why Parallel AI Engineering Breaks Today
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white">
            Your agents move at 10x speed. Context still moves over Slack.
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Before */}
          <div className="rounded-2xl bg-[#100b0c] border border-[#FE2C55]/30 p-6">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FE2C55]/15 text-[#FE2C55] border border-[#FE2C55]/35 text-[11px] font-mono font-bold mb-4">
              WITHOUT BATON — ISOLATED HUMAN+AGENT SILOS
            </div>
            <ul className="space-y-3 text-sm text-[#D4D4D4]">
              <li className="flex items-start gap-2.5">
                <span className="text-[#FE2C55] font-bold mt-0.5">✕</span>
                <span>
                  <strong className="text-white">Guessed peer contracts:</strong>{" "}
                  Priya&apos;s Cursor invents a JWT field name while Maya&apos;s
                  Claude changes it in another repo.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="text-[#FE2C55] font-bold mt-0.5">✕</span>
                <span>
                  <strong className="text-white">Command-heavy sync tools:</strong>{" "}
                  Humans forget to run manual CLI pulls, leaving stale rules in
                  every terminal.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="text-[#FE2C55] font-bold mt-0.5">✕</span>
                <span>
                  <strong className="text-white">PM rule drift:</strong> Product
                  decisions buried in Slack threads never reach every running AI
                  coding agent.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="text-[#FE2C55] font-bold mt-0.5">✕</span>
                <span>
                  <strong className="text-white">Repeated dead ends:</strong>{" "}
                  Next engineer&apos;s agent retries an approach that already
                  failed load testing yesterday.
                </span>
              </li>
            </ul>
          </div>

          {/* After */}
          <div className="rounded-2xl bg-[#0a1414] border border-[#25F4EE]/35 p-6">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#25F4EE]/15 text-[#25F4EE] border border-[#25F4EE]/40 text-[11px] font-mono font-bold mb-4">
              WITH BATON — AUTONOMOUS MCP PARALLEL HUB
            </div>
            <ul className="space-y-3 text-sm text-[#E5E5E5]">
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#25F4EE] shrink-0 mt-1" />
                <span>
                  <strong className="text-white">
                    Live cross-user agent Q&amp;A:
                  </strong>{" "}
                  Agents query parallel pods via{" "}
                  {renderCodeSpans("`baton_ask_peer`")} and get grounded answers
                  from real code via {renderCodeSpans("`baton_reply_peer`")}.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#25F4EE] shrink-0 mt-1" />
                <span>
                  <strong className="text-white">Zero human commands:</strong>{" "}
                  Run {renderCodeSpans("`baton init`")} once; the installed
                  Agent Skill teaches every agent to sync &amp; update the Brain
                  autonomously.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#25F4EE] shrink-0 mt-1" />
                <span>
                  <strong className="text-white">
                    Explicit PM / Admin rule broadcast:
                  </strong>{" "}
                  PM edits rules once in the Brain; every active pod auto-ACKs{" "}
                  {renderCodeSpans("`vN`")} on its next MCP tool call.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-[#25F4EE] shrink-0 mt-1" />
                <span>
                  <strong className="text-white">
                    Dual-Mode Handoff + Dead-End Memory:
                  </strong>{" "}
                  Instant {renderCodeSpans("`<30s`")} Human Brief &amp; copyable
                  Agent Payload with permanent DO NOT REPEAT guardrails.
                </span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* 6-CARD BENTO CAPABILITIES */}
      <section
        id="pillars"
        className="max-w-6xl mx-auto px-5 py-16 border-t border-[#1D1D1D]"
      >
        <div className="text-center max-w-2xl mx-auto mb-10">
          <div className="text-[11px] font-mono font-bold uppercase tracking-widest text-[#A855F7] mb-2">
            Built Around Parallel Multi-Agent Reality
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white">
            Autonomous MCP first. Parallel relay second. Lossless handoff always.
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              icon: <Cpu className="w-5 h-5 text-[#25F4EE]" />,
              accent: "border-[#25F4EE]/30",
              title: "Autonomous 7-Tool MCP Server",
              body: "Zero-dependency JSON-RPC 2.0 stdio MCP server. Agents automatically check the Brain before coding and publish tasks, ADRs, and contracts in real time.",
            },
            {
              icon: <Users className="w-5 h-5 text-[#A855F7]" />,
              accent: "border-[#A855F7]/35",
              title: "Parallel Multi-User Agent Relay",
              body: "Different human+agent pairs talk directly across repos via `baton_ask_peer` and `baton_reply_peer`—unblocking contract questions without waiting on Slack.",
            },
            {
              icon: <Terminal className="w-5 h-5 text-[#25F4EE]" />,
              accent: "border-[#25F4EE]/30",
              title: "Zero-Friction `baton init` Setup",
              body: "One command auto-writes `.mcp.json`, `.cursor/mcp.json`, `CLAUDE.md`, `AGENTS.md`, `.cursor/rules/baton.mdc`, and `.baton/SKILL.md`. Humans never memorize CLI commands.",
            },
            {
              icon: <Shield className="w-5 h-5 text-[#F59E0B]" />,
              accent: "border-[#F59E0B]/35",
              title: "PM / Admin Global Rules Broadcast",
              body: "PMs explicitly add, edit, or retire rules in the Orchestrator Brain. Version increments (`v4 → v5`) and every active agent auto-ACKs on its next MCP sync.",
            },
            {
              icon: <Sparkles className="w-5 h-5 text-[#25F4EE]" />,
              accent: "border-[#25F4EE]/30",
              title: "Dual-Mode Handoff Compiler",
              body: "Generates both a `<30s` Human Takeover Brief and a copyable Agent Context Payload packed with PM rules, verified peer Q&As, and owned file globs.",
            },
            {
              icon: <Ban className="w-5 h-5 text-[#FE2C55]" />,
              accent: "border-[#FE2C55]/30",
              title: "Ruled-Out Dead-End Memory",
              body: "Rejected approaches logged via `baton_log_dead_end` persist permanently as DO NOT REPEAT guardrails across every parallel pod and future handoff.",
            },
          ].map((card) => (
            <div
              key={card.title}
              className={`rounded-2xl bg-[#0F0F0F] border ${card.accent} p-5 flex flex-col gap-2.5`}
            >
              <div className="w-10 h-10 rounded-xl bg-[#181818] border border-[#2A2A2A] flex items-center justify-center">
                {card.icon}
              </div>
              <h3 className="text-[15px] font-bold text-white">
                {renderCodeSpans(card.title)}
              </h3>
              <p className="text-xs sm:text-[13px] text-[#A3A3A3] leading-relaxed">
                {renderCodeSpans(card.body)}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* INTERACTIVE AUTONOMOUS MCP WORKFLOW SHOWCASE */}
      <section
        id="mcp-flow"
        className="max-w-6xl mx-auto px-5 py-16 border-t border-[#1D1D1D]"
      >
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
          <div>
            <div className="text-[11px] font-mono font-bold uppercase tracking-widest text-[#25F4EE] mb-2">
              Under the Hood — Zero-Friction Autonomous Loop
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              One command for humans. Full autonomy for agents.
            </h2>
          </div>
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-[#25F4EE] hover:underline"
          >
            <span>Watch live in Dashboard</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="rounded-3xl bg-[#0B0B0B] border border-[#2A2A2A] overflow-hidden shadow-2xl">
          {/* Tab Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[#242424] bg-[#101010]">
            <div className="flex flex-wrap items-center gap-1.5">
              {(Object.keys(MCP_TABS) as McpTabKey[]).map((key) => {
                const tab = MCP_TABS[key];
                const active = mcpTab === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setMcpTab(key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold transition-colors cursor-pointer ${
                      active
                        ? "bg-[#222222] text-[#25F4EE] border border-[#25F4EE]/45"
                        : "text-[#A3A3A3] hover:text-white border border-transparent"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => handleCopy(activeMcpTab.cmd)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#181818] hover:bg-[#242424] border border-[#2F2F2F] text-[11px] font-mono text-[#D4D4D4] cursor-pointer"
            >
              {copiedCmd ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#25F4EE]" />
                  <span className="text-[#25F4EE]">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#A3A3A3]" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>

          {/* Terminal Window */}
          <div className="p-5 sm:p-6 bg-[#060606] font-mono text-xs leading-6 overflow-x-auto">
            <div className="flex items-center justify-between mb-3 pb-2 border-b border-[#1A1A1A] text-[10.5px] text-[#737373]">
              <span>baton-mcp-session — stdio JSON-RPC 2.0</span>
              <span className="px-2 py-0.5 rounded bg-[#141414] border border-[#262626] text-[#25F4EE]">
                {activeMcpTab.tag}
              </span>
            </div>
            <div className="space-y-0.5 min-h-[210px]">
              {activeMcpTab.lines.map((line, i) => {
                const colorClass =
                  line.tone === "cmd"
                    ? "text-white font-semibold"
                    : line.tone === "cyan"
                      ? "text-[#25F4EE]"
                      : line.tone === "purple"
                        ? "text-[#D8B4FE]"
                        : line.tone === "amber"
                          ? "text-[#F59E0B]"
                          : line.tone === "dim"
                            ? "text-[#737373]"
                            : "text-[#E5E5E5]";
                return (
                  <div key={i} className={`${colorClass} whitespace-pre`}>
                    {line.text || "\u00A0"}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* FINAL CTA */}
      <section className="max-w-5xl mx-auto px-5 py-16">
        <div className="rounded-3xl border border-[#25F4EE]/35 bg-gradient-to-br from-[#0c1b1b] via-[#100d18] to-[#0c0c0c] p-8 sm:p-12 text-center">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#151515] border border-[#2F2F2F] text-[11px] font-mono text-[#25F4EE] mb-4">
            <Zap className="w-3.5 h-3.5" />
            <span>READY IN 10 SECONDS • ZERO CLOUD LOCK-IN</span>
          </div>
          <h2 className="text-2xl sm:text-4xl font-extrabold text-white mb-3">
            Let your parallel coding agents coordinate themselves.
          </h2>
          <p className="text-sm text-[#B5B5B5] max-w-xl mx-auto mb-7">
            Explore the live 5-pod parallel topology, test cross-pod Agent Relay
            Q&amp;A, broadcast a PM Global Rule, and compile a Dual-Mode Handoff
            right now.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#25F4EE] hover:bg-[#5df7f2] text-black text-sm font-bold shadow-[0_0_28px_rgba(37,244,238,0.3)] transition-all"
            >
              <Network className="w-4 h-4" />
              <span>Open Live Baton Dashboard</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="border-t border-[#1D1D1D] py-8 px-5">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-[#737373]">
          <div className="flex items-center gap-2">
            <span className="font-bold text-white">BATON</span>
            <span>·</span>
            <span>
              Autonomous MCP Hub for Parallel Human + Coding Agent Teams
            </span>
          </div>
          <div className="flex items-center gap-4 font-mono">
            <Link
              href="/dashboard"
              className="hover:text-[#25F4EE] transition-colors"
            >
              /dashboard
            </Link>
            <span>Local SQLite WAL · Stdio MCP · Dual-Mode Handoff</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
