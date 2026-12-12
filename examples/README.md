# Two services, one handoff

[Project overview](../README.md) · [Walk through the field tests](../docs/FIELD_TESTS.md) · [CLI and MCP](../docs/CLI.md)

Each example is a small offline product with two working folders. One holds the API and its fixture data. The other holds a browser app and a server that forwards API requests. They illustrate the coordination problem Baton addresses. Both apps also run independently of Baton.

| Project | Decision to make | Working code | Try it |
| --- | --- | --- | --- |
| Weather | Should the API or the browser convert Celsius to Fahrenheit? | [Conversion function](weather/weather-web/src/unit-conversion.js) and [producer contract](weather/weather-api/README.md) | [Run the dashboard](weather/weather-web/README.md) |
| Amulet | What should the form send when a person selects a design and a stone? | [Request builder](amulet/amulet-web/src/craft-request.js) and [crafting contract](amulet/amulet-api/README.md) | [Run the workshop](amulet/README.md) |

## Test the finished examples

From the project root, use Node 22 and install the root dependencies once with `npm ci`. The examples themselves use built-in Node modules and fixture data. Playwright is only needed for browser automation.

```sh
npm run test:example-units
npx playwright install chromium
npm run test:examples
```

The second test command includes the unit tests and adds a journey through both apps in Chromium. The tests start their own servers on temporary ports. [Read the browser assertions](../tests/examples.e2e.mjs).

## Practice with Baton

From the project root, choose `npm run lab -- weather` or `npm run lab -- amulet`. Keep it running. Open the printed dashboard, then follow the [two-terminal exercise](../docs/FIELD_TESTS.md). The lab makes disposable copies of the finished apps. Changes inside those copies disappear when the lab stops. The repositories you checked out remain unchanged.

[call-tool.mjs](call-tool.mjs) is a minimal example MCP client. It starts the project’s stdio adapter, performs initialization and sends one named tool call. Choose your test workspace with `BATON_URL`. For example, in a lab terminal, `mcp-call baton_list_pods` lists registered owners. The helper does not run a model. Commands that ask questions or publish updates write to the selected workspace.
