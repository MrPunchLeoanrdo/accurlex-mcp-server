#!/usr/bin/env bash
# accurLex MCP - curl 示例（Streamable HTTP，协议 2026-07-28）
set -euo pipefail

ENDPOINT="${ENDPOINT:-https://accurlex.com/mcp/stream}"
API_KEY="${API_KEY:-ak_live_YOUR_API_KEY}"

# 1) 协议协商
curl -sS -X POST "$ENDPOINT" \
  -H "Authorization: Bearer $API_KEY" \
  -H "MCP-Protocol-Version: 2026-07-28" \
  -H "Mcp-Method: server/discover" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}}'

echo

# 2) 调用工具：法律问答（deep 免费模式）
curl -sS -X POST "$ENDPOINT" \
  -H "Authorization: Bearer $API_KEY" \
  -H "MCP-Protocol-Version: 2026-07-28" \
  -H "Mcp-Method: tools/call" \
  -H "Mcp-Name: accurlex_legal_qa" \
  -H "Accept: application/json, text/event-stream" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"accurlex_legal_qa","arguments":{"question":"合同约定的违约金过高时，可以请求法院调整吗？","mode":"deep"},"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28"}}}'
