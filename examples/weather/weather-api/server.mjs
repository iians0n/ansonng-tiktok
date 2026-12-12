import http from "node:http";
import { pathToFileURL } from "node:url";
import path from "node:path";

// Deterministic fixtures keep the two-pod walkthrough useful offline.
const cities = {
  seattle: {
    name: "Seattle",
    country: "United States",
    region: "Pacific Northwest",
    lat: 47.61,
    lon: -122.33,
    condition: "Light rain",
    icon: "rain",
    temp: 14,
    high: 16,
    low: 11,
    humidity: 78,
    wind: 12,
    uv: 2,
    feels: 13,
    sunrise: "7:12",
    sunset: "16:18",
    hourly: [
      ["Now", 14, "rain"],
      ["11 AM", 15, "cloud"],
      ["12 PM", 16, "cloud"],
      ["1 PM", 16, "sun"],
      ["2 PM", 15, "sun"],
      ["3 PM", 14, "cloud"],
      ["4 PM", 13, "rain"],
      ["5 PM", 12, "rain"],
    ],
    daily: [
      ["Today", "rain", 16, 11],
      ["Wed", "cloud", 15, 10],
      ["Thu", "sun", 17, 9],
      ["Fri", "cloud", 14, 8],
      ["Sat", "rain", 13, 9],
      ["Sun", "sun", 16, 10],
      ["Mon", "sun", 18, 11],
    ],
  },
  kyoto: {
    name: "Kyoto",
    country: "Japan",
    region: "Kansai",
    lat: 35.01,
    lon: 135.77,
    condition: "Clear skies",
    icon: "sun",
    temp: 19,
    high: 21,
    low: 12,
    humidity: 48,
    wind: 7,
    uv: 5,
    feels: 19,
    sunrise: "6:42",
    sunset: "16:48",
    hourly: [
      ["Now", 19, "sun"],
      ["11 AM", 20, "sun"],
      ["12 PM", 21, "sun"],
      ["1 PM", 21, "sun"],
      ["2 PM", 20, "cloud"],
      ["3 PM", 19, "sun"],
      ["4 PM", 17, "sun"],
      ["5 PM", 15, "moon"],
    ],
    daily: [
      ["Today", "sun", 21, 12],
      ["Wed", "sun", 22, 13],
      ["Thu", "cloud", 19, 12],
      ["Fri", "rain", 16, 10],
      ["Sat", "sun", 20, 11],
      ["Sun", "sun", 22, 12],
      ["Mon", "cloud", 18, 11],
    ],
  },
  reykjavik: {
    name: "Reykjavík",
    country: "Iceland",
    region: "Capital Region",
    lat: 64.15,
    lon: -21.94,
    condition: "Overcast",
    icon: "cloud",
    temp: 5,
    high: 7,
    low: 2,
    humidity: 82,
    wind: 24,
    uv: 1,
    feels: 1,
    sunrise: "10:48",
    sunset: "15:32",
    hourly: [
      ["Now", 5, "cloud"],
      ["11 AM", 5, "cloud"],
      ["12 PM", 6, "rain"],
      ["1 PM", 6, "rain"],
      ["2 PM", 7, "cloud"],
      ["3 PM", 6, "cloud"],
      ["4 PM", 4, "snow"],
      ["5 PM", 3, "moon"],
    ],
    daily: [
      ["Today", "cloud", 7, 2],
      ["Wed", "rain", 6, 1],
      ["Thu", "snow", 3, -1],
      ["Fri", "cloud", 5, 0],
      ["Sat", "sun", 7, 2],
      ["Sun", "cloud", 6, 1],
      ["Mon", "rain", 4, 0],
    ],
  },
  marrakesh: {
    name: "Marrakesh",
    country: "Morocco",
    region: "Marrakesh-Safi",
    lat: 31.63,
    lon: -7.99,
    condition: "Sunny",
    icon: "sun",
    temp: 27,
    high: 29,
    low: 18,
    humidity: 27,
    wind: 9,
    uv: 7,
    feels: 28,
    sunrise: "8:16",
    sunset: "18:32",
    hourly: [
      ["Now", 27, "sun"],
      ["11 AM", 28, "sun"],
      ["12 PM", 29, "sun"],
      ["1 PM", 29, "sun"],
      ["2 PM", 28, "sun"],
      ["3 PM", 27, "sun"],
      ["4 PM", 25, "sun"],
      ["5 PM", 22, "moon"],
    ],
    daily: [
      ["Today", "sun", 29, 18],
      ["Wed", "sun", 30, 18],
      ["Thu", "sun", 28, 17],
      ["Fri", "cloud", 25, 16],
      ["Sat", "sun", 27, 18],
      ["Sun", "sun", 29, 19],
      ["Mon", "sun", 30, 19],
    ],
  },
};

const json = (res, status, body) => {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
  });
  res.end(JSON.stringify(body));
};

export function createWeatherServer() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "OPTIONS")
      return res.writeHead(204, { "Access-Control-Allow-Origin": "*" }).end();
    if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
    if (url.pathname === "/api/cities") {
      return json(
        res,
        200,
        Object.entries(cities).map(([id, city]) => ({
          id,
          name: city.name,
          country: city.country,
          temp: city.temp,
          condition: city.condition,
          icon: city.icon,
        })),
      );
    }
    if (url.pathname === "/api/weather") {
      const id = url.searchParams.get("city") || "seattle";
      if (!Object.hasOwn(cities, id))
        return json(res, 404, { error: "Unknown city", available: Object.keys(cities) });
      return json(res, 200, { city: id, updatedAt: "Today, 10:42 AM", ...cities[id] });
    }
    return json(res, 404, {
      error: "Not found",
      routes: ["GET /api/cities", "GET /api/weather?city=seattle"],
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const server = createWeatherServer();
  server.listen(Number(process.env.PORT) || 4181, "127.0.0.1", () =>
    console.log(`Weather API listening on http://127.0.0.1:${server.address().port}`),
  );
}
