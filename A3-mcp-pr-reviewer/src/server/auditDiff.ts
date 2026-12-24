import type { Finding, Report } from '../findings';

const mask = (value: string) => `${value.slice(0, 4)}… (${value.length} chars)`;

const SECRETS: [string, RegExp][] = [
  ['Google API key', /\bAIza[\w-]{35}/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}/],
  ['AWS access key id', /\bAKIA[0-9A-Z]{16}\b/],
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['hard-coded secret', /(?:secret|password|token|api_?key|private_?key)\w*['"]?\s*[:=]\s*['"][^'"\s]{12,}['"]/i],
];
const LEGACY: [string, RegExp][] = [
  ['gridfs is retired; use signed direct uploads', /\b(?:multer-)?gridfs-(?:stream|storage)\b/],
  ['ReactDOM.render was removed in React 19; use createRoot', /\bReactDOM\.render\s*\(/],
  ['Heroku free endpoints are dead', /\bherokuapp\.com\b/],
  ['MCP v1 server.tool() was removed; use registerTool()', /\bserver\.tool\s*\(/],
];

// Checks added lines only: a PR that deletes a leaked key must not be flagged for it
export function auditDiff(diff: string): Report {
  const findings: Finding[] = [];
  let file = '';
  let line = 0;
  let remaining = { old: 0, new: 0 };
  let files = 0;

  for (const raw of diff.split(/\r?\n/)) {
    // Counting hunk lines tells a header "+++ b/x" apart from an added line that starts with "++ b/x"
    if (remaining.old <= 0 && remaining.new <= 0) {
      if (raw.startsWith('+++ ')) {
        file = raw.slice(4).replace(/^"?b\//, '').replace(/"$/, '');
        files++;
        if (/(^|\/)\.env(?!\.example$)(\.[^/]*)?$/.test(file)) {
          findings.push({ severity: 'critical', area: 'secrets', location: file, message: 'An .env file is committed' });
        }
      }
      const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw);
      if (hunk) {
        remaining = { old: Number(hunk[1] ?? 1), new: Number(hunk[3] ?? 1) };
        line = Number(hunk[2]);
      }
      continue;
    }
    if (raw.startsWith('\\')) continue; // "\ No newline at end of file"
    if (raw.startsWith('-')) {
      remaining.old--;
      continue;
    }
    if (raw.startsWith('+')) {
      const location = `${file}:${line}`;
      const secret = SECRETS.flatMap(([label, re]) => {
        const match = re.exec(raw);
        return match ? [`${label}: ${mask(match[0])}`] : [];
      })[0];
      if (secret) findings.push({ severity: 'critical', area: 'secrets', location, message: secret });
      for (const [message, re] of LEGACY) {
        if (re.test(raw)) findings.push({ severity: 'warning', area: 'legacy', location, message });
      }
    } else {
      remaining.old--; // context line: present on both sides
    }
    remaining.new--;
    line++;
  }
  return { summary: `Checked the added lines of ${files} file(s)`, findings };
}
