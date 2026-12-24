import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { chromium, type Browser, type Page } from 'playwright';
import type { Finding, Report } from '../findings';

export const BUDGET_MS = { LCP: 2500, INP: 200 } as const;

// The caller chooses a path, never a host: the tool cannot be pointed at other sites (SSRF)
export function previewRoute(previewUrl: string, route: string): string {
  const url = new URL(route, previewUrl);
  if (url.origin !== new URL(previewUrl).origin) throw new Error('Only paths of the preview deployment can be audited');
  return url.href;
}

async function withPage<T>(url: string, run: (page: Page, browser: Browser) => Promise<T>, init?: string) {
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext()).newPage();
    if (init) await page.addInitScript({ content: init });
    const response = await page.goto(url, { waitUntil: 'load', timeout: 15_000 });
    if (!response?.ok()) throw new Error(`Preview answered HTTP ${response?.status() ?? 'nothing'}`);
    return await run(page, browser);
  } finally {
    await browser.close();
  }
}

export async function auditA11y(url: string): Promise<Report> {
  return withPage(url, async (page) => {
    await page.waitForLoadState('networkidle');
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const findings = violations.flatMap((v) =>
      v.nodes.map(
        (node): Finding => ({
          severity: v.impact === 'critical' || v.impact === 'serious' ? 'critical' : 'warning',
          area: 'accessibility',
          location: node.target.map(String).join(' '),
          message: `${v.id}: ${v.help}`,
        }),
      ),
    );
    const tree = await page.locator('body').ariaSnapshot();
    return { summary: `Accessibility tree of the preview:\n${tree.slice(0, 3000)}`, findings };
  });
}

// A string, not a function: tsx adds a "__name" helper to compiled functions, which does not exist in the browser
const VITALS_SCRIPT = `
  window.vitals = { lcp: 0, inp: 0 };
  const observe = (type, onEntry) =>
    new PerformanceObserver((list) => list.getEntries().forEach(onEntry))
      .observe({ type, buffered: true, durationThreshold: 16 });
  observe('largest-contentful-paint', (e) => { window.vitals.lcp = e.startTime; });
  observe('event', (e) => {
    if (e.interactionId) window.vitals.inp = Math.max(window.vitals.inp, e.duration);
  });
`;

interface Vitals {
  lcp: number;
  inp: number;
}

export async function measurePerformance(url: string, outDir: string): Promise<Report> {
  const tracePath = path.join(outDir, 'trace.json'); // opens in Chrome DevTools > Performance
  await mkdir(outDir, { recursive: true });

  const vitals = await withPage(
    url,
    async (page, browser) => {
      await page.waitForLoadState('networkidle');
      await browser.startTracing(page, { path: tracePath, screenshots: false });
      await page.reload({ waitUntil: 'networkidle' });
      // One real pointer and one real keyboard interaction, so there is something for INP to measure
      const button = page.locator('button:visible').first();
      if (await button.count()) await button.click();
      await page.keyboard.press('Tab');
      await page.waitForTimeout(500); // entries are delivered after the next paint
      await browser.stopTracing();
      return page.evaluate(() => (window as unknown as { vitals: Vitals }).vitals);
    },
    VITALS_SCRIPT,
  );
  // Without LCP the observers did not work, so INP would be meaningless too: fail instead of reporting "fast"
  if (vitals.lcp === 0) throw new Error('No LCP was reported');

  const measured = [
    ['LCP', Math.round(vitals.lcp)],
    ['INP', Math.round(vitals.inp)],
  ] as const;
  const findings = measured
    .filter(([name, value]) => value > BUDGET_MS[name])
    .map(
      ([name, value]): Finding => ({
        severity: 'warning',
        area: 'performance',
        location: new URL(url).pathname,
        message: `${name} is ${value} ms, budget ${BUDGET_MS[name]} ms`,
      }),
    );
  // The browser reports no event shorter than 16 ms
  const text = measured.map(([name, v]) => `${name} ${name === 'INP' && v === 0 ? 'under 16' : v} ms`).join(', ');
  return { summary: text, findings };
}
