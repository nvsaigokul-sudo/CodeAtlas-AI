import { test, expect } from '@playwright/test';

test.describe('CodeAtlas AI — Core Guest & Responsive E2E', () => {
  test('landing page loads cleanly with no horizontal scroll across 360px, 768px, and 1440px', async ({
    page,
  }) => {
    for (const width of [1440, 768, 360]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByRole('button', { name: /analy[sz]e repository/i })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `Horizontal overflow at ${width}px`).toBe(false);
    }
  });

  test('guest submits express-react fixture, verifies 14-section Report independent scrolling & responsive viewports, and navigates all 4 tabs', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page
      .getByLabel(/analy[sz]e a public github repository/i)
      .fill('https://github.com/acme/express-react');
    await page.getByRole('button', { name: /analy[sz]e repository/i }).click();

    await page.waitForURL(/\/a\/.+\/report/);
    await expect(page.getByRole('heading', { name: 'Executive Summary' })).toBeVisible({
      timeout: 25_000,
    });
    await expect(page.getByText(/Static analysis only/i).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /download pdf/i })).toBeVisible();

    // Verify independent scrolling layout at Desktop (1440px) and Laptop (1280px)
    for (const width of [1440, 1280]) {
      await page.setViewportSize({ width, height: 820 });
      const layoutMetrics = await page.evaluate(() => {
        const docOverflow =
          document.documentElement.scrollWidth > document.documentElement.clientWidth;
        const pane = document.querySelector(
          '[data-testid="report-content-pane"]',
        ) as HTMLElement | null;
        const paneStyle = pane ? window.getComputedStyle(pane) : null;
        const navAside = document.querySelector('aside[aria-label="Report navigation panel"]');
        const navScroll = navAside?.querySelector('.overflow-y-auto') as HTMLElement | null;
        const navStyle = navScroll ? window.getComputedStyle(navScroll) : null;
        return {
          docOverflow,
          paneOverflowY: paneStyle?.overflowY,
          navOverflowY: navStyle?.overflowY,
        };
      });
      expect(layoutMetrics.docOverflow, `Horizontal overflow on Report at ${width}px`).toBe(false);
      expect(layoutMetrics.paneOverflowY).toBe('auto');
      expect(layoutMetrics.navOverflowY).toBe('auto');
    }

    // Verify one-section-at-a-time navigation via sidebar
    await page.getByRole('button', { name: /02\s*Repository Overview/i }).click();
    await expect(page.getByRole('heading', { name: 'Repository Overview' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Executive Summary' })).toHaveCount(0);

    await page.getByRole('button', { name: /13\s*Findings and Evidence/i }).click();
    await expect(page.getByRole('heading', { name: 'Findings and Evidence' })).toBeVisible();

    // Verify independent scroll of central content pane does not move window.scrollY
    const scrollCheck = await page.evaluate(() => {
      const pane = document.querySelector(
        '[data-testid="report-content-pane"]',
      ) as HTMLElement | null;
      if (!pane) return { scrolled: false, windowY: window.scrollY };
      pane.scrollTop = 120;
      return {
        scrolled: pane.scrollHeight <= pane.clientHeight || pane.scrollTop > 0,
        windowY: window.scrollY,
      };
    });
    expect(scrollCheck.windowY).toBe(0);

    // Expand first finding and inspect inline evidence code block
    const inspectBtn = page.getByRole('button', { name: /inspect evidence/i }).first();
    await inspectBtn.click();
    await expect(page.getByRole('button', { name: /hide evidence/i }).first()).toBeVisible();

    await page.getByRole('button', { name: /14\s*Charts and Metrics/i }).click();
    await expect(page.getByRole('heading', { name: 'Charts and Metrics' })).toBeVisible();

    // Verify Tablet (768px) and Mobile (390px) responsive layouts & mobile section drawer
    for (const width of [768, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `Horizontal overflow on Report at ${width}px`).toBe(false);
      await expect(page.getByRole('button', { name: /sections/i })).toBeVisible();
    }

    // Open mobile drawer at 390px and switch to Architecture Analysis
    await page.getByRole('button', { name: /sections/i }).click();
    await expect(page.getByRole('dialog', { name: /report sections drawer/i })).toBeVisible();
    await page
      .getByRole('dialog', { name: /report sections drawer/i })
      .getByRole('button', { name: /04\s*Architecture Analysis/i })
      .click();
    await expect(page.getByRole('heading', { name: 'Architecture Analysis' })).toBeVisible();

    // Switch back to desktop and verify remaining workspace tabs
    await page.setViewportSize({ width: 1440, height: 900 });
    const workspaceNav = page.getByRole('navigation', { name: 'Analysis views' });
    await workspaceNav.getByRole('link', { name: 'Flowchart' }).click();
    await expect(page.getByText(/Statically inferred\. Not runtime verified\./i)).toBeVisible();

    await workspaceNav.getByRole('link', { name: 'Relations' }).click();
    await expect(page.getByRole('button', { name: 'Directory' })).toBeVisible();

    await workspaceNav.getByRole('link', { name: 'Improvements' }).click();
    await expect(page.getByText(/Code & Engineering Improvements/i)).toBeVisible();
  });
});
