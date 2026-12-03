# computertech-mcp

MCP server for AI model pricing, leaderboard and "can my GPU run it?" data, by [computertech.co](https://computertech.co). Free, no API key. Leaderboard data refreshes daily.

## Use it

Claude Desktop / Cursor / any MCP client:

```json
{ "mcpServers": { "computertech": { "command": "npx", "args": ["-y", "computertech-mcp"] } } }
```

Claude Code: `claude mcp add computertech -- npx -y computertech-mcp`

## Tools

| Tool | What it answers |
|---|---|
| `list_ai_models` | Top AI models with API prices, context and benchmark scores |
| `get_ai_model` | Full details for one model |
| `estimate_api_cost` | What a token workload costs on several models |
| `cheapest_models` | Cheapest models above a quality bar |
| `can_gpu_run_model` | Does GPU X run local model Y, at what quant and speed? |
| `what_can_gpu_run` | Everything a GPU can run ("What can an RTX 3060 run?") |
| `route_model` | Cheapest model good enough for a task, with cascade tip |
| `find_api_or_mcp` | Directory of AI APIs and MCP servers: auth, docs, daily health |
| `check_model_id` | Is a model ID live, deprecated or retired, and what replaces it |
| `check_mcp_server` | Trust grade (A-D) for an MCP server or npm package: maintainer, license, install scripts, advisories |
| `list_gpus` / `list_local_models` | Browse the databases |

Data: [sawyer7123/computertech-data](https://github.com/sawyer7123/computertech-data). Web tools: [computertech.co](https://computertech.co). MIT licence; please keep the source link when you cite results.

## Crowdsourced tools
- `measured_speed`: real tokens/sec for a GPU, measured in visitors' browsers.
- `fix_success_rate`: documented fix steps for an error plus how often they worked, by OS and GPU family.
- `report_fix_result`: send back whether a fix worked (anonymous; set `CT_CROWD_API` to override the endpoint).
