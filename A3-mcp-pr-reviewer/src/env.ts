import 'dotenv/config';
import { z } from 'zod';

export const env = z
  .object({
    MCP_PORT: z.coerce.number().int().positive().default(8788),
    MCP_ALLOWED_ORIGINS: z
      .string()
      .default('http://127.0.0.1:8788')
      .transform((s) => s.split(',').map((o) => o.trim()))
      .pipe(z.array(z.url()).min(1)),
    PREVIEW_URL: z.url().default('http://localhost:4193'),
    DIFF_FILE: z.string().default('out/pr.diff'),
    OUT_DIR: z.string().default('out'),
    GEMINI_API_KEY: z.string().optional(),
    GEMINI_MODEL: z.string().min(1).default('gemini-3.5-flash-lite'),
  })
  .parse(process.env);
