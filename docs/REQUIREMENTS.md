# Requirements and MVP scope

[Back to the chronological project walkthrough](../README.md) · [Research method and evidence](RESEARCH.md) · [Design decisions](DESIGN_DECISIONS.md) · [Hands-on field tests](FIELD_TESTS.md) · [All guides](README.md)

This brief connects the take-home problem, user needs, scope and tests. Hypotheses remain unvalidated. Tests demonstrate prototype behavior, not market demand.

## 1. Start with the problem to validate

When a coding task crosses service or repository boundaries, the incoming contributor may need to recover ownership, rules, contract decisions, open questions and unfinished tasks from scattered conversations and files. Reconstructing this information slows a handoff and can encourage someone to guess at a contract or repeat an approach that already failed.

**Can a small workspace help the next contributor find an owner, answer a cross-service question and carry it into a handoff?**

Telemetry depends on a Realtime Sync Engine event. A reviewer checks its schema, answers a field question and carries the answer into a handoff. See [the walkthrough](REVIEWER_WALKTHROUGH.md).

## 2. Separate given requirements from assumptions

### Scope I chose for this assessment

- Show coordination across service or repository boundaries.
- Make owners, questions, constraints and decisions visible to the next contributor.
- Provide a working application and explain its architecture.
- Demonstrate the workflow without requiring a paid model provider.

These choices define the prototype. The evidence needed to judge demand is different.

### Hypotheses to test with users

- Structured context may help newcomers find owners and blockers faster than searching chat.
- Questions, tasks and conversation may need distinct ownership and resolution rules.
- Human and agent briefs may reduce repeated explanation when generated from the same records.
- Teams may want to choose whether replies use local evidence, a model or coding CLI.

I would ask these questions during interviews and observed tasks.

1. Think of your last difficult cross-team handoff. What happened?
2. What did the next person have to ask again?
3. How do you know a question has been answered?
4. What context would you keep away from a model or server?

I would record examples, workarounds and consequences before deciding which problem to prioritize.

### Research boundary

The [research notes](RESEARCH.md) compare published studies and documented product workflows. Fixture data and executable tests let me verify the implementation. The prototype still needs participant interviews and a comparison against a real team’s existing process.

## 3. Identify users and jobs to test

| Candidate user | Job during a cross-service task | Evidence needed before prioritizing |
| --- | --- | --- |
| Incoming engineer or coding agent | Find owner, constraints, blockers and next action | Can they proceed without asking the original author? |
| Service owner | Answer a contract question and expose decisions | Does the question reach the owner and preserve the response? |
| Reviewer | See cross-pod work and decide whether to accept a report | Are open work and acceptance explicit? |
| Agent integrator | Supply context while controlling file access and execution | Can they inspect writes and execution mode? |

These are inferred roles. One person may fill several roles.

## 4. Convert needs into requirements

| ID | Requirement | Acceptance criterion in this prototype | Evidence in code and tests |
| --- | --- | --- | --- |
| R1 | Represent owners with stable IDs | Re-onboarding a folder preserves its ID. Same-named folders remain distinct | [tests/cli-reliability.test.mjs](../tests/cli-reliability.test.mjs), [tests/edge-cases.test.mjs](../tests/edge-cases.test.mjs) |
| R2 | Route a question to an owner | Only a reply to that question ID closes it | [tests/handoff.test.mjs](../tests/handoff.test.mjs), [tests/agent-collaboration.test.mjs](../tests/agent-collaboration.test.mjs) |
| R3 | Keep discussion, questions and tasks distinct | Updating one record does not accidentally close or complete another | [tests/agent-behavior.test.mjs](../tests/agent-behavior.test.mjs), [tests/handoff.test.mjs](../tests/handoff.test.mjs) |
| R4 | Carry current context to the next contributor | Human and agent outputs include the saved answer and relevant current records | [tests/handoff.test.mjs](../tests/handoff.test.mjs), [tests/replay-fallback.test.mjs](../tests/replay-fallback.test.mjs) |
| R5 | Make onboarding inspectable and safe to retry | Previews make no writes. Invalid config survives and retries do not duplicate managed content. | [tests/cli-reliability.test.mjs](../tests/cli-reliability.test.mjs), [tests/edge-cases.test.mjs](../tests/edge-cases.test.mjs) |
| R6 | Demonstrate the workflow without a model provider | The isolated sample answers its seeded question and regenerates the handoff | [tests/browser.e2e.mjs](../tests/browser.e2e.mjs), [tests/replay-fallback.test.mjs](../tests/replay-fallback.test.mjs) |
| R7 | Preserve drafts and avoid duplicate sends on failure | Failed sends retain input. Retrying with the same request ID creates no second message. | [tests/browser.e2e.mjs](../tests/browser.e2e.mjs), [tests/edge-cases.test.mjs](../tests/edge-cases.test.mjs) |
| R8 | Bound integrations and show the execution mode | Authorization and folder constraints hold. Traces identify replay or selected live execution. | [tests/auth.test.mjs](../tests/auth.test.mjs), [tests/edge-cases.test.mjs](../tests/edge-cases.test.mjs), [tests/agent-runtime-provider.test.mjs](../tests/agent-runtime-provider.test.mjs) |

These are prototype acceptance criteria, not service objectives. See the [source map](CODEBASE_GUIDE.md) and [design rationale](DESIGN_DECISIONS.md).

## 5. Choose an MVP that exercises the whole loop

I prioritize the smallest end-to-end path: register two owners, route a question, show evidence, record an answer and compile updated context. The five-pod demo adds relationships. The key check is that the answer reaches the handoff with its source intact.

The scope includes deterministic local mode, dashboard, CLI, MCP adapter and persistent records. Review needs no model. See [TRACE](TRACE.md).

## 6. Keep explicit non-goals

- Proving code works based on an agent report alone.
- Replacing Git, source review, issue tracking, or an organization’s identity and access-management system.
- Claiming that a model selected, generated or accepted a result when the chosen mode did not call it.
- Automatically installing every editor integration in a reviewer’s repository without showing the planned paths.
- Establishing production security, availability, retention or scaling with a single-machine prototype.
- Treating fixture examples as real customer telemetry or evidence of market demand.

See [setup](SETUP.md) and [architecture](ARCHITECTURE.md) for trust assumptions and limits.

## 7. Decide what to measure next

There are no user-study results yet. In moderated sessions, time how quickly someone finds the owner, blocker and next action. Record repeated questions, unresolved handoffs, mistaken assumptions, evidence use, brief sufficiency and context they would refuse to share.

Automated tests cover routing, request identity, authorization, retries, snapshots and handoff invalidation. Collect usage telemetry only with opt-in and an agreed retention policy. Compare sessions to a baseline before claiming improvement.

## 8. Interview summary

"I framed the take-home around a handoff problem. A newcomer needs an owner, constraints, an answerable question and a next step. I translated that into acceptance criteria, modeled questions separately from assigned work and built a seeded end-to-end flow. Market fit remains a hypothesis. Tests show what works in the prototype. Interviews are the next validation step."
