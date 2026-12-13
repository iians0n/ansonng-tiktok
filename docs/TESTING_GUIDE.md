# 6 · Verify Baton

[All guides](README.md) · [Source map](CODEBASE_GUIDE.md) · [Setup](SETUP.md)

For why the demo and test seams follow the current architecture, see [Design decisions](DESIGN_DECISIONS.md).

## Start from a clean checkout

Use Node.js 22. Stop any Next process using this checkout’s `.next` build before rebuilding. These commands install from the lockfile, check TypeScript, create a production build and exercise the server and browser.

```sh
npm ci
npm run typecheck
npm test
npm run test:example-units
npx playwright install chromium
npm run test:browser
```

The browser installation is a one-time download per Playwright version. On a Linux runner that needs system libraries, CI uses `npx playwright install --with-deps chromium`. To use an already installed compatible Chromium, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` to the executable. The browser test runs headless.

**What counts as success.** A successful production build, zero failing or cancelled tests and a passing browser journey. Check the command’s exit status. The [workflow](../.github/workflows/ci.yml) runs the same sequence on Node 22. A local pass does not report the status of a remote CI run.

## Choose a smaller check

After `npm run build`, these commands reuse the current production build. Rebuild after changing server or client source.

| Command | Coverage |
| --- | --- |
| `npm run test:regression` | Every `tests/*.test.mjs` suite, serially |
| `npm run test:core` | [Core suite](../tests/baton.test.mjs) including rules, CLI and MCP transport |
| `npm run test:edge` | [Boundary cases](../tests/edge-cases.test.mjs) including repository wiring, files and recovery after reset |
| `node --test tests/handoff.test.mjs` | [Handoff and routing regressions](../tests/handoff.test.mjs) including caching, stale writes, mentions and isolation |
| `node --test tests/agent-behavior.test.mjs tests/agent-collaboration.test.mjs` | [Scoped actions](../tests/agent-behavior.test.mjs), [two-pod collaboration and native hooks](../tests/agent-collaboration.test.mjs) |
| `node --test tests/agent-runtime-provider.test.mjs` | [Provider selection and a failure after a committed delegation](../tests/agent-runtime-provider.test.mjs), with a stubbed provider |
| `node --test tests/agent-switch.test.mjs` | [Two concurrent Codex terminals, switching, failed authentication and queued retries](../tests/agent-switch.test.mjs) using isolated provider stubs |
| `node --test tests/cli-reliability.test.mjs` | [CLI preview, config handling, retry, credentials and identity](../tests/cli-reliability.test.mjs) |
| `node --test tests/auth.test.mjs tests/replay-fallback.test.mjs` | [Passcode and cloud mode](../tests/auth.test.mjs), [offline handoff across restart](../tests/replay-fallback.test.mjs) |
| `node --test tests/team-mcp.test.mjs` | Remote MCP initialization, team tools/resource, update subscriptions, auth and session lifecycle using an isolated local server; no paid provider required. |
| `npm run test:browser` | [Chromium walkthrough](../tests/browser.e2e.mjs), dashboard and shared-workspace flows, file contents, draft retention, narrow windows, recovery after an acknowledged write loses its response, report acceptance and both offline apps |
| `npm run test:example-units` | Weather and Amulet API, web, request builder and conversion tests on temporary ports |
| `npm run test:examples` | The example units and [both browser journeys](../tests/examples.e2e.mjs) |
| `npm run test:docs` | Markdown link targets, documented HTTP operations and external tool arguments |

## What the assertions mean

| Scenario | Expected observation |
| --- | --- |
| Start fresh | Five sample pods and one open Telemetry question addressed to Sync Engine. Local synthesis is available without keys. |
| Send a status question | No unrelated question closes or assignment completes. |
| Answer the exact ID | The answer appears in the next export. A second answer cannot replace it. |
| Ask an agent to help | A suggestion can contain file evidence. The direct question remains open for a person or an explicit MCP reply. |
| Delegate and inspect | A generated report is still in progress. Only an explicit reviewed update completes it. |
| Publish from a dependency | The next handoff contains the new contract without forcing a refresh. |
| Change data during compilation | A package from the previous revision cannot become the current cached result. |
| Poll twice while idle | The second conditional request returns `304`. A chat-only change updates the state without changing the handoff. |
| Join and retry | The `baton_join_team` MCP tool creates a path-free member record once. Rejoining the same name/team preserves existing fields and revision. Reusing a chat `requestId` with changed content returns `409`. |
| Share a note | A remember/note/handoff message is acknowledged, appears once in conversation history, and is visible in recent updates to another client. |
| Connect with remote MCP | Initialization creates a client session; catch-up reads workspace state; a subscribed `baton://team/updates` resource signals a revision change and can be reread. |
| Send a long history | The newest mention still arrives and earlier replies stay attached to the right thread. |
| Fail a send | The composer keeps the draft. The browser also recovers from initial and later connection errors and picks up new rules. Check widths of 1280, 1024, 768 and 390 CSS pixels. |

## Isolation and repeatability

[The workspace helper](../scripts/workspace.mjs) links the build into a new temporary directory. A child process binds an unused loopback port and reports it to the parent. Tests use the returned origin. The child receives a small environment, a dedicated DB and a private folder for example repositories. This keeps resets away from a developer’s normal server. The restart check reuses only its own database.

The provider test stubs requests and counts committed actions. The bridge retry test uses a local fake HTTP service. The browser can deliberately return a 503 to verify draft retention. These tests do not require a paid API key, an authenticated external coding CLI or a production workspace.

## Manual checks before showing the project

For real local folders and two terminals, follow [the lab instructions and field test results](FIELD_TESTS.md). The [launcher test](../tests/lab.test.mjs) checks the disposable example setup.

1. Follow the [demo script](../DEMO_SCRIPT.md) from a fresh sample. Compare the evidence, human brief and downloaded Q&A. Reopen the same URL before stopping to confirm persistence.
2. Use a persistent server with a disposable folder. Compare planned paths against the actual file changes. Run setup again and check that unrelated settings survive.
3. If real integrations matter, separately verify an installed editor’s MCP discovery, a real provider and a second client. These involve credentials, possible cost and external data transfer. Record which paths you actually ran.
4. Treat Safari, assistive technology, deployed storage recovery, concurrency across multiple server processes and load at scale as separate checks. A Chromium viewport test covers layout, not all devices.

To refresh the README screenshot from the same browser scenario, run `BATON_CAPTURE_DEMO=1 npm run test:browser` after a build. This intentionally updates [sample.png](sample.png).
