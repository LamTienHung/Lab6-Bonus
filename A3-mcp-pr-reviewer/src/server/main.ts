import { readFile } from 'node:fs/promises';
import { env } from '../env';
import { startReviewServer } from './http';

await startReviewServer({
  port: env.MCP_PORT,
  allowedOrigins: env.MCP_ALLOWED_ORIGINS,
  previewUrl: env.PREVIEW_URL,
  outDir: env.OUT_DIR,
  readDiff: () => readFile(env.DIFF_FILE, 'utf8'),
});
console.error(`[mcp] pr-reviewer on http://127.0.0.1:${env.MCP_PORT}/mcp`);
