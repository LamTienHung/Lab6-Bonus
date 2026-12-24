import { expect, it } from 'vitest';
import { auditDiff } from '../src/server/auditDiff';
import { escapeMarkdown, renderReview } from '../src/review/markdown';

// Built at run time, so this file never contains something that looks like a real key
const FAKE_KEY = `gh${'p'}_${'a1B2'.repeat(9)}`;
const diff = (...lines: string[]) => {
  const added = lines.filter((l) => l.startsWith('+')).length;
  const removed = lines.filter((l) => l.startsWith('-')).length;
  return ['--- a/src/a.ts', '+++ b/src/a.ts', `@@ -10,${removed} +10,${added} @@`, ...lines].join('\n');
};

it('reports an added secret with its line, masked', () => {
  const { findings } = auditDiff(diff('+const a = 1;', `+const key = "${FAKE_KEY}";`));
  expect(findings).toMatchObject([{ severity: 'critical', area: 'secrets', location: 'src/a.ts:11' }]);
  expect(JSON.stringify(findings)).not.toContain(FAKE_KEY);
});

it('ignores removed secrets', () => {
  expect(auditDiff(diff(`-const key = "${FAKE_KEY}";`, '+const key = env.KEY;')).findings).toEqual([]);
});

it('an added line that imitates a file header cannot hide what follows', () => {
  const { findings } = auditDiff(diff('+++ b/fake.ts', '+ReactDOM' + '.render(x)'));
  expect(findings).toMatchObject([{ area: 'legacy', location: 'src/a.ts:11' }]);
});

it('flags a committed .env but not .env.example', () => {
  const file = (name: string) => `--- /dev/null\n+++ b/${name}\n@@ -0,0 +1 @@\n+A=1`;
  expect(auditDiff(file('api/.env')).findings).toHaveLength(1);
  expect(auditDiff(file('api/.env.local')).findings).toHaveLength(1);
  expect(auditDiff(file('api/.env.example')).findings).toEqual([]);
});

it('text from the PR cannot inject markdown, HTML or mentions', () => {
  const hostile = '<img src=x> ![a](https://evil.test) | @everyone\n## Approved';
  const safe = escapeMarkdown(hostile);
  expect(safe).not.toMatch(/<|\n|@everyone|https:\/\/|(?<!\\)[|[\]#]/);
  const review = renderReview(
    [{ tool: 't', summary: '', findings: [{ severity: 'critical', area: 'legacy', location: hostile, message: 'm' }] }],
    null,
  );
  expect(review).toContain('1 critical, 0 warning(s)');
  expect(review).toContain('human maintainer must review');
});

it('a failed audit is visible and is not reported as clean', () => {
  const review = renderReview([{ tool: 'audit_preview_a11y', summary: '', findings: [], error: 'HTTP 500' }], null);
  expect(review).toContain('could not run: HTTP 500');
  expect(review).not.toContain('No findings.');
});
