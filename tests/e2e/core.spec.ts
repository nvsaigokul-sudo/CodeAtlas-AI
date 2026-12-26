import { test, expect } from '@playwright/test';

test.describe('CodeAtlas AI — Core Guest & Responsive E2E', () => {
  test('landing page loads cleanly with no horizontal scroll across 360px, 768px, and 1440px', async ({
    page,
  }) => {
    for (const width of [1440, 768, 360]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByRole('button', { name: /analyze repository/i })).toBeVisible();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      );
      expect(overflow, `Horizontal overflow at ${width}px`).toBe(false);
    }
  });

  test('guest submits express-react fixture and navigates all 4 tabs', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await page
      .getByLabel(/public github repository url/i)
      .fill('https://github.com/acme/express-react');
    await page.getByRole('button', { name: /analyze repository/i }).click();

    await page.waitForURL(/\/a\/.+\/report/);
    await expect(page.getByText(/1\. Executive Summary/i)).toBeVisible({ timeout: 25_000 });
    await expect(page.getByText(/Static analysis only/i).first()).toBeVisible();

    await page.getByRole('link', { name: 'Flowchart' }).click();
    await expect(page.getByText(/Statically inferred\. Not runtime verified\./i)).toBeVisible();

    await page.getByRole('link', { name: 'Relations' }).click();
    await expect(page.getByRole('button', { name: 'Directory' })).toBeVisible();

    await page.getByRole('link', { name: 'Improvements' }).click();
    await expect(page.getByText(/Improvement Queue/i)).toBeVisible();
  });
});
