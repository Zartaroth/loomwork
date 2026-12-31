import { expect, test } from '@playwright/test';
import { createLayoutFixture, type LayoutFixture } from './fixture-harness.ts';

const ALL_WIDTHS = [280, 320, 360, 420, 720, 1280, 1600] as const;
const THEMES = ['light', 'dark'] as const;

test.describe('LW-0059 browser interface language and ES/EN layout', () => {
  let enFixture: LayoutFixture;

  test.beforeAll(async () => {
    enFixture = await createLayoutFixture('en');
  });

  test.afterAll(async () => {
    await enFixture?.cleanup();
  });

  test('renders Spanish UI without overflow across widths and themes on an English project', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('loomwork.interfaceLanguage', 'es');
    });

    for (const theme of THEMES) {
      await page.emulateMedia({ colorScheme: theme });
      for (const width of ALL_WIDTHS) {
        await page.setViewportSize({ width, height: 840 });
        await page.goto(enFixture.webUrl);
        await page.waitForSelector('.lang-switch');
        await expect(page.locator('html')).toHaveAttribute('lang', 'es');

        const overflow = await page.evaluate((vw) => {
          const issues: string[] = [];
          if (document.documentElement.scrollWidth > window.innerWidth + 1) {
            issues.push(`docOverflow:${document.documentElement.scrollWidth}>${window.innerWidth}`);
          }
          for (const btn of document.querySelectorAll<HTMLElement>('.topbar button')) {
            const style = window.getComputedStyle(btn);
            if (style.display === 'none') continue;
            const rect = btn.getBoundingClientRect();
            if (rect.width > 0 && (rect.left < -0.5 || rect.right > vw + 0.5)) {
              issues.push(`buttonOverflow:${btn.textContent?.trim() ?? btn.id}`);
            }
            if (rect.width > 0 && rect.height < 28) {
              issues.push(`buttonTooShort:${btn.textContent?.trim() ?? btn.id}:${rect.height}`);
            }
          }
          return issues;
        }, width);

        expect(overflow, `Spanish layout issues at ${width}px (${theme})`).toEqual([]);
      }
    }
  });

  test('ES / EN header control switches language, preserves search input, and persists across reload', async ({
    page,
  }) => {
    const langFixture = await createLayoutFixture('en');
    try {
      await page.setViewportSize({ width: 1280, height: 840 });
      await page.goto(langFixture.webUrl);
      await page.waitForSelector('.lang-switch');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');

      await page.fill('#board-search', 'Completed');
      await page.click('[data-set-language="es"]');
      await expect(page.locator('html')).toHaveAttribute('lang', 'es');
      await expect(page.locator('[data-status-col="done"] .col-title')).toHaveText('Hecho');
      await expect(page.locator('#board-search')).toHaveValue('Completed');

      await page.reload();
      await page.waitForSelector('.lang-switch');
      await expect(page.locator('html')).toHaveAttribute('lang', 'es');
      await expect(page.locator('[data-status-col="done"] .col-title')).toHaveText('Hecho');

      await page.click('[data-set-language="en"]');
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page.locator('[data-status-col="done"] .col-title')).toHaveText('Done');
    } finally {
      await langFixture.cleanup();
    }
  });
});
