import http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";

// A fixed catalog keeps the exercise deterministic and works without keys or network access.
export const materials = [
  {
    id: "moonstone",
    name: "Moonstone",
    element: "Tide",
    color: "#82b9c2",
    symbol: "☾",
    note: "For dreams that need room to breathe.",
  },
  {
    id: "sunstone",
    name: "Sunstone",
    element: "Ember",
    color: "#e99867",
    symbol: "☼",
    note: "For bright beginnings and brave ideas.",
  },
  {
    id: "moss-agate",
    name: "Moss agate",
    element: "Grove",
    color: "#7da88c",
    symbol: "❋",
    note: "For patient growth and steady roots.",
  },
  {
    id: "labradorite",
    name: "Labradorite",
    element: "Dusk",
    color: "#9b93c7",
    symbol: "✦",
    note: "For curiosity at the edge of the map.",
  },
];
export const designs = [
  { id: "compass", name: "Wayfinder", power: "Finds a gentle next step" },
  { id: "ward", name: "Keepsake ward", power: "Keeps one good thing close" },
  { id: "talisman", name: "Little talisman", power: "Turns intention into motion" },
];

function send(res, status, data) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
  });
  res.end(JSON.stringify(data));
}

export function createApiServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-methods": "GET, POST, OPTIONS",
        "access-control-allow-headers": "content-type",
      });
      return res.end();
    }
    if (req.method === "GET" && url.pathname === "/api/catalog")
      return send(res, 200, { materials, designs });
    if (req.method === "POST" && url.pathname === "/api/craft") {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 8192) return send(res, 413, { error: "Request body is too large." });
      }
      let input;
      try {
        input = JSON.parse(body);
      } catch {
        return send(res, 400, { error: "Request body must be JSON." });
      }
      if (!input || typeof input !== "object" || Array.isArray(input))
        return send(res, 400, { error: "Enter an amulet name and choose a design and stone." });
      const material = materials.find((item) => item.id === input.materialId);
      const design = designs.find((item) => item.id === input.kind);
      if (typeof input.name !== "string" || !input.name.trim() || !material || !design)
        return send(res, 400, { error: "Enter an amulet name and choose a design and stone." });
      return send(res, 201, {
        id: `amulet-${material.id}-${design.id}`,
        name: input.name.trim().slice(0, 32),
        kind: design.name,
        material: material.name,
        materialId: material.id,
        element: material.element,
        color: material.color,
        symbol: material.symbol,
        rarity: material.id === "labradorite" ? "Rare" : "Uncommon",
        power: design.power,
        recommendation: material.note,
      });
    }
    return send(res, 404, {
      error: "Route not found.",
      routes: ["GET /api/catalog", "POST /api/craft"],
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT) || 4281;
  createApiServer().listen(port, "127.0.0.1", () =>
    console.log(`Amulet API listening on http://127.0.0.1:${port}`),
  );
}
