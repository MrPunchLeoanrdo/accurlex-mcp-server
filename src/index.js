#!/usr/bin/env node
'use strict';

// accurLex MCP 接入配置生成器。
// 远程 MCP 端点：POST https://accurlex.com/mcp/stream（Streamable HTTP，协议 2026-07-28）
// 用法：
//   npx accurlex-mcp-server                       # 输出 mcpServers JSON（占位 Key）
//   npx accurlex-mcp-server --key ak_live_xxx     # 输出带真实 Key 的 JSON
//   npx accurlex-mcp-server --format toml --key ak_live_xxx
//   npx accurlex-mcp-server --list-tools          # 列出可用工具

const fs = require('fs');
const path = require('path');

const DEFAULT_URL = 'https://accurlex.com/mcp/stream';
const PLACEHOLDER_KEY = 'ak_live_YOUR_API_KEY';

function readTools() {
    const file = path.join(__dirname, '..', 'schemas', 'tools.json');
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(parsed.tools) ? parsed.tools : [];
}

function printHelp() {
    process.stdout.write([
        'accurlex-mcp-server - accurLex 远程 MCP 接入配置生成器',
        '',
        '用法:',
        '  npx accurlex-mcp-server [--key <api_key>] [--url <endpoint>] [--format json|toml]',
        '  npx accurlex-mcp-server --list-tools',
        '',
        '选项:',
        '  -k, --key        开放平台 API Key（ak_live_ 开头）；省略时输出占位符',
        '  -u, --url        服务端点，默认 https://accurlex.com/mcp/stream',
        '  -f, --format     输出格式：json（默认）或 toml',
        '      --list-tools 列出 MCP 工具',
        '  -v, --version    显示版本',
        '  -h, --help       显示帮助',
        ''
    ].join('\n'));
}

function parseArgs(argv) {
    const args = { key: '', url: DEFAULT_URL, format: 'json', listTools: false };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        const next = () => argv[++i] || '';
        if (arg === '--key' || arg === '-k') args.key = next();
        else if (arg === '--url' || arg === '-u') args.url = next() || DEFAULT_URL;
        else if (arg === '--format' || arg === '-f') args.format = (next() || 'json').toLowerCase();
        else if (arg === '--list-tools') args.listTools = true;
        else if (arg === '--version' || arg === '-v') {
            process.stdout.write(require('../package.json').version + '\n');
            process.exit(0);
        } else if (arg === '--help' || arg === '-h') {
            printHelp();
            process.exit(0);
        }
    }
    return args;
}

function printJson(args) {
    const config = {
        mcpServers: {
            accurlex: {
                type: 'http',
                url: args.url,
                headers: {
                    Authorization: 'Bearer ' + (args.key || PLACEHOLDER_KEY)
                }
            }
        }
    };
    process.stdout.write(JSON.stringify(config, null, 2) + '\n');
}

function printToml(args) {
    const lines = [
        '[mcp_servers.accurlex]',
        'type = "http"',
        'url = "' + args.url + '"',
        'headers = { Authorization = "Bearer ' + (args.key || PLACEHOLDER_KEY) + '" }'
    ];
    process.stdout.write(lines.join('\n') + '\n');
}

function printTools() {
    const tools = readTools();
    process.stdout.write('accurLex MCP 工具（' + tools.length + '）：\n');
    for (const tool of tools) {
        const required = Array.isArray(tool.inputSchema && tool.inputSchema.required)
            ? tool.inputSchema.required.join(', ')
            : '无';
        process.stdout.write('  - ' + tool.name + '（必填：' + required + '）\n');
    }
}

function main() {
    const args = parseArgs(process.argv.slice(2));
    if (args.listTools) {
        printTools();
        return;
    }
    if (args.format === 'toml') printToml(args);
    else printJson(args);
}

main();
