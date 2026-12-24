# Lab 6 Bonus (slides 36–39)

Four independent npm projects. In each one: `npm ci`, then `npm run typecheck`, `npm run lint`, `npm test`.
A1 and A4 also have `npm run test:e2e`; A1, A3 and A4 need `npx playwright install chromium` once.
No keys are needed for the tests. A1 and A2 download a MongoDB binary (about 900 MB) on the first test run.

| Folder | Bonus | What to look at |
|---|---|---|
| `A1-optimistic-offline` | A1 Optimistic UI, idempotency, offline queue | `src/useFeed.ts`, `src/lib/outbox.ts`, `server/app.ts` |
| `A2-polyglot-db` | A2 PostgreSQL + MongoDB + Redis | `prisma/`, `src/app.ts`, `src/feedStream.ts`, `src/rateLimit.ts` |
| `A3-mcp-pr-reviewer` | A3 Streamable HTTP MCP PR reviewer | `src/server/http.ts`, `src/review/`, `.github/workflows/pr-review*.yml` |
| `A4-hardening` | A4 Magic bytes, headers, INP, accessibility | `server/sniff.ts`, `server/security.ts`, `src/lib/frameBatcher.ts` |

## Run locally

- **A1**: `npm run demo:api` and, in a second terminal, `npm run dev` → http://localhost:5190. Switch DevTools to Offline to see the queue.
- **A2**: `docker compose up -d`, copy `.env.example` to `.env` and fill it in, then `npm run db:migrate`, `npm run db:seed`, `npm start`.
- **A4**: `npm run build`, then `npm run demo` → http://localhost:8093.
- **A3**: start the A4 demo with `PORT=4193`, save a diff to `out/pr.diff`, then `npm run server` and, in a second terminal, `npm run review`.

## Good to know

- The demos use a fixed local user. `npm run start:api` (A1) and `npm start` (A2, A4) verify real Firebase ID tokens.
- The token stream in A4 is simulated (`server/simulatedModel.ts`), not a real model.
- In A3 the findings come straight from the MCP tools. Gemini only adds an advisory summary, and only if the repository secret `GEMINI_API_KEY` exists.
- To make human sign-off mandatory, protect `main` on GitHub: require a pull request, a Code Owner review and the `review` check.
