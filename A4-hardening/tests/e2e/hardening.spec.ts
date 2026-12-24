import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  const problems: string[] = [];
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(m.text()));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible(); // React runs under the strict CSP
  expect(problems).toEqual([]);
});

test('streaming stays responsive: few updates, all tokens, interactions under 200 ms', async ({ page }) => {
  await page.evaluate(() => {
    const w = window as unknown as { slowest: number };
    w.slowest = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.slowest = Math.max(w.slowest, e.duration);
    }).observe({ type: 'event', durationThreshold: 16, buffered: true } as PerformanceObserverInit);
  });
  await page.getByRole('button', { name: 'Generate' }).click();
  await expect(page.getByRole('status')).toHaveText('Generating…');
  for (let i = 0; i < 5; i++) await page.getByRole('region', { name: 'Generated text' }).click();
  await expect(page.getByRole('status')).toHaveText('Finished.');

  expect(Number(await page.getByTestId('tokens').textContent())).toBe(1500);
  expect(Number(await page.getByTestId('updates').textContent())).toBeLessThan(300);
  const slowest = await page.evaluate(() => (window as unknown as { slowest: number }).slowest);
  expect(slowest).toBeLessThan(200); // "good" INP threshold
});

test('Stop ends the stream', async ({ page }) => {
  await page.getByRole('button', { name: 'Generate' }).click();
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByRole('status')).toHaveText('Stopped.');
});

test('WCAG 2.2 AA (contrast included) and 44x44 targets', async ({ page }) => {
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations).toEqual([]);
  for (const control of await page.locator('button, input').all()) {
    const box = await control.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
});

test('keyboard: every control is reached with a visible ring, and focus is never trapped', async ({ page }) => {
  const focused = () =>
    page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      return { name: el.textContent?.trim() || el.getAttribute('aria-label') || el.tagName, outline: getComputedStyle(el).outlineWidth };
    });
  const forward: string[] = [];
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press('Tab');
    const el = await focused();
    expect(el?.outline).toBe('3px');
    forward.push(el?.name ?? '');
  }
  expect(forward).toEqual(['Generate', 'Stop', 'Generated text', 'INPUT', 'Upload']);
  for (const name of forward.slice(0, -1).reverse()) {
    await page.keyboard.press('Shift+Tab');
    expect((await focused())?.name).toBe(name);
  }
});

test('a disguised executable is refused in the UI, a real PNG is accepted', async ({ page }) => {
  const choose = (buffer: Buffer) =>
    page.getByLabel(/^Image/).setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer });
  await choose(Buffer.from('4d5a9000', 'hex'));
  await page.getByRole('button', { name: 'Upload' }).click();
  await expect(page.getByRole('alert')).toContainText('not a JPEG, PNG or WebP');
  await choose(Buffer.from('89504e470d0a1a0a0000000d', 'hex'));
  await page.getByRole('button', { name: 'Upload' }).click();
  await expect(page.getByRole('alert')).toHaveText('Accepted as image/png');
});
