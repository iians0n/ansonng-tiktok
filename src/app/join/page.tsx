"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { BatonLogoMark } from "@/components/chat/AgentAvatar";
import { createMemberJoin } from "@/lib/member-join.mjs";
import InviteFields from "../team/InviteFields";
import styles from "../team/team.module.css";

type MemberSession = { session: string; name: string; team: string; expiresAt: string };
type ChatMessage = { id: string; author: string; body: string; createdAt: string; traceLabel?: string };

function requestMember(session?: string, body?: Record<string, string>, signal?: AbortSignal) {
  return fetch("/api/member", {
    method: body ? "POST" : "GET",
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    headers: {
      ...(session && { Authorization: `Bearer ${session}` }),
      ...(body && { "Content-Type": "application/json" }),
    },
    ...(body && { body: JSON.stringify(body) }),
    signal,
  });
}

export default function JoinPage() {
  const [invite, setInvite] = useState<{ token: string; command: string } | null>(null);
  const [member, setMember] = useState<MemberSession | null>(null);
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);
  const captured = useRef(false);

  useEffect(() => {
    if (captured.current) return;
    captured.current = true;
    const token = new URLSearchParams(location.hash.slice(1)).get("invite");
    if (location.hash) history.replaceState(history.state, "", location.pathname);
    try {
      if (!token) throw new Error("Open the full private join link from your workspace operator.");
      const { command } = createMemberJoin(location.origin, token);
      setInvite({ token, command });
    } catch {
      setError("Open the full private join link from your workspace operator on HTTPS or localhost.");
    }
  }, []);

  async function join() {
    if (!invite || joining) return;
    setJoining(true);
    setError("");
    try {
      const response = await requestMember(undefined, { action: "redeem", invite: invite.token });
      const result = await response.json();
      if (!response.ok) {
        if ([401, 403, 404, 410].includes(response.status)) setInvite(null);
        throw new Error(result.error || "Request a new invite from your workspace operator.");
      }
      setInvite(null);
      setMember(result);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not open member chat.");
    } finally {
      setJoining(false);
    }
  }
  const endSession = useCallback(() => {
    setMember(null);
    setError("This chat session has ended. Request a new invite to rejoin.");
  }, []);

  return (
    <main className={styles.page}>
      <header className={styles.topbar}>
        <span className={styles.brand}><BatonLogoMark />Baton <span className={styles.brandTag}>TEAM SPACE</span></span>
      </header>
      <section className={styles.memberWorkspace}>
        <h1>{member ? "Team chat" : "Join the team"}</h1>
        {error && <p role="alert" className={styles.errorBanner}>{error}</p>}
        {invite && (
          <div className={styles.invitePanel}>
            <h2>Choose where to chat</h2>
            <p>This private invite can be used once. Run the command in your terminal or join below.</p>
            <InviteFields command={invite.command} />
            <div>
              <button type="button" className={styles.primaryButton} disabled={joining} onClick={() => void join()}>
                {joining ? "Joining…" : "Join in browser"}
              </button>
              <p>Keep this tab open during browser chat. Refreshing or closing it clears your access from this tab.</p>
            </div>
          </div>
        )}
        {member && <MemberChat member={member} endSession={endSession} />}
      </section>
    </main>
  );
}

function MemberChat({ member, endSession }: { member: MemberSession; endSession: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [readError, setReadError] = useState("");
  const [refreshCount, setRefreshCount] = useState(0);
  const pending = useRef<{ message: string; requestId: string } | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const followLatest = useRef(true);
  const lastMessageId = messages.at(-1)?.id;

  useEffect(() => {
    if (list.current && followLatest.current) list.current.scrollTop = list.current.scrollHeight;
  }, [lastMessageId]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      try {
        const response = await requestMember(member.session, undefined, controller.signal);
        if (response.status === 401 || response.status === 403) { endSession(); return; }
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (controller.signal.aborted) return;
        setMessages(result.messages);
        setReadError("");
      } catch {
        if (controller.signal.aborted) return;
        setReadError("Reconnecting to team chat…");
      }
      if (!controller.signal.aborted) timer = setTimeout(read, 2000);
    }
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [member.session, endSession, refreshCount]);

  async function send(event: FormEvent) {
    event.preventDefault();
    const message = draft.trim();
    if (sending || !message) return;
    if (pending.current?.message !== message) pending.current = { message, requestId: crypto.randomUUID() };
    setSending(true);
    setSendError("");
    try {
      const response = await requestMember(member.session, { action: "chat", ...pending.current });
      if (response.status === 401 || response.status === 403) { endSession(); return; }
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not send the message.");
      pending.current = null;
      followLatest.current = true;
      setDraft((current) => current === draft ? "" : current);
      setRefreshCount((count) => count + 1);
    } catch (cause) {
      setSendError(cause instanceof Error ? cause.message : "Could not send. Your message is ready to retry.");
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <p>Chatting as <strong>{member.name}</strong> · {member.team}</p>
      {readError && <p role="status" className={styles.notice}>{readError}</p>}
      <ol ref={list} aria-label="Team messages" className={styles.memberMessages}
        onScroll={(event) => {
          const el = event.currentTarget;
          followLatest.current = el.scrollHeight - el.clientHeight - el.scrollTop < 80;
        }}>
        {messages.map((message) => (
          <li key={message.id} className={styles.messageContent}>
            <div className={styles.messageMeta}><strong>{message.author}</strong>
              <time dateTime={message.createdAt}>{new Date(message.createdAt).toLocaleTimeString([], {hour: "2-digit", minute: "2-digit"})}</time>
              {message.traceLabel && <span className={styles.trace}>{message.traceLabel}</span>}
            </div>
            <p>{message.body}</p>
          </li>
        ))}
      </ol>
      <form onSubmit={send} className={styles.composer}>
        <label>Message your team
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} maxLength={2000} />
        </label>
        <button className={styles.sendButton} disabled={sending || !draft.trim()}>{sending ? "Sending…" : "Send"}</button>
        {sendError && <p role="alert" className={styles.errorBanner}>{sendError}</p>}
      </form>
    </>
  );
}
