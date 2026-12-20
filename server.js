const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const root = __dirname;
const PORT = 3000;
const MCP_PROTOCOL_VERSION = "2025-11-25";
const MCP_TOKEN = process.env.ROSTUDIO_MCP_TOKEN || crypto.randomBytes(32).toString("hex");
const pendingCommands = [];
const waitingCommands = new Map();
let lastMcpRequestAt = 0;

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

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  res.end(JSON.stringify(data));
}

function isLoopbackHost(req) {
  const host = String(req.headers.host || "").split(":")[0].toLowerCase();
  return host === "localhost" || host === "127.0.0.1";
}

function validLocalOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const url = new URL(origin);
    const host = url.hostname.toLowerCase();
    const local = host === "localhost" || host === "127.0.0.1";
    const chatgpt = host === "chatgpt.com" || host.endsWith(".chatgpt.com") ||
      host === "chat.openai.com" || host === "openai.com" || host.endsWith(".openai.com");
    return (local || chatgpt) && (url.protocol === "http:" || url.protocol === "https:");
  } catch {
    return false;
  }
}

function hasMcpAuth(req) {
  const supplied = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const a = Buffer.from(supplied);
  const b = Buffer.from(MCP_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function readJson(req, limit = 1024 * 1024) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body) > limit) throw new Error("Request body too large");
  }
  return body ? JSON.parse(body) : {};
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function toolDefinitions() {
  return [
    {
      name: "add_object",
      description: "Cria uma Part, Folder ou Model no Explorer do RoStudio.",
      inputSchema: {
        type: "object",
        properties: {
          className: { type: "string", enum: ["Part", "Folder", "Model"] },
          name: { type: "string", maxLength: 80 },
          parentId: { type: "string", maxLength: 100 },
          position: { type: "string", description: "Posição XYZ, por exemplo 0, 3, 0." },
          size: { type: "string", description: "Tamanho XYZ, por exemplo 2, 2, 2." },
          color: { type: "string", description: "Cor hexadecimal, por exemplo #ff8800." },
          anchored: { type: "boolean" },
          canCollide: { type: "boolean" }
        },
        required: ["className"],
        additionalProperties: false
      }
    },
    {
      name: "create_script",
      description: "Cria um Script ou LocalScript e guarda o texto Luau. O RoStudio ainda não executa scripts.",
      inputSchema: {
        type: "object",
        properties: {
          className: { type: "string", enum: ["Script", "LocalScript"] },
          name: { type: "string", maxLength: 80 },
          parentId: { type: "string", maxLength: 100 },
          source: { type: "string", maxLength: 20000 }
        },
        required: ["className"],
        additionalProperties: false
      }
    },
    {
      name: "launch_game",
      description: "Inicia o modo Client do RoStudio.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false }
    },
    {
      name: "stop_game",
      description: "Para o modo Client e regressa ao Editor.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false }
    },
    {
      name: "list_objects",
      description: "Lista os objetos atualmente presentes no Explorer.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false }
    },
    {
      name: "save_project",
      description: "Guarda o projeto atual no armazenamento local do navegador, sem iniciar uma transferência.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false }
    },
    {
      name: "list_places",
      description: "Lista o Place atual do RoStudio com nome e ID interno.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false }
    }
  ];
}

function enqueueEditorCommand(name, args) {
  if (pendingCommands.length >= 30) return Promise.reject(new Error("Fila do Editor cheia. Tenta novamente."));
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      waitingCommands.delete(id);
      reject(new Error("O Editor não respondeu. Abre o RoStudio em http://127.0.0.1:3000/editor.html."));
    }, 20000);
    waitingCommands.set(id, {
      resolve: value => { clearTimeout(timeout); waitingCommands.delete(id); resolve(value); },
      reject: error => { clearTimeout(timeout); waitingCommands.delete(id); reject(error); }
    });
    pendingCommands.push({ id, name, args });
  });
}

async function handleMcp(req, res) {
  if (req.method !== "POST") {
    res.writeHead(405, { Allow: "POST" });
    return res.end();
  }
  if (!validLocalOrigin(req)) return sendJson(res, 403, rpcError(null, -32000, "Origin not allowed"));
  if (!hasMcpAuth(req)) {
    res.writeHead(401, { "WWW-Authenticate": "Bearer", "Content-Type": "application/json" });
    return res.end(JSON.stringify(rpcError(null, -32001, "Unauthorized")));
  }

  let message;
  try {
    message = await readJson(req);
  } catch {
    return sendJson(res, 400, rpcError(null, -32700, "Invalid JSON request"));
  }

  const method = message?.method;
  const id = message?.id;
  if (req.headers["mcp-method"] && req.headers["mcp-method"] !== method) {
    return sendJson(res, 400, rpcError(id, -32600, "Mcp-Method header mismatch"));
  }
  if (method === "tools/call" && req.headers["mcp-name"] &&
      req.headers["mcp-name"] !== message?.params?.name) {
    return sendJson(res, 400, rpcError(id, -32600, "Mcp-Name header mismatch"));
  }

  lastMcpRequestAt = Date.now();

  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    res.writeHead(202);
    return res.end();
  }
  if (method === "initialize") {
    return sendJson(res, 200, {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "RoStudio MCP", version: "0.1.0" },
        instructions: "Ferramentas limitadas ao projeto aberto no RoStudio. Scripts Luau são guardados, não executados."
      }
    });
  }
  if (method === "ping") return sendJson(res, 200, { jsonrpc: "2.0", id, result: {} });
  if (method === "tools/list") {
    return sendJson(res, 200, { jsonrpc: "2.0", id, result: { tools: toolDefinitions() } });
  }
  if (method === "tools/call") {
    const name = message?.params?.name;
    const known = toolDefinitions().some(tool => tool.name === name);
    if (!known) return sendJson(res, 200, rpcError(id, -32602, "Unknown tool: " + String(name)));
    try {
      const result = await enqueueEditorCommand(name, message.params.arguments || {});
      return sendJson(res, 200, {
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: JSON.stringify(result) }], isError: false }
      });
    } catch (error) {
      return sendJson(res, 200, {
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: error.message }], isError: true }
      });
    }
  }
  return sendJson(res, 200, rpcError(id, -32601, "Method not found"));
}

const server = http.createServer(async (req, res) => {
  const pathname = (() => {
    try { return decodeURIComponent(new URL(req.url, "http://localhost").pathname); }
    catch { return null; }
  })();
  if (!pathname) {
    res.writeHead(400);
    return res.end("Bad Request");
  }

  if (pathname === "/mcp") return handleMcp(req, res);

  if (pathname === "/api/mcp/local-config") {
    if (req.method !== "GET" || !isLoopbackHost(req) || !validLocalOrigin(req)) {
      res.writeHead(403);
      return res.end("Forbidden");
    }
    return sendJson(res, 200, {
      token: MCP_TOKEN,
      endpoint: "http://127.0.0.1:" + PORT + "/mcp"
    });
  }

  if (pathname === "/api/mcp/status") {
    if (req.method !== "GET" || !isLoopbackHost(req)) {
      res.writeHead(403);
      return res.end("Forbidden");
    }
    return sendJson(res, 200, {
      editorConnected: true,
      chatgptRecentlyConnected: Date.now() - lastMcpRequestAt < 60000,
      lastMcpRequestAt: lastMcpRequestAt || null
    });
  }

  if (pathname === "/api/mcp/next") {
    if (req.method !== "GET" || !isLoopbackHost(req) || !hasMcpAuth(req)) {
      res.writeHead(403);
      return res.end("Forbidden");
    }
    return sendJson(res, 200, { command: pendingCommands.shift() || null });
  }

  if (pathname === "/api/mcp/result") {
    if (req.method !== "POST" || !isLoopbackHost(req) || !hasMcpAuth(req)) {
      res.writeHead(403);
      return res.end("Forbidden");
    }
    try {
      const data = await readJson(req, 256 * 1024);
      const waiting = waitingCommands.get(String(data.id || ""));
      if (!waiting) return sendJson(res, 404, { error: "Command not found" });
      if (data.error) waiting.reject(new Error(String(data.error).slice(0, 500)));
      else waiting.resolve(data.result ?? { success: true });
      return sendJson(res, 200, { success: true });
    } catch {
      return sendJson(res, 400, { error: "Invalid result" });
    }
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { Allow: "GET, HEAD" });
    return res.end("Method Not Allowed");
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
    res.writeHead(200, {
      "Content-Type": type,
      "Content-Length": file.length,
      "X-Content-Type-Options": "nosniff"
    });
    res.end(req.method === "HEAD" ? undefined : file);
  } catch (error) {
    const status = error.code === "ENOENT" || error.code === "EISDIR" ? 404 : 500;
    res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(status === 404 ? "Not Found" : "Internal Server Error");
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("RoStudio running at http://127.0.0.1:" + PORT);
  console.log("MCP endpoint: http://127.0.0.1:" + PORT + "/mcp");
  console.log("MCP Bearer token (keep private): " + MCP_TOKEN);
  console.log("Open the Editor locally at http://127.0.0.1:" + PORT + "/editor.html");
});

server.on("error", error => {
  if (error.code === "EADDRINUSE") {
    console.error("A porta " + PORT + " já está ocupada. Altera PORT no início do server.js.");
    process.exitCode = 1;
    return;
  }
  console.error("Erro ao iniciar o servidor:", error);
  process.exitCode = 1;
});
