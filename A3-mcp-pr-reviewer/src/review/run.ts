import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { env } from '../env';
import { callTool, connect } from './client';
import { summarise } from './gemini';
import { renderReview, type Section } from './markdown';

const [origin = ''] = env.MCP_ALLOWED_ORIGINS;
const mcp = await connect(`http://127.0.0.1:${env.MCP_PORT}/mcp`, origin);

// The findings always come straight from the tools. A model never decides what is reported,
// so text injected through the diff cannot hide a problem.
const sections: Section[] = [];
for (const [tool, args] of [
  ['audit_pr_diff', {}],
  ['audit_preview_a11y', { path: '/' }],
  ['measure_preview_performance', { path: '/' }],
] as const) {
  try {
    sections.push({ tool, ...(await callTool(mcp, tool, args)) });
  } catch (err) {
    sections.push({ tool, summary: '', findings: [], error: err instanceof Error ? err.message : String(err) });
  }
}

let advice: string | null = null;
if (env.GEMINI_API_KEY) {
  try {
    advice = await summarise(new GoogleGenAI({ apiKey: env.GEMINI_API_KEY }).interactions, env.GEMINI_MODEL, mcp);
  } catch (err) {
    console.error('[gemini] summary skipped:', err instanceof Error ? err.message : err);
  }
}
await mcp.close();

const markdown = renderReview(sections, advice);
await mkdir(env.OUT_DIR, { recursive: true });
await writeFile(path.join(env.OUT_DIR, 'review.md'), markdown);
await writeFile(path.join(env.OUT_DIR, 'findings.json'), JSON.stringify(sections, null, 2));
console.log(markdown);

// A critical finding, or an audit that could not run, turns the check red
const blocked = sections.some((s) => s.error || s.findings.some((f) => f.severity === 'critical'));
process.exit(blocked ? 1 : 0);
