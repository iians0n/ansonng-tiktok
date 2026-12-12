import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.join(root, "public");
const api = (process.env.API_URL || "http://127.0.0.1:4281").replace(/\/$/, "");
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};

export function createWebServer(apiUrl = process.env.API_URL || "http://127.0.0.1:4281") {
  const api = apiUrl.replace(/\/$/, "");
  return http.createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url, "http://localhost");
    } catch {
      res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
      return res.end("Malformed request URL");
    }
    if (url.pathname.startsWith("/api/")) {
      try {
        const body = ["GET", "HEAD"].includes(req.method)
          ? undefined
          : await new Promise((resolve) => {
              let value = "";
              req.on("data", (chunk) => (value += chunk));
              req.on("end", () => resolve(value));
            });
        const upstream = await fetch(api + url.pathname + url.search, {
          method: req.method,
          headers: { "content-type": req.headers["content-type"] || "application/json" },
          body,
        });
        res.writeHead(upstream.status, {
          "content-type": upstream.headers.get("content-type") || "application/json; charset=utf-8",
        });
        return res.end(await upstream.text());
      } catch {
        res.writeHead(502, { "content-type": "application/json; charset=utf-8" });
        return res.end(
          JSON.stringify({
            error: "Amulet service is unavailable. Start its API server and retry.",
          }),
        );
      }
    }
    let decoded;
    try {
      decoded = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
      return res.end("Malformed request URL");
    }
    const isSource = decoded.startsWith("/src/");
    const base = isSource ? path.join(root, "src") : publicRoot;
    const relative = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
    const file = path.resolve(base, isSource ? relative.slice(4) : relative);
    if (!file.startsWith(base + path.sep)) {
      res.writeHead(403);
      return res.end("Forbidden");
    }
    try {
      const content = await readFile(file);
      res.writeHead(200, {
        "content-type": types[path.extname(file)] || "application/octet-stream",
      });
      return res.end(content);
    } catch {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      return res.end("Not found");
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT) || 4280;
  createWebServer().listen(port, "127.0.0.1", () =>
    console.log(`Amulet workshop at http://127.0.0.1:${port}`),
  );
}
