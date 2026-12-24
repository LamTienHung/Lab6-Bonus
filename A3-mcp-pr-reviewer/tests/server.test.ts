import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Client } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { callTool, connect, PROTOCOL_VERSION } from '../src/review/client';
import { summarise, type InteractionsApi } from '../src/review/gemini';
import { startReviewServer } from '../src/server/http';

const ORIGIN = 'http://ci.test';
const PAGE = '<!doctype html><html lang="en"><title>P</title><main><h1>Preview</h1><button></button></main></html>';
let preview: Server;
let server: Server;
let client: Client;
let outDir: string;
let port: number;

beforeAll(async () => {
  outDir = await mkdtemp(path.join(tmpdir(), 'a3-'));
  preview = createServer((_req, res) => void res.setHeader('Content-Type', 'text/html').end(PAGE));
  await new Promise<void>((r) => preview.listen(0, '127.0.0.1', r));
  server = await startReviewServer({
    port: 0,
    allowedOrigins: [ORIGIN],
    previewUrl: `http://127.0.0.1:${(preview.address() as AddressInfo).port}`,
    outDir,
    readDiff: async () => '--- a/x\n+++ b/x\n@@ -0,0 +1 @@\n+ok',
  });
  port = (server.address() as AddressInfo).port;
  client = await connect(`http://127.0.0.1:${port}/mcp`, ORIGIN);
});
afterAll(async () => {
  await client?.close();
  server?.close();
  preview?.close();
  await rm(outDir, { recursive: true, force: true });
});

// node:http instead of fetch: it can send any Host and Origin header
function send(headers: Record<string, string>, method = 'POST'): Promise<number> {
  const meta = {
    'io.modelcontextprotocol/protocolVersion': PROTOCOL_VERSION,
    'io.modelcontextprotocol/clientInfo': { name: 't', version: '1' },
    'io.modelcontextprotocol/clientCapabilities': {},
  };
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: meta } });
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: '/mcp', method, headers }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject).end(method === 'POST' ? body : undefined);
  });
}
const valid = {
  Origin: ORIGIN,
  'Content-Type': 'application/json',
  Accept: 'application/json, text/event-stream',
  'MCP-Protocol-Version': PROTOCOL_VERSION,
  'Mcp-Method': 'tools/list',
};
const without = (name: keyof typeof valid) => Object.fromEntries(Object.entries(valid).filter(([k]) => k !== name));

it('accepts a valid stateless request, on loopback only', async () => {
  expect(await send(valid)).toBe(200);
  expect((server.address() as AddressInfo).address).toBe('127.0.0.1');
});

it('403 for a missing, foreign, look-alike or null Origin and for a rebound Host', async () => {
  expect(await send(without('Origin'))).toBe(403);
  for (const Origin of ['https://evil.test', `${ORIGIN}.evil.test`, 'null']) {
    expect(await send({ ...valid, Origin })).toBe(403);
  }
  expect(await send({ ...valid, Host: 'evil.test' })).toBe(403);
});

it('400 when the protocol headers are missing or disagree with the body; 405 for GET', async () => {
  expect(await send(without('MCP-Protocol-Version'))).toBe(400);
  expect(await send({ ...valid, 'MCP-Protocol-Version': '2025-06-18' })).toBe(400);
  expect(await send(without('Mcp-Method'))).toBe(400);
  expect(await send({ ...valid, 'Mcp-Method': 'tools/call' })).toBe(400);
  expect(await send(valid, 'GET')).toBe(405);
});

it('offers read-only, snake_case tools only', async () => {
  const { tools } = await client.listTools();
  expect(tools).toHaveLength(3);
  for (const tool of tools) {
    expect(tool.name).toMatch(/^[a-z][a-z0-9_]*$/);
    expect(tool.annotations?.readOnlyHint).toBe(true);
  }
});

it('finds the unlabelled button in the live preview and refuses other hosts', async () => {
  const report = await callTool(client, 'audit_preview_a11y', { path: '/' });
  expect(report.findings.some((f) => f.message.startsWith('button-name'))).toBe(true);
  expect(report.summary).toContain('Preview');
  await expect(callTool(client, 'audit_preview_a11y', { path: '//evil.test/' })).rejects.toThrow(/Only paths/);
});

it('measures LCP and INP and stores a DevTools trace', async () => {
  const { summary, findings } = await callTool(client, 'measure_preview_performance', { path: '/' });
  expect(summary).toMatch(/^LCP [1-9]\d* ms, INP (under 16|\d+) ms$/);
  expect(findings).toEqual([]);
  expect(JSON.parse(await readFile(path.join(outDir, 'trace.json'), 'utf8')).traceEvents.length).toBeGreaterThan(0);
});

it('Gemini loop: runs known tools, reports unknown ones as errors, and is bounded', async () => {
  const call = (name: string) => ({ type: 'function_call', id: `c-${name}`, name, arguments: {} });
  const create = vi
    .fn()
    .mockResolvedValueOnce({ id: 'i1', status: 'requires_action', steps: [call('audit_pr_diff'), call('merge_pr')] })
    .mockResolvedValueOnce({ id: 'i2', status: 'completed', steps: [], output_text: 'Looks fine.' });
  const api = { create } as unknown as InteractionsApi;
  expect(await summarise(api, 'test-model', client)).toBe('Looks fine.');
  expect(create.mock.calls[1]?.[0]).toMatchObject({
    previous_interaction_id: 'i1',
    input: [{ call_id: 'c-audit_pr_diff' }, { call_id: 'c-merge_pr', is_error: true }],
  });

  create.mockReset().mockResolvedValue({ id: 'x', status: 'requires_action', steps: [call('audit_pr_diff')] });
  await expect(summarise(api, 'test-model', client)).rejects.toThrow(/within 6 rounds/);
});
