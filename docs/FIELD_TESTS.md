# Four ways to test a handoff

[Project walkthrough](../README.md) · [Example code](../examples/README.md) · [Test guide](TESTING_GUIDE.md) · [Design decisions](DESIGN_DECISIONS.md)

The sample demo asks one question about a document schema. The exercises below go further. Each starts with an empty workspace and connects two independent working folders. The strongest check is whether a change made from one side appears where the other person needs it.

## What ran

| Exercise | Input | Observed result |
| --- | --- | --- |
| Weather | A peer question, a confirmed unit contract and a missing conversion module | The web handoff contained the answer. Both test suites passed after adding the function. Seattle changed from 14 °C to 57 °F. Kyoto showed 19 °C after switching back. |
| Amulet | A delegated request builder and a form submission | The generated report stayed in progress. The local API received the trimmed name and selected IDs. Accepting the report removed the task from the active handoff. A published update carried the next action forward. |
| New owner | A rejected approach, a rule update, a pending question and a fresh shell | Two registered pods remained after the ownership change. Both acknowledged v2. The exported Markdown retained the rejection and changed the blocker into an answered question. |
| Lost response | A real database write followed by a simulated HTTP 503 in the browser, then interrupted polling | The draft survived. Retry left one stored message. The dashboard recovered and a reload still showed that note. |

The local runs used Node 22 on macOS, a production build of Baton, a separate SQLite workspace for each scenario, real shell processes attached to separate pseudo-terminals and Chromium driven by Playwright. The recording window showed the app, the two terminal streams and explanatory captions. The video files are separate from this repository.

The API fixtures, developer names, service names and agent labels are examples. The sessions used local synthesis (`replay`), actual CLI commands and a small [MCP test client](../examples/call-tool.mjs). No paid model, signed-in coding assistant, second physical machine or independent human participant was required. The runner supplied the code and the user inputs. Baton coordinated the work.

## Set up a disposable workspace

Use Node.js 22 from the project root. Install once, then choose one lab. Stop any running Next build in this checkout before switching labs.

```sh
npm ci
npm run lab -- weather
```

For the workshop, use `npm run lab -- amulet` instead. This uses the [lab launcher](../scripts/lab.mjs) and the same [isolated server helper](../scripts/workspace.mjs) as the tests. The ordinary `npm run demo` starts a pre-filled sample with repository registration disabled. The lab starts empty and accepts the temporary local folders.

1. Leave the launcher running. Open the printed dashboard.
2. Open two more terminals. Paste the launcher’s API instructions into one and web instructions into the other. Each must point at the same `BATON_URL` and a different folder. Use `tty` and `pwd` to check. The setup defines temporary `baton` and `mcp-call` shell functions for Bash or zsh. They use this checkout and the Node executable running the lab, even if you already have a global Baton CLI. Close these lab terminals when finished.
3. The following lines are part of the printed setup. Run them once in the corresponding terminals. The owner and agent flags are labels for the walkthrough. Wait to send the optional question until you choose an exercise below.

```sh
baton init --plan --no-agent-files
baton init --owner Maya --agent API --mode replay --no-agent-files
```

```sh
baton init --owner Rin --agent Web --mode replay --no-agent-files
mcp-call baton_list_pods
```

Expect two pod IDs, e.g. `weather-api` and `weather-web`. The commands write local context under `.baton` in the temporary copies. The saved setup choice also applies to a later `baton connect --once`. A deliberate new `init` without the flag opts back into editor files. [CLI details](CLI.md)

Save any notes you need outside the temporary workspace before stopping the launcher. Stop any servers you started separately, then press **Ctrl+C** in the launcher. Start a fresh lab for each exercise.

## 1. Weather — settle the contract before editing

In the web terminal, send the question over the stdio adapter. This is the same optional peer question printed by the weather launcher.

```sh
mcp-call baton_ask_peer '{"fromNodeId":"weather-web","toNodeId":"weather-api","subject":"Temperature units","body":"Does GET /api/weather return Celsius or Fahrenheit?"}'
```

In the API terminal, run `baton status`. Open the dashboard link it prints and check the [producer’s README](../examples/weather/weather-api/README.md). Under **Needs your answer**, explain that the API sends Celsius and conversion happens once in the browser. Choose **Reply to question**.

In the web terminal, run the following commands and look for the answer in the saved file.

```sh
baton handoff --agent --write
cat .baton/HANDOFF.md
node --test --test-reporter=spec
```

The finished lab includes the solution. The recorded exercise began with [unit-conversion.js](../examples/weather/weather-web/src/unit-conversion.js) missing. Its test first failed to import the module. Implementing `formatTemperature` fixed the test. To practice that step, move the module aside **only in the disposable copy** and implement it from the test.

Run the API and web servers using the [weather instructions](../examples/weather/weather-web/README.md). Click °F, select Kyoto, then click °C. The final handoff can also record the new file and follow-up work using the [publish tool](CLI.md).

The [automated browser check](../tests/examples.e2e.mjs) also holds back a Seattle response until after the user has switched to Marrakesh. The weather client checks a selection number before updating the page, so a slow response cannot undo the newer choice.

## 2. Amulet — distinguish a report from a result

Start the amulet lab and register its two folders. In **Messages**, leave auto-reply enabled and send this request.

> @amulet-api delegate the POST /api/craft request builder to @amulet-web

Open **Context & Handoff**. Check the task ID and its in-progress status. In the web terminal, save `baton handoff --agent --write` before accepting the report.

Run `node --test` in each folder. The exercise added the missing [request builder](../examples/amulet/amulet-web/src/craft-request.js) to the scaffold. Start the [workshop](../examples/amulet/README.md), enter a name with surrounding spaces, select **Keepsake ward** and **Labradorite**, then submit. Check the actual request and response in the browser. For the name “Dusk Lantern” the expected body is below.

```json
{"name":"Dusk Lantern","kind":"ward","materialId":"labradorite"}
```

Only after checking those results, choose **Accept report**. Run this in the web terminal.

```sh
mcp-call baton_publish_update '{"nodeId":"amulet-web","summary":"POST /api/craft sends a trimmed name, kind and materialId.","ownedFiles":["src/craft-request.js"],"currentTask":"Add an empty name error to the craft form"}'
baton handoff --agent --write
```

Compare the two exports. The assignment should leave the active queue. The explicit summary, file and next action should remain. The [task lifecycle](ARCHITECTURE.md#lifecycle-of-an-assignment) explains why those checks differ.

## 3. Onboarding — recover a decision after an owner change

In a fresh weather lab, register both folders. In the API terminal record why server-side conversion was rejected.

```sh
baton dead-end "Apply Fahrenheit conversion in the API" --reason "The web client already converts Celsius." --author Maya
```

Have the web pod ask about an unavailable city using `baton_ask_peer`. In the dashboard, open **Edit PM Rules (Admin)** and broadcast “All forecast temperatures leave the API in Celsius.” Run `baton connect --once` in both terminals. The bridge can draft an answer. A suggestion should leave the question open.

In the API terminal, save `baton handoff --agent --write`. Inspect `.baton/CURRENT_CONTEXT.md` and `.baton/HANDOFF.md`. Open a fresh shell in that **same API folder** using the launcher’s instructions, then run these commands.

```sh
baton join --owner Kai --agent API --mode replay --no-agent-files
baton handoff --human
grep -i 404 README.md
```

Reply from the dashboard with the documented HTTP 404 behavior. Re-run `baton handoff --agent --write`. Check for the new owner, rule, rejection and answer. The open-question marker should be gone. The original file is a snapshot until regenerated. This exercise models a checkout changing hands. It does not authenticate a new account or transfer a folder to another computer.

## 4. Recovery — lose the acknowledgement after saving

Run `npm run test:browser` with Chromium installed and a current build. The [browser test](../tests/browser.e2e.mjs) covers failures before saving and after saving. In the second case Playwright forwards the POST to Baton, waits for a successful response and substitutes a 503 on the return path. The test counts stored messages before and after retry.

If retry creates two rows, inspect how the composer keeps its request ID and how the route handles a repeated send. If the draft vanishes, check when the composer clears its text. Check these separately from polling recovery, where the last good dashboard should remain visible until **Retry now** succeeds.

[Implementation map](CODEBASE_GUIDE.md) · [Verification limits](TESTING_GUIDE.md) · [Open the setup guide](SETUP.md)
