import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.join(root, "public");
const apiOrigin = (process.env.API_URL || "http://127.0.0.1:4181").replace(/\/$/, "");
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};

async function serveFile(res, filename) {
  try {
    const body = await readFile(filename);
    res.writeHead(200, {
      "Content-Type": contentTypes[path.extname(filename)] || "application/octet-stream",
    });
    res.end(body);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Not found");
  }
}

export function createWeatherWebServer(weatherApi = apiOrigin) {
  return http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url, "http://localhost");
    } catch {
      res
        .writeHead(400, { "Content-Type": "text/plain; charset=utf-8" })
        .end("Malformed request URL");
      return;
    }
    if (url.pathname.startsWith("/api/")) {
      try {
        const upstream = await fetch(`${weatherApi}${url.pathname}${url.search}`);
        res.writeHead(upstream.status, {
          "Content-Type": upstream.headers.get("content-type") || "application/json",
        });
        res.end(await upstream.text());
      } catch {
        res
          .writeHead(502, { "Content-Type": "application/json; charset=utf-8" })
          .end(JSON.stringify({ error: "Weather API unavailable" }));
      }
      return;
    }
    if (!["GET", "HEAD"].includes(req.method)) {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    let relative;
    try {
      relative = url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname.slice(1));
    } catch {
      res
        .writeHead(400, { "Content-Type": "text/plain; charset=utf-8" })
        .end("Malformed request URL");
      return;
    }
    const filename = path.resolve(publicRoot, relative);
    if (!filename.startsWith(publicRoot + path.sep)) {
      res.writeHead(403).end();
      return;
    }
    if (url.pathname === "/src/unit-conversion.js") {
      await serveFile(res, path.join(root, "src/unit-conversion.js"));
      return;
    }
    await serveFile(res, filename);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const server = createWeatherWebServer();
  server.listen(Number(process.env.PORT) || 4180, "127.0.0.1", () =>
    console.log(`Weather dashboard listening on http://127.0.0.1:${server.address().port}`),
  );
}
