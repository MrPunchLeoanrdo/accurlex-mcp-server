# 客户端配置

端点：`https://accurlex.com/mcp/stream`（Streamable HTTP，协议 `2026-07-28`）

所有配置都需要把 `ak_live_YOUR_API_KEY` 替换为开放平台控制台创建的 API Key。

## Cursor / Claude Code / VS Code（.mcp.json）

```json
{
  "mcpServers": {
    "accurlex": {
      "type": "http",
      "url": "https://accurlex.com/mcp/stream",
      "headers": {
        "Authorization": "Bearer ak_live_YOUR_API_KEY"
      }
    }
  }
}
```

也可以直接运行生成器拿到配置：

```bash
npx accurlex-mcp-server --key ak_live_YOUR_API_KEY
```

## Codex CLI（~/.codex/config.toml）

```toml
[mcp_servers.accurlex]
type = "http"
url = "https://accurlex.com/mcp/stream"
headers = { Authorization = "Bearer ak_live_YOUR_API_KEY" }
```

生成器输出 TOML：

```bash
npx accurlex-mcp-server --key ak_live_YOUR_API_KEY --format toml
```

## Trae / Dify / 其他支持 Streamable HTTP 的客户端

在 MCP / 连接器设置中添加远程服务器：

- 类型：`HTTP`（Streamable）
- URL：`https://accurlex.com/mcp/stream`
- 请求头：`Authorization: Bearer ak_live_YOUR_API_KEY`

保存后刷新工具列表即可看到 5 个工具。

## 说明

- 仅支持 `2026-07-28` 及之后的协议版本；旧版 initialize 握手（2024/2025）不兼容
- 每个 POST 只接受一条 JSON-RPC 2.0 消息
- 服务端无状态、不提供请求级去重；重复发送同一请求会按新请求重复计费，客户端应避免自动重试付费工具调用
