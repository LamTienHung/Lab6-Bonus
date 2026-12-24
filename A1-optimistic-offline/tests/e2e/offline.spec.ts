import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

interface SentPost {
  caption: string;
  clientRequestId: string;
}

// In-memory api with the same idempotency contract as server/app.ts
async function mockApi(page: Page) {
  const rows = new Map<string, object>();
  const requests: SentPost[] = [];
  const api = { rows, requests, mode: 'ok' as 'ok' | 'reject' | 'lostResponse' | 'slow' };
  await page.route('**/api/v2/posts', async (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: [...rows.values()] });
    const body = route.request().postDataJSON() as SentPost;
    requests.push(body);
    if (api.mode === 'reject') return route.fulfill({ status: 400, json: { error: 'Caption not allowed' } });
    if (api.mode === 'slow') await new Promise((r) => setTimeout(r, 700));
    const known = rows.get(body.clientRequestId);
    const row = known ?? {
      ...body,
      _id: `id-${rows.size}`,
      authorUid: 'demo-user',
      username: 'Demo user',
      createdAt: new Date().toISOString(),
    };
    rows.set(body.clientRequestId, row);
    if (api.mode === 'lostResponse') return route.abort('connectionreset');
    return route.fulfill({ status: known ? 200 : 201, json: row });
  });
  return api;
}

async function write(page: Page, caption: string) {
  await page.getByLabel('What happened?').fill(caption);
}
const post = (page: Page) => page.getByRole('button', { name: 'Post', exact: true });

test('the card appears at once and is confirmed in place', async ({ page }) => {
  const api = await mockApi(page);
  api.mode = 'slow';
  await page.goto('/');
  await write(page, 'Handcam clip');
  await post(page).click();
  await expect(page.getByText('Sending…')).toBeVisible();
  await expect(page.getByText('Sending…')).toBeHidden();
  await expect(page.getByRole('listitem').filter({ hasText: 'Handcam clip' })).toHaveCount(1);
});

test('a burst of clicks sends one request', async ({ page }) => {
  const api = await mockApi(page);
  await page.goto('/');
  await write(page, 'Burst');
  await post(page).evaluate((button: HTMLButtonElement) => {
    for (let i = 0; i < 10; i++) button.click();
  });
  await expect(page.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByText('Sending…')).toHaveCount(0);
  expect(api.requests).toHaveLength(1);
});

test('offline posts are queued and flushed in order on reconnect', async ({ page, context }) => {
  const api = await mockApi(page);
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveText('Online');
  await context.setOffline(true);
  for (const caption of ['First offline', 'Second offline']) {
    await write(page, caption);
    await post(page).click();
    await expect(page.getByRole('listitem').filter({ hasText: caption })).toContainText('Pending Sync');
  }
  expect(api.requests).toHaveLength(0);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations).toEqual([]);

  await context.setOffline(false);
  await expect(page.getByText('Pending Sync')).toHaveCount(0);
  await expect(page.getByRole('listitem')).toHaveCount(2);
  expect(api.requests.map((r) => r.caption)).toEqual(['First offline', 'Second offline']);
});

test('a saved post whose response was lost is retried with the same key, without a duplicate', async ({ page }) => {
  const api = await mockApi(page);
  api.mode = 'lostResponse';
  await page.goto('/');
  await write(page, 'Flaky');
  await post(page).click();
  await expect(page.getByText('Pending Sync')).toBeVisible();

  api.mode = 'ok';
  await page.reload(); // the queue is read back from IndexedDB
  await expect(page.getByRole('listitem').filter({ hasText: 'Flaky' })).toHaveCount(1);
  await expect(page.getByText('Pending Sync')).toHaveCount(0);
  expect(api.requests.length).toBeGreaterThan(1);
  expect(new Set(api.requests.map((r) => r.clientRequestId)).size).toBe(1);
  expect(api.rows.size).toBe(1);
});

test('a refused post shows why, and can be discarded', async ({ page }) => {
  const api = await mockApi(page);
  api.mode = 'reject';
  await page.goto('/');
  await write(page, 'Bad one');
  await post(page).click();
  await expect(page.getByRole('alert')).toContainText('Caption not allowed');
  await page.getByRole('button', { name: 'Discard: Bad one' }).click();
  await expect(page.getByRole('listitem')).toHaveCount(0);
});
