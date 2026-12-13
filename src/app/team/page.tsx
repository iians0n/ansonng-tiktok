"use client";

import { FormEvent, KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleHelp,
  Copy,
  Link2,
  LoaderCircle,
  MessageCircle,
  Radio,
  Send,
  Users,
  UserPlus,
  X,
} from "lucide-react";
import { BatonLogoMark } from "@/components/chat/AgentAvatar";
import MemberInvite from "./MemberInvite";
import styles from "./team.module.css";

type Member = { id: string; name: string; owner: string; task: string };
type Message = {
  id: string;
  author: string;
  role: "human" | "brain" | "agent" | "system";
  body: string;
  createdAt: string;
  traceLabel?: string;
};
type Update = { id: string; title: string; detail: string; actor: string; createdAt: string };
type Snapshot = {
  revision: number;
  projectName: string;
  mode: "live" | "replay";
  liveAvailable?: boolean;
  invitesAvailable?: boolean;
  members: Member[];
  messages: Message[];
  updates: Update[];
};
const STARTER = "Use Baton to catch me up. What changed, who is blocked, and what should I do next?";
const empty: Snapshot = {
  revision: -1,
  projectName: "Baton shared workspace",
  mode: "replay",
  members: [],
  messages: [],
  updates: [],
};

export default function TeamPage() {
  const [snapshot, setSnapshot] = useState<Snapshot>(empty);
  const [name, setName] = useState("");
  const [teamName, setTeamName] = useState("");
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");
  const [connectionError, setConnectionError] = useState("");
  const [notice, setNotice] = useState("");
  const [joinOpen, setJoinOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [mode, setMode] = useState<"replay" | "live">("replay");
  const [copied, setCopied] = useState("");
  const etag = useRef("");
  const latestRevision = useRef(-1);
  const inFlight = useRef(false);
  const messagesPanel = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const shouldScroll = useRef(true);
  const pendingRequest = useRef<{ message: string; requestId: string } | null>(null);

  useEffect(() => {
    try {
      setName(localStorage.getItem("baton-team-name") || "");
      setDraft(localStorage.getItem("baton-team-draft") || "");
    } catch {
      /* storage is optional */
    }
  }, []);
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("connect") === "1") {
      setMcpOpen(true);
      url.searchParams.delete("connect");
      window.history.replaceState(window.history.state, "", url);
    }
  }, []);
  useEffect(() => {
    try {
      localStorage.setItem("baton-team-name", name);
    } catch {
      /* storage is optional */
    }
  }, [name]);
  useEffect(() => {
    try {
      localStorage.setItem("baton-team-draft", draft);
    } catch {
      /* storage is optional */
    }
  }, [draft]);

  const refresh = useCallback(async () => {
    if (inFlight.current || document.visibilityState === "hidden") return;
    inFlight.current = true;
    try {
      const headers: HeadersInit = {};
      if (etag.current) headers["If-None-Match"] = etag.current;
      const response = await fetch("/api/team", { headers, cache: "no-store" });
      if (response.status === 304) {
        setLoading(false);
        setConnectionError("");
        return;
      }
      if (response.status === 401) {
        window.location.assign(
          "/unlock?next=" + encodeURIComponent(window.location.pathname + window.location.search),
        );
        return;
      }
      if (!response.ok) throw new Error(`Shared workspace returned ${response.status}`);
      const next = (await response.json()) as Snapshot;
      if (typeof next.revision !== "number" || !Array.isArray(next.messages))
        throw new Error("Shared workspace sent an unexpected response.");
      const tag = response.headers.get("ETag");
      if (tag) etag.current = tag;
      if (next.revision >= latestRevision.current) {
        latestRevision.current = next.revision;
        setSnapshot(next);
      }
      setConnectionError("");
      setLoading(false);
    } catch (cause) {
      setLoading(false);
      setConnectionError(
        cause instanceof Error ? cause.message : "Could not refresh the shared workspace.",
      );
    } finally {
      inFlight.current = false;
    }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 2000);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);
  useEffect(() => {
    const panel = messagesPanel.current;
    if (panel && shouldScroll.current) panel.scrollTop = panel.scrollHeight;
  }, [snapshot.messages]);
  useEffect(() => {
    if (!mcpOpen) return;
    const esc = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setMcpOpen(false);
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [mcpOpen]);

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    const message = draft.trim();
    if (!message || sending) return;
    if (!pendingRequest.current || pendingRequest.current.message !== message)
      pendingRequest.current = { message, requestId: crypto.randomUUID() };
    const requestId = pendingRequest.current.requestId;
    setSending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "chat",
          name: name.trim() || "Teammate",
          message,
          requestId,
          mode,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Message could not be sent.");
      if (pendingRequest.current?.requestId === requestId) pendingRequest.current = null;
      setDraft((current) => (current === draft ? "" : current));
      shouldScroll.current = true;
      if (result.snapshot) {
        const next = result.snapshot as Snapshot;
        if (next.revision >= latestRevision.current) {
          latestRevision.current = next.revision;
          setSnapshot(next);
        }
      }
      void refresh();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Message could not be sent. Your draft is saved here so you can retry.",
      );
    } finally {
      setSending(false);
    }
  };
  const join = async (event: FormEvent) => {
    event.preventDefault();
    if (joining) return;
    setJoining(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "join",
          name: name.trim() || "Teammate",
          team: (teamName.trim() || snapshot.projectName).slice(0, 80),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not join this team.");
      if (result.snapshot) {
        const next = result.snapshot as Snapshot;
        if (next.revision >= latestRevision.current) {
          latestRevision.current = next.revision;
          setSnapshot(next);
        }
      }
      setNotice("You’re in. The shared conversation is ready.");
      setJoinOpen(false);
      void refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not join this team.");
    } finally {
      setJoining(false);
    }
  };
  const copy = async (value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied(""), 1800);
    } catch {
      setError("Clipboard access is unavailable. Select and copy the text instead.");
    }
  };
  const mcpUrl = typeof window === "undefined" ? "/api/mcp" : `${window.location.origin}/api/mcp`;
  const starterPrompt = STARTER;
  const mcpConfig = JSON.stringify({ mcpServers: { baton: { url: mcpUrl } } }, null, 2);
  const onComposerKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <main className={styles.page}>
      <header className={styles.topbar}>
        <a className={styles.brand} href="/team" aria-label="Baton team home">
          <BatonLogoMark />
          <span>Baton</span>
          <span className={styles.brandTag}>TEAM SPACE</span>
        </a>
        <nav className={styles.nav} aria-label="Workspace navigation">
          <a className={styles.navActive} href="/team">
            Chat
          </a>
          <a href="/dashboard/plan">Plan</a>
          <a href="/dashboard">
            Dashboard <ArrowUpRight size={13} />
          </a>
          <a href="/docs">
            Docs <ArrowUpRight size={13} />
          </a>
        </nav>
        <button
          className={styles.connectButton}
          onClick={() => {
            setMcpOpen(true);
            setCopied("");
          }}
        >
          <Link2 size={15} /> Connect MCP
        </button>
      </header>
      <div className={styles.workspace}>
        <section className={styles.mainColumn} aria-label="Shared team chat">
          <div className={styles.heading}>
            <div>
              <div className={styles.eyebrow}>
                <span className={styles.liveDot} />
                {snapshot.mode === "live" ? "LIVE WORKSPACE" : "SHARED WORKSPACE"}
              </div>
              <h1>Team chat</h1>
              <p>Ask what changed or leave a note for the next person.</p>
            </div>
            <div className={styles.peopleActions}>
              {snapshot.invitesAvailable && (
                <button
                  className={styles.addMemberButton}
                  aria-expanded={inviteOpen}
                  onClick={() => { setInviteOpen(!inviteOpen); setJoinOpen(false); }}
                >
                  <UserPlus size={15} />
                  Add member
                </button>
              )}
              <button
                className={styles.joinButton}
                aria-expanded={joinOpen}
                onClick={() => { setJoinOpen(!joinOpen); setInviteOpen(false); }}
              >
                <Users size={15} />
                {joinOpen ? "Close join form" : "Join this team"}
              </button>
            </div>
          </div>
          {snapshot.invitesAvailable && <MemberInvite open={inviteOpen} />}
          {joinOpen && (
            <form className={styles.joinCard} onSubmit={join}>
              <div>
                <strong>Join the conversation</strong>
                <p>Add your name to the shared workspace. You can still chat without joining.</p>
              </div>
              <label>
                Your name
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Name"
                  maxLength={60}
                />
              </label>
              <label>
                Team or project
                <input
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder={snapshot.projectName}
                  maxLength={80}
                />
              </label>
              <button className={styles.primaryButton} disabled={joining || !name.trim()}>
                {joining && <LoaderCircle className={styles.spin} size={15} />}Join team
              </button>
            </form>
          )}
          <div className={styles.conversationHeader}>
            <div>
              <span className={styles.conversationTitle}>
                {snapshot.projectName.replace(" (Clean Slate)", "") || "Baton shared workspace"}
              </span>
              <span className={styles.memberCount}>
                {snapshot.members.length} {snapshot.members.length === 1 ? "member" : "members"}
              </span>
            </div>
            <div className={styles.conversationTools}>
              {snapshot.liveAvailable && (
                <label className={styles.modeToggle} title="Live replies require a configured provider">
                  <input
                    type="checkbox"
                    checked={mode === "live"}
                    onChange={(e) => setMode(e.target.checked ? "live" : "replay")}
                  />
                  Live replies
                </label>
              )}
              <span className={styles.refreshHint}>
                <Radio size={13} />
                {loading ? "Connecting…" : connectionError ? "Reconnecting" : "Live updates"}
              </span>
            </div>
          </div>
          {connectionError && (
            <div className={styles.errorBanner} role="status">
              <span>{connectionError}</span>
              <button onClick={() => void refresh()} aria-label="Retry connection">
                Retry
              </button>
            </div>
          )}
          {error && (
            <div className={styles.errorBanner} role="alert">
              <span>{error}</span>
              <button onClick={() => setError("")} aria-label="Dismiss error">
                ×
              </button>
            </div>
          )}
          {notice && (
            <div className={styles.notice} role="status">
              {notice}
              <button onClick={() => setNotice("")} aria-label="Dismiss">
                ×
              </button>
            </div>
          )}
          <div
            ref={messagesPanel}
            className={styles.messages}
            aria-live="polite"
            aria-relevant="additions text"
            onScroll={(event) => {
              const el = event.currentTarget;
              shouldScroll.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
            }}
          >
            {loading && snapshot.messages.length === 0 ? (
              <div className={styles.emptyState}>
                <LoaderCircle className={styles.spin} size={20} />
                <strong>Opening your shared space…</strong>
                <span>Messages will appear here as teammates share them.</span>
              </div>
            ) : snapshot.messages.length === 0 ? (
              <div className={styles.emptyState}>
                <span className={styles.emptyMark}>
                  <MessageCircle size={22} />
                </span>
                <strong>What’s happening on your team?</strong>
                <span>Baton keeps this conversation and picks up new updates from your teammates.</span>
                <button
                  onClick={() => {
                    setDraft("What changed?");
                    composer.current?.focus();
                  }}
                >
                  Ask what changed <ArrowDown size={13} />
                </button>
              </div>
            ) : (
              snapshot.messages.map((message) => (
                <article
                  className={`${styles.message} ${message.role === "human" && message.author === (name.trim() || "Teammate") ? styles.humanMessage : ""}`}
                  key={message.id}
                >
                  <div
                    className={`${styles.avatar} ${message.role === "brain" ? styles.brainAvatar : message.role === "system" ? styles.systemAvatar : ""}`}
                  >
                    {message.role === "brain" ? "b" : initials(message.author)}
                  </div>
                  <div className={styles.messageContent}>
                    <div className={styles.messageMeta}>
                      <strong>{message.author}</strong>
                      <time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
                      {message.traceLabel && (
                        <span className={styles.trace}>
                          {message.traceLabel.includes("provider unavailable")
                            ? "Provider unavailable · local summary"
                            : message.traceLabel.startsWith("LOCAL REPLAY")
                              ? "Local summary"
                              : message.traceLabel}
                        </span>
                      )}
                    </div>
                    <p>{message.body}</p>
                  </div>
                </article>
              ))
            )}
          </div>
          <form className={styles.composer} onSubmit={send}>
            <div className={styles.composerTop}>
              <label className={styles.nameInput}>
                Sending as{" "}
                <input
                  aria-label="Your name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  maxLength={60}
                />
              </label>
              <span className={styles.sharedLabel}>
                <Users size={13} /> Shared with your team
              </span>
            </div>
            <textarea
              ref={composer}
              aria-label="Message your team"
              placeholder="Message the team…"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onComposerKey}
              rows={2}
              maxLength={2000}
            />
            <div className={styles.composerBottom}>
              <span>Enter to send · Shift + Enter for a new line</span>
              <button className={styles.sendButton} type="submit" disabled={!draft.trim() || sending}>
                {sending ? <LoaderCircle className={styles.spin} size={15} /> : <Send size={15} />}
                <span>{sending ? "Sending" : "Send"}</span>
              </button>
            </div>
          </form>
          <div className={styles.footerNote}>
            {mode === "live"
              ? "Live replies share recent team context with your configured AI provider."
              : "Local summaries use saved team activity. For open-ended questions, ask your connected MCP assistant."}
          </div>
        </section>
        <aside className={styles.sideColumn} aria-label="Team and recent updates">
          <section className={styles.sideCard}>
            <div className={styles.sideTitle}>
              <h2>Teammates</h2>
              <span>{snapshot.members.length}</span>
            </div>
            {snapshot.members.length ? (
              <ul className={styles.memberList}>
                {snapshot.members.slice(0, 8).map((member) => (
                  <li key={member.id}>
                    <span className={styles.memberAvatar}>{initials(member.owner || member.name)}</span>
                    <span className={styles.memberInfo}>
                      <strong>{member.owner || member.name}</strong>
                      <small title={member.task}>
                        {member.name}
                        {member.task && !member.task.startsWith("Collaborating in")
                          ? " · " + member.task
                          : ""}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className={styles.sideEmpty}>
                No teammates have joined yet.
                <button onClick={() => { setJoinOpen(true); setInviteOpen(false); }}>
                  Add your name <ArrowUpRight size={12} />
                </button>
              </div>
            )}
          </section>
          <section className={styles.sideCard}>
            <div className={styles.sideTitle}>
              <h2>Recent updates</h2>
              <span className={styles.updatesIcon}>
                <Radio size={13} />
              </span>
            </div>
            {snapshot.updates.length ? (
              <ol className={styles.updateList}>
                {snapshot.updates.slice(0, 8).map((update) => (
                  <li key={update.id}>
                    <span className={styles.updateDot} />
                    <div>
                      <strong>{update.title}</strong>
                      <p>{update.detail}</p>
                      <small>
                        {update.actor} · {formatTime(update.createdAt)}
                      </small>
                    </div>
                  </li>
                ))}
              </ol>
            ) : (
              <div className={styles.sideEmpty}>
                Shared progress and handoffs will show up here as the team works.
              </div>
            )}
            <div className={styles.updateFoot}>Changes refresh automatically</div>
          </section>
          <div className={styles.helpCard}>
            <CircleHelp size={16} />
            <div>
              <strong>First time here?</strong>
              <p>Connect your MCP client to bring Baton into the tools you already use.</p>
              <button onClick={() => setMcpOpen(true)}>
                Set up MCP <ArrowUpRight size={12} />
              </button>
            </div>
          </div>
        </aside>
      </div>
      {mcpOpen && (
        <div
          className={styles.modalBackdrop}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMcpOpen(false);
          }}
        >
          <section className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="mcp-title">
            <div className={styles.modalTop}>
              <span className={styles.modalIcon}>
                <Link2 size={17} />
              </span>
              <button
                autoFocus
                className={styles.closeButton}
                onClick={() => setMcpOpen(false)}
                aria-label="Close"
              >
                <X size={17} />
              </button>
            </div>
            <h2 id="mcp-title">Connect Baton to your tools</h2>
            <p className={styles.modalIntro}>
              Use your usual AI assistant to read updates and share handoffs. No repository setup
              required.
            </p>
            <div className={styles.step}>
              <span>1</span>
              <div>
                <strong>Copy your workspace endpoint</strong>
                <div className={styles.urlCopy}>
                  <code>{mcpUrl}</code>
                  <button onClick={() => void copy(mcpUrl, "url")}>
                    {copied === "url" ? <Check size={14} /> : <Copy size={14} />}
                    <span>{copied === "url" ? "Copied" : "Copy URL"}</span>
                  </button>
                </div>
              </div>
            </div>
            <div className={styles.step}>
              <span>2</span>
              <div>
                <strong>Paste it into your MCP client</strong>
                <p>
                  Choose Streamable HTTP.{" "}
                  {/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/)/.test(mcpUrl)
                    ? "This address only works on this computer."
                    : "Set the workspace passcode as a Bearer token in your client."}
                </p>
              </div>
            </div>
            <div className={styles.promptCard}>
              <div>
                <strong>Try this as your first message</strong>
                <p>Ask in your connected assistant.</p>
              </div>
              <button onClick={() => void copy(starterPrompt, "prompt")}>
                {copied === "prompt" ? <Check size={14} /> : <Copy size={14} />}{" "}
                {copied === "prompt" ? "Copied" : "Copy starter prompt"}
              </button>
              <code>{starterPrompt}</code>
            </div>
            <details className={styles.advanced}>
              <summary>
                Manual configuration <ChevronDown size={15} />
              </summary>
              <p className={styles.authNote}>
                If your server requires a Bearer token, set it in your MCP client’s Authorization header
                settings. Never put secrets in a URL.
              </p>
              <pre>{mcpConfig}</pre>
              <button className={styles.copyConfig} onClick={() => void copy(mcpConfig, "config")}>
                {copied === "config" ? <Check size={14} /> : <Copy size={14} />}{" "}
                {copied === "config" ? "Copied" : "Copy configuration"}
              </button>
            </details>
            <div className={styles.modalFooter}>
              <span>Need the full guide?</span>
              <a href="/docs">
                Read MCP setup docs <ArrowUpRight size={12} />
              </a>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?"
  );
}
function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
}
