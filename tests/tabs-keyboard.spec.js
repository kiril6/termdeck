const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('td-tour-done', '1'));
  await page.goto('/?demo');
  await expect(page.locator('.win')).toHaveCount(1);
});

test('window tabs: switch and close from the keyboard without dropping focus into the shell', async ({ page }) => {
  const add = page.locator('.wtab-add');
  const strip = page.locator('.wtabs-track');
  const first = strip.getByRole('button', { name: 'tab 1', exact: true });
  const second = strip.getByRole('button', { name: 'tab 2', exact: true });
  await add.click();
  await expect(page.locator('.win-pane.active .xterm-helper-textarea')).toBeFocused();
  await add.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(strip.getByRole('button', { name: 'Close tab 2' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(second).toBeFocused();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(first).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.win-pane').first()).toHaveClass(/active/);
  await expect(second).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Tab');
  await expect(strip.getByRole('button', { name: 'Close tab 1' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.win-pane')).toHaveCount(1);
  // The terminal requests focus asynchronously when the active tab changes.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(second).toBeFocused();
  await page.keyboard.press('F2');
  await page.keyboard.type('build');
  await page.keyboard.press('Enter');
  await expect(strip.getByRole('button', { name: 'build', exact: true })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(strip.getByRole('button', { name: 'Close build' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('#new')).toBeFocused();
});

test('reload keeps the selected terminal tab and focuses its pane', async ({ page }) => {
  const tabs = page.locator('.wtabs-track');
  const first = tabs.getByRole('button', { name: 'tab 1', exact: true });
  const saved = () => page.evaluate(() => {
    const w = JSON.parse(localStorage.getItem('td.state.v5'))?.sessions[0];
    return w && { tabs: w.tabs.length, active: w.tabs.findIndex((t) => t.id === w.activeTabId) };
  });
  await page.locator('.wtab-add').click();
  await expect.poll(saved).toEqual({ tabs: 2, active: 1 }); // adding a tab saves too: let that finish first
  await first.press('Enter');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(saved).toEqual({ tabs: 2, active: 0 }); // before the reload, which saves as well
  await page.reload();
  await expect(tabs.locator('.wtab')).toHaveText(['tab 1', 'tab 2']);
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.win-pane').first().locator('.xterm-helper-textarea')).toBeFocused();
});

test('project tabs: keyboard selection, deletion and restored active state', async ({ page }) => {
  const add = page.locator('#padd');
  const strip = page.locator('#proj-track');
  const first = strip.getByRole('button', { name: 'default', exact: true });
  const second = strip.getByRole('button', { name: 'project 1', exact: true });
  await add.click();
  await add.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(strip.getByRole('button', { name: 'Delete project 1' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(second).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(first).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('.win')).toBeVisible();
  await expect(second).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page.locator('.win')).toBeHidden();
  await page.evaluate('saveState()');
  await page.reload();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await second.press('F2');
  await page.keyboard.type('cancelled');
  await page.keyboard.press('Escape');
  await expect(second).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(strip.getByRole('button', { name: /Delete/ })).toBeDisabled();
});

test('one-character project and window names keep 24 px targets at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const strip of ['.ptab', '.wtab']) {
    const name = page.locator(strip + ' button[aria-pressed]');
    await name.press('F2');
    await page.keyboard.type('i');
    await page.keyboard.press('Enter');
    await expect(name).toHaveText('i');
    const box = await name.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(24);
    expect(box.height).toBeGreaterThanOrEqual(24);
  }
});
