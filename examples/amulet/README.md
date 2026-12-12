# The Little Amulet Workshop

A small, offline crafting example used in the Baton collaboration walkthrough. A person picks a stone and a design, names the amulet, and receives a deterministic keepsake card.

## Run it

Use two terminals from this directory. The app uses Node.js built-ins and requires no install, account, API key or network connection.

```sh
# Terminal 1
(cd amulet-api && npm test && PORT=4281 npm start)

# Terminal 2
(cd amulet-web && npm test && API_URL=http://127.0.0.1:4281 PORT=4280 npm start)
```

Open http://127.0.0.1:4280. The API serves four stones and three designs. POST /api/craft returns the name, selected material, element, rarity, short description and deterministic design.

## Where to look

| File | Role |
| --- | --- |
| amulet-api/server.mjs | Catalog and validated crafting endpoint |
| amulet-api/test/craft.test.mjs | Isolated API tests, including invalid requests |
| amulet-web/public/index.html and style.css | Accessible form and result-card layout |
| amulet-web/public/app.js | Loads options, submits the form and paints the response |
| amulet-web/src/craft-request.js | Small adapter from form values to the API request |
| amulet-web/server.mjs | Static web host and same-origin API proxy |
| amulet-web/test/workshop.test.mjs | Web and API integration using temporary ports |

## Request shape

```json
{ "name": "North Star", "kind": "compass", "materialId": "moonstone" }
```

Stable catalog identifiers let the interface talk to the API without copying presentation labels into business logic. The fixtures are illustrative. This demo does not provide actual crafting, forecasts, persistence, accounts or AI-generated recommendations.
