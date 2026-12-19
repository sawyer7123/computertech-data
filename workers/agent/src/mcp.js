// Remote MCP server (Streamable HTTP, stateless, JSON responses) at POST /mcp.
// Same data and same metering as the REST API: tools/list and initialize are free,
// each tools/call spends one call (free daily allowance, then a prepaid key or a payment).

const SUPPORTED = ["2025-11-25", "2025-06-18", "2025-03-26"];
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const num = (description) => ({ type: "number", description });
const str = (description) => ({ type: "string", description });

// Tool name -> { path, title, description, schema, map(args) -> query params }
export const TOOLS = {
  compare_token_costs: {
    path: "/v1/compare", title: "Compare token costs across models",
    description: "Use BEFORE choosing a model for a job. Give the input and output tokens of one call (and how many calls); returns the cost on every tracked hosted model in USD, cheapest first, with quality scores so you can see what each saving gives up.",
    schema: { input_tokens: num("Input tokens per call"), output_tokens: num("Output tokens per call"), calls: num("Number of calls (default 1)"), models: str("Optional comma-separated model ids to limit the comparison") },
    required: ["input_tokens"],
    map: (a) => ({ in: a.input_tokens, out: a.output_tokens, calls: a.calls, models: a.models }),
  },
  pick_model: {
    path: "/v1/pick", title: "Pick the best model for a task and budget",
    description: "Returns the best and the best-value hosted AI model for a task (coding, writing, reasoning, vision, agents, any) under an optional price cap per 1M output tokens. Use when you must choose a model and don't want to research prices.",
    schema: { task: str("coding | writing | reasoning | vision | agents | any"), max_price_out: num("Max USD per 1M output tokens"), open: { type: "boolean", description: "Only open-weight models" } },
    map: (a) => ({ task: a.task, max_price_out: a.max_price_out, open: a.open }),
  },
  list_models: {
    path: "/v1/models", title: "Search the AI model price ledger",
    description: "Current price per 1M tokens, context window, max output, reasoning support and quality for hosted AI models. Filter by lab, price, context; sort by quality, price or context.",
    schema: { lab: str("Lab name, e.g. anthropic, openai, google, deepseek"), max_price_in: num("Max USD per 1M input tokens"), max_price_out: num("Max USD per 1M output tokens"), min_context: num("Min context window in tokens"), reasoning: { type: "boolean" }, sort: str("quality | price | context") },
    map: (a) => a,
  },
  model_price_history: {
    path: "/v1/history", title: "Price history of a model",
    description: "Every dated change to a model's price, context or quality since tracking began, with the % price change. Use to tell if a model just got cheaper or a price is about to matter.",
    schema: { model: str("Model id or name") }, required: ["model"],
    map: (a) => ({ model: a.model }),
  },
  model_retirement: {
    path: "/v1/lifecycle", title: "Check if a model is deprecated",
    description: "Deprecation and shutdown dates for AI models, with the suggested replacement. Check before hard-coding a model id in code or a config.",
    schema: { model: str("Model id or name; omit for the full list") },
    map: (a) => ({ model: a.model }),
  },
  api_status: {
    path: "/v1/status", title: "Is an AI or developer API up right now",
    description: "Live reachability, latency and uptime from our probes for AI and developer APIs. Use when a call fails, to tell an outage from your own bug.",
    schema: { id: str("Service id or name, e.g. anthropic, openai, github") }, required: ["id"],
    map: (a) => ({ id: a.id }),
  },
  mcp_trust_check: {
    path: "/v1/trust", title: "Trust grade for an MCP server",
    description: "A-F trust grade for an MCP server before you install or connect it: publisher, maintenance, licence and permissions it asks for.",
    schema: { server: str("Server name or repo, e.g. github, filesystem") }, required: ["server"],
    map: (a) => ({ q: a.server }),
  },
  local_gpu_fit: {
    path: "/v1/fit", title: "Which local models run on a GPU",
    description: "Local AI models that fit a GPU's VRAM (plus system RAM), with estimated tokens/sec and real measured browser benchmarks where we have them.",
    schema: { gpu: str("GPU name, e.g. RTX 3060"), vram: num("VRAM in GB if the GPU is unknown"), ram: num("System RAM in GB") },
    map: (a) => a,
  },
  fix_error: {
    path: "/v1/fix", title: "Verified fix for an error message",
    description: "Paste an error message (CUDA/GPU, Ollama, Python, Windows, AI API errors); returns the matching verified fix steps and how often they worked for others.",
    schema: { error: str("The error message text") }, required: ["error"],
    map: (a) => ({ q: a.error }),
  },
};

const rpc = (id, result) => ({ jsonrpc: "2.0", id, result });
const rpcErr = (id, code, message, data) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data ? { data } : {}) } });

export function toolList() {
  return Object.entries(TOOLS).map(([name, t]) => ({
    name, title: t.title, description: t.description, annotations: { title: t.title, ...RO },
    inputSchema: { type: "object", properties: t.schema, ...(t.required ? { required: t.required } : {}), additionalProperties: false },
  }));
}

export async function mcp(req, env, ctx) {
  const { now, fetchImpl, meter, answer, json, origin, cfg } = ctx;
  if (req.method === "GET") return json({ error: "use POST: this MCP server is stateless and does not open an SSE stream" }, 405, { allow: "POST" });
  if (req.method === "DELETE") return new Response(null, { status: 405 });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  let msg;
  try { msg = await req.json(); } catch { return json(rpcErr(null, -32700, "Parse error"), 400); }
  if (Array.isArray(msg) || !msg || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return json(rpcErr(msg && msg.id, -32600, "Invalid Request"), 400);
  if (msg.id === undefined) return new Response(null, { status: 202 }); // notification

  const { id, method, params = {} } = msg;
  switch (method) {
    case "initialize": {
      const v = SUPPORTED.includes(params.protocolVersion) ? params.protocolVersion : SUPPORTED[0];
      return json(rpc(id, {
        protocolVersion: v,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "computertech", title: "computertech.co: check before you spend", version: "2.0.0", websiteUrl: "https://computertech.co" },
        instructions: `Check costs, models, outages and MCP trust before your agent spends tokens or money. ${cfg.free} free tool calls a day, no key. Then ${cfg.calls} calls for ${cfg.sats} sats (Lightning) or $${(cfg.cents / 100).toFixed(2)} USDC on Base: get a key at ${origin}/v1/buy and send it as Authorization: Bearer <key>.`,
      }));
    }
    case "ping": return json(rpc(id, {}));
    case "tools/list": return json(rpc(id, { tools: toolList() }));
    case "tools/call": {
      const t = TOOLS[params.name];
      if (!t) return json(rpcErr(id, -32602, `Unknown tool: ${params.name}`));
      const args = params.arguments || {};
      for (const r of t.required || []) if (args[r] == null || args[r] === "") return json(rpc(id, { isError: true, content: [{ type: "text", text: `Missing argument: ${r}` }] }));
      const m = await meter(req, env, t.path, now, fetchImpl);
      if (m.response) {
        const body = await m.response.json().catch(() => ({}));
        const text = m.response.status === 402 || m.response.status === 429
          ? `Free calls for today are used up. Buy ${cfg.calls} calls for ${cfg.sats} sats or $${(cfg.cents / 100).toFixed(2)} USDC at ${origin}/v1/buy (no account), then reconnect with the header Authorization: Bearer <key>. Free calls reset at 00:00 UTC.`
          : `Payment problem: ${body.error || m.response.status}${body.reason ? " (" + body.reason + ")" : ""}.`;
        return json(rpc(id, { isError: true, content: [{ type: "text", text }], structuredContent: body }));
      }
      const url = new URL(origin + t.path);
      for (const [k, v] of Object.entries(t.map(args))) if (v != null && v !== "") url.searchParams.set(k, String(v));
      let data;
      try { data = await answer(t.path, url, fetchImpl); } catch (e) {
        return json(rpc(id, { isError: true, content: [{ type: "text", text: "Data source unavailable, try again shortly: " + (e.message || e) }] }));
      }
      const meta = {};
      for (const [k, v] of Object.entries(m.headers)) meta["computertech/" + k.replace(/^x-/, "")] = v;
      return json(rpc(id, { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data, _meta: meta }), 200, m.headers);
    }
    default: return json(rpcErr(id, -32601, `Method not found: ${method}`));
  }
}
