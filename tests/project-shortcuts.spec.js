const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('td.tourDone.v1', '1'));
  await page.goto('/?demo');
  await expect(page.locator('.win')).toHaveCount(1);
});

test('an empty project never forwards window shortcuts to another project', async ({ page }) => {
  const win = page.locator('.win');
  await page.locator('#padd').click();
  await expect(win).toBeHidden();
  await page.keyboard.press('Control+Alt+a');
  await expect(win.locator('.wtab')).toHaveCount(1);
  await page.keyboard.press('Control+Alt+w');
  await expect(win).toHaveCount(1);
  await page.locator('.ptab').first().click();
  await expect(win).toBeVisible();
  await expect(win).toHaveClass(/focused/);
});

test('switching back targets the front window, skipping minimized windows', async ({ page }) => {
  const wins = page.locator('.win');
  await page.locator('#new').click();
  await wins.nth(1).locator('[title="Minimize"]').click();
  await page.locator('#padd').click();
  await page.locator('#new').click();
  await expect(wins).toHaveCount(3);
  await page.locator('.ptab').first().click();
  await page.keyboard.press('Control+Alt+a');
  await expect(wins.first().locator('.wtab')).toHaveCount(2);
  await expect(wins.nth(1).locator('.wtab')).toHaveCount(1);
  await expect(wins.last().locator('.wtab')).toHaveCount(1);
  await expect(page.locator('.chip.active')).toHaveCount(1);
  await expect(page.locator('.chip.active')).toBeVisible();
  await page.keyboard.press('Control+Alt+w');
  await expect(wins).toHaveCount(2);
  await expect(page.locator('.win:visible')).toHaveCount(0);
  await page.locator('.ptab').last().click();
  await expect(wins.last()).toBeVisible();
});
