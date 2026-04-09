#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import dotenv from 'dotenv';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

// Load .env from the package directory (parent of src/), regardless of cwd
const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '..', '.env') });

const REQUEST_TIMEOUT_MS = Number(process.env.ACCURLEX_REQUEST_TIMEOUT_MS || 600000);
const PROXY_BASE_URL = (process.env.ACCURLEX_PROXY_BASE_URL || '').trim();
const API_BASE_URL = (process.env.ACCURLEX_API_BASE_URL || '').trim();
const BILLING_PHONE = (process.env.ACCURLEX_BILLING_PHONE || '').trim();
const BEARER_TOKEN = (process.env.ACCURLEX_BEARER_TOKEN || '').trim();

const TEXT_FILE_EXTENSIONS = new Set(['.txt', '.text', '.md', '.json', '.csv']);
const MAX_INPUT_CHARS = 10000;
const MAX_INPUT_CHARS_PAID = 30000;

const server = new Server(
  {
    name: 'accurlex-mcp-server',
    version: '0.4.2',
  },
  {
    capabilities: {
      tools: {},
    },
  },
);

const tools = [
  {
    name: 'accurlex_legal_qa',
    description: 'Answer a Chinese-law legal question using accurLex deep or expert mode.',
    inputSchema: {
      type: 'object',
      properties: {
        question: { type: 'string', maxLength: 30000, description: 'The legal question to analyze (free/deep: max 10000 chars, expert: max 30000 chars).' },
        mode: {
          type: 'string',
          enum: ['deep', 'expert'],
          default: 'deep',
          description: 'deep = free query quota, requires registered account (ACCURLEX_BILLING_PHONE). expert = paid mode, costs points.',
        },
        history: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              role: { type: 'string', enum: ['user', 'assistant'] },
              content: { type: 'string' },
            },
            required: ['role', 'content'],
          },
        },
        context_text: { type: 'string', maxLength: 30000, description: 'Optional background facts or extracted file text (free/deep: max 10000 chars, expert: max 30000 chars).' },
      },
      required: ['question'],
    },
  },

  {
    name: 'accurlex_contract_review',
    description: 'Review contract text and generate a written review opinion (审查意见书) from a specified standpoint.',
    inputSchema: {
      type: 'object',
      properties: {
        contract_text: {
          type: 'string',
          maxLength: 30000,
          description: 'The contract text to review. Combined with standpoint must not exceed 30000 chars.',
        },
        file_ref: { type: 'string', description: 'Local plaintext file path as alternative to contract_text.' },
        standpoint: {
          type: 'string',
          maxLength: 30000,
          description: 'Your review standpoint and requirements, e.g. "我是甲方（买方），请重点审查付款条款和违约责任".',
        },
        reviewer_name: { type: 'string', maxLength: 40, description: 'Reviewer name for the opinion header, e.g. "张律师".' },
      },
      required: ['standpoint'],
    },
  },
  {
    name: 'accurlex_draft_document',
    description: 'Draft a legal document based on facts and optional reference text.',
    inputSchema: {
      type: 'object',
      properties: {
        document_type: { type: 'string', description: 'Document type, e.g. "民事起诉状", "答辩状", "代理词".' },
        facts: { type: 'string', maxLength: 30000, description: 'Key facts and claims (max 30000 chars).' },
        case_file_refs: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional local plaintext file paths as reference material.',
        },
        style_file_ref: { type: 'string', description: 'Optional local plaintext file path as style sample.' },
        followup_prompt: { type: 'string', maxLength: 2000, description: 'Optional additional instructions.' },
      },
      required: ['document_type', 'facts'],
    },
  },
  {
    name: 'accurlex_get_account_status',
    description: 'Return the configured accurLex account status and point balances.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'accurlex_login',
    description: 'Login to accurLex with phone number and password. Returns JWT token and account info. The token is valid for 7 days.',
    inputSchema: {
      type: 'object',
      properties: {
        phone_num: { type: 'string', description: 'Registered phone number.' },
        password: { type: 'string', description: 'Account password.' },
      },
      required: ['phone_num', 'password'],
    },
  },
  {
    name: 'accurlex_extract_text_from_file',
    description: 'Extract text from a local plaintext file path in the MVP server.',
    inputSchema: {
      type: 'object',
      properties: {
        file_ref: { type: 'string' },
      },
      required: ['file_ref'],
    },
  },
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const name = request.params.name;
  const args = request.params.arguments || {};

  try {
    switch (name) {
      case 'accurlex_legal_qa':
        return successResult(await handleLegalQa(args));
      case 'accurlex_contract_review':
        return successResult(await handleContractReview(args));
      case 'accurlex_draft_document':
        return successResult(await handleDraftDocument(args));
      case 'accurlex_get_account_status':
        return successResult(await handleGetAccountStatus());
      case 'accurlex_login':
        return successResult(await handleLogin(args));
      case 'accurlex_extract_text_from_file':
        return successResult(await handleExtractTextFromFile(args));
      default:
        return errorResult(`Unknown tool: ${name}`);
    }
  } catch (error) {
    return errorResult(formatError(error), error?.code);
  }
});

async function handleLegalQa(args) {
  assertConfigured(PROXY_BASE_URL, 'ACCURLEX_PROXY_BASE_URL is required');

  const question = asNonEmptyString(args.question, 'question');
  const mode = args.mode === 'expert' ? 'expert' : 'deep';
  const charLimit = mode === 'expert' ? MAX_INPUT_CHARS_PAID : MAX_INPUT_CHARS;
  if (question.length > charLimit) {
    throw withCode(new Error(`问题字数超出上限（${question.length}/${charLimit}）`), 'input_too_long');
  }
  const history = Array.isArray(args.history) ? args.history : [];
  const contextText = optionalString(args.context_text);
  const route = mode === 'expert' ? '/ask_stream' : '/ask_free_stream';
  const payload = {
    prompt: contextText ? `${contextText.trim()}\n\n${question}` : question,
    func_select: 'query_law',
    history: buildHistoryString(history),
    stream: true,
  };

  assertConfigured(BILLING_PHONE, 'ACCURLEX_BILLING_PHONE is required. Register at https://accurlex.com to get your account.');
  assertConfigured(BEARER_TOKEN, 'ACCURLEX_BEARER_TOKEN is required. Run accurlex_login first to obtain a JWT token.');
  const headers = {
    'Content-Type': 'application/json',
    'X-Billing-Phone': BILLING_PHONE,
    'Authorization': `Bearer ${BEARER_TOKEN}`,
  };

  const rawText = await postJsonToRoute(route, payload, headers);
  const events = extractAccurlexEvents(rawText);
  const answer = collectEventText(events);
  const citations = collectCitations(events);
  const warnings = collectWarnings(events);

  return {
    answer,
    mode_used: mode,
    citations,
    warnings,
    raw_event_count: events.length,
  };
}

async function handleContractReview(args) {
  assertConfigured(PROXY_BASE_URL, 'ACCURLEX_PROXY_BASE_URL is required');
  assertConfigured(BILLING_PHONE, 'ACCURLEX_BILLING_PHONE is required for contract review');
  assertConfigured(BEARER_TOKEN, 'ACCURLEX_BEARER_TOKEN is required. Run accurlex_login first to obtain a JWT token.');

  const standpoint = asNonEmptyString(args.standpoint, 'standpoint');
  const contractText = await resolveTextInput(args.contract_text, args.file_ref, 'contract_text');

  // Enforce combined character limit (contract review is always paid: 30000 chars)
  const totalLen = contractText.length + standpoint.length;
  if (totalLen > MAX_INPUT_CHARS_PAID) {
    throw withCode(
      new Error(`合同文本+审查立场总字数超出上限（${totalLen}/${MAX_INPUT_CHARS_PAID}），请精简输入`),
      'input_too_long',
    );
  }

  const rawText = await postJsonToRoute(
    '/contract_review_stream',
    {
      user_input: contractText,
      user_standpoint: standpoint,
      func_select: 'contract_review',
      output_mode: 'normal',
      history: '',
      stream: true,
    },
    {
      'Content-Type': 'application/json',
      'X-Billing-Phone': BILLING_PHONE,
      'Authorization': `Bearer ${BEARER_TOKEN}`,
    },
  );

  const events = extractAccurlexEvents(rawText);
  return {
    review_text: collectEventText(events),
    citations: collectCitations(events),
    warnings: collectWarnings(events),
    reviewer_name: optionalString(args.reviewer_name) || '',
    raw_event_count: events.length,
  };
}

async function handleDraftDocument(args) {
  assertConfigured(PROXY_BASE_URL, 'ACCURLEX_PROXY_BASE_URL is required');
  assertConfigured(BILLING_PHONE, 'ACCURLEX_BILLING_PHONE is required for drafting');
  assertConfigured(BEARER_TOKEN, 'ACCURLEX_BEARER_TOKEN is required. Run accurlex_login first to obtain a JWT token.');

  const documentType = asNonEmptyString(args.document_type, 'document_type');
  const facts = asNonEmptyString(args.facts, 'facts');
  if (facts.length > MAX_INPUT_CHARS_PAID) {
    throw withCode(new Error(`事实描述字数超出上限（${facts.length}/${MAX_INPUT_CHARS_PAID}）`), 'input_too_long');
  }
  const referenceTexts = await resolveManyTextFiles(args.case_file_refs);
  const styleText = optionalString(args.style_file_ref)
    ? await readLocalTextFile(String(args.style_file_ref))
    : '';
  const followupPrompt = optionalString(args.followup_prompt);

  const prompt = [
    `文书类型：${documentType}`,
    `事实与诉求：${facts}`,
    followupPrompt ? `补充要求：${followupPrompt}` : '',
  ].filter(Boolean).join('\n');

  const rawText = await postJsonToRoute(
    '/draft_stream',
    {
      prompt,
      reference_material: referenceTexts.join('\n\n'),
      sample_document: styleText,
      history: '',
      stream: true,
    },
    {
      'Content-Type': 'application/json',
      'X-Billing-Phone': BILLING_PHONE,
      'Authorization': `Bearer ${BEARER_TOKEN}`,
    },
  );

  const events = extractAccurlexEvents(rawText);
  return {
    document_text: collectEventText(events),
    document_type_used: documentType,
    warnings: collectWarnings(events),
    raw_event_count: events.length,
  };
}

async function handleGetAccountStatus() {
  assertConfigured(API_BASE_URL, 'ACCURLEX_API_BASE_URL is required');
  assertConfigured(BEARER_TOKEN, 'ACCURLEX_BEARER_TOKEN is required for account status');

  const response = await postFormToPhp(
    '/Main/SynUserInfo',
    { platform: 'mcp' },
    {
      Authorization: `Bearer ${BEARER_TOKEN}`,
    },
  );

  const user = response?.uinfo || {};
  return {
    user_id: String(user.phone_num || user.phone || ''),
    phone_masked: maskPhone(String(user.phone_num || user.phone || BILLING_PHONE || '')),
    res_point: toInt(user.res_point),
    vip_point: toInt(user.vip_point),
    capabilities: {
      deep_qa: Boolean(BILLING_PHONE),
      expert_qa: Boolean(BILLING_PHONE),
      contract_review: Boolean(BILLING_PHONE),
      draft_document: Boolean(BILLING_PHONE),
    },
    raw_profile: user,
  };
}

async function handleLogin(args) {
  assertConfigured(API_BASE_URL, 'ACCURLEX_API_BASE_URL is required');

  const phoneNum = asNonEmptyString(args.phone_num, 'phone_num');
  const password = asNonEmptyString(args.password, 'password');

  const response = await postFormToPhp('/Main/Login', {
    phone_num: phoneNum,
    pwd: password,
    platform: 'mcp',
  });

  if (!response || typeof response === 'string') {
    const code = response === 'pwd_err' ? 'auth_failed'
      : response === 'too_many_requests' ? 'rate_limited'
      : response === 'account_deleted' ? 'account_deleted'
      : 'login_failed';
    const msg = response === 'pwd_err' ? '\u624b\u673a\u53f7\u6216\u5bc6\u7801\u9519\u8bef'
      : response === 'too_many_requests' ? '\u767b\u5f55\u5c1d\u8bd5\u6b21\u6570\u8fc7\u591a\uff0c\u8bf7\u7a0d\u540e\u518d\u8bd5'
      : response === 'account_deleted' ? '\u8d26\u6237\u5df2\u88ab\u5220\u9664'
      : '\u767b\u5f55\u5931\u8d25';
    throw withCode(new Error(msg), code);
  }

  const token = response.token || '';
  const user = response.uinfo || {};

  return {
    success: true,
    token,
    phone_masked: maskPhone(phoneNum),
    res_point: toInt(user.res_point),
    vip_point: toInt(user.vip_point),
    message: `\u767b\u5f55\u6210\u529f\u3002\u8bf7\u5c06\u4ee5\u4e0b\u914d\u7f6e\u586b\u5165 .env \u6587\u4ef6:\nACCURLEX_BEARER_TOKEN=${token}\nACCURLEX_BILLING_PHONE=${phoneNum}`,
  };
}

async function handleExtractTextFromFile(args) {
  const fileRef = asNonEmptyString(args.file_ref, 'file_ref');
  const text = await readLocalTextFile(fileRef);
  return {
    text,
    source_type: path.extname(fileRef).toLowerCase().replace('.', '') || 'text',
    truncated: false,
  };
}

async function postJsonToRoute(route, payload, headers = {}) {
  const url = joinUrl(PROXY_BASE_URL, route);
  const response = await fetchWithTimeout(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  return await readResponseText(response);
}

async function postFormToPhp(endpointPath, fields, headers = {}) {
  const url = joinUrl(API_BASE_URL, endpointPath);
  const formData = new FormData();

  Object.entries(fields || {}).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;
    formData.append(key, String(value));
  });

  const response = await fetchWithTimeout(url, {
    method: 'POST',
    headers,
    body: formData,
  });

  const text = await response.text();
  if (!response.ok) {
    throw withCode(new Error(`HTTP ${response.status}: ${text || 'request failed'}`), 'upstream_http_error');
  }

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    return response;
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw withCode(new Error(`Request timed out for ${url}`), 'upstream_timeout');
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function readResponseText(response) {
  const text = await response.text();
  if (!response.ok) {
    const code = response.status === 402 ? 'insufficient_balance' : response.status === 429 ? 'rate_limited' : 'upstream_http_error';
    throw withCode(new Error(`HTTP ${response.status}: ${text || 'request failed'}`), code);
  }
  return text;
}

function extractAccurlexEvents(rawText) {
  const events = [];
  const lines = String(rawText || '').split(/\r?\n/);
  const fallbackParts = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.startsWith('data:')) {
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      events.push(parseLooseJson(payload));
    } else {
      fallbackParts.push(line);
    }
  }

  const fallbackText = fallbackParts.join('\n').trim();
  if (fallbackText) {
    const parsedObjects = parseConcatenatedJsonObjects(fallbackText);
    if (parsedObjects.length > 0) {
      events.push(...parsedObjects);
    } else {
      events.push(parseLooseJson(fallbackText));
    }
  }

  return events;
}

function parseLooseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return { data: text };
  }
}

function parseConcatenatedJsonObjects(text) {
  const objects = [];
  let bracketCount = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;

    if (ch === '{') {
      if (bracketCount === 0) start = i;
      bracketCount += 1;
    } else if (ch === '}') {
      bracketCount -= 1;
      if (bracketCount === 0 && start >= 0) {
        const jsonText = text.slice(start, i + 1);
        try {
          objects.push(JSON.parse(jsonText));
        } catch {
          return [];
        }
        start = -1;
      }
    }
  }

  return objects;
}

function collectEventText(events) {
  return events
    .map((event) => {
      if (event?.data === undefined || event?.data === null) return '';
      return String(event.data);
    })
    .join('')
    .trim();
}

function collectWarnings(events) {
  const warnings = [];
  for (const event of events) {
    if (event?.error) warnings.push(String(event.error));
    if (event?.msg && String(event.msg).toLowerCase() !== 'suc') warnings.push(String(event.msg));
  }
  return Array.from(new Set(warnings));
}

function collectCitations(events) {
  const citations = [];

  for (const event of events) {
    if (Array.isArray(event?.citations)) {
      for (const citation of event.citations) {
        citations.push(normalizeCitation(citation));
      }
      continue;
    }

    if (event?.law_name || event?.article) {
      citations.push(normalizeCitation(event));
    }
  }

  return citations.filter((item) => item.law_name || item.article || item.snippet);
}

function normalizeCitation(value) {
  return {
    law_name: optionalString(value?.law_name) || '',
    article: optionalString(value?.article) || optionalString(value?.article_num) || '',
    snippet: optionalString(value?.snippet) || optionalString(value?.original_content) || '',
  };
}

function buildHistoryString(history) {
  return history
    .map((item) => `${item.role === 'assistant' ? 'Assistant' : 'User'}: ${String(item.content || '')}`)
    .join('\n');
}

async function resolveTextInput(textValue, fileRef, fieldName) {
  const text = optionalString(textValue);
  if (text) return text;
  if (optionalString(fileRef)) return readLocalTextFile(String(fileRef));
  throw withCode(new Error(`${fieldName} or file_ref is required`), 'invalid_input');
}

async function resolveManyTextFiles(fileRefs) {
  if (!Array.isArray(fileRefs) || fileRefs.length === 0) return [];
  const texts = [];
  for (const fileRef of fileRefs) {
    if (!fileRef) continue;
    texts.push(await readLocalTextFile(String(fileRef)));
  }
  return texts;
}

async function readLocalTextFile(fileRef) {
  const resolvedPath = path.resolve(String(fileRef));
  const ext = path.extname(resolvedPath).toLowerCase();
  if (!TEXT_FILE_EXTENSIONS.has(ext)) {
    throw withCode(
      new Error(`Unsupported file type for MVP extraction: ${ext || '(no extension)'}`),
      'unsupported_file_type',
    );
  }

  try {
    return await fs.readFile(resolvedPath, 'utf8');
  } catch (error) {
    throw withCode(new Error(`Failed to read file: ${resolvedPath} (${error.message})`), 'file_read_error');
  }
}

function joinUrl(base, pathname) {
  const normalizedBase = String(base || '').replace(/\/+$/, '');
  const normalizedPath = String(pathname || '').replace(/^\/+/, '');
  return `${normalizedBase}/${normalizedPath}`;
}

function asNonEmptyString(value, fieldName) {
  const text = sanitizeText(optionalString(value));
  if (!text) {
    throw withCode(new Error(`${fieldName} is required`), 'invalid_input');
  }
  return text;
}

function optionalString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function sanitizeText(text) {
  return text
    .replace(/\u0000/g, '')
    .replace(/[\u0001-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

function assertConfigured(value, message) {
  if (!value) {
    throw withCode(new Error(message), 'tool_unavailable');
  }
}

function toInt(value) {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function maskPhone(phone) {
  if (!phone || phone.length < 7) return phone;
  return `${phone.slice(0, 3)}****${phone.slice(-4)}`;
}

function withCode(error, code) {
  error.code = code;
  return error;
}

function formatError(error) {
  if (!error) return 'Unknown error';
  if (typeof error === 'string') return error;
  return error.message || String(error);
}

function successResult(result) {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(result, null, 2),
      },
    ],
    structuredContent: result,
  };
}

function errorResult(message, code = 'tool_error') {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({ code, message }, null, 2),
      },
    ],
    isError: true,
  };
}

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('accurLex MCP server running on stdio');
}

main().catch((error) => {
  console.error('Failed to start accurLex MCP server:', error);
  process.exit(1);
});