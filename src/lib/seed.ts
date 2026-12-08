import type {
  ActivityEvent,
  DomainNode,
  GlobalContext,
  PresetRequirementPivot,
} from "./types";

export const PRESET_REQUIREMENT_PIVOTS: PresetRequirementPivot[] = [
  {
    id: "eu-pii-residency",
    label: "EU PII Data Residency (GDPR)",
    rule: "All PII and session telemetry must remain strictly within EU regions (eu-central-1) with zero cross-Atlantic replication.",
    severity: "hard",
    description:
      "Invalidates US-East PII storage in Auth & Identity and cross-region clickstream ingestion in Telemetry.",
  },
  {
    id: "opaque-session-tokens",
    label: "Revocable Opaque Session Tokens",
    rule: "Deprecate long-lived stateless JWT bearer tokens; mandate instant-revocation opaque session tokens with <5ms edge validation.",
    severity: "hard",
    description:
      "Invalidates stateless RS256 JWT issuance in Auth & Identity and zero-RPC signature checks in Edge API Gateway.",
  },
  {
    id: "checkout-150ms-p99",
    label: "Strict <150ms p99 Checkout Budget",
    rule: "Enforce strict <150ms p99 synchronous checkout latency; all non-blocking ledger archival and fraud enrichment must move off the hot path.",
    severity: "hard",
    description:
      "Invalidates synchronous multi-hop checkout orchestration and blocking cold-archive ledger commits.",
  },
  {
    id: "pci-vault-isolation",
    label: "PCI-DSS Level 1 Vault Isolation",
    rule: "Zero raw billing addresses, BIN metadata, or payment instrument fields may traverse services outside the isolated Payment Vault.",
    severity: "hard",
    description:
      "Invalidates Checkout Engine's inline billing-card caching and Ledger's unredacted webhook payload storage.",
  },
];

function minutesAgo(mins: number): string {
  return new Date(Date.now() - mins * 60_000).toISOString();
}

export function createSeedGlobalContext(
  profile: "real_repos" | "empty" = "real_repos"
): GlobalContext {
  const now = minutesAgo(5);
  if (profile === "empty") {
    return {
      id: "global-default",
      projectName: "Baton Workspace (Clean Slate)",
      globalGoal:
        "Onboard repositories with `npm run join -- <repo-path>` to construct a live architectural intent graph.",
      contextVersion: 1,
      constraints: [
        {
          id: "c-base-1",
          rule: "All cross-service interfaces must declare explicit typed contracts and idempotency semantics.",
          severity: "hard",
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
      "Deliver sub-200ms global creator-commerce checkout with strict contract boundaries, zero silent drift across human-agent pods, and deterministic auditability.",
    contextVersion: 4,
    constraints: [
      {
        id: "c-idempotency",
        rule: "All state-mutating HTTP and queue endpoints must enforce strict Idempotency-Key deduplication.",
        severity: "hard",
        createdAt: minutesAgo(360),
      },
      {
        id: "c-contract-boundary",
        rule: "Services must communicate exclusively through versioned contracts; direct cross-service database reads are forbidden.",
        severity: "hard",
        createdAt: minutesAgo(240),
      },
      {
        id: "c-p95-latency",
        rule: "Primary buyer-facing read and checkout APIs should maintain P95 latency below 180ms.",
        severity: "soft",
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
        "Terminates buyer traffic at the edge, validates RS256 bearer JWTs locally without auth RPC round-trips, and enforces per-tenant rate limits.",
      status: "synced",
      humanOwner: "Devon Brooks",
      activeAgent: "Cursor Composer",
      ownedFiles: [
        "services/gateway/src/middleware/auth-verify.ts",
        "services/gateway/src/routing/upstream-map.ts",
        "services/gateway/src/rate-limit/token-bucket.ts",
      ],
      dependencies: ["auth-service", "checkout-engine"],
      contextVersion: 4,
      dataSource: "seeded",
      createdAt: minutesAgo(30),
      updatedAt: minutesAgo(22),
      adrs: [
        {
          id: "adr-gw-1",
          title: "Edge Stateless JWT Signature Verification",
          decision:
            "Verify Auth Service RS256 JWTs at the gateway edge using cached JWKS public keys refreshed every 10 minutes; never make synchronous auth RPCs on hot requests.",
          rationale:
            "Eliminates 18ms median network hop to Auth Service on every storefront and checkout API call.",
          constraints: [
            "Requires Auth Service JWKS endpoint compatibility",
            "Max token revocation lag accepted at 15 minutes",
          ],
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
            "Prevents mobile retry storms during flash live-stream drops from hammering downstream checkout workers.",
          constraints: ["Must preserve raw UUIDv7 header downstream"],
          status: "active",
          version: 1,
          updatedAt: minutesAgo(300),
        },
      ],
      ruledOut: [
        {
          id: "ro-gw-1",
          approach:
            "Lua OpenResty inline JWT + Redis session lookup on every request",
          reasonRejected:
            "Added 24ms tail latency under 40k RPS live-drop burst tests and coupled gateway availability to Redis primary failovers.",
          author: "Devon Brooks",
          createdAt: minutesAgo(1400),
        },
        {
          id: "ro-gw-2",
          approach: "GraphQL Federation supergraph at the edge layer",
          reasonRejected:
            "Unbounded nested query cost broke predictable rate-limiting and obscured upstream service ownership boundaries.",
          author: "Cursor Composer",
          createdAt: minutesAgo(900),
        },
      ],
      latestSnapshot: {
        repoName: "pulse-edge-gateway",
        owner: "Devon Brooks",
        branch: "main",
        directoryTree: [
          "package.json",
          "README.md",
          "src/index.ts",
          "src/middleware/auth-verify.ts",
          "src/middleware/idempotency.ts",
          "src/routing/upstream-map.ts",
          "src/rate-limit/token-bucket.ts",
        ],
        manifests: {
          "package.json": JSON.stringify(
            {
              name: "@pulse/edge-gateway",
              version: "2.4.1",
              dependencies: {
                fastify: "^5.1.0",
                jose: "^5.9.6",
                ioredis: "^5.4.1",
              },
            },
            null,
            2
          ),
        },
        docs: [
          {
            filename: "README.md",
            content:
              "# Pulse Edge Gateway\nHandles ingress routing, JWKS JWT verification, and Idempotency-Key enforcement for PulseCommerce.",
          },
        ],
        intentComments: [
          {
            file: "src/middleware/auth-verify.ts",
            line: 14,
            tag: "@intent",
            text: "Verify RS256 JWT strictly offline via cached JWKS to keep edge overhead <3ms.",
          },
          {
            file: "src/middleware/idempotency.ts",
            line: 9,
            tag: "@contract",
            text: "Require Idempotency-Key header on all mutating checkout routes.",
          },
        ],
        recentCommits: [
          {
            hash: "a91f3c2",
            message:
              "feat(jwks): add background key rotation with stale-while-revalidate",
            date: minutesAgo(420),
          },
          {
            hash: "4d2b81e",
            message: "chore(rate-limit): tighten flash-sale burst window to 250ms",
            date: minutesAgo(1200),
          },
        ],
        capturedAt: minutesAgo(22),
      },
    },
    {
      id: "auth-service",
      name: "Auth & Identity Service",
      summary:
        "Issues stateless 24h RS256 JWT bearer tokens and persists user PII, emails, and login session metadata in a centralized US-East PostgreSQL cluster.",
      status: "synced",
      humanOwner: "Maya Lin",
      activeAgent: "Claude Code (Local)",
      ownedFiles: [
        "services/auth/src/tokens/jwt-issuer.ts",
        "services/auth/src/users/pii-store.ts",
        "services/auth/prisma/schema.prisma",
      ],
      dependencies: [],
      contextVersion: 4,
      dataSource: "seeded",
      createdAt: minutesAgo(29),
      updatedAt: minutesAgo(18),
      adrs: [
        {
          id: "adr-auth-1",
          title: "Centralized US-East User PII & Session Store",
          decision:
            "Persist all global user identities, email/phone PII, IP audit logs, and device sessions in a single multi-AZ PostgreSQL primary in `us-east-1` with async read replicas.",
          rationale:
            "Simplifies unique email/handle enforcement across creator storefronts without distributed two-phase commits.",
          constraints: [
            "Encrypted at rest via KMS",
            "Cross-region read replicas receive full user table replication",
          ],
          status: "active",
          version: 3,
          updatedAt: minutesAgo(210),
        },
        {
          id: "adr-auth-2",
          title: "Stateless RS256 Bearer JWT Issuance (24h TTL)",
          decision:
            "Issue signed RS256 JWT access tokens carrying `sub`, `region`, and `roles` claims with a 24-hour TTL and expose public keys via `/.well-known/jwks.json`.",
          rationale:
            "Allows Edge API Gateway and Checkout Engine to validate caller identity independently without synchronous session DB hits.",
          constraints: [
            "No per-request revocation check on access tokens",
            "Signing key rotates every 30 days",
          ],
          status: "active",
          version: 2,
          updatedAt: minutesAgo(360),
        },
      ],
      ruledOut: [
        {
          id: "ro-auth-1",
          approach: "DynamoDB Global Tables for multi-master user registration",
          reasonRejected:
            "Eventual consistency allowed duplicate creator handles during concurrent signups, breaking unique storefront URLs.",
          author: "Maya Lin",
          createdAt: minutesAgo(1600),
        },
        {
          id: "ro-auth-2",
          approach: "HS256 symmetric shared secrets distributed to microservices",
          reasonRejected:
            "Security review rejected sharing signing keys with downstream services; compromise of any edge node would allow token forgery.",
          author: "Claude Code (Local)",
          createdAt: minutesAgo(1100),
        },
      ],
      latestSnapshot: {
        repoName: "pulse-auth-identity",
        owner: "Maya Lin",
        branch: "main",
        directoryTree: [
          "package.json",
          "README.md",
          "prisma/schema.prisma",
          "src/tokens/jwt-issuer.ts",
          "src/tokens/jwks-controller.ts",
          "src/users/pii-store.ts",
        ],
        manifests: {
          "package.json": JSON.stringify(
            {
              name: "@pulse/auth-identity",
              version: "3.1.0",
              dependencies: {
                "@prisma/client": "^6.1.0",
                jose: "^5.9.6",
                argon2: "^0.41.1",
              },
            },
            null,
            2
          ),
        },
        docs: [
          {
            filename: "README.md",
            content:
              "# Pulse Auth & Identity\nManages creator & buyer credentials, US-East PostgreSQL PII records, and RS256 JWKS signing.",
          },
        ],
        intentComments: [
          {
            file: "src/users/pii-store.ts",
            line: 22,
            tag: "@intent",
            text: "Single primary in us-east-1 guarantees globally unique creator handles without 2PC.",
          },
          {
            file: "src/tokens/jwt-issuer.ts",
            line: 31,
            tag: "@constraint",
            text: "Never switch to HS256; edge nodes must only hold public JWKS material.",
          },
        ],
        recentCommits: [
          {
            hash: "e3b109a",
            message:
              "feat(jwks): add dual-key overlap window for zero-downtime key rotation",
            date: minutesAgo(380),
          },
          {
            hash: "9c7421d",
            message: "fix(pii): redact phone suffix in structured auth audit logs",
            date: minutesAgo(980),
          },
        ],
        capturedAt: minutesAgo(18),
      },
    },
    {
      id: "checkout-engine",
      name: "Checkout & Cart Engine",
      summary:
        "Orchestrates cart reservation, inline billing-profile hydration, real-time tax & fraud scoring, and synchronous payment settlement calls.",
      status: "synced",
      humanOwner: "Priya Nair",
      activeAgent: "Claude Code (Local)",
      ownedFiles: [
        "services/checkout/src/orchestrator/place-order.ts",
        "services/checkout/src/cart/inventory-lock.ts",
        "services/checkout/src/billing/card-cache.ts",
      ],
      dependencies: ["auth-service", "payment-ledger"],
      contextVersion: 4,
      dataSource: "seeded",
      createdAt: minutesAgo(28),
      updatedAt: minutesAgo(12),
      adrs: [
        {
          id: "adr-chk-1",
          title: "Synchronous Multi-Step Checkout Pipeline",
          decision:
            "Execute inventory lock, synchronous ML fraud enrichment, tax calculation, and Payment Ledger authorization sequentially within a single HTTP POST `/v1/checkout` request (current p99: 235ms).",
          rationale:
            "Returns final confirmed receipt immediately to mobile live-shopping clients without websocket state reconciliation.",
          constraints: [
            "Must propagate caller Idempotency-Key to Payment Ledger",
            "Total timeout capped at 800ms",
          ],
          status: "active",
          version: 2,
          updatedAt: minutesAgo(260),
        },
        {
          id: "adr-chk-2",
          title: "Short-Lived Redis Billing Profile & BIN Cache",
          decision:
            "Cache decrypted buyer billing address, last-4 card digits, and card BIN metadata in Checkout Redis for 15 minutes to accelerate 1-tap repeat purchases during creator livestreams.",
          rationale:
            "Reduces checkout form friction and cuts redundant calls to the payment processor by 62% during live drops.",
          constraints: ["TTL strictly <= 15 minutes", "Exclude CVV/CVC"],
          status: "active",
          version: 1,
          updatedAt: minutesAgo(480),
        },
      ],
      ruledOut: [
        {
          id: "ro-chk-1",
          approach:
            "Optimistic inventory reservation without Redis Lua atomic decrement",
          reasonRejected:
            "Caused 14% oversell rate during 5,000-unit creator merch drop stress tests.",
          author: "Priya Nair",
          createdAt: minutesAgo(1500),
        },
        {
          id: "ro-chk-2",
          approach:
            "Direct SQL join against Payment Ledger PostgreSQL for order status polling",
          reasonRejected:
            "Violated global cross-service contract boundary constraint and triggered lock contention on ledger writes.",
          author: "Claude Code (Local)",
          createdAt: minutesAgo(840),
        },
      ],
      latestSnapshot: {
        repoName: "pulse-checkout-engine",
        owner: "Priya Nair",
        branch: "main",
        directoryTree: [
          "package.json",
          "README.md",
          "src/orchestrator/place-order.ts",
          "src/cart/inventory-lock.ts",
          "src/billing/card-cache.ts",
        ],
        manifests: {
          "package.json": JSON.stringify(
            {
              name: "@pulse/checkout-engine",
              version: "1.9.4",
              dependencies: {
                express: "^4.21.2",
                ioredis: "^5.4.1",
                zod: "^3.24.1",
              },
            },
            null,
            2
          ),
        },
        docs: [
          {
            filename: "README.md",
            content:
              "# Pulse Checkout Engine\nCoordinates atomic inventory reservations, fraud/tax checks, and Payment Ledger commits.",
          },
        ],
        intentComments: [
          {
            file: "src/orchestrator/place-order.ts",
            line: 45,
            tag: "@intent",
            text: "Run fraud + tax + payment synchronously so mobile live-drop UI gets deterministic confirmation.",
          },
          {
            file: "src/cart/inventory-lock.ts",
            line: 12,
            tag: "@ruled-out",
            text: "Do not replace Lua atomic stock decrement with optimistic DB updates — failed under 5k flash drop.",
          },
        ],
        recentCommits: [
          {
            hash: "7f4d20c",
            message:
              "feat(checkout): attach Idempotency-Key propagation to ledger client",
            date: minutesAgo(510),
          },
        ],
        capturedAt: minutesAgo(12),
      },
    },
    {
      id: "payment-ledger",
      name: "Payment & Settlement Ledger",
      summary:
        "Double-entry financial ledger handling card authorization, creator payout splits, synchronous audit-archive commits, and raw processor webhook ingestion.",
      status: "synced",
      humanOwner: "Marcus Alvarez",
      activeAgent: "Codex CLI",
      ownedFiles: [
        "services/ledger/src/double-entry/commit.ts",
        "services/ledger/src/webhooks/stripe-ingest.ts",
        "services/ledger/src/archive/cold-writer.ts",
      ],
      dependencies: [],
      contextVersion: 4,
      dataSource: "seeded",
      createdAt: minutesAgo(27),
      updatedAt: minutesAgo(15),
      adrs: [
        {
          id: "adr-led-1",
          title: "Synchronous Dual-Write Cold Audit Commit on Capture",
          decision:
            "Write every double-entry ledger journal to both hot PostgreSQL and immutable S3 Object Lock audit storage synchronously before returning HTTP 200 to Checkout Engine (adds ~85ms p99).",
          rationale:
            "Guarantees zero audit-trail gap between financial capture and immutable compliance archive even on instant node crash.",
          constraints: [
            "Strictly serialized per merchant ledger account",
            "Enforces unique Idempotency-Key constraint",
          ],
          status: "active",
          version: 3,
          updatedAt: minutesAgo(220),
        },
        {
          id: "adr-led-2",
          title: "Full Processor Webhook & Billing Payload Retention",
          decision:
            "Store unredacted payment processor webhook JSON (including billing address and card BIN/fingerprint metadata) in the ledger webhook journal for 90-day chargeback dispute evidence.",
          rationale:
            "Speeds up automated friendly-fraud dispute submissions with complete acquirer metadata.",
          constraints: ["Access restricted to Ledger service role"],
          status: "active",
          version: 1,
          updatedAt: minutesAgo(560),
        },
      ],
      ruledOut: [
        {
          id: "ro-led-1",
          approach: "Floating-point numeric columns for creator split percentages",
          reasonRejected:
            "Produced 1-cent rounding drift across multi-currency creator payouts; strictly integer minor units (cents) only.",
          author: "Marcus Alvarez",
          createdAt: minutesAgo(1900),
        },
        {
          id: "ro-led-2",
          approach: "Kafka-only ledger without relational ACID journal",
          reasonRejected:
            "Made point-in-time balance reconciliation and idempotency checks fragile under partition rebalancing.",
          author: "Codex CLI",
          createdAt: minutesAgo(1350),
        },
      ],
      latestSnapshot: {
        repoName: "pulse-payment-ledger",
        owner: "Marcus Alvarez",
        branch: "main",
        directoryTree: [
          "package.json",
          "README.md",
          "src/double-entry/commit.ts",
          "src/webhooks/stripe-ingest.ts",
          "src/archive/cold-writer.ts",
        ],
        manifests: {
          "package.json": JSON.stringify(
            {
              name: "@pulse/payment-ledger",
              version: "4.2.0",
              dependencies: {
                pg: "^8.13.1",
                "@aws-sdk/client-s3": "^3.700.0",
              },
            },
            null,
            2
          ),
        },
        docs: [
          {
            filename: "README.md",
            content:
              "# Pulse Payment & Settlement Ledger\nImmutable double-entry ledger with synchronous S3 Object Lock journaling.",
          },
        ],
        intentComments: [
          {
            file: "src/double-entry/commit.ts",
            line: 18,
            tag: "@constraint",
            text: "All monetary amounts must be BigInt minor units; never use JS Number floats.",
          },
          {
            file: "src/archive/cold-writer.ts",
            line: 27,
            tag: "@intent",
            text: "Synchronous S3 Object Lock write guarantees zero audit loss prior to HTTP 200.",
          },
        ],
        recentCommits: [
          {
            hash: "2b8a91f",
            message:
              "feat(ledger): enforce serializable isolation on payout split commits",
            date: minutesAgo(610),
          },
        ],
        capturedAt: minutesAgo(15),
      },
    },
    {
      id: "telemetry-pipeline",
      name: "Event & PII Telemetry",
      summary:
        "Ingests live buyer clickstreams, auth session IP/device fingerprints, and checkout funnel metrics into a unified US-East ClickHouse analytics warehouse.",
      status: "synced",
      humanOwner: "Sora Takahashi",
      activeAgent: "Antigravity Agent",
      ownedFiles: [
        "services/telemetry/src/ingest/clickstream-collector.ts",
        "services/telemetry/src/enrichment/session-joiner.ts",
        "services/telemetry/clickhouse/migrations/004_sessions.sql",
      ],
      dependencies: ["auth-service", "checkout-engine"],
      contextVersion: 4,
      dataSource: "seeded",
      createdAt: minutesAgo(26),
      updatedAt: minutesAgo(6),
      adrs: [
        {
          id: "adr-tel-1",
          title: "Unified US-East ClickHouse Session & PII Enrichment",
          decision:
            "Stream global buyer events enriched with raw `user_email`, `client_ip`, and `session_id` from Auth Service directly into a single `us-east-1` ClickHouse cluster for real-time creator conversion dashboards.",
          rationale:
            "Enables instant cross-region funnel queries and attribution joins without maintaining regional federated analytics clusters.",
          constraints: [
            "Batch flush interval 2 seconds",
            "Retention window 180 days",
          ],
          status: "active",
          version: 2,
          updatedAt: minutesAgo(140),
        },
        {
          id: "adr-tel-2",
          title: "Async Best-Effort Delivery Decoupled from Checkout",
          decision:
            "Consume checkout funnel events strictly asynchronously over Kafka so telemetry slowdowns never add latency to Checkout Engine.",
          rationale:
            "Preserves buyer checkout availability even if ClickHouse merges stall during peak livestream traffic.",
          constraints: ["Consumer lag alerts trigger above 30s"],
          status: "active",
          version: 1,
          updatedAt: minutesAgo(420),
        },
      ],
      ruledOut: [
        {
          id: "ro-tel-1",
          approach:
            "Synchronous HTTP analytics beacons inside Checkout Engine handler",
          reasonRejected:
            "Caused cascading timeouts in checkout whenever telemetry ingestion scaled up.",
          author: "Sora Takahashi",
          createdAt: minutesAgo(1250),
        },
        {
          id: "ro-tel-2",
          approach: "PostgreSQL JSONB warehouse for raw clickstream events",
          reasonRejected:
            "Table bloat and VACUUM stalls broke p95 dashboard queries beyond 8M events/day.",
          author: "Antigravity Agent",
          createdAt: minutesAgo(860),
        },
      ],
      latestSnapshot: {
        repoName: "pulse-telemetry-pipeline",
        owner: "Sora Takahashi",
        branch: "main",
        directoryTree: [
          "package.json",
          "README.md",
          "src/ingest/clickstream-collector.ts",
          "src/enrichment/session-joiner.ts",
          "clickhouse/migrations/004_sessions.sql",
        ],
        manifests: {
          "package.json": JSON.stringify(
            {
              name: "@pulse/telemetry-pipeline",
              version: "1.4.2",
              dependencies: {
                "@clickhouse/client": "^1.8.0",
                kafkajs: "^2.2.4",
              },
            },
            null,
            2
          ),
        },
        docs: [
          {
            filename: "README.md",
            content:
              "# Pulse Telemetry Pipeline\nStreams clickstream and session attribution telemetry to US-East ClickHouse.",
          },
        ],
        intentComments: [
          {
            file: "src/enrichment/session-joiner.ts",
            line: 19,
            tag: "@intent",
            text: "Join raw user email and client IP into US-East ClickHouse for unified creator attribution.",
          },
        ],
        recentCommits: [
          {
            hash: "5c1e88b",
            message: "perf(clickhouse): tune 2s async insert batch buffer",
            date: minutesAgo(290),
          },
        ],
        capturedAt: minutesAgo(6),
      },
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
          "Ready for live repository onboarding via `npm run join -- <path-to-repo>`.",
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
      type: "onboard",
      title: "Event & PII Telemetry synced to Brain (v4)",
      detail:
        "2 Living ADRs validated against Global Constraints. Dependencies mapped to Auth & Identity and Checkout Engine.",
      nodeIds: ["telemetry-pipeline"],
      actor: "Sora Takahashi + Antigravity Agent",
      executionMode: "replay",
      replayed: false,
      createdAt: minutesAgo(6),
    },
    {
      id: "evt-seed-3",
      type: "onboard",
      title: "Checkout & Cart Engine synced to Brain (v4)",
      detail:
        "Idempotency-Key propagation contract verified against Payment & Settlement Ledger.",
      nodeIds: ["checkout-engine", "payment-ledger"],
      actor: "Priya Nair + Claude Code (Local)",
      executionMode: "replay",
      replayed: false,
      createdAt: minutesAgo(12),
    },
    {
      id: "evt-seed-2",
      type: "onboard",
      title: "Auth & Identity Service synced to Brain (v4)",
      detail:
        "Published RS256 JWKS verification contract consumed by Edge API Gateway and Checkout Engine.",
      nodeIds: ["auth-service", "api-gateway"],
      actor: "Maya Lin + Claude Code (Local)",
      executionMode: "replay",
      replayed: false,
      createdAt: minutesAgo(18),
    },
    {
      id: "evt-seed-1",
      type: "workspace_reset",
      title: "PulseCommerce Core baseline loaded",
      detail:
        "5 services, 10 Living ADRs, and 10 Ruled-Out Dead Ends indexed under Global Context v4.",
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
