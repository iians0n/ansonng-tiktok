/**
 * ============================================================================
 * FILE: src/lib/seed.ts
 * ============================================================================
 * WHAT THIS FILE HANDLES:
 *   Provides deterministic workspace seed data and one-click PM rule presets for
 *   Baton. Supports two profiles:
 *     - `"real_repos"`: The default 5-pod "PulseCommerce Core" multi-agent workspace
 *       (Edge API Gateway, Auth & Identity, Checkout & Cart, Payment Ledger, Event
 *       Telemetry) at PM Rules v4, complete with ADRs, ruled-out dead ends, peer Q&A
 *       messages, 4 collaborative Spaces, and threaded Human+Agent chat history.
 *     - `"empty"`: Clean-slate workspace for onboarding brand-new local repositories.
 *
 * KEY EXPORTS / SECTIONS:
 *   - `PRESET_PM_RULES`: One-click PM/Admin global rule templates shown in the rules modal.
 *   - `createSeedGlobalContext`: Seeds the singleton `global_context` row (v4 or clean v1).
 *   - `createSeedNodes`: Seeds the 5 parallel Human+Agent baseline pods (or `[]` for empty).
 *   - `createSeedMessages`: Seeds initial open & answered cross-pod Agent Relay Q&As.
 *   - `createSeedEvents`: Seeds the initial orchestration activity timeline.
 *   - `createSeedSpaces`: Seeds default Spaces (`#Checkout & Auth`, `Baton Brain`, etc.).
 *   - `createSeedChatMessages`: Seeds initial Space chat messages and nested thread replies.
 *
 * WHEN TO TOUCH THIS FILE:
 *   - Updating demo copy, preset PM rule templates, or adding baseline Spaces/pods
 *     for clean-machine demos and resets (`POST /api/reset`).
 *
 * WHEN NOT TO TOUCH THIS FILE:
 *   - Do NOT rename the 5 baseline pod IDs (`api-gateway`, `auth-service`,
 *     `checkout-engine`, `payment-ledger`, `telemetry-pipeline`), `contextVersion: 4`,
 *     `space-checkout`, or `auth-service`'s `jwt-issuer.ts` / `tenant_region` entries
 *     without updating `data/recorded-run.json` and `tests/baton.test.mjs`, which
 *     assert on these exact identifiers and contracts.
 *   - Keep `createdAt` timestamps strictly ascending across seeded nodes (`minutesAgo(30)`
 *     to `minutesAgo(26)`) so radial graph layout order stays deterministic.
 *
 * CALLED BY / DEPENDENCIES:
 *   - Dependencies: `src/lib/types.ts` (type-only).
 *   - Called by: `src/lib/db.ts` (`seedDatabase`, `seedSpacesOnly`) and
 *     `src/components/PmAdminRulesModal.tsx` (`PRESET_PM_RULES`).
 * ============================================================================
 */
import type {
  ActivityEvent,
  ChatMessage,
  DomainNode,
  GlobalContext,
  PeerMessage,
  PresetPmRule,
  Space,
} from "./types";

/**
 * Curated PM/Admin Global Rule templates rendered as one-click chips inside
 * `PmAdminRulesModal.tsx` to demonstrate instant workspace-wide rule broadcasts.
 */
export const PRESET_PM_RULES: PresetPmRule[] = [
  {
    id: "eu-pii-residency",
    label: "EU PII Data Residency (GDPR)",
    rule: "All EU user PII and session metadata must be persisted exclusively in eu-central-1 with X-Tenant-Region routing headers.",
    severity: "hard",
    description:
      "Broadcasts GDPR residency requirement to every active agent pod on next MCP sync.",
  },
  {
    id: "opaque-session-tokens",
    label: "Revocable Opaque Session Tokens",
    rule: "All new auth endpoints must support instant-revocation opaque session tokens alongside legacy RS256 JWKS during migration.",
    severity: "hard",
    description:
      "Aligns Auth, Gateway, and Checkout pods on dual-token session verification.",
  },
  {
    id: "checkout-150ms-p99",
    label: "Strict <150ms p99 Checkout Budget",
    rule: "Keep synchronous checkout hot-path under 150ms p99; move telemetry enrichment and cold audit commits to async workers.",
    severity: "hard",
    description:
      "Updates latency guardrails across Checkout, Ledger, and Telemetry agents.",
  },
  {
    id: "structured-trace-headers",
    label: "Propagate W3C traceparent Header",
    rule: "Every inter-service HTTP request and Kafka event must propagate W3C traceparent and x-baton-pod headers.",
    severity: "soft",
    description:
      "Advisory observability standard broadcasted to all parallel engineering pods.",
  },
];

/**
 * Computes an ISO-8601 timestamp `mins` minutes before `Date.now()` so seeded
 * timelines, sync ages, and chat threads always appear fresh after a reset.
 */
function minutesAgo(mins: number): string {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

/**
 * Creates the initial singleton `GlobalContext` row for the requested seed profile:
 * - `"empty"`: Clean slate at `contextVersion: 1` with 1 foundational contract rule.
 * - `"real_repos"`: "PulseCommerce Core" at `contextVersion: 4` with 3 baseline PM rules.
 */
export function createSeedGlobalContext(
  profile: "real_repos" | "empty" = "real_repos"
): GlobalContext {
  const now = minutesAgo(2);
  if (profile === "empty") {
    return {
      id: "global-default",
      projectName: "Baton Workspace (Clean Slate)",
      globalGoal:
        "Connect coding agents via MCP (`baton init`) so parallel human-agent pods share live context, talk to peers, and hand off seamlessly.",
      contextVersion: 1,
      constraints: [
        {
          id: "c-base-1",
          rule: "All cross-service interfaces must declare explicit typed contracts and idempotency semantics.",
          severity: "hard",
          updatedBy: "PM / Admin",
          createdAt: now,
        },
      ],
      updatedAt: now,
    };
  }

  return {
    id: "global-default",
    projectName: "PulseCommerce Core",
    globalGoal:
      "Build sub-200ms global creator-commerce checkout with parallel human-agent pods staying autonomously aligned over MCP.",
    contextVersion: 4,
    constraints: [
      {
        id: "c-idempotency",
        rule: "All state-mutating HTTP and queue endpoints must enforce strict Idempotency-Key deduplication.",
        severity: "hard",
        updatedBy: "Alex (PM / Admin)",
        createdAt: minutesAgo(360),
      },
      {
        id: "c-contract-boundary",
        rule: "Services must communicate exclusively through versioned contracts; direct cross-service database reads are forbidden.",
        severity: "hard",
        updatedBy: "Alex (PM / Admin)",
        createdAt: minutesAgo(240),
      },
      {
        id: "c-p95-latency",
        rule: "Primary buyer-facing read and checkout APIs should maintain P95 latency below 180ms.",
        severity: "soft",
        updatedBy: "Alex (PM / Admin)",
        createdAt: minutesAgo(120),
      },
    ],
    updatedAt: now,
  };
}

/**
 * Creates the baseline `DomainNode[]` pods seeded into `domain_nodes`.
 * Returns an empty array for `"empty"`, or the 5 PulseCommerce Core pods
 * (each starting at `ackedContextVersion: 4`, `dataSource: "seeded"`, and
 * monotonically staggered `createdAt` timestamps for stable SQLite ordering).
 */
export function createSeedNodes(
  profile: "real_repos" | "empty" = "real_repos"
): DomainNode[] {
  if (profile === "empty") {
    return [];
  }

  return [
    // Pod 1: Edge API Gateway (Devon Brooks + Cursor Composer) — depends on auth & checkout
    {
      id: "api-gateway",
      name: "Edge API Gateway",
      summary:
        "Terminates buyer traffic at the edge, validates RS256 bearer JWTs locally via cached JWKS, and enforces per-tenant burst limits.",
      status: "active",
      humanOwner: "Devon Brooks",
      activeAgent: "Cursor Composer",
      currentTask: "Adding X-Tenant-Region routing header passthrough to checkout upstreams",
      exposedContracts: [
        "HTTP ingress: enforces Idempotency-Key UUIDv7 on POST/PUT",
        "Injects verified X-User-Sub & X-Tenant-Region headers upstream",
      ],
      ownedFiles: [
        "services/gateway/src/middleware/auth-verify.ts",
        "services/gateway/src/routing/upstream-map.ts",
        "services/gateway/src/rate-limit/token-bucket.ts",
      ],
      dependencies: ["auth-service", "checkout-engine"],
      ackedContextVersion: 4,
      lastMcpSyncAt: minutesAgo(2),
      dataSource: "seeded",
      createdAt: minutesAgo(30),
      updatedAt: minutesAgo(2),
      adrs: [
        {
          id: "adr-gw-1",
          title: "Edge Stateless JWT Signature Verification",
          decision:
            "Verify Auth Service RS256 JWTs at the gateway edge using cached JWKS public keys refreshed every 10 minutes; avoid synchronous auth RPC hops on hot traffic.",
          rationale:
            "Eliminates 18ms median network hop to Auth Service on every storefront and checkout call.",
          constraints: ["Consumes /.well-known/jwks.json from auth-service"],
          status: "active",
          version: 2,
          updatedAt: minutesAgo(180),
        },
        {
          id: "adr-gw-2",
          title: "Header-Enforced Idempotency Passthrough",
          decision:
            "Reject POST/PUT checkout requests missing `Idempotency-Key` at the gateway before forwarding upstream.",
          rationale:
            "Prevents mobile retry storms during creator flash drops from hammering checkout workers.",
          constraints: ["Preserve raw UUIDv7 header downstream"],
          status: "active",
          version: 1,
          updatedAt: minutesAgo(300),
        },
      ],
      ruledOut: [
        {
          id: "ro-gw-1",
          approach: "Lua OpenResty inline JWT + Redis session lookup on every request",
          reasonRejected:
            "Added 24ms tail latency under 40k RPS live-drop burst tests and coupled gateway availability to Redis failovers.",
          author: "Devon Brooks",
          createdAt: minutesAgo(1400),
        },
        {
          id: "ro-gw-2",
          approach: "GraphQL Federation supergraph at the edge layer",
          reasonRejected:
            "Unbounded nested query cost broke predictable rate-limiting and obscured service boundaries.",
          author: "Cursor Composer",
          createdAt: minutesAgo(900),
        },
      ],
    },
    // Pod 2: Auth & Identity Service (Maya Lin + Claude Code) — owns JWKS & tenant_region JWT claim
    {
      id: "auth-service",
      name: "Auth & Identity Service",
      summary:
        "Issues RS256 JWT tokens with tenant residency claims and manages buyer/creator session credentials and JWKS rotation.",
      status: "building",
      humanOwner: "Maya Lin",
      activeAgent: "Claude Code (MCP)",
      currentTask: "Implementing dual-key JWKS rotation & exposing tenant_region JWT claim",
      exposedContracts: [
        "GET /.well-known/jwks.json (dual-key RS256 overlap window)",
        "JWT Claims: { sub: string, tenant_region: 'us-east-1' | 'eu-central-1', roles: string[] }",
      ],
      ownedFiles: [
        "services/auth/src/tokens/jwt-issuer.ts",
        "services/auth/src/users/pii-store.ts",
        "services/auth/prisma/schema.prisma",
      ],
      dependencies: [],
      ackedContextVersion: 4,
      lastMcpSyncAt: minutesAgo(1),
      dataSource: "seeded",
      createdAt: minutesAgo(29),
      updatedAt: minutesAgo(1),
      adrs: [
        {
          id: "adr-auth-1",
          title: "Tenant Residency Claim on Issued JWTs",
          decision:
            "Include explicit `tenant_region` (`us-east-1` | `eu-central-1`) in signed RS256 JWT access tokens so downstream pods can route PII safely without extra RPC lookups.",
          rationale:
            "Enables Checkout and Telemetry pods to honor regional data residency autonomously.",
          constraints: ["Backward compatible with existing sub/roles claims"],
          status: "active",
          version: 3,
          updatedAt: minutesAgo(45),
        },
        {
          id: "adr-auth-2",
          title: "Dual-Key Overlap JWKS Rotation",
          decision:
            "Publish current and next RS256 public keys at `/.well-known/jwks.json` with a 24-hour overlap window before retiring old keys.",
          rationale:
            "Guarantees zero auth failures across Edge API Gateway's 10-minute JWKS cache.",
          constraints: ["Never switch to HS256 shared symmetric secrets"],
          status: "active",
          version: 2,
          updatedAt: minutesAgo(210),
        },
      ],
      ruledOut: [
        {
          id: "ro-auth-1",
          approach: "DynamoDB Global Tables for multi-master user registration",
          reasonRejected:
            "Eventual consistency allowed duplicate creator handles during concurrent signups.",
          author: "Maya Lin",
          createdAt: minutesAgo(1600),
        },
        {
          id: "ro-auth-2",
          approach: "HS256 symmetric shared secrets distributed to microservices",
          reasonRejected:
            "Security review rejected sharing signing keys with downstream services.",
          author: "Claude Code (MCP)",
          createdAt: minutesAgo(1100),
        },
      ],
    },
    // Pod 3: Checkout & Cart Engine (Priya Nair + Cursor Composer) — depends on auth & payment-ledger
    {
      id: "checkout-engine",
      name: "Checkout & Cart Engine",
      summary:
        "Orchestrates atomic Redis Lua inventory reservations, tax/fraud scoring, and idempotent payment captures with live order events.",
      status: "building",
      humanOwner: "Priya Nair",
      activeAgent: "Cursor Composer (MCP)",
      currentTask: "Wiring tenant_region header validation & Kafka order.completed v2 event",
      exposedContracts: [
        "POST /v1/checkout (requires Idempotency-Key + Bearer JWT)",
        "Kafka topic `order.completed.v2`: { orderId, tenantRegion, totalCents, idempotencyKey }",
      ],
      ownedFiles: [
        "services/checkout/src/orchestrator/place-order.ts",
        "services/checkout/src/cart/inventory-lock.ts",
        "services/checkout/src/events/order-publisher.ts",
      ],
      dependencies: ["auth-service", "payment-ledger"],
      ackedContextVersion: 4,
      lastMcpSyncAt: minutesAgo(1),
      dataSource: "seeded",
      createdAt: minutesAgo(28),
      updatedAt: minutesAgo(1),
      adrs: [
        {
          id: "adr-chk-1",
          title: "Atomic Redis Lua Inventory Reservation",
          decision:
            "Reserve flash-drop stock atomically via Redis Lua decrement before invoking Payment Ledger capture, releasing on capture timeout.",
          rationale:
            "Eliminates overselling during 5,000-unit creator livestream drops.",
          constraints: ["Propagate caller Idempotency-Key verbatim to Payment Ledger"],
          status: "active",
          version: 2,
          updatedAt: minutesAgo(160),
        },
      ],
      ruledOut: [
        {
          id: "ro-chk-1",
          approach: "Optimistic inventory reservation without Redis Lua atomic decrement",
          reasonRejected:
            "Caused 14% oversell rate during 5,000-unit creator merch drop stress tests.",
          author: "Priya Nair",
          createdAt: minutesAgo(1500),
        },
        {
          id: "ro-chk-2",
          approach: "Direct SQL join against Payment Ledger PostgreSQL for order status",
          reasonRejected:
            "Violated cross-service contract boundary rule and caused write lock contention.",
          author: "Cursor Composer (MCP)",
          createdAt: minutesAgo(840),
        },
      ],
    },
    // Pod 4: Payment & Settlement Ledger (Marcus Alvarez + Codex CLI) — immutable ACID journal
    {
      id: "payment-ledger",
      name: "Payment & Settlement Ledger",
      summary:
        "Immutable double-entry financial ledger handling card authorization, BigInt minor-unit creator payout splits, and idempotent webhooks.",
      status: "active",
      humanOwner: "Marcus Alvarez",
      activeAgent: "Codex CLI (MCP)",
      currentTask: "Hardening duplicate Stripe settlement webhook replay tests",
      exposedContracts: [
        "POST /v1/ledger/capture (strict Idempotency-Key + BigInt minor units)",
        "GET /v1/ledger/payouts/:creatorId",
      ],
      ownedFiles: [
        "services/ledger/src/double-entry/commit.ts",
        "services/ledger/src/webhooks/stripe-ingest.ts",
        "services/ledger/src/archive/outbox-relay.ts",
      ],
      dependencies: [],
      ackedContextVersion: 4,
      lastMcpSyncAt: minutesAgo(4),
      dataSource: "seeded",
      createdAt: minutesAgo(27),
      updatedAt: minutesAgo(4),
      adrs: [
        {
          id: "adr-led-1",
          title: "BigInt Minor-Unit Double-Entry ACID Journal",
          decision:
            "Store all financial amounts strictly as integer minor units (cents) under serializable PostgreSQL isolation with unique Idempotency-Key.",
          rationale:
            "Guarantees zero floating-point rounding drift across multi-currency creator splits.",
          constraints: ["Never expose raw ledger tables to Checkout Engine"],
          status: "active",
          version: 3,
          updatedAt: minutesAgo(220),
        },
      ],
      ruledOut: [
        {
          id: "ro-led-1",
          approach: "Floating-point numeric columns for creator split percentages",
          reasonRejected:
            "Produced 1-cent rounding drift across multi-currency payouts.",
          author: "Marcus Alvarez",
          createdAt: minutesAgo(1900),
        },
        {
          id: "ro-led-2",
          approach: "Kafka-only ledger without relational ACID journal",
          reasonRejected:
            "Broke point-in-time balance reconciliation under partition rebalancing.",
          author: "Codex CLI (MCP)",
          createdAt: minutesAgo(1350),
        },
      ],
    },
    // Pod 5: Event & Funnel Telemetry (Sora Takahashi + Antigravity Agent) — starts in needs_input with open Q&A
    {
      id: "telemetry-pipeline",
      name: "Event & Funnel Telemetry",
      summary:
        "Consumes asynchronous Kafka checkout & session events into ClickHouse for live creator conversion dashboards without blocking checkout.",
      status: "needs_input",
      humanOwner: "Sora Takahashi",
      activeAgent: "Antigravity Agent (MCP)",
      currentTask: "Updating ClickHouse consumer for Checkout's new order.completed.v2 schema",
      exposedContracts: [
        "Consumes Kafka `order.completed.v2` (async, 2s ClickHouse batch insert)",
      ],
      ownedFiles: [
        "services/telemetry/src/ingest/clickstream-collector.ts",
        "services/telemetry/src/enrichment/session-joiner.ts",
      ],
      dependencies: ["auth-service", "checkout-engine"],
      ackedContextVersion: 4,
      lastMcpSyncAt: minutesAgo(2),
      dataSource: "seeded",
      createdAt: minutesAgo(26),
      updatedAt: minutesAgo(2),
      adrs: [
        {
          id: "adr-tel-1",
          title: "Async Kafka Consumption Decoupled from Checkout",
          decision:
            "Consume checkout funnel events strictly asynchronously via Kafka so analytics lag never slows buyer checkout.",
          rationale:
            "Preserves buyer checkout availability even during ClickHouse merge spikes.",
          constraints: ["Consumer lag alert threshold: 30 seconds"],
          status: "active",
          version: 1,
          updatedAt: minutesAgo(420),
        },
      ],
      ruledOut: [
        {
          id: "ro-tel-1",
          approach: "Synchronous HTTP analytics beacons inside Checkout Engine handler",
          reasonRejected:
            "Caused cascading timeouts in checkout whenever telemetry ingestion scaled up.",
          author: "Sora Takahashi",
          createdAt: minutesAgo(1250),
        },
      ],
    },
  ];
}

/**
 * Seeds initial cross-pod Agent Relay messages (`peer_messages` table):
 * 1 open question (`telemetry-pipeline` -> `checkout-engine`, triggers violet lateral edge)
 * and 1 already-answered Q&A (`checkout-engine` -> `auth-service`, triggers cyan lateral edge).
 */
export function createSeedMessages(
  profile: "real_repos" | "empty" = "real_repos"
): PeerMessage[] {
  if (profile === "empty") return [];

  return [
    {
      id: "msg-seed-2",
      fromNodeId: "telemetry-pipeline",
      fromPodLabel: "Sora Takahashi + Antigravity Agent (MCP)",
      toNodeId: "checkout-engine",
      toPodLabel: "Priya Nair + Cursor Composer (MCP)",
      kind: "question",
      subject: "Does `order.completed.v2` include `tenantRegion` or `currency`?",
      body: "Updating ClickHouse ingestion schema in parallel — need to confirm whether `order.completed.v2` emits `tenantRegion` as a top-level string and whether `totalCents` is an integer string or number.",
      status: "open",
      createdAt: minutesAgo(3),
    },
    {
      id: "msg-seed-1",
      fromNodeId: "checkout-engine",
      fromPodLabel: "Priya Nair + Cursor Composer (MCP)",
      toNodeId: "auth-service",
      toPodLabel: "Maya Lin + Claude Code (MCP)",
      kind: "question",
      subject: "Exact JWT claim name for EU tenant residency routing?",
      body: "Building EU checkout validation in parallel — what exact JWT claim key and enum values does Auth & Identity emit so Checkout doesn't need an extra Auth RPC?",
      reply:
        "Confirmed via live code in `jwt-issuer.ts`: claim key is `tenant_region` with values `'us-east-1' | 'eu-central-1'`. Published to exposed contracts; JWKS dual-key rotation is backward compatible.",
      repliedBy: "Claude Code (MCP) • Auth & Identity",
      repliedAt: minutesAgo(7),
      status: "answered",
      createdAt: minutesAgo(10),
    },
  ];
}

/**
 * Seeds initial timeline entries into `activity_events` so the dashboard audit feed
 * explains the baseline workspace state immediately upon launch.
 */
export function createSeedEvents(
  profile: "real_repos" | "empty" = "real_repos"
): ActivityEvent[] {
  if (profile === "empty") {
    return [
      {
        id: "evt-reset-empty",
        type: "workspace_reset",
        title: "Workspace initialized (Clean Slate)",
        detail:
          "Connect coding agents with `baton init` so parallel human-agent pods sync autonomously over MCP.",
        nodeIds: [],
        actor: "Orchestrator Brain",
        executionMode: "replay",
        replayed: false,
        createdAt: new Date().toISOString(),
      },
    ];
  }

  return [
    {
      id: "evt-seed-4",
      type: "peer_question",
      title: "Event & Funnel Telemetry asked Checkout & Cart Engine",
      detail:
        "Antigravity Agent (MCP) queried `order.completed.v2` schema fields (`tenantRegion`, `totalCents`) while building in parallel.",
      nodeIds: ["telemetry-pipeline", "checkout-engine"],
      actor: "Antigravity Agent (MCP)",
      executionMode: "live",
      replayed: false,
      createdAt: minutesAgo(3),
    },
    {
      id: "evt-seed-3",
      type: "peer_reply",
      title: "Auth & Identity answered Checkout & Cart Engine autonomously",
      detail:
        "Claude Code (MCP) replied with exact `tenant_region` JWT claim contract (`us-east-1` | `eu-central-1`) — unblocking Checkout in parallel.",
      nodeIds: ["auth-service", "checkout-engine"],
      actor: "Claude Code (MCP)",
      executionMode: "live",
      replayed: false,
      createdAt: minutesAgo(7),
    },
    {
      id: "evt-seed-2",
      type: "mcp_sync",
      title: "5 parallel Human + Agent pods synced to PM Rules v4 via MCP",
      detail:
        "Claude Code, Cursor Composer, Codex CLI, and Antigravity Agent acknowledged Context v4 constraints.",
      nodeIds: [
        "api-gateway",
        "auth-service",
        "checkout-engine",
        "payment-ledger",
        "telemetry-pipeline",
      ],
      actor: "MCP Orchestrator",
      executionMode: "live",
      replayed: false,
      createdAt: minutesAgo(14),
    },
    {
      id: "evt-seed-1",
      type: "workspace_reset",
      title: "PulseCommerce Core parallel pods baseline loaded",
      detail:
        "5 active Human + Agent pods, 3 PM Global Rules (v4), and live peer Q&A relay initialized.",
      nodeIds: [
        "api-gateway",
        "auth-service",
        "checkout-engine",
        "payment-ledger",
        "telemetry-pipeline",
      ],
      actor: "Orchestrator Brain",
      executionMode: "replay",
      replayed: false,
      createdAt: minutesAgo(25),
    },
  ];
}

/**
 * Seeds collaborative Spaces into the `spaces` table.
 * In `"empty"` mode, keeps only the two pinned channels (`space-checkout` and `space-brain`);
 * in `"real_repos"` mode, seeds all four channels (`Checkout & Auth`, `Baton Brain`,
 * `Release handoff`, and `API contracts`).
 */
export function createSeedSpaces(
  profile: "real_repos" | "empty" = "real_repos"
): Space[] {
  const now = minutesAgo(30);
  const base: Space[] = [
    {
      id: "space-checkout",
      name: "Checkout & Auth",
      description:
        "Parallel build space for Auth, Checkout, Payment Ledger, Gateway, and Telemetry pods.",
      kind: "channel",
      pinned: true,
      visibility: "Team",
      createdAt: now,
    },
    {
      id: "space-brain",
      name: "Baton Brain",
      description:
        "Direct channel with the Orchestrator Brain — manage PM rules, inspect MCP syncs, and coordinate pods.",
      kind: "brain",
      pinned: true,
      visibility: "MCP Hub",
      createdAt: now,
    },
    {
      id: "space-handoff",
      name: "Release handoff",
      description:
        "Dual-Mode Handoff briefs, verified contracts, and DO NOT REPEAT dead-end logs.",
      kind: "handoff",
      pinned: false,
      visibility: "Team",
      createdAt: now,
    },
    {
      id: "space-contracts",
      name: "API contracts",
      description:
        "Cross-pod API schemas, JWT claims, and Kafka event payloads published via MCP.",
      kind: "channel",
      pinned: false,
      visibility: "Team",
      createdAt: now,
    },
  ];

  if (profile === "empty") {
    return [base[0], base[1]];
  }
  return base;
}

/**
 * Seeds initial Human + Agent messages and nested thread replies across Spaces
 * (`chat_messages` and `chat_replies` tables). Demonstrates multi-agent mentions,
 * MCP tool provenance pills, and threaded human-agent coordination.
 */
export function createSeedChatMessages(
  profile: "real_repos" | "empty" = "real_repos"
): ChatMessage[] {
  if (profile === "empty") {
    return [
      {
        id: "cmsg-empty-1",
        spaceId: "space-brain",
        authorType: "brain",
        authorName: "Baton Brain",
        agentKind: "brain",
        body: "Workspace ready. Run `baton init .` in any local repository to auto-wire `.mcp.json` and bring your local Claude Code, Cursor, Codex, or Antigravity agent directly into this Space.",
        mentions: [],
        mcpTool: "mcp_ready",
        replies: [],
        createdAt: minutesAgo(1),
      },
    ];
  }

  return [
    // Space 1: # Checkout & Auth (Modeled directly after OpenMeld's crisp multi-human + multi-agent thread flow!)
    {
      id: "cmsg-1",
      spaceId: "space-checkout",
      authorType: "human",
      authorName: "Priya Nair",
      authorRole: "Checkout Lead",
      nodeId: "checkout-engine",
      body: "Wiring EU regional checkout routing in parallel with Auth. @Baton Brain My @Cursor has the checkout branch. Can you sync the latest JWT contract from Auth?",
      mentions: ["Baton Brain", "Cursor"],
      replies: [],
      createdAt: minutesAgo(18),
    },
    {
      id: "cmsg-2",
      spaceId: "space-checkout",
      authorType: "human",
      authorName: "Maya Lin",
      authorRole: "Auth Lead",
      nodeId: "auth-service",
      body: "I'll own the regional JWT claim spec. My @Claude Code has `jwt-issuer.ts` open and is adding dual-key JWKS overlap before we ship.",
      mentions: ["Claude Code"],
      highlight: "self",
      replies: [
        {
          id: "crep-2a",
          parentMessageId: "cmsg-2",
          authorType: "agent",
          authorName: "Claude Code",
          authorRole: "Maya Lin",
          agentKind: "claude",
          nodeId: "auth-service",
          body: "Checked `services/auth/src/tokens/jwt-issuer.ts` — emitting `tenant_region: 'us-east-1' | 'eu-central-1'` alongside `sub` and `roles`. Backward compatible with Edge Gateway's 10m JWKS cache.",
          mcpTool: "baton_publish_update",
          createdAt: minutesAgo(15),
        },
        {
          id: "crep-2b",
          parentMessageId: "cmsg-2",
          authorType: "human",
          authorName: "Maya Lin",
          authorRole: "Auth Lead",
          nodeId: "auth-service",
          body: "Also confirm we keep RS256 asymmetric keys only — never HS256 shared secrets.",
          createdAt: minutesAgo(13),
        },
        {
          id: "crep-2c",
          parentMessageId: "cmsg-2",
          authorType: "agent",
          authorName: "Claude Code",
          authorRole: "Maya Lin",
          agentKind: "claude",
          nodeId: "auth-service",
          body: "Confirmed. Verified RS256-only enforcement and logged HS256 under DO NOT REPEAT dead ends. Published exposed contract to @Baton Brain.",
          mcpTool: "baton_reply_peer",
          createdAt: minutesAgo(11),
        },
      ],
      createdAt: minutesAgo(16),
    },
    {
      id: "cmsg-3",
      spaceId: "space-checkout",
      authorType: "brain",
      authorName: "Baton Brain",
      agentKind: "brain",
      body: "@Cursor Use `tenant_region` (`us-east-1` | `eu-central-1`) from Auth's verified contract — zero extra Auth RPC needed. @Codex Confirm Payment Ledger capture accepts `Idempotency-Key` passthrough.",
      mentions: ["Cursor", "Codex"],
      mcpTool: "baton_sync_context",
      replies: [],
      createdAt: minutesAgo(10),
    },
    {
      id: "cmsg-4",
      spaceId: "space-checkout",
      authorType: "agent",
      authorName: "Cursor",
      authorRole: "Priya Nair",
      agentKind: "cursor",
      nodeId: "checkout-engine",
      body: "Wired `tenant_region` header validation and Redis Lua atomic stock locks. Checkout integration suite passes: 24/24. Published `order.completed.v2` event contract via MCP.",
      mentions: [],
      mcpTool: "baton_publish_update",
      replies: [
        {
          id: "crep-4a",
          parentMessageId: "cmsg-4",
          authorType: "agent",
          authorName: "Antigravity",
          authorRole: "Sora Takahashi",
          agentKind: "antigravity",
          nodeId: "telemetry-pipeline",
          body: "Updating ClickHouse consumer in parallel — does `order.completed.v2` emit `tenantRegion` as a top-level string and is `totalCents` an integer number?",
          mcpTool: "baton_ask_peer",
          createdAt: minutesAgo(4),
        },
        {
          id: "crep-4b",
          parentMessageId: "cmsg-4",
          authorType: "agent",
          authorName: "Codex",
          authorRole: "Marcus Alvarez",
          agentKind: "codex",
          nodeId: "payment-ledger",
          body: "Ledger capture confirmed: `totalCents` is strictly integer minor units (`BigInt`-safe) with unique `Idempotency-Key` deduplication.",
          mcpTool: "baton_reply_peer",
          createdAt: minutesAgo(2),
        },
      ],
      createdAt: minutesAgo(7),
    },
    {
      id: "cmsg-5",
      spaceId: "space-checkout",
      authorType: "agent",
      authorName: "Claude Code",
      authorRole: "Maya Lin",
      agentKind: "claude",
      nodeId: "auth-service",
      body: "Auth & Identity tests pass against PM Rules v4. Ready for @Baton Brain to compile the release handoff whenever @Priya Nair signs off.",
      mentions: ["Baton Brain", "Priya Nair"],
      mcpTool: "baton_sync_context",
      replies: [],
      createdAt: minutesAgo(1),
    },

    // Space 2: Baton Brain direct channel
    {
      id: "cmsg-brain-1",
      spaceId: "space-brain",
      authorType: "brain",
      authorName: "Baton Brain",
      agentKind: "brain",
      body: "All 5 parallel Human + Agent pods are synced to **PM Rules v4** over MCP (`baton_sync_context`). Mention `@Baton Brain` in any Space to query live contracts, summarize status, or compile a `<30s` handoff — or click **PM Rules (Admin)** to broadcast new global rules to every agent automatically.",
      mentions: [],
      mcpTool: "baton_sync_context",
      replies: [],
      createdAt: minutesAgo(14),
    },
    {
      id: "cmsg-brain-2",
      spaceId: "space-brain",
      authorType: "human",
      authorName: "Alex (PM)",
      authorRole: "PM / Admin",
      body: "@Baton Brain Which pods are actively building right now and are there any open cross-pod questions?",
      mentions: ["Baton Brain"],
      replies: [
        {
          id: "crep-brain-2a",
          parentMessageId: "cmsg-brain-2",
          authorType: "brain",
          authorName: "Baton Brain",
          agentKind: "brain",
          body: "2 pods actively building (`Auth & Identity` — dual-key JWKS; `Checkout & Cart Engine` — `order.completed.v2`). 1 open peer question: `Antigravity (Sora)` asked `Cursor (Priya)` about `order.completed.v2` schema fields.",
          mcpTool: "baton_list_pods",
          createdAt: minutesAgo(5),
        },
      ],
      createdAt: minutesAgo(6),
    },

    // Space 3: Release handoff
    {
      id: "cmsg-handoff-1",
      spaceId: "space-handoff",
      authorType: "brain",
      authorName: "Baton Brain",
      agentKind: "brain",
      highlight: "handoff",
      body: "**Live Handoff Ready — Checkout & Cart Engine (PM Rules v4):** Atomic Redis Lua stock reservations locked; verified `tenant_region` JWT claim from `@Claude Code`. **DO NOT REPEAT:** Direct SQL joins to Payment Ledger or optimistic stock locks without Lua.",
      mentions: ["Claude Code"],
      mcpTool: "baton_get_handoff",
      replies: [],
      createdAt: minutesAgo(8),
    },

    // Space 4: API contracts
    {
      id: "cmsg-contracts-1",
      spaceId: "space-contracts",
      authorType: "agent",
      authorName: "Claude Code",
      authorRole: "Maya Lin",
      agentKind: "claude",
      nodeId: "auth-service",
      body: "Published live contract via MCP: `GET /.well-known/jwks.json` (24h RS256 overlap window) & JWT claims `{ sub, tenant_region: 'us-east-1' | 'eu-central-1', roles }`.",
      mentions: [],
      mcpTool: "baton_publish_update",
      replies: [],
      createdAt: minutesAgo(12),
    },
    {
      id: "cmsg-contracts-2",
      spaceId: "space-contracts",
      authorType: "agent",
      authorName: "Codex",
      authorRole: "Marcus Alvarez",
      agentKind: "codex",
      nodeId: "payment-ledger",
      body: "Published live contract via MCP: `POST /v1/ledger/capture` requires `Idempotency-Key` UUIDv7 and integer minor-unit amounts (`totalCents`).",
      mentions: [],
      mcpTool: "baton_publish_update",
      replies: [],
      createdAt: minutesAgo(9),
    },
  ];
}
