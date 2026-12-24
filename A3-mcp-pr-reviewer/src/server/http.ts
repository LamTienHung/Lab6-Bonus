import { createServer, type Server } from 'node:http';
import { hostHeaderValidation, toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { ReportSchema, type Report } from '../findings';
import { auditDiff } from './auditDiff';
import { auditA11y, measurePerformance, previewRoute } from './auditPreview';

export interface ReviewServerOptions {
  port: number;
  allowedOrigins: string[];
  previewUrl: string;
  outDir: string;
  readDiff: () => Promise<string>;
}

// Read-only by construction: no tool writes to the repository, comments, approves or merges
function createReviewServer({ previewUrl, outDir, readDiff }: ReviewServerOptions): McpServer {
  const server = new McpServer({ name: 'pr-reviewer', version: '1.0.0' });
  const annotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
  const route = z.object({ path: z.string().startsWith('/').default('/').describe('Path on the preview deployment') });

  const answer = async (work: () => Promise<Report>) => {
    try {
      const report = await work();
      return { content: [{ type: 'text' as const, text: JSON.stringify(report) }], structuredContent: report };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return { isError: true, content: [{ type: 'text' as const, text: `Audit failed: ${message}` }] };
    }
  };

  server.registerTool(
    'audit_pr_diff',
    {
      description: 'Finds secrets and retired APIs in the lines this pull request adds. Values are masked.',
      inputSchema: z.object({}),
      outputSchema: ReportSchema,
      annotations,
    },
    () => answer(async () => auditDiff(await readDiff())),
  );
  server.registerTool(
    'audit_preview_a11y',
    {
      description: 'Opens a preview path in headless Chromium: WCAG 2.2 AA violations and the accessibility tree.',
      inputSchema: route,
      outputSchema: ReportSchema,
      annotations,
    },
    ({ path }) => answer(async () => auditA11y(previewRoute(previewUrl, path))),
  );
  server.registerTool(
    'measure_preview_performance',
    {
      description: 'Records a DevTools trace of a preview path and compares LCP and INP with their budgets.',
      inputSchema: route,
      outputSchema: ReportSchema,
      annotations,
    },
    ({ path }) => answer(async () => measurePerformance(previewRoute(previewUrl, path), outDir)),
  );
  return server;
}

export function startReviewServer(options: ReviewServerOptions): Promise<Server> {
  // Stateless: a fresh McpServer per request, no session. legacy: 'reject' serves only the 2026-07-28 revision;
  // the SDK then answers 400 when MCP-Protocol-Version or Mcp-Method is missing or disagrees with the body.
  const handler = toNodeHandler(
    createMcpHandler(() => createReviewServer(options), {
      legacy: 'reject',
      responseMode: 'json',
      maxRequestBodySize: 64 * 1024,
      onerror: (err) => console.error('[mcp]', err.message),
    }),
  );
  const validHost = hostHeaderValidation(['127.0.0.1', 'localhost']);

  const server = createServer((req, res) => {
    const reject = (status: number, error: string) =>
      void res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error }));

    if (!validHost(req, res)) return; // DNS rebinding: 403 already sent
    // Stricter than the SDK helper, which lets requests without an Origin through
    if (!req.headers.origin || !options.allowedOrigins.includes(req.headers.origin)) {
      return reject(403, 'Origin not allowed');
    }
    if (req.url !== '/mcp') return reject(404, 'Not found');
    if (req.method !== 'POST') return reject(405, 'Use POST');
    void handler(req, res);
  });
  return new Promise((resolve) => server.listen(options.port, '127.0.0.1', () => resolve(server)));
}
