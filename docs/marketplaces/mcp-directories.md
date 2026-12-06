# CodePulse Across Free MCP Directories

CodePulse exposes **18 MCP tools** over both `stdio` and Streamable HTTP (`POST /mcp`) via `@codepulse-oss/cli` and `@codepulse-oss/mcp`. All directories below are **100% free (`$0`)** for open-source submission.

## Ready Manifests in Repository Root

| Directory | Manifest File | Submission URL |
| --- | --- | --- |
| **Official MCP Registry** | [`server.json`](../../server.json) | https://registry.modelcontextprotocol.io (publish via `mcp-publisher`) |
| **Smithery.ai** | [`smithery.yaml`](../../smithery.yaml) | https://smithery.ai/new (`codepulse-oss/CodePulse`) |
| **Glama.ai** | [`glama.json`](../../glama.json) | https://glama.ai/mcp/servers/add (`codepulse-oss/CodePulse`) |
| **PulseMCP & mcp.so** | [`server.json`](../../server.json) | https://www.pulsemcp.com/servers / https://mcp.so/submit |
| **Awesome MCP Servers** | [`README.md`](../../README.md) | PR to `punkpeye/awesome-mcp-servers` & `appcypher/awesome-mcp-servers` |

## Quick Copy-Paste MCP Client Snippet

```json
{
  "mcpServers": {
    "codepulse": {
      "command": "npx",
      "args": ["-y", "@codepulse-oss/cli", "mcp", "--stdio"]
    }
  }
}
```
