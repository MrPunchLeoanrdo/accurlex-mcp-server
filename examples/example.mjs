// accurLex MCP - JavaScript 示例（Node.js >= 18）
const ENDPOINT = process.env.ENDPOINT || 'https://accurlex.com/mcp/stream';
const API_KEY = process.env.API_KEY || 'ak_live_YOUR_API_KEY';

const response = await fetch(ENDPOINT, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${API_KEY}`,
    'MCP-Protocol-Version': '2026-07-28',
    'Mcp-Method': 'tools/call',
    'Mcp-Name': 'accurlex_legal_qa',
    Accept: 'application/json, text/event-stream',
    'Content-Type': 'application/json'
  },
  body: JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: {
      name: 'accurlex_legal_qa',
      arguments: {
        question: '合同约定的违约金过高时，可以请求法院调整吗？',
        mode: 'deep'
      },
      _meta: {
        'io.modelcontextprotocol/protocolVersion': '2026-07-28'
      }
    }
  })
});

const body = await response.text();
console.log(body);
