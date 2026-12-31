import { expect, test, type Page } from '@playwright/test';
import { createLayoutFixture, type LayoutFixture } from './fixture-harness.ts';

const ALL_WIDTHS = [280, 320, 360, 420, 720, 1280, 1600] as const;
const LIST_WIDTHS = [280, 320, 360, 420] as const;
const THEMES = ['light', 'dark'] as const;

interface GeometryViolation {
  selector: string;
  issue: string;
}

async function assertCleanGeometry(
  page: Page,
  viewportWidth: number,
  options: { expectTwoRowHeader?: boolean } = {},
): Promise<void> {
  const result = await page.evaluate(
    ({ width, expectTwoRowHeader }) => {
      const violations: GeometryViolation[] = [];
      const docOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
      const bodyOverflow = document.body.scrollWidth > window.innerWidth + 1;
      const app = document.getElementById('app');
      const appOverflow = app ? app.scrollWidth > app.clientWidth + 1 : false;

      if (docOverflow) {
        violations.push({
          selector: 'documentElement',
          issue: `scrollWidth ${document.documentElement.scrollWidth} > innerWidth ${window.innerWidth}`,
        });
      }
      if (bodyOverflow) {
        violations.push({
          selector: 'body',
          issue: `scrollWidth ${document.body.scrollWidth} > innerWidth ${window.innerWidth}`,
        });
      }
      if (appOverflow && app) {
        violations.push({
          selector: '#app',
          issue: `scrollWidth ${app.scrollWidth} > clientWidth ${app.clientWidth}`,
        });
      }

      const controls = document.querySelectorAll<HTMLElement>(
        '.topbar button, .topbar .wip-badge, .topbar .repo-badge, .topbar .badge-warn, .topbar .brand-title, .phase-strip .phase-progress-wrap, .phase-strip .progress-track, .phase-strip .status-pill, .compact-filters-wrap button, .compact-filters-wrap input, .filters-bar button, .filters-bar select, .filters-bar input',
      );

      for (const el of controls) {
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') {
          continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
          continue;
        }
        if (rect.left < -0.5 || rect.right > width + 0.5) {
          violations.push({
            selector: el.id ? `#${el.id}` : el.className,
            issue: `outside viewport x=[${rect.left.toFixed(1)}, ${rect.right.toFixed(1)}] at ${width}px`,
          });
        }
        const isTruncatable = el.classList.contains('repo-badge');
        if (!isTruncatable && el.scrollWidth > el.clientWidth + 2) {
          violations.push({
            selector: el.id ? `#${el.id}` : el.className,
            issue: `text clipped: scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}`,
          });
        }
      }

      for (const badge of document.querySelectorAll<HTMLElement>(
        '.wip-badge, .badge-warn, .status-pill, .repo-badge',
      )) {
        const style = window.getComputedStyle(badge);
        if (style.display === 'none') continue;
        const rect = badge.getBoundingClientRect();
        if (rect.width === 0) continue;
        if (rect.height > 28) {
          violations.push({
            selector: `.${badge.className.split(' ').join('.')}`,
            issue: `badge wrapped onto multiple lines (height=${rect.height.toFixed(1)}px)`,
          });
        }
      }

      const tabsContainer = document.querySelector<HTMLElement>('.phase-tabs');
      if (tabsContainer) {
        const tRect = tabsContainer.getBoundingClientRect();
        if (tRect.left < -0.5 || tRect.right > width + 0.5) {
          violations.push({
            selector: '.phase-tabs',
            issue: `tabs container overflows viewport [${tRect.left}, ${tRect.right}]`,
          });
        }
      }

      if (expectTwoRowHeader) {
        const row1 = document.querySelector<HTMLElement>('.topbar-row-primary');
        const row2 = document.querySelector<HTMLElement>('.topbar-row-secondary');
        if (!row1 || !row2) {
          violations.push({
            selector: '.topbar',
            issue: 'expected two header rows (.topbar-row-primary and .topbar-row-secondary)',
          });
        } else {
          const r1 = row1.getBoundingClientRect();
          const r2 = row2.getBoundingClientRect();
          if (r2.top < r1.bottom - 1) {
            violations.push({
              selector: '.topbar-row-secondary',
              issue: `second row top (${r2.top}) overlaps first row bottom (${r1.bottom})`,
            });
          }
        }
      }

      return violations;
    },
    { width: viewportWidth, expectTwoRowHeader: options.expectTwoRowHeader ?? false },
  );

  expect(result, `Geometry violations at ${viewportWidth}px: ${JSON.stringify(result)}`).toEqual(
    [],
  );
}

test.describe('LW-0057 real browser layout suite', () => {
  let enFixture: LayoutFixture;
  let esFixture: LayoutFixture;

  test.beforeAll(async () => {
    [enFixture, esFixture] = await Promise.all([
      createLayoutFixture('en'),
      createLayoutFixture('es'),
    ]);
  });

  test.afterAll(async () => {
    await Promise.all([enFixture?.cleanup(), esFixture?.cleanup()]);
  });

  test('AC1: at 280, 320 and 360 px in sidebar mode, large view and refresh buttons are visible and clickable', async ({
    page,
  }) => {
    for (const width of [280, 320, 360] as const) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(enFixture.sidebarUrl({ theme: 'dark' }));
      await page.waitForSelector('#btn-open-board');

      const check = await page.evaluate((vw) => {
        const openBtn = document.getElementById('btn-open-board');
        const refreshBtn = document.getElementById('btn-refresh');
        const label = document.querySelector<HTMLElement>('.btn-open-board-label');
        if (!openBtn || !refreshBtn) {
          return { ok: false, reason: 'missing header buttons' };
        }
        const openRect = openBtn.getBoundingClientRect();
        const refreshRect = refreshBtn.getBoundingClientRect();
        const openCenterEl = document.elementFromPoint(
          openRect.left + openRect.width / 2,
          openRect.top + openRect.height / 2,
        );
        const refreshCenterEl = document.elementFromPoint(
          refreshRect.left + refreshRect.width / 2,
          refreshRect.top + refreshRect.height / 2,
        );
        return {
          ok:
            openRect.left >= 0 &&
            openRect.right <= vw &&
            openRect.width >= 28 &&
            openRect.height >= 28 &&
            refreshRect.left >= 0 &&
            refreshRect.right <= vw &&
            refreshRect.width >= 28 &&
            refreshRect.height >= 28 &&
            Boolean(openCenterEl && openBtn.contains(openCenterEl)) &&
            Boolean(refreshCenterEl && refreshBtn.contains(refreshCenterEl)),
          labelHidden: !label || window.getComputedStyle(label).display === 'none',
          openRect,
          refreshRect,
        };
      }, width);

      expect(check.ok, `Buttons check failed at ${width}px: ${JSON.stringify(check)}`).toBe(true);
      expect(check.labelHidden).toBe(true);

      await page.click('#btn-open-board');
      await page.click('#btn-refresh');
    }

    await page.setViewportSize({ width: 420, height: 800 });
    await page.goto(enFixture.sidebarUrl({ theme: 'light' }));
    await page.waitForSelector('.list-row');
    await page.waitForSelector('.btn-open-board-label');
    const labelBox = await page.locator('.btn-open-board-label').boundingBox();
    expect(labelBox).not.toBeNull();
    expect(labelBox!.width).toBeGreaterThan(20);
    await assertCleanGeometry(page, 420, { expectTwoRowHeader: true });
  });

  test('AC2: no header, toolbar or phase control is cut, no badge wraps, and no horizontal overflow across widths, themes and languages', async ({
    page,
  }) => {
    for (const theme of THEMES) {
      await page.emulateMedia({ colorScheme: theme });
      for (const width of ALL_WIDTHS) {
        await page.setViewportSize({ width, height: 840 });
        await page.goto(enFixture.webUrl);
        await page.waitForSelector('.topbar');
        await assertCleanGeometry(page, width, { expectTwoRowHeader: width < 720 });
      }
    }

    for (const theme of THEMES) {
      await page.emulateMedia({ colorScheme: theme });
      for (const width of LIST_WIDTHS) {
        await page.setViewportSize({ width, height: 840 });
        await page.goto(esFixture.sidebarUrl({ theme, lang: 'es' }));
        await page.waitForSelector('.topbar');
        await expect(page.locator('html')).toHaveAttribute('lang', 'es');
        await assertCleanGeometry(page, width, { expectTwoRowHeader: true });
      }
    }
  });

  test('AC2: phase tabs scroll with edge fade, active tab scrolls into view, targets >= 28px, and scrollbars are themed', async ({
    page,
  }) => {
    for (const theme of THEMES) {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: 280, height: 700 });
      await page.goto(enFixture.sidebarUrl({ theme, hostTheme: 'plugin' }));
      await page.waitForSelector('.phase-tabs-wrap');

      const initialTabsState = await page.evaluate(() => {
        const wrap = document.querySelector('.phase-tabs-wrap');
        const tabs = document.querySelector<HTMLElement>('.phase-tabs');
        return {
          hasWrap: Boolean(wrap),
          canScrollRight: wrap?.classList.contains('can-scroll-right') ?? false,
          scrollsHorizontally: Boolean(tabs && tabs.scrollWidth > tabs.clientWidth),
        };
      });
      expect(initialTabsState.hasWrap).toBe(true);
      expect(initialTabsState.scrollsHorizontally).toBe(true);
      expect(initialTabsState.canScrollRight).toBe(true);

      await page.click('[data-phase-select="5"]');
      const activeScrolled = await page.evaluate(() => {
        const tabs = document.querySelector<HTMLElement>('.phase-tabs')!;
        const active = document.querySelector<HTMLElement>('.phase-tab.is-active')!;
        const wrap = document.querySelector<HTMLElement>('.phase-tabs-wrap')!;
        const tRect = tabs.getBoundingClientRect();
        const aRect = active.getBoundingClientRect();
        return {
          inView: aRect.left >= tRect.left - 1 && aRect.right <= tRect.right + 1,
          canScrollLeft: wrap.classList.contains('can-scroll-left'),
        };
      });
      expect(activeScrolled.inView).toBe(true);
      expect(activeScrolled.canScrollLeft).toBe(true);

      await page.click('[data-phase-select="all"]');

      const smallTargets = await page.evaluate(() => {
        const bad: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>(
          '.topbar button, .phase-tab, .compact-filters-wrap button, .list-group-header, .list-row',
        )) {
          const style = window.getComputedStyle(el);
          if (style.display === 'none') continue;
          const rect = el.getBoundingClientRect();
          if (rect.width > 0 && rect.height < 28) {
            bad.push(`${el.className}:${rect.height.toFixed(1)}`);
          }
        }
        return bad;
      });
      expect(smallTargets).toEqual([]);

      const scrollbarStyle = await page.evaluate(() => {
        const list = document.querySelector<HTMLElement>('.compact-list');
        if (!list) return null;
        const cs = window.getComputedStyle(list);
        return {
          scrollbarWidth: cs.scrollbarWidth,
          scrollbarColor: cs.scrollbarColor,
        };
      });
      expect(scrollbarStyle).not.toBeNull();
      expect(scrollbarStyle!.scrollbarWidth).toBe('thin');
      expect(scrollbarStyle!.scrollbarColor).not.toBe('auto');
    }
  });

  test('AC3: empty columns are rails and Backlog + Done share free width at 1280 px without horizontal scroll', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 840 });
    await page.goto(enFixture.webUrl);
    await page.waitForSelector('.kanban-board');

    const metrics = await page.evaluate(() => {
      const board = document.querySelector<HTMLElement>('.kanban-board')!;
      const cols = [...document.querySelectorAll<HTMLElement>('[data-status-col]')];
      const byStatus = Object.fromEntries(
        cols.map((col) => [
          col.dataset.statusCol!,
          {
            collapsed: col.classList.contains('is-collapsed'),
            rect: col.getBoundingClientRect(),
            expandedAttr: col
              .querySelector('.collapsed-rail, [data-toggle-kanban-col]')
              ?.getAttribute('aria-expanded'),
          },
        ]),
      );
      return {
        boardScrollWidth: board.scrollWidth,
        boardClientWidth: board.clientWidth,
        byStatus,
      };
    });

    expect(metrics.boardScrollWidth).toBeLessThanOrEqual(metrics.boardClientWidth + 1);
    expect(metrics.byStatus.backlog!.collapsed).toBe(false);
    expect(metrics.byStatus.done!.collapsed).toBe(false);
    expect(metrics.byStatus.backlog!.rect.right).toBeLessThanOrEqual(1280);
    expect(metrics.byStatus.done!.rect.right).toBeLessThanOrEqual(1280);
    expect(metrics.byStatus.backlog!.rect.width).toBeGreaterThan(260);
    expect(metrics.byStatus.done!.rect.width).toBeGreaterThan(260);

    for (const emptyStatus of [
      'proposed',
      'ready',
      'planning',
      'plan-review',
      'in-progress',
      'blocked',
      'in-review',
      'discarded',
    ]) {
      expect(metrics.byStatus[emptyStatus]!.collapsed).toBe(true);
      expect(metrics.byStatus[emptyStatus]!.rect.width).toBeLessThanOrEqual(48);
      expect(metrics.byStatus[emptyStatus]!.expandedAttr).toBe('false');
    }
  });

  test('AC4: while dragging, an allowed empty column expands and accepts the drop while a disallowed one says why', async ({
    page,
  }) => {
    const dragFixture = await createLayoutFixture('en');
    try {
      await page.setViewportSize({ width: 1280, height: 840 });
      await page.goto(dragFixture.webUrl);
      await page.waitForSelector('.kanban-card');

      const dragState = await page.evaluate(async () => {
        const card = document.querySelector<HTMLElement>(
          '[data-status-col="backlog"] .kanban-card',
        )!;
        const dt = new DataTransfer();
        card.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

        const readyCol = document.querySelector<HTMLElement>('[data-status-col="ready"]')!;
        const inReviewCol = document.querySelector<HTMLElement>('[data-status-col="in-review"]')!;
        const readyAllowed = readyCol.classList.contains('drop-allowed');
        const readyCollapsedDuringDrag = readyCol.classList.contains('is-collapsed');
        const readyWidthDuringDrag = readyCol.getBoundingClientRect().width;
        const inReviewDisabled = inReviewCol.classList.contains('drop-disabled');
        const disallowedReason =
          inReviewCol.querySelector('.drop-hint-no')?.textContent?.trim() ?? '';

        readyCol.dispatchEvent(
          new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }),
        );
        readyCol.dispatchEvent(
          new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }),
        );

        return {
          readyAllowed,
          readyCollapsedDuringDrag,
          readyWidthDuringDrag,
          inReviewDisabled,
          disallowedReason,
        };
      });

      expect(dragState.readyAllowed).toBe(true);
      expect(dragState.readyCollapsedDuringDrag).toBe(false);
      expect(dragState.readyWidthDuringDrag).toBeGreaterThan(100);
      expect(dragState.inReviewDisabled).toBe(true);
      expect(dragState.disallowedReason.length).toBeGreaterThan(0);

      await page.waitForSelector('[data-status-col="ready"] .kanban-card');
    } finally {
      await dragFixture.cleanup();
    }
  });

  test('AC5: failed large view opening shows its error in the banner', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.goto(
      enFixture.sidebarUrl({ theme: 'light', openBoardError: 'Editor API unavailable' }),
    );
    await page.waitForSelector('#btn-open-board');

    await page.click('#btn-open-board');
    const banner = page.locator('.banner.banner-danger');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Editor API unavailable');
  });

  test('renders _italics around `code`_ cleanly in the ticket detail drawer', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 840 });
    await page.goto(enFixture.webUrl);
    await page.waitForSelector('.kanban-card');

    await page.locator('.kanban-card').first().click();
    const specBody = page.locator('[data-spec-markdown="1"]');
    await expect(specBody).toBeVisible();
    const specHtml = await specBody.innerHTML();
    expect(specHtml).toContain('<em>italics around <code>code</code></em>');
    expect(specHtml).toContain('<code>snake_case_name</code>');
  });
});
