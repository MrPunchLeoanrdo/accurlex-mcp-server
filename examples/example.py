"""accurLex MCP - Python 示例（标准库）"""
import json
import os
from urllib.request import Request, urlopen

ENDPOINT = os.environ.get("ENDPOINT", "https://accurlex.com/mcp/stream")
API_KEY = os.environ.get("API_KEY", "ak_live_YOUR_API_KEY")

payload = json.dumps({
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
        "name": "accurlex_legal_qa",
        "arguments": {
            "question": "合同约定的违约金过高时，可以请求法院调整吗？",
            "mode": "deep",
        },
        "_meta": {
            "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        },
    },
}).encode("utf-8")

request = Request(
    ENDPOINT,
    data=payload,
    headers={
        "Authorization": f"Bearer {API_KEY}",
        "MCP-Protocol-Version": "2026-07-28",
        "Mcp-Method": "tools/call",
        "Mcp-Name": "accurlex_legal_qa",
        "Accept": "application/json, text/event-stream",
        "Content-Type": "application/json",
    },
    method="POST",
)

with urlopen(request) as response:
    print(response.read().decode("utf-8"))
