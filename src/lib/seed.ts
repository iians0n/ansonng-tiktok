import type {
  ActivityEvent,
  DomainNode,
  GlobalContext,
  PeerMessage,
  PresetPmRule,
} from "./types";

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

function minutesAgo(mins: number): string {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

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

export function createSeedNodes(
  profile: "real_repos" | "empty" = "real_repos"
): DomainNode[] {
  if (profile === "empty") {
    return [];
  }

  return [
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
