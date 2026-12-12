# Baton testing and regression guide

If you're here to evaluate the product, start with the [five-pod walkthrough](REVIEWER_WALKTHROUGH.md). It does not need the disk fixtures used by the full suite.

## 1. Quick commands

> **Use a disposable host or container for the full suite.** Give it its own filesystem, including `/tmp`, with no real repositories, secrets or running demos. Separate SQLite files are **not enough**. The [core](../tests/baton.test.mjs) disk case and [collaboration suite](../tests/agent-collaboration.test.mjs) both call [`createDemo`](../src/app/api/repos/connect/route.ts), which writes to `/tmp/baton-demo/session-vault` and `/tmp/baton-demo/realtime-notifier`. The core case temporarily edits `src/sessions/store.ts` and attempts to restore it. The separate [demo setup script](../scripts/setup-demo-repos.mjs) deletes the entire parent directory and attempts to reset a server. Never run these alongside another demo or test run.

### Prepare once

Start from a clean checkout with Git, npm and Node 22 or newer. Do not copy real `.env*` files. Use a fresh shell in the repository root. Clear overrides before running tests: inherited URLs can redirect writes to another workspace, and some suites inherit provider settings.

```sh
unset BATON_URL BATON_TEST_URL BATON_EDGE_TEST_URL BATON_DB_PATH
unset BATON_ACCESS_TOKEN BATON_TOKEN BATON_CLOUD_MODE BATON_LLM_PROVIDER
unset OPENAI_API_KEY GEMINI_API_KEY ANTHROPIC_API_KEY
export NEXT_TELEMETRY_DISABLED=1
npm ci
npm run build
npm run typecheck
```

Build first. Some tests launch the production server directly. Keep ports **3198, 3199, 3201 and 3202** free. The replay test chooses an available port.

### Full run in the disposable environment

```sh
node --test --test-concurrency=1 tests/*.test.mjs
```

The serial flag keeps test files from competing for the same demo folders. It does **not** isolate those folders from other processes. The package's `npm test` and `test:regression` scripts do not set that flag. Do not use them as a substitute for the serial run here.

### Smaller run without the fixed-path cases

For a review that does not need disk fixtures, use the clean checkout and preparation above. This selection omits the core disk case and the entire collaboration file. It still starts local servers and writes temporary test data.

```sh
node --test --test-concurrency=1 --test-skip-pattern='Real local disk repos' \
  tests/baton.test.mjs tests/edge-cases.test.mjs \
  tests/auth.test.mjs tests/replay-fallback.test.mjs
```

**Review record:** On macOS with Node 25.2.1, a clean archive of `baa8ff87` passed the build, typecheck and all **24 selected tests**. The other five tests were **not run** in that check. This is a record of one run, not a status badge for subsequent commits.

## 2. Test inventory

The reviewed baseline contains **29 tests** in five files. Follow each link for the actual assertions. The narrower selection above is a subset, not a second test suite.

| File | Cases | Server | What to inspect |
| --- | ---: | --- | --- |
| [Core](../tests/baton.test.mjs) | 11 | 3199 | Snapshot extraction, app routes, rules, stdio tools and the real-disk fixture. |
| [Edge cases](../tests/edge-cases.test.mjs) | 11 | 3198 | Boundary checks, repeated setup, routing, protocol framing and reset recovery. |
| [Collaboration](../tests/agent-collaboration.test.mjs) | 4 | 3202 | Peer delegation, dead ends, stdio task lifecycle and native hooks. |
| [Access control](../tests/auth.test.mjs) | 2 | 3201 | Public versus protected routes, cookie and bearer access, hosted path restrictions. |
| [Replay fallback](../tests/replay-fallback.test.mjs) | 1 | Dynamic | Local compilation without the fixture, then cache reuse after restart. |

### Core: follow the workspace from onboarding to handoff

| Case | Expected behavior |
| --- | --- |
| 1. Snapshot | The dry run finds nested annotations, bounds the tree, deduplicates README variants and preserves pipes in Git subjects. |
| 2. Routes | Landing and dashboard respond; legacy node links redirect. These are HTTP checks, not browser click tests. |
| 3. Sample | After an explicit reset, five pods, peer messages, edges and Mermaid source appear. A new unseeded database is empty. |
| 4. Spaces | Channel creation, Brain reply, thread reply and MCP posting persist. |
| 5. Invalid input | Malformed JSON and a live request without keys return errors. |
| 6. Diagram labels | The generator strips tested markup from labels. This is not a rendering test. |
| 7. Ordering | Updating a pod preserves the ordering of nodes. |
| 8. Rules | Adding, editing and retiring a rule advances the version and records broadcasts. |
| 9. CLI setup | Managed files are created without losing the existing content covered by the test. |
| 10. Stdio | Eight named tools are checked here. The collaboration suite verifies the full ten-tool external catalog, including the task pair. |
| 11. Disk fixture | Real source files are created and read; an edited value appears in a reply and a sync refreshes local rules. **Fixed paths.** |

### Edge cases: what happens when assumptions break

| Cases | Expected behavior |
| --- | --- |
| 1.1–1.3 | Empty non-Git folder defaults; multi-language annotations with exclusions for oversized and non-source files; parseable MCP config. |
| 2.1–2.3 | File containment and truncation; rejection of invalid repo paths; repeated setup without duplicate markers and preservation of the bound path. |
| 3.1–3.3 | Input and ID validation; clean-slate reset and onboarding; routing by specific repo when two pods share the same agent label. |
| 4.1–4.2 | Stdio notifications, bad input and UTF-8 framing; a bridge reading a local fixture and re-registering after reset. |

### Collaboration: separate task evidence from code evidence

1. The `session-vault` turn delegates to `realtime-notifier`. The test checks both replies, their tool calls and the saved task result.
2. A rejected approach is logged and the handoff tool runs.
3. A stdio session lists ten tools. A delegated task surfaces in a peer sync, then the peer records the result.
4. Repeated hook installation and simulated hook input exercise context injection for a pending task and an open question.

Those checks cover coordination and generated hook behavior. They do not show a third-party coding client editing code.

### Access and persistence

The two access tests distinguish public routes from protected ones, exercise login and bearer access, and check that hosted mode rejects an arbitrary server folder. That is not a multi-user authorization audit.

### Replay without the recorded fixture

The replay test starts a production build without `data/recorded-run.json`. It checks the local synthesis label, restarts against the same database and compares `generatedAt` to verify cache reuse.

## 3. Reading the result

Check the exit code and the runner's actual pass, fail and skip counts against the selected files. A smaller selection may report zero skips because whole files were omitted.

**Known gap:** A neighboring pod's contract can change without invalidating the consumer's cached handoff. [Recompile](ARCHITECTURE.md#3-one-snapshot-two-kinds-of-handoff) before sharing. A useful next regression would publish a new Auth contract, request Sync's handoff without forcing it and check whether the new contract is visible.

A passing run does not establish live provider execution, browser usability, cross-device behavior or production readiness.
