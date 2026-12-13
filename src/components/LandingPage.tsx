"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUp,
  AtSign,
  Ban,
  ChevronDown,
  Cpu,
  MessageCircle,
  MessageSquare,
  Plus,
  Shield,
  Sparkles,
  Users,
} from "lucide-react";
import { AgentAvatar, BatonLogoMark, MentionChip } from "./chat/AgentAvatar";

/** Interactive preview states shown inside the hero 4-pane Space mockup. */
type PreviewScenario = "parallel" | "pm_rule" | "handoff";

/**
 * Baton public landing page featuring an interactive Space preview, MCP setup
 * capability overview, and simple entry links to team chat and MCP connect.
 */
export function LandingPage() {
  /** Active scenario pill in the hero 4-pane Space mockup window. */
  const [scenario, setScenario] = useState<PreviewScenario>("parallel");

  return (
    <div className="min-h-screen bg-white text-[#111114] overflow-x-clip">
      {/* Sticky Top Navigation Header (Brand mark, section anchors, quick CTA) */}
      <header className="sticky top-0 z-40 bg-white/85 backdrop-blur-md border-b border-[#EBEBEF]">
        <div className="baton-chromatic-bar w-full" />
        <div className="max-w-6xl mx-auto px-5 h-15 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <BatonLogoMark size="md" />
            <span className="font-semibold tracking-[-0.02em] text-[16px] text-[#111114]">
              Baton
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-[13px] font-medium text-[#6E6E77]">
            <a href="#preview" className="hover:text-[#111114] transition-colors">
              Workspace
            </a>
            <Link href="/team" className="hover:text-[#111114] transition-colors">
              Team chat
            </Link>
            <a href="#features" className="hover:text-[#111114] transition-colors">
              Capabilities
            </a>
            <Link href="/docs" className="hover:text-[#111114] transition-colors">
              Docs
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link href="/team?connect=1" className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F4F4F5] hover:bg-[#EBEBEF] text-xs font-medium text-[#27272A] transition-colors">
              <Cpu className="w-3.5 h-3.5 text-[#00A8A3]" />
              <span>Connect MCP</span>
            </Link>
            <Link
              href="/team"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#111114] hover:bg-[#FE2C55] text-white text-xs font-medium shadow-xs transition-all"
            >
              <span>Open App</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section: Headline, Value Prop, Primary CTAs, and 4-Pane Interactive Preview */}
      <section className="relative max-w-6xl mx-auto px-5 pt-14 pb-16">
        {/* Whisper-soft cyan & coral ambient chromatic halo behind hero copy */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 left-1/4 -translate-x-1/2 w-[360px] h-[220px] rounded-full bg-[#25F4EE]/[0.11] blur-[90px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-8 right-1/4 translate-x-1/2 w-[360px] h-[220px] rounded-full bg-[#FE2C55]/[0.08] blur-[90px]"
        />
        <div className="relative max-w-3xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F4F4F5] border border-black/[0.06] text-[11.5px] font-medium text-[#52525B] mb-5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#00C2BC] ring-2 ring-[#25F4EE]/35" />
            <span>Human + coding agent collaboration · local-first</span>
          </div>

          <h1 className="text-4xl sm:text-5xl md:text-[56px] font-semibold tracking-[-0.03em] leading-[1.07] text-[#111114] mb-5">
            A shared workspace for humans
            <br />
            and coding agents.
          </h1>

          <p className="text-[15px] sm:text-[17px] text-[#52525B] leading-relaxed max-w-2xl mx-auto mb-7">
            A persistent team chat where people and coding agents share updates,
            ask questions, and keep handoff notes together. Open chat in your
            browser or connect your MCP client with one URL.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 mb-10">
            <Link
              href="/team"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#FE2C55] hover:bg-[#E11D48] text-white text-sm font-medium shadow-[0_6px_18px_rgba(254,44,85,0.28)] transition-all"
            >
              <span>Open workspace</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link href="/team?connect=1" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#F4F4F5] hover:bg-[#EBEBEF] text-[#111114] text-sm font-medium transition-colors">
              <Cpu className="w-4 h-4 text-[#00A8A3]" />
              <span>Connect MCP</span>
            </Link>
          </div>
        </div>

        {/* Interactive 4-Pane Space Product Mockup (mirrors BatonApp layout) */}
        <div id="preview" className="space-y-3">
          <p className="mx-auto max-w-3xl text-center text-xs text-[#6E6E77]">Interactive product mockup · scenario content is illustrative; open the workspace for the runnable sample.</p>
          {/* Scenario Switcher Pills */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {(
              [
                { id: "parallel", label: "Parallel Human + Agent Chat" },
                { id: "pm_rule", label: "PM Rule v5 Broadcast" },
                { id: "handoff", label: "<30s Release Handoff" },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setScenario(s.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                  scenario === s.id
                    ? "bg-[#18181B] text-white shadow-xs"
                    : "bg-[#F4F4F5] text-[#52525B] hover:bg-[#EBEBEF]"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* 4-Pane Product Mockup Window */}
          <div className="rounded-3xl bg-white border border-black/[0.09] shadow-[0_24px_70px_rgba(17,17,20,0.08)] overflow-hidden">
            <div className="baton-chromatic-bar w-full" />
            <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[470px]">
            {/* Mockup Pane 1: Spaces Sidebar */}
            <div className="hidden lg:flex lg:col-span-2 bg-[#F7F7F8] border-r border-[#E8E8EC] flex-col p-3 select-none">
              <div className="flex items-center justify-between px-1.5 pb-3">
                <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#111114]">
                  <BatonLogoMark size="xs" />
                  <span>Baton</span>
                </span>
                <Plus className="w-3.5 h-3.5 text-[#6E6E77]" />
              </div>

              <div className="text-[10.5px] font-medium text-[#6E6E77] px-1.5 pb-1 flex items-center gap-1">
                <span>Pinned</span>
                <ChevronDown className="w-3 h-3 opacity-60" />
              </div>
              <div className="space-y-1 mb-4">
                <div className="flex items-center gap-2 px-2 py-1.5 rounded-xl bg-[#EBEBEF] text-[12px] font-semibold text-[#111114]">
                  <span className="w-5 h-5 rounded-md bg-[#111114] inline-flex items-center justify-center relative shrink-0">
                    <span className="w-2 h-2 rounded-full bg-[#25F4EE] absolute top-0.5 left-0.5" />
                    <span className="w-2 h-2 rounded-full bg-[#FE2C55] absolute bottom-0.5 right-0.5 mix-blend-screen" />
                  </span>
                  <span className="truncate">Core &amp; Auth</span>
                </div>
                <div className="flex items-center gap-2 px-2 py-1.5 rounded-xl text-[12px] font-medium text-[#52525B]">
                  <AgentAvatar name="Baton Brain" type="brain" size="xs" />
                  <span className="truncate">Baton Brain</span>
                </div>
              </div>

              <div className="text-[10.5px] font-medium text-[#6E6E77] px-1.5 pb-1">
                Recent
              </div>
              <div className="space-y-1 text-[12px] text-[#6E6E77]">
                <div className="px-2 py-1 rounded-lg truncate">Release handoff</div>
                <div className="px-2 py-1 rounded-lg truncate">API contracts</div>
              </div>

              <div className="mt-auto rounded-xl bg-white border border-black/[0.07] p-2 text-[10.5px]">
                <div className="flex items-center gap-1.5 font-medium text-[#111114]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#00C2BC]" />
                  MCP Live · 5 Pods
                </div>
                <div className="font-mono text-[10px] text-[#6E6E77] mt-0.5">
                  Rules v{scenario === "pm_rule" ? 5 : 4}
                </div>
              </div>
            </div>

            {/* Mockup Pane 2: Center Messages Column (3rd bubble swaps per selected scenario) */}
            <div className="lg:col-span-5 bg-white flex flex-col border-r border-[#E8E8EC]">
              <div className="px-4 pt-3 border-b border-[#E8E8EC] flex items-center justify-between">
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-[14px] font-semibold text-[#111114]">
                      Core &amp; Auth
                    </span>
                    <span className="text-[11px] text-[#9898A3]">Team</span>
                  </div>
                  <div className="flex items-center gap-4 mt-2 text-[12px]">
                    <span className="pb-1.5 border-b-2 border-[#FE2C55] font-medium text-[#111114]">
                      Messages
                    </span>
                    <span className="pb-1.5 text-[#6E6E77]">
                      Context &amp; Handoff
                    </span>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#F4F4F5] text-[11px] font-medium text-[#52525B]">
                  <Users className="w-3 h-3" />
                  11
                </span>
              </div>

              <div className="flex-1 p-4 space-y-3.5 text-[12.5px]">
                <div className="flex items-start gap-2.5">
                  <AgentAvatar name="Test User 1" type="human" size="sm" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] mb-1">
                      <span className="font-semibold">Test User 1</span>{" "}
                      <span className="text-[#9898A3]">09:00</span>
                    </div>
                    <div className="rounded-2xl bg-[#F4F4F5] px-3.5 py-2.5 leading-relaxed">
                      Wiring EU sync in parallel.{" "}
                      <MentionChip label="Baton Brain" /> My{" "}
                      <MentionChip label="Cursor" /> has the branch. Can you sync
                      Auth&apos;s JWT claim?
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2.5">
                  <AgentAvatar name="Anson Ng" type="human" size="sm" />
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] mb-1">
                      <span className="font-semibold">Anson Ng</span>{" "}
                      <span className="text-[#9898A3]">09:02</span>
                    </div>
                    <div className="rounded-2xl bg-[#E8EEFF] px-3.5 py-2.5 leading-relaxed">
                      I&apos;ll own the JWT claim spec. My{" "}
                      <MentionChip label="Claude Code" /> has{" "}
                      <code className="font-mono text-[11px] bg-black/[0.05] px-1 rounded">
                        jwt-issuer.ts
                      </code>{" "}
                      open and is adding dual-key JWKS overlap.
                      <div className="mt-2 pt-2 border-t border-black/[0.07] space-y-1 text-[11px]">
                        <div className="truncate text-[#3F3F46]">
                          <strong className="text-[#111114]">Claude Code</strong>{" "}
                          Emitting tenant_region (&apos;us-east-1&apos; | &apos;eu-central-1&apos;)…
                        </div>
                        <div className="flex items-center gap-1 text-[#52525B] font-medium">
                          <MessageCircle className="w-3 h-3" />
                          <span>Open thread</span>
                          <span className="text-[#9898A3]">3 replies</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Scenario-dependent 3rd message bubble */}
                {scenario === "pm_rule" ? (
                  <div className="flex items-start gap-2.5">
                    <AgentAvatar name="Baton Brain" type="brain" size="sm" />
                    <div className="flex-1 min-w-0">
                      <div className="text-[11px] mb-1 flex items-center gap-1.5">
                        <span className="font-semibold">Baton Brain</span>
                        <span className="text-[10px] font-mono bg-[#FEF3C7] text-[#B45309] px-1.5 rounded">
                          PM Rules v5
                        </span>
                      </div>
                      <div className="rounded-2xl bg-[#FFFBEB] border border-[#F59E0B]/30 px-3.5 py-2.5 leading-relaxed">
                        <strong>PM Rules v5 Broadcast (Anson Ng):</strong> All EU user
                        PII must persist in{" "}
                        <code className="font-mono text-[11px]">eu-central-1</code>.
                        Sample state: one pod is behind the current rules.
                      </div>
                    </div>
                  </div>
                ) : scenario === "handoff" ? (
                  <div className="flex items-start gap-2.5">
                    <AgentAvatar name="Baton Brain" type="brain" size="sm" />
                    <div className="flex-1 min-w-0">
                      <div className="text-[11px] mb-1 flex items-center gap-1.5">
                        <span className="font-semibold">Baton Brain</span>
                        <span className="text-[10px] font-mono bg-[#EFF6FF] text-[#1D4ED8] px-1.5 rounded">
                          baton_get_handoff
                        </span>
                      </div>
                      <div className="rounded-2xl bg-[#EFF6FF] border border-[#BFDBFE] px-3.5 py-2.5 leading-relaxed">
                        <strong>&lt;30s Release Handoff Ready:</strong> Locked
                        Redis Lua revision locks +{" "}
                        <code className="font-mono text-[11px]">tenant_region</code>{" "}
                        JWT claim. <strong>DO NOT REPEAT:</strong> Direct SQL
                        joins to Search Indexer.
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-2.5">
                    <AgentAvatar name="Cursor" type="agent" agentKind="cursor" size="sm" />
                    <div className="flex-1 min-w-0">
                      <div className="text-[11px] mb-1">
                        <span className="font-semibold">Cursor</span>{" "}
                        <span className="text-[#6E6E77]">· Test User 1</span>{" "}
                        <span className="text-[#9898A3]">09:06</span>
                      </div>
                      <div className="rounded-2xl bg-[#F4F4F5] px-3.5 py-2.5 leading-relaxed">
                        Wired <code className="font-mono text-[11px] bg-black/[0.05] px-1 rounded">tenant_region</code>{" "}
                        validation from Auth&apos;s live MCP contract. Sync
                        tests pass: 24/24.
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Decorative Mini Composer */}
              <div className="px-4 pb-3 pt-1">
                <div className="composer-surface px-3 py-2 flex items-center justify-between text-[12px] text-[#6E6E77]">
                  <span className="flex items-center gap-1 truncate">
                    <MentionChip label="Baton Brain" />
                    <span className="truncate">Prepare the release handoff…</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <AtSign className="w-3.5 h-3.5" />
                    <span className="w-6 h-6 rounded-md bg-[#18181B] text-white inline-flex items-center justify-center">
                      <ArrowUp className="w-3.5 h-3.5" />
                    </span>
                  </span>
                </div>
              </div>
            </div>

            {/* Mockup Pane 3: Right Thread Pane */}
            <div className="hidden md:flex lg:col-span-3 bg-white flex-col border-r border-[#E8E8EC] p-3.5 space-y-3 text-[12px]">
              <div className="font-semibold text-[13px] pb-2 border-b border-[#EBEBEF]">
                Thread
              </div>
              <div className="flex items-start gap-2">
                <AgentAvatar name="Anson Ng" type="human" size="xs" />
                <div className="rounded-xl bg-[#E8EEFF] px-3 py-2 leading-relaxed">
                  Confirm RS256 asymmetric keys only — never HS256 shared secrets.
                </div>
              </div>
              <div className="flex items-start gap-2">
                <AgentAvatar name="Claude Code" type="agent" agentKind="claude" size="xs" />
                <div className="rounded-xl bg-[#F4F4F5] px-3 py-2 leading-relaxed">
                  Confirmed via <code className="font-mono text-[10.5px]">jwt-issuer.ts</code>.
                  Logged HS256 to DO NOT REPEAT dead ends and published contract
                  over MCP.
                </div>
              </div>
              <div className="mt-auto composer-surface px-2.5 py-2 text-[11px] text-[#9898A3]">
                Reply in thread…
              </div>
            </div>

            {/* Mockup Pane 4: Right Members Tree (Organization + Human-Agent Pairs) */}
            <div className="hidden lg:flex lg:col-span-2 bg-white flex-col p-3.5 space-y-3 text-[12px] select-none">
              <div className="font-semibold text-[13px] pb-2 border-b border-[#EBEBEF] flex items-center gap-1.5">
                <span>Members</span>
                <span className="text-[#6E6E77] font-normal">11</span>
              </div>

              <div>
                <div className="text-[10.5px] font-medium text-[#6E6E77] mb-1.5">
                  Organization
                </div>
                <div className="flex items-center gap-2">
                  <AgentAvatar name="Baton Brain" type="brain" size="xs" />
                  <span className="font-medium">Baton Brain</span>
                  <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="text-[10.5px] font-medium text-[#6E6E77]">
                  People &amp; Agents
                </div>
                {[
                  { human: "Anson Ng", agent: "Claude Code", kind: "claude" as const },
                  { human: "Test User 1", agent: "Cursor", kind: "cursor" as const },
                  { human: "Test User 2", agent: "Codex", kind: "codex" as const },
                  { human: "Test User 3", agent: "Antigravity", kind: "antigravity" as const },
                ].map((pair) => (
                  <div key={pair.human} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <AgentAvatar name={pair.human} type="human" size="xs" />
                        <span className="font-medium truncate">{pair.human}</span>
                      </div>
                      <ChevronDown className="w-3 h-3 text-[#9898A3]" />
                    </div>
                    <div className="ml-4 flex items-center gap-1.5 text-[11.5px] text-[#52525B]">
                      <AgentAvatar
                        name={pair.agent}
                        type="agent"
                        agentKind={pair.kind}
                        size="xs"
                      />
                      <span className="truncate">{pair.agent}</span>
                      <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
            </div>
          </div>
        </div>
      </section>

      <section className="max-w-5xl mx-auto px-5 py-10 border-t border-[#EBEBEF]">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-2xl border border-black/[0.08] bg-[#F7F7F8] p-5 sm:p-6">
          <div>
            <h2 className="text-lg font-semibold text-[#111114]">Connect an MCP client</h2>
            <p className="mt-1 text-sm text-[#52525B]">Copy one workspace URL into your client. Chat and shared updates work without a terminal or repository setup.</p>
          </div>
          <Link href="/team?connect=1" className="shrink-0 inline-flex items-center gap-2 rounded-xl bg-[#111114] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#FE2C55]">Connect MCP <ArrowRight className="h-4 w-4" /></Link>
        </div>
      </section>

      {/* Section: 4-Card Core Capabilities Grid */}
      <section
        id="features"
        className="max-w-6xl mx-auto px-5 py-16 border-t border-[#EBEBEF]"
      >
        <div className="text-center max-w-2xl mx-auto mb-10">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#6E6E77] mb-2">
            Focused by Design — Zero Cloud Bloat
          </div>
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#111114]">
            Everything parallel human-agent teams need. Nothing they don&apos;t.
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              icon: <MessageSquare className="w-5 h-5 text-[#2563EB]" />,
              title: "Shared Team Spaces",
              body: "One crisp chat + thread workspace where teammates and their local coding agents coordinate with @mentions.",
            },
            {
              icon: <Cpu className="w-5 h-5 text-[#7C3AED]" />,
              title: "Autonomous 8-Tool MCP",
              body: "The CLI catalog exposes ten tools for context, peer questions, tasks, messages, and handoffs.",
            },
            {
              icon: <Shield className="w-5 h-5 text-[#D97706]" />,
              title: "PM / Admin Global Rules",
              body: "PMs edit rules explicitly. Each pod reports its own acknowledged rule version.",
            },
            {
              icon: <Ban className="w-5 h-5 text-[#E11D48]" />,
              title: "<30s Handoff & Dead Ends",
              body: "Instant Human Brief + copyable Agent Payload backed by permanent DO NOT REPEAT memory.",
            },
          ].map((c) => (
            <div
              key={c.title}
              className="rounded-2xl bg-[#FAFAFB] border border-black/[0.07] p-5 space-y-2.5"
            >
              <div className="w-10 h-10 rounded-xl bg-white border border-black/[0.07] flex items-center justify-center shadow-2xs">
                {c.icon}
              </div>
              <h3 className="text-[15px] font-semibold text-[#111114]">
                {c.title}
              </h3>
              <p className="text-xs text-[#52525B] leading-relaxed">{c.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Section: Final Bottom Call-to-Action Card */}
      <section className="max-w-4xl mx-auto px-5 py-14 text-center">
        <div className="relative overflow-hidden rounded-3xl bg-[#F7F7F8] border border-black/[0.08] p-10">
          <div className="baton-chromatic-bar absolute inset-x-0 top-0" />
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00A8A3] mb-3">
            <Sparkles className="w-4 h-4" />
            <span>Open-source · Local SQLite · Works Offline or Live API</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[#111114] mb-3">
            Coordinate work across teams and coding agents.
          </h2>
          <p className="text-sm text-[#52525B] max-w-lg mx-auto mb-6">
            Chat with your team in the browser, then connect an MCP client using one workspace URL.
          </p>
          <Link
            href="/team"
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-[#111114] hover:bg-[#FE2C55] text-white text-sm font-medium shadow-sm transition-all"
          >
            <span>Open workspace</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#EBEBEF] py-7 px-5">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-[#6E6E77]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[#111114]">Baton</span>
            <span>·</span>
            <span>Human + Local Agent Collaboration Hub</span>
          </div>
          <div className="flex items-center gap-4 font-mono">
            <Link href="/docs" className="hover:text-[#111114]">
              /docs
            </Link>
            <Link href="/team" className="hover:text-[#111114]">/team</Link>
            <Link href="/dashboard" className="hover:text-[#111114]">Advanced dashboard</Link>
            <Link href="/team?connect=1" className="hover:text-[#111114]">Connect MCP</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
