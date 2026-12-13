const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

const root = __dirname;

function readPort() {
  const args = process.argv.slice(2);
  let cliPort = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--port") cliPort = args[++i];
    else if (args[i].startsWith("--port=")) cliPort = args[i].slice("--port=".length);
  }

  const rawPort = cliPort ?? process.env.PORT ?? "3000";
  if (!/^\\d+$/.test(String(rawPort))) {
    throw new Error("Porta inválida. Usa um número entre 1 e 65535.");
  }

  const value = Number(rawPort);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error("Porta inválida. Usa um número entre 1 e 65535.");
  }
  return value;
}

let port;
try {
  port = readPort();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon"
};

const server = http.createServer(async (req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" });
    return res.end("Method Not Allowed");
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400);
    return res.end("Bad Request");
  }

  const requestedPath = pathname === "/" ? "/index.html" : pathname;
  const filePath = path.resolve(root, "." + requestedPath);

  if (filePath !== root && !filePath.startsWith(root + path.sep)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  try {
    const file = await fs.readFile(filePath);
    const type = contentTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type, "Content-Length": file.length });
    res.end(req.method === "HEAD" ? undefined : file);
  } catch (error) {
    const status = error.code === "ENOENT" || error.code === "EISDIR" ? 404 : 500;
    res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(status === 404 ? "Not Found" : "Internal Server Error");
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`RoStudio running at http://localhost:${port}`);
});
