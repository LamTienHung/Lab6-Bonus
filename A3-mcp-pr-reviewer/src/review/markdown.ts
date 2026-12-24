import type { Finding } from '../findings';

export const MARKER = '<!-- bonus-a3-pr-review -->';

export interface Section {
  tool: string;
  summary: string;
  findings: Finding[];
  error?: string; // the audit itself could not run
}

// Everything here may come from the pull request: no HTML, links, images, table breaks or @mentions may survive
export function escapeMarkdown(text: string, max = 400): string {
  return text
    .slice(0, max) // first, so an escape sequence is never cut in half
    .replace(/\s+/g, ' ')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\\`*_[\]|~#!]/g, '\\$&')
    .replace(/@/g, '@\u200b')
    .replace(/:\/\//g, ':\u200b//');
}

export function renderReview(sections: Section[], advice: string | null): string {
  const findings = sections
    .flatMap((s) => s.findings)
    .sort((a, b) => Number(b.severity === 'critical') - Number(a.severity === 'critical'));
  const failed = sections.filter((s) => s.error);
  const critical = findings.filter((f) => f.severity === 'critical').length;

  const rows = findings
    .slice(0, 50)
    .map(
      (f) =>
        `| ${f.severity === 'critical' ? '🔴 critical' : '🟡 warning'} | ${f.area} | ${escapeMarkdown(f.location)} | ${escapeMarkdown(f.message)} |`,
    );
  const vitals = sections.find((s) => s.tool === 'measure_preview_performance' && !s.error)?.summary;

  return [
    MARKER,
    '## Automated PR review',
    `**${critical} critical, ${findings.length - critical} warning(s)**${vitals ? `. ${escapeMarkdown(vitals)}` : ''}`,
    ...failed.map((s) => `⚠️ \`${s.tool}\` could not run: ${escapeMarkdown(s.error ?? '')}`),
    rows.length > 0
      ? ['| Severity | Area | Location | Finding |', '|---|---|---|---|', ...rows].join('\n')
      : failed.length > 0
        ? 'No findings from the audits that ran.'
        : 'No findings.',
    ...(findings.length > 50 ? [`…and ${findings.length - 50} more in the workflow artifact.`] : []),
    ...(advice ? [`**Gemini summary (advisory, unverified):** ${escapeMarkdown(advice, 2000)}`] : []),
    '**A human maintainer must review and approve before merging.** This bot is read-only and never approves or merges.',
  ].join('\n\n');
}
