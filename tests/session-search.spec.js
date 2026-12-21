const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('td.tourDone.v1', '1'));
  await page.goto('/?demo');
  await expect(page.locator('.win')).toHaveCount(1);
  await page.locator('#padd').click();
});

test('closing search from another project makes the original terminal clickable again', async ({ page }) => {
  const win = page.locator('.win');
  await page.locator('.ptab').first().click();
  await page.locator('#search-btn').click();
  await page.locator('#ss-input').fill('no such session');
  await expect(win).toHaveCSS('pointer-events', 'none');
  await page.locator('.ptab').last().click();
  await page.keyboard.press('Escape');
  await expect(page.locator('#ss-input')).toBeHidden();
  await page.locator('.ptab').first().click();
  await expect(win).toHaveCSS('pointer-events', 'auto');
  await win.locator('.wtab-add').click();
  await expect(win.locator('.wtab')).toHaveCount(2);
});

test('the filter and match count follow the active project until cleared', async ({ page }) => {
  const query = page.locator('#ss-input'), count = page.locator('#ss-count');
  const chips = page.locator('.chip:visible');
  await page.locator('#new').click();
  await page.locator('.win:visible .wtab-add').click();
  await page.locator('#search-btn').click();
  await query.fill('tab 2');
  await expect(count).toHaveText('1 match');
  await page.locator('.ptab').first().click();
  await expect(query).toHaveValue('tab 2');
  await expect(count).toHaveText('0 matches');
  await expect(chips).toHaveCount(0);
  await page.locator('.ptab').last().click();
  await expect(count).toHaveText('1 match');
  await expect(chips).toHaveCount(1);
  await page.locator('#ss-close').click();
  await expect(query).toHaveValue('');
  await page.locator('.ptab').first().click();
  await expect(chips).toHaveCount(1);
});

test('clearing the filter also releases a window minimized during search', async ({ page }) => {
  const win = page.locator('.win');
  await page.locator('.ptab').first().click();
  await page.locator('#search-btn').click();
  await page.locator('#ss-input').fill('no such session');
  await expect(win).toHaveCSS('pointer-events', 'none');
  await page.keyboard.press('Control+Alt+m');
  await expect(win).toBeHidden();
  await page.locator('#ss-close').click();
  await expect(win).toBeHidden();
  await page.locator('.chip .copen').click();
  await expect(win).toBeVisible();
  await expect(win).toHaveCSS('pointer-events', 'auto');
});
