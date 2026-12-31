import { expect, test } from '@playwright/test';
import { createLayoutFixture, type LayoutFixture } from './fixture-harness.ts';

test.describe('LW-0057 dark theme color-scheme and modal backdrop', () => {
  let fixture: LayoutFixture;

  test.beforeAll(async () => {
    fixture = await createLayoutFixture('en');
  });

  test.afterAll(async () => {
    await fixture?.cleanup();
  });

  test('computes color-scheme for system dark, explicit dark, and explicit light on dark system', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 840 });
    await page.emulateMedia({ colorScheme: 'dark' });

    // System dark theme (no class or data-theme on html)
    await page.goto(fixture.webUrl);
    await page.waitForSelector('.topbar');
    const systemDarkScheme = await page.evaluate(
      () => window.getComputedStyle(document.documentElement).colorScheme,
    );
    expect(systemDarkScheme).toBe('dark');

    // Explicit dark on dark system
    await page.goto(fixture.sidebarUrl({ theme: 'dark' }));
    await page.waitForSelector('.topbar');
    const explicitDarkScheme = await page.evaluate(
      () => window.getComputedStyle(document.documentElement).colorScheme,
    );
    expect(explicitDarkScheme).toBe('dark');

    // Explicit light on dark system
    await page.goto(fixture.sidebarUrl({ theme: 'light' }));
    await page.waitForSelector('.topbar');
    const explicitLightScheme = await page.evaluate(
      () => window.getComputedStyle(document.documentElement).colorScheme,
    );
    expect(explicitLightScheme).toBe('light');

    // Explicit data-theme='light' on webUrl while system prefers dark
    await page.goto(fixture.webUrl);
    await page.waitForSelector('.topbar');
    const overriddenLightScheme = await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'light');
      return window.getComputedStyle(document.documentElement).colorScheme;
    });
    expect(overriddenLightScheme).toBe('light');
  });

  test('darkens the modal backdrop in both light and dark themes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 840 });
    for (const theme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: theme });
      await page.goto(fixture.webUrl);
      await page.waitForSelector('#btn-new-ticket');
      await page.click('#btn-new-ticket');
      await page.waitForSelector('.modal-backdrop');

      const bg = await page.evaluate(() => {
        const el = document.querySelector<HTMLElement>('.modal-backdrop')!;
        return window.getComputedStyle(el).backgroundColor;
      });
      const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(bg);
      expect(match, `Unexpected backdrop color: ${bg}`).not.toBeNull();
      const r = Number(match![1]);
      const g = Number(match![2]);
      const b = Number(match![3]);
      const a = match![4] !== undefined ? Number(match![4]) : 1;
      expect(r, `Backdrop red channel too bright in ${theme}: ${bg}`).toBeLessThan(40);
      expect(g, `Backdrop green channel too bright in ${theme}: ${bg}`).toBeLessThan(40);
      expect(b, `Backdrop blue channel too bright in ${theme}: ${bg}`).toBeLessThan(40);
      expect(a, `Backdrop alpha too low in ${theme}: ${bg}`).toBeGreaterThan(0.2);
    }
  });
});
