// Smoke test: starts the MCP server over stdio and calls the crowd tools.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
const c = new Client({ name: "smoke", version: "0" });
await c.connect(new StdioClientTransport({ command: "node", args: ["packages/mcp-server/src/server.js"], env: { ...process.env, CT_CROWD_API: process.env.CT_CROWD_API || "" } }));
const names = (await c.listTools()).tools.map((t) => t.name);
for (const n of ["measured_speed", "fix_success_rate", "report_fix_result"]) if (!names.includes(n)) throw new Error("missing " + n);
const show = async (name, args) => { const r = await c.callTool({ name, arguments: args }); console.log(name, r.isError ? "ERR" : "ok", r.content[0].text.slice(0, 260).replace(/\n\s*/g, " ")); return r; };
await show("measured_speed", { gpu: process.argv[2] || "RTX 3060" });
await show("fix_success_rate", { error: "torch.cuda.OutOfMemoryError: CUDA out of memory. Tried to allocate 2.00 GiB", os: "Windows" });
await show("fix_success_rate", { error: "gpu-cuda-out-of-memory" });
await show("fix_success_rate", { error: "zzz nothing" });
await show("report_fix_result", { errorId: "gpu-cuda-out-of-memory", worked: true });
await c.close();
