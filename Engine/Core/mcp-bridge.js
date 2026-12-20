(() => {
  const status = document.getElementById("mcp-bridge-state");
  const clientStatus = document.getElementById("mcp-client-state");
  const endpointInput = document.getElementById("mcp-endpoint");
  const tokenInput = document.getElementById("mcp-token");
  let token = "";
  let stopped = false;

  async function postResult(id, result, error) {
    await fetch("/api/mcp/result", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + token },
      body: JSON.stringify({ id, result, error })
    });
  }

  async function poll() {
    if (stopped || !token) return;
    try {
      const response = await fetch("/api/mcp/next", {
        headers: { "Authorization": "Bearer " + token },
        cache: "no-store"
      });
      if (!response.ok) throw new Error("Bridge local indisponível");
      const data = await response.json();
      if (data.command) {
        try {
          const result = await window.RoStudioMCP.execute(data.command);
          await postResult(data.command.id, result);
        } catch (error) {
          await postResult(data.command.id, null, error?.message || "Erro ao executar ferramenta");
        }
      }
      const statusResponse = await fetch("/api/mcp/status", { cache: "no-store" });
      if (statusResponse.ok) {
        const state = await statusResponse.json();
        if (clientStatus) clientStatus.textContent = state.chatgptRecentlyConnected
          ? "Pedido MCP recebido recentemente"
          : "À espera de pedidos do ChatGPT";
      }
    } catch (error) {
      if (status) status.textContent = "Bridge desligada";
      if (clientStatus) clientStatus.textContent = error.message;
    }
    window.setTimeout(poll, 800);
  }

  async function start() {
    if (location.hostname !== "127.0.0.1" && location.hostname !== "localhost") {
      if (status) status.textContent = "Abre o Editor pelo endereço local";
      if (clientStatus) clientStatus.textContent = "Usa http://127.0.0.1:3000/editor.html neste dispositivo.";
      return;
    }
    try {
      const response = await fetch("/api/mcp/local-config", { cache: "no-store" });
      if (!response.ok) throw new Error("Não foi possível obter a configuração local");
      const config = await response.json();
      token = config.token;
      if (endpointInput) endpointInput.value = config.endpoint;
      if (tokenInput) tokenInput.value = token;
      if (status) status.textContent = "Bridge local ligada";
      poll();
    } catch (error) {
      if (status) status.textContent = "Bridge indisponível";
      if (clientStatus) clientStatus.textContent = error.message;
    }
  }

  document.getElementById("mcp-button")?.addEventListener("click", () => {
    document.getElementById("mcp-panel")?.classList.toggle("open");
  });
  document.getElementById("mcp-close")?.addEventListener("click", () => {
    document.getElementById("mcp-panel")?.classList.remove("open");
  });
  document.getElementById("mcp-copy-endpoint")?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(endpointInput.value); }
    catch { endpointInput.select(); document.execCommand("copy"); }
  });
  document.getElementById("mcp-copy-token")?.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(tokenInput.value); }
    catch { tokenInput.select(); document.execCommand("copy"); }
  });

  window.addEventListener("DOMContentLoaded", start, { once: true });
})();
