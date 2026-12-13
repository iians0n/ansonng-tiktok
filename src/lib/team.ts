import crypto from "node:crypto";
import { getConfiguredAccessToken } from "./auth";
import {
  addActivityEvent,
  detectLlmStatus,
  getChatMessage,
  getDomainNode,
  getGlobalContext,
  getVersions,
  isDemo,
  listActivityEvents,
  listAgentTasks,
  listChatMessages,
  listDomainNodes,
  listOpenQuestions,
  listPeerMessages,
  listSpaces,
  runInTransaction,
  saveChatMessage,
  saveSpace,
  upsertDomainNode,
} from "./db";
import { generateGroundedBrainReply } from "./llm";
import type { ChatMessage, ExecutionMode } from "./types";

export type TeamSnapshot = {
  revision: number;
  projectName: string;
  mode: ExecutionMode;
  liveAvailable: boolean;
  invitesAvailable: boolean;
  members: Array<{ id: string; name: string; owner: string; task: string }>;
  messages: Array<{
    id: string;
    author: string;
    role: "human" | "brain" | "agent" | "system";
    body: string;
    createdAt: string;
    traceLabel?: string;
  }>;
  updates: Array<{ id: string; title: string; detail: string; actor: string; createdAt: string }>;
};

const BRAIN_SPACE = "space-brain";
const now = () => new Date().toISOString();
function requiredText(value: unknown, field: string, max: number): string {
  if (typeof value !== "string" || !value.trim())
    throw Object.assign(new Error(`${field} is required.`), { status: 400 });
  if (value.trim().length > max)
    throw Object.assign(new Error(`${field} must be ${max} characters or fewer.`), { status: 400 });
  return value.trim();
}
const redactMemberCredentials = (text: string) => text.replace(/bt[is]_[\w-]{43}/g, "[redacted]");
const safe = (v: string, max = 500) =>
  redactMemberCredentials(v)
    .replace(/(?:\/Users\/|\/home\/|[A-Za-z]:\\)[^\s`"']+/g, "[local path]")
    .replace(
      /\b(?:sk-[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|Bearer\s+[A-Za-z0-9._~-]{12,})\b/gi,
      "[redacted]",
    )
    .replace(/\b(api[_ -]?key|token|password|secret)\s*[:=]\s*\S+/gi, "$1=[redacted]")
    .slice(0, max);
const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 34) || "team";
function ensureBrainSpace() {
  if (!listSpaces().some((s) => s.id === BRAIN_SPACE))
    saveSpace({
      id: BRAIN_SPACE,
      name: "Team Brain",
      description: "Persistent team conversation and shared updates",
      kind: "brain",
      pinned: true,
      visibility: "Team",
      createdAt: now(),
    });
}

export function getTeamMessages(): TeamSnapshot["messages"] {
  // Older databases contain a setup prompt for repository installation.
  // Keep it in the dashboard history and leave the team view for real messages.
  return listChatMessages(BRAIN_SPACE, 100)
    .filter((m) => m.id !== "cmsg-empty-1")
    .map((m) => ({
      id: m.id,
      author: safe(m.authorName, 100),
      role: m.authorType,
      body: safe(m.body, 2000),
      createdAt: m.createdAt,
      ...(m.traceLabel ? { traceLabel: safe(m.traceLabel, 100) } : {}),
    }));
}

export function getTeamSnapshot(): TeamSnapshot {
  const nodes = listDomainNodes();
  const context = getGlobalContext();
  const messages = getTeamMessages();
  const updates: TeamSnapshot["updates"] = [];
  const push = (u: TeamSnapshot["updates"][number]) => {
    if (!u.title || /heartbeat|generated artifact/i.test(u.title)) return;
    if (!updates.some((x) => x.id === u.id))
      updates.push({
        ...u,
        title: safe(u.title, 120),
        detail: safe(u.detail, 400),
        actor: safe(u.actor, 100),
      });
  };
  for (const e of listActivityEvents(60)) {
    if (e.id === "evt-reset-empty" || /chatted with the team assistant/i.test(e.title)) continue;
    push({ id: e.id, title: e.title, detail: e.detail, actor: e.actor, createdAt: e.createdAt });
  }
  for (const m of listPeerMessages(40))
    push({
      id: `peer-${m.id}`,
      title: m.kind === "question" ? `Question: ${m.subject}` : m.subject,
      detail: m.reply || m.body,
      actor: m.repliedBy || m.fromPodLabel,
      createdAt: m.repliedAt || m.createdAt,
    });
  for (const t of listAgentTasks(30))
    push({
      id: `task-${t.id}`,
      title: `Task ${t.status}: ${t.title}`,
      detail: t.resultSummary || t.instructions,
      actor: t.toLabel,
      createdAt: t.updatedAt || t.createdAt,
    });
  for (const m of messages.filter((m) => m.role !== "brain").slice(-30))
    push({
      id: `chat-${m.id}`,
      title: `${m.author} posted in team chat`,
      detail: m.body,
      actor: m.author,
      createdAt: m.createdAt,
    });
  const rules = context.constraints.slice(-10);
  for (const r of rules)
    push({
      id: `rule-${r.id}`,
      title: "Team rule",
      detail: r.rule,
      actor: r.updatedBy || "Team",
      createdAt: r.createdAt,
    });
  updates.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    revision: getVersions().state,
    projectName: safe(context.projectName || "Baton shared workspace", 120),
    mode: messages.findLast((m) => m.role === "brain")?.traceLabel?.startsWith("LIVE")
      ? "live"
      : "replay",
    liveAvailable: detectLlmStatus().configured,
    invitesAvailable: Boolean(getConfiguredAccessToken()) && !isDemo(),
    members: nodes.map((n) => ({
      id: n.id,
      name: safe(n.name, 100),
      owner: safe(n.humanOwner, 100),
      task: safe(n.currentTask, 240),
    })),
    messages,
    updates: updates.slice(0, 60),
  };
}

export function registerTeamMember(input: { name: string; team: string }): string {
  const name = redactMemberCredentials(requiredText(input?.name, "name", 80));
  const team = redactMemberCredentials(requiredText(input?.team, "team", 80));
  if (isDemo())
    throw Object.assign(new Error("Joining is disabled in isolated demo mode."), { status: 409 });
  const id = `team-${slug(team)}-${slug(name)}-${crypto
    .createHash("sha256")
    .update(`${normalize(name)}\0${normalize(team)}`)
    .digest("hex")
    .slice(0, 8)}`;
  const stamp = now();
  runInTransaction(() => {
    const existing = getDomainNode(id);
    if (existing) {
      if (existing.dataSource !== "mcp_live" || normalize(existing.humanOwner) !== normalize(name))
        throw Object.assign(new Error("This team member ID is already in use."), { status: 409 });
      return;
    }
    upsertDomainNode({
      id,
      name: team,
      summary: `Shared team workspace for ${team}.`,
      status: "active",
      humanOwner: name,
      activeAgent: "Baton Team Assistant",
      currentTask: "Collaborating in the shared team workspace",
      exposedContracts: [],
      ownedFiles: [],
      dependencies: [],
      adrs: [],
      ruledOut: [],
      dataSource: "mcp_live",
      ackedContextVersion: getGlobalContext().contextVersion,
      createdAt: stamp,
      updatedAt: stamp,
    });
    addActivityEvent({
      id: `evt-${crypto.randomUUID()}`,
      type: "onboard",
      title: `${name} joined ${team}`,
      detail: "Joined the shared team assistant.",
      nodeIds: [id],
      actor: name,
      executionMode: "replay",
      replayed: true,
      createdAt: stamp,
    });
  });
  return id;
}

export function joinTeam(input: { name: string; team: string }) {
  return { nodeId: registerTeamMember(input), snapshot: getTeamSnapshot() };
}

function recentNotes(messages: TeamSnapshot["messages"]): string {
  const recent = messages.filter((m) => m.role !== "brain").slice(-8);
  return recent.length
    ? `Recent team conversation:\n${recent.map((m) => `• ${m.author}: ${m.body}`).join("\n")}`
    : "There are no earlier team messages yet. I'll remember new messages in the shared team conversation.";
}

function deterministicReply(prompt: string, snap: TeamSnapshot): string {
  const q = prompt.toLowerCase();
  if (
    /^(remember\b|note\s*:|team note\s*:|handoff\s*:|handoff note\s*:|save (?:this )?(?:note|handoff)\b)/i.test(
      prompt.trim(),
    )
  ) {
    return "Saved to the persistent team conversation. Teammates can find it in recent notes or ask what changed.";
  }
  if (/who|member|joined|working on/.test(q) && !/block|stuck|change/.test(q))
    return snap.members.length
      ? `Team members (${snap.members.length}):\n${snap.members.map((m) => `• ${m.name} — ${m.owner}: ${m.task}`).join("\n")}`
      : "No team members have joined yet. Use the join action to create a shared team space.";
  if (/block|stuck|risk|issue/.test(q) && !/change|update/.test(q)) {
    const blockers = snap.members.filter((m) => /block|wait|input|stuck/i.test(m.task));
    const updates = snap.updates
      .filter((u) => /block|fail|risk|issue|question/i.test(`${u.title} ${u.detail}`))
      .slice(0, 5);
    return blockers.length || updates.length
      ? `Possible blockers from shared state:\n${[...blockers.map((m) => `• ${m.name}: ${m.task}`), ...updates.map((u) => `• ${u.title}: ${u.detail}`)].join("\n")}`
      : "No explicit blockers are recorded in the shared workspace.";
  }
  if (/remember|notes?|handoff|what did we say|conversation/.test(q)) {
    return recentNotes(snap.messages);
  }
  const updates = snap.updates
    .filter(
      (u) =>
        !(u.id.startsWith("chat-") && /^(what changed|who is blocked|who.s here)\??$/i.test(u.detail)),
    )
    .slice(0, 6);
  if (/change|update|happen|status|progress/.test(q))
    return updates.length
      ? `Recent shared updates:\n${updates.map((u) => `• ${u.title} — ${u.detail}`).join("\n")}`
      : "No shared activity has been recorded yet.";
  return `I’m the persistent team assistant. I can summarize recent changes, blockers, team members, or remembered notes.\n\nCurrent workspace: ${snap.projectName}. ${snap.members.length} member(s), ${snap.updates.length} recent updates.`;
}

function prepareTeamTurn(name: string, message: string, requestId?: string, nodeId?: string) {
  const key = requestId
    ? crypto.createHash("sha256").update(requestId).digest("hex").slice(0, 24)
    : crypto.randomUUID();
  const userMessageId = `cmsg-team-${key}`;
  function existingReply() {
    const prior = getChatMessage(userMessageId);
    if (prior) {
      if (prior.authorName !== name || prior.body !== message || prior.nodeId !== nodeId)
        throw Object.assign(new Error("This requestId has already been used."), { status: 409 });
      const reply =
        getChatMessage(`cmsg-team-reply-${key}`)?.body ||
        "Your message is already in the shared conversation.";
      return {
        reply,
        userMessageId,
        replyMessageId: `cmsg-team-reply-${key}`,
      };
    }
  }
  function save(reply: string, traceLabel: string) {
    const stamp = now(),
      replyMessageId = `cmsg-team-reply-${key}`;
    const human: Omit<ChatMessage, "replies"> = {
      id: userMessageId,
      spaceId: BRAIN_SPACE,
      authorType: "human",
      authorName: name,
      nodeId,
      body: message,
      mentions: [],
      createdAt: stamp,
    };
    const brain: Omit<ChatMessage, "replies"> = {
      id: replyMessageId,
      spaceId: BRAIN_SPACE,
      authorType: "brain",
      authorName: "Baton Team Assistant",
      agentKind: "brain",
      body: reply,
      mentions: [],
      traceLabel,
      createdAt: new Date(Date.parse(stamp) + 1).toISOString(),
    };
    runInTransaction(() => {
      ensureBrainSpace();
      saveChatMessage(human);
      saveChatMessage(brain);
    });
    return { reply, userMessageId, replyMessageId };
  }
  return { existingReply, save };
}

// Member sessions can contribute to this room. Their replies draw only on posts in this room.
export function postMemberChat(
  member: { id: string; name: string },
  message: string,
  requestId: string,
) {
  const turn = prepareTeamTurn(member.name, message, `member\0${member.id}\0${requestId}`, member.id);
  const existing = turn.existingReply();
  if (existing) return existing;
  const reply = /^(?:what are (?:our |the )?recent notes|recent notes|what did we say)\??$/i.test(message)
    ? recentNotes(getTeamMessages())
    : "Saved to the shared team conversation.";
  return turn.save(reply, "LOCAL REPLAY • team chat");
}

export async function chatWithTeam(input: {
  name: string;
  message: string;
  requestId?: string;
  mode?: ExecutionMode;
}): Promise<{ reply: string; snapshot: TeamSnapshot; userMessageId: string; replyMessageId: string }> {
  const name = redactMemberCredentials(requiredText(input?.name, "name", 80));
  const message = redactMemberCredentials(requiredText(input?.message, "message", 2000));
  if (input.mode && input.mode !== "live" && input.mode !== "replay")
    throw Object.assign(new Error("mode must be 'live' or 'replay'."), { status: 400 });
  const requestId =
    input.requestId === undefined ? undefined : requiredText(input.requestId, "requestId", 120);
  const turn = prepareTeamTurn(name, message, requestId);
  const existing = turn.existingReply();
  if (existing) return { ...existing, snapshot: getTeamSnapshot() };
  const mode: ExecutionMode = input.mode || "replay";
  const before = getTeamSnapshot();
  let reply = deterministicReply(message, before),
    traceLabel = "LOCAL REPLAY • shared workspace";
  if (mode === "live" && detectLlmStatus().configured) {
    try {
      const generated = await generateGroundedBrainReply(
        message,
        getGlobalContext(),
        listDomainNodes(),
        listOpenQuestions(),
        "live",
        {
          recentConversation: before.messages.map((m) => ({
            author: m.author,
            body: m.body,
            createdAt: m.createdAt,
          })),
          recentUpdates: before.updates.map((u) => ({
            title: u.title,
            detail: u.detail,
            actor: u.actor,
            createdAt: u.createdAt,
          })),
        },
      );
      reply = generated.reply;
      traceLabel = generated.traceLabel;
    } catch {
      // A provider outage must not discard a handoff or echo a provider error.
      traceLabel = "LOCAL REPLAY • provider unavailable";
    }
    // Another retry can have completed while this request awaited the provider.
    const concurrent = turn.existingReply();
    if (concurrent) return { ...concurrent, snapshot: getTeamSnapshot() };
  } else if (mode === "live") traceLabel = "LOCAL REPLAY • no provider configured";
  return { ...turn.save(reply, traceLabel), snapshot: getTeamSnapshot() };
}
