const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('td.tourDone.v1', '1'));
  await page.goto('/?demo');
  await expect(page.locator('.win')).toBeVisible();
});

test('dock activation restores the terminal independently of Move (#310)', async ({ page }) => {
  const chip = page.locator('.chip');
  const activate = chip.getByRole('button', { name: await chip.locator('.cname').innerText() });
  const move = chip.getByRole('button', { name: /Move to project/ });
  await expect(move).toBeDisabled();
  await page.evaluate("addProject('Other', null, true)");
  await page.locator('.wbtn[title="Minimize"]').click();
  await move.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(activate).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('.win')).toBeVisible();
  await expect(page.locator('.xterm-helper-textarea')).toBeFocused();

  await chip.dblclick();
  await expect(page.locator('.win')).toBeHidden();
  await move.press('Space');
  await expect(page.locator('#move-pop')).toBeVisible();
  await expect(page.locator('.win')).toBeHidden();
  await page.keyboard.press('Escape');
  await activate.press('Space');
  await expect(page.locator('.win')).toBeVisible();
});

test('footer buttons follow the detected port in tab order (#310)', async ({ page }) => {
  const footer = page.locator('.win-foot');
  const port = footer.getByRole('button', { name: /Open localhost:4321/ });
  const snippets = footer.getByRole('button', { name: 'Insert a saved snippet' });
  const game = footer.getByRole('button', { name: /Play a game/ });
  await expect(footer.locator('.foot-port')).toBeHidden();
  await page.evaluate(`{
    window.open = url => { window.__opened = url; };
    const s = sessions.get(focusedId);
    activeTab(s).port = 4321;
    updateCmdBadges(s);
  }`);
  await port.press('Enter');
  expect(await page.evaluate(() => window.__opened)).toBe('http://localhost:4321');
  await page.keyboard.press('Tab');
  await expect(snippets).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(game).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('#game-overlay')).toBeVisible();
  await page.keyboard.press('Escape');
  await snippets.press('Enter');
  await expect(page.locator('.ctxmenu')).toContainText('New snippet');
});

test('the footer shell badge opens its menu from the keyboard on a live terminal (#310)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('td-tour-done', '1'));
  await page.goto('/');
  await expect(page.locator('.win')).toHaveCount(1);
  await page.evaluate("getShells = async () => [{ name: 'sh', path: '/bin/sh' }, { name: 'bash', path: '/bin/bash' }]");
  const badge = page.locator('.win-foot button.badge.shell');   // its name is the shell shown; the title says what it does
  await expect(badge).toHaveAttribute('title', 'Change shell');
  await badge.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.ctxmenu')).toContainText('New tab in this folder');
  await page.keyboard.press('Escape');
  await expect(page.locator('.ctxmenu')).toHaveCount(0);
  await expect(badge).toBeFocused();
});

test('Move to project offers keyboard destinations and restores focus on cancel or move', async ({ page }) => {
  await page.evaluate("addProject('Other', null, true); addProject('Work', null, true)");
  const move = page.locator('.chip .cmove');
  const list = page.locator('#move-list');
  const other = list.getByRole('button', { name: /Other/ });
  const work = list.getByRole('button', { name: /Work/ });
  await move.press('Enter');
  await expect(other).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(work).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(move).toBeFocused();
  await expect(list).toBeHidden();
  await move.press('Space');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await expect(list).toBeHidden();
  await expect(page.locator('.ptab.active .tab-select')).toBeFocused();
  await expect(page.locator('.win')).toBeHidden();
  await page.locator('.ptab .tab-select').filter({ hasText: 'Work' }).press('Enter');
  await expect(page.locator('.win')).toBeVisible();
});
