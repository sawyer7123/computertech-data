// Remote MCP server (Streamable HTTP, stateless, JSON responses) at POST /mcp.
// Same data and same metering as the REST API: tools/list and initialize are free,
// each tools/call spends one call (free daily allowance, then a prepaid key or a payment).

const SUPPORTED = ["2025-11-25", "2025-06-18"]; // 2025-03-26 needs JSON-RPC batches, which we do not take
// Browsers may only call from these origins; clients without an Origin header (servers, CLIs, hosted connectors) are fine.
const ORIGINS = [/^https:\/\/(www\.)?computertech\.co$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const MAX_BODY = 16_384;
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const num = (description) => ({ type: "number", description });
const str = (description) => ({ type: "string", maxLength: 500, description });
const int = (description) => ({ type: "integer", minimum: 0, maximum: 100_000_000, description });

// Tool name -> { path, title, description, schema, map(args) -> query params }
export const TOOLS = {
  compare_token_costs: {
    path: "/v1/compare", title: "Compare token costs across models",
    description: "Cost of a workload on every tracked hosted AI model, in USD, cheapest first, with quality scores so you can see what each saving gives up. Give input and output tokens per call and the number of calls (default 1, output default 0).",
    schema: { input_tokens: int("Input tokens per call"), output_tokens: int("Output tokens per call (default 0)"), calls: int("Number of calls (default 1)"), models: str("Optional comma-separated model ids to limit the comparison") },
    required: ["input_tokens"],
    map: (a) => ({ in: a.input_tokens, out: a.output_tokens, calls: a.calls, models: a.models }),
  },
  recommend_ai_model: {
    path: "/v1/pick", title: "Recommend an AI model for a task and budget",
    description: "The best and the best-value hosted AI model for a task, from current prices and benchmark scores, under an optional price cap per 1M output tokens (default: no cap).",
    schema: { task: { type: "string", enum: ["coding", "writing", "reasoning", "vision", "agents", "any"], description: "Task type (default any)" }, max_price_out: num("Max USD per 1M output tokens"), open: { type: "boolean", description: "Only open-weight models" } },
    map: (a) => ({ task: a.task, max_price_out: a.max_price_out, open: a.open }),
  },
  list_models: {
    path: "/v1/models", title: "Search the AI model price ledger",
    description: "Current price per 1M tokens, context window, max output, reasoning support and quality for hosted AI models. Filter by lab, price, context; sort by quality, price or context.",
    schema: { lab: str("Lab name, e.g. anthropic, openai, google, deepseek"), max_price_in: num("Max USD per 1M input tokens"), max_price_out: num("Max USD per 1M output tokens"), min_context: int("Min context window in tokens"), reasoning: { type: "boolean", description: "Only reasoning models" }, sort: { type: "string", enum: ["quality", "price", "context"], description: "Sort order (default quality)" } },
    map: (a) => a,
  },
  model_price_history: {
    path: "/v1/history", title: "Price history of a model",
    description: "Every dated change to a model's price, context or quality since tracking began, with the % price change. Use to tell if a model just got cheaper or a price is about to matter.",
    schema: { model: str("Model id or name") }, required: ["model"],
    map: (a) => ({ model: a.model }),
  },
  check_model_deprecation: {
    path: "/v1/lifecycle", title: "Check if a model is deprecated",
    description: "Deprecation and shutdown dates for AI models, with the suggested replacement. Useful before hard-coding a model id in code or a config.",
    schema: { model: str("Model id or name; omit for the full list") },
    map: (a) => ({ model: a.model }),
  },
  check_api_status: {
    path: "/v1/status", title: "Check if an AI or developer API is up",
    description: "Reachability, latency and uptime of AI and developer APIs from our scheduled probes (see the checked time in the answer). Helps tell a provider outage from your own bug.",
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
    schema: { gpu: str("GPU name, e.g. RTX 3060"), vram: num("VRAM in GB if the GPU is not in our list"), ram: num("System RAM in GB") },
    map: (a) => a,
  },
  find_error_fix: {
    path: "/v1/fix", title: "Find the fix for an error message",
    description: "Match an error message (CUDA/GPU, Ollama, Python, Windows, AI API errors) to computertech.co's fix guide: cause, fix steps, and how often the fix worked for people who reported back.",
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

// Small JSON Schema check for our flat tool inputs: required, types, enums, bounds, no unknown keys.
export function validate(args, t) {
  if (args === null || typeof args !== "object" || Array.isArray(args)) return "arguments must be an object";
  for (const k of Object.keys(args)) if (!Object.hasOwn(t.schema, k)) return `unknown argument: ${k}`;
  for (const r of t.required || []) if (args[r] == null || args[r] === "") return `missing argument: ${r}`;
  for (const [k, v] of Object.entries(args)) {
    if (v == null) continue;
    const sc = t.schema[k];
    if (sc.type === "string" && (typeof v !== "string" || v.length > (sc.maxLength || 500))) return `${k} must be a string up to ${sc.maxLength || 500} characters`;
    if (sc.type === "number" && (typeof v !== "number" || !Number.isFinite(v) || v < 0)) return `${k} must be a non-negative number`;
    if (sc.type === "integer" && (!Number.isInteger(v) || v < sc.minimum || v > sc.maximum)) return `${k} must be a whole number from ${sc.minimum} to ${sc.maximum}`;
    if (sc.type === "boolean" && typeof v !== "boolean") return `${k} must be true or false`;
    if (sc.enum && !sc.enum.includes(v)) return `${k} must be one of: ${sc.enum.join(", ")}`;
  }
  return null;
}

const PAY_HELP = {
  free_calls_used_up: "Today's free calls are used up (they reset at 00:00 UTC).",
  key_empty_or_unknown: "This key has no calls left, or it is not a computertech.co key.",
  token_used_up: "This Lightning token has no calls left.",
};

export async function mcp(req, env, ctx) {
  const { now, fetchImpl, meter, answer, json, origin, cfg } = ctx;
  const o = req.headers.get("origin");
  if (o && !ORIGINS.some((r) => r.test(o))) return json({ error: "origin_not_allowed" }, 403);
  const pv = req.headers.get("mcp-protocol-version");
  if (pv && !SUPPORTED.includes(pv)) return json(rpcErr(null, -32600, `Unsupported MCP-Protocol-Version: ${pv}. Supported: ${SUPPORTED.join(", ")}`), 400);
  if (req.method === "GET") return json({ error: "use POST: this MCP server is stateless and does not open an SSE stream" }, 405, { allow: "POST" });
  if (req.method === "DELETE") return new Response(null, { status: 405 });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  if (Number(req.headers.get("content-length") || 0) > MAX_BODY) return json(rpcErr(null, -32600, "Request too large"), 413);
  let msg;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY) return json(rpcErr(null, -32600, "Request too large"), 413);
    msg = JSON.parse(text);
  } catch { return json(rpcErr(null, -32700, "Parse error"), 400); }
  if (Array.isArray(msg)) return json(rpcErr(null, -32600, "Batches are not supported"), 400);
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") return json(rpcErr(msg && msg.id, -32600, "Invalid Request"), 400);
  if (msg.id === undefined) return new Response(null, { status: 202 }); // notification
  if (msg.id === null || !["string", "number"].includes(typeof msg.id)) return json(rpcErr(null, -32600, "id must be a string or number"), 400);

  const { id, method } = msg;
  const params = msg.params && typeof msg.params === "object" && !Array.isArray(msg.params) ? msg.params : {};
  switch (method) {
    case "initialize": {
      const v = SUPPORTED.includes(params.protocolVersion) ? params.protocolVersion : SUPPORTED[0];
      return json(rpc(id, {
        protocolVersion: v,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "computertech", title: "computertech.co: AI model pricing and API reliability", version: "2.0.0", websiteUrl: "https://computertech.co" },
        instructions: `Check AI model costs, picks, deprecations, API outages and MCP trust before your agent spends tokens or money. ${cfg.free} free tool calls a day, no key. Then ${cfg.calls} calls for ${cfg.sats} sats (Lightning) or $${(cfg.cents / 100).toFixed(2)} USDC on Base: get a key at ${origin}/v1/buy and send it as Authorization: Bearer <key>.`,
      }));
    }
    case "ping": return json(rpc(id, {}));
    case "tools/list": return json(rpc(id, { tools: toolList() }));
    case "tools/call": {
      const name = params.name;
      if (typeof name !== "string" || !Object.hasOwn(TOOLS, name)) return json(rpcErr(id, -32602, `Unknown tool: ${String(name)}`));
      const t = TOOLS[name];
      const args = params.arguments ?? {};
      const bad = validate(args, t);
      if (bad) return json(rpc(id, { isError: true, content: [{ type: "text", text: `Invalid arguments: ${bad}` }] }));

      const m = await meter(req, env, t.path, now, fetchImpl);
      if (m.response) {
        const body = await m.response.json().catch(() => ({}));
        const buy = `Buy ${cfg.calls} calls for ${cfg.sats} sats or $${(cfg.cents / 100).toFixed(2)} USDC at ${origin}/v1/buy (no account), then send the header Authorization: Bearer <key> on this MCP connection.`;
        let text;
        if (body.error === "payments_not_configured_yet") text = "Today's free calls are used up and paid calls are not open yet. Free calls reset at 00:00 UTC.";
        else if (m.response.status === 402 && body.error === "payment_required") text = `${PAY_HELP[body.reason] || "Payment needed."} ${buy}`;
        else text = `Payment problem: ${body.error || m.response.status}${body.reason ? " (" + body.reason + ")" : ""}.`;
        return json(rpc(id, { isError: true, content: [{ type: "text", text }], structuredContent: body }));
      }
      // Only counters go to _meta; a new key stays in the X-CT-Key response header.
      const meta = {};
      for (const k of ["x-calls-left", "x-free-calls-left"]) if (m.headers[k] != null) meta["computertech/" + k.slice(2)] = Number(m.headers[k]);
      const url = new URL(origin + t.path);
      for (const [k, v] of Object.entries(t.map(args))) if (v != null && v !== "") url.searchParams.set(k, String(v));
      let data;
      try { data = await answer(t.path, url, fetchImpl); } catch (e) {
        return json(rpc(id, { isError: true, content: [{ type: "text", text: "Data source unavailable, try again shortly: " + (e.message || e) }], _meta: meta }), 200, m.headers);
      }
      return json(rpc(id, { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data, _meta: meta }), 200, m.headers);
    }
    default: return json(rpcErr(id, -32601, `Method not found: ${method}`));
  }
}
