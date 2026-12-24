import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { ReportSchema, type Report } from '../findings';

export const PROTOCOL_VERSION = '2026-07-28';

export async function connect(url: string, origin: string): Promise<Client> {
  const client = new Client(
    { name: 'pr-review-runner', version: '1.0.0' },
    { versionNegotiation: { mode: { pin: PROTOCOL_VERSION } } },
  );
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Origin: origin } } }));
  return client;
}

export async function callTool(client: Client, name: string, args: Record<string, unknown>): Promise<Report> {
  const result = await client.callTool({ name, arguments: args }, { timeout: 90_000 });
  if (result.isError) {
    const [first] = result.content;
    throw new Error(first?.type === 'text' ? first.text : `${name} failed`);
  }
  return ReportSchema.parse(result.structuredContent);
}
