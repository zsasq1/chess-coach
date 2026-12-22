/** Отдаёт готовую папку так же, как GitHub Pages: сайт лежит в подпапке, сервера нет. */
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";

const ROOT = path.resolve(".next-pages");
const BASE = "/chess-coach";
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json",
  ".webp": "image/webp", ".png": "image/png", ".txt": "text/plain; charset=utf-8", ".woff2": "font/woff2", ".webmanifest": "application/manifest+json",
};

createServer((request, response) => {
  const { pathname } = new URL(request.url!, "http://local");
  let file = path.join(ROOT, decodeURIComponent(pathname.slice(BASE.length)));
  const inside = pathname.startsWith(`${BASE}/`) && file.startsWith(ROOT);
  if (inside && existsSync(file) && statSync(file).isDirectory()) file = path.join(file, "index.html");
  const found = inside && existsSync(file);
  if (!found) file = path.join(ROOT, "404.html");
  response.writeHead(found ? 200 : 404, { "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(response);
}).listen(Number(process.env.PORT));
