# Amulet API

Offline deterministic crafting service. Start with `PORT=4281 npm start` (Node built-ins only).

- `GET /api/catalog` returns the material and design options.
- `POST /api/craft` accepts `{ "name": "North Star", "kind": "compass", "materialId": "moonstone" }` and returns a deterministic crafted amulet with element, rarity, power and recommendation.
- Invalid JSON or choices receive a JSON 400 error.
