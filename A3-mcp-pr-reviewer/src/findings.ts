import { z } from 'zod';

export const FindingSchema = z.object({
  severity: z.enum(['critical', 'warning']),
  area: z.enum(['secrets', 'legacy', 'accessibility', 'performance']),
  location: z.string(),
  message: z.string(), // never contains a full secret
});
export type Finding = z.infer<typeof FindingSchema>;

// Every tool answers with this shape as MCP structuredContent
export const ReportSchema = z.object({ summary: z.string(), findings: z.array(FindingSchema) });
export type Report = z.infer<typeof ReportSchema>;
