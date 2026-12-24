const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('td.tourDone.v1', '1'));
  await page.goto('/?demo');
  await expect(page.locator('.win')).toHaveCount(1);
});

for (const [shortcut, target] of [
  ['f', '#ss-input'], ['Shift+O', '#cwd-input'], ['Shift+P', '#theme-search'],
  ['Alt+g', '#game-canvas'], ['Alt+o', '#file-overlay'],
]) {
  test(`Ctrl/Cmd+${shortcut} leaves typing in a prompt but can replace Help (#310)`, async ({ page }) => {
    await page.keyboard.press('Control+Alt+s');
    const title = page.getByRole('dialog', { name: 'New snippet' }).getByRole('textbox').first();
    await expect(title).toBeFocused();
    await page.keyboard.type('demo');
    await page.keyboard.press('ControlOrMeta+' + shortcut);
    await expect(page.locator(target)).toBeHidden();
    await page.keyboard.type(' text');
    await expect(title).toHaveValue('demo text');
    await page.keyboard.press('Escape');
    await page.locator('#sc-btn').click();
    await expect(page.locator('#sc-close')).toBeFocused();
    await page.keyboard.press('ControlOrMeta+' + shortcut);
    await expect(page.locator('#sc-overlay')).toBeHidden();
    await expect(page.locator(target)).toBeFocused();
  });
}

for (const shortcut of ['Alt+w', 'Alt+t', 'Alt+l', 'Shift+M', 'Alt+s', 'Alt+r', 'b']) {
  test(`Ctrl/Cmd+${shortcut} leaves the desktop alone while editing a snippet (#411)`, async ({ page }) => {
    await page.keyboard.press('Control+Alt+s');
    const title = page.getByRole('dialog', { name: 'New snippet' }).getByRole('textbox').first();
    await expect(title).toBeFocused();
    await page.keyboard.press('ControlOrMeta+' + shortcut);
    await expect(page.locator('.win')).toHaveCount(1);
    await expect(page.locator('.ptab')).toHaveCount(1);
    await expect(page.locator('#sidebar.open')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(1);
    // New agent task shows a warning in demo mode instead of opening its dialog.
    if (shortcut === 'Alt+r') expect(await page.getByText('Agent worktrees need a backend').count()).toBe(0);
    await expect(title).toBeFocused();
  });
}

/* global sessions, createSession, addTab, addProject, switchProject, projectOrder, focusWindow, focusedId, activeProject, broadcastOn, mx -- page-side names */
for (const shortcut of ['Alt+a', 'Alt+b', 'Alt+d', 'Alt+m', 'Alt+Shift+m', 'Alt+Shift+t', 'Alt+y', 'Alt+2', 'BracketRight', 'Shift+BracketRight']) {
  test(`Ctrl/Cmd+${shortcut} waits until the dialog is closed (#419)`, async ({ page }) => {
    await page.evaluate(() => {   // two windows, two tabs in the focused one, two projects
      const s = [...sessions.values()][0];
      createSession({}); addTab(s, {}); addProject('second'); switchProject(projectOrder[0]); focusWindow(s);
    });
    const desktop = () => page.evaluate(() => JSON.stringify({
      windows: [...sessions.values()].map((s) => [s.tabs.length, s.activeTabId, s.minimized, s.maximized, s.win.style.left, s.win.style.width]),
      focusedId, activeProject, broadcastOn,
      // Review changes and Latest unread only show a notice in demo mode
      notices: ['Diff review needs a backend', 'Nothing unread'].map((x) => document.body.innerText.includes(x)),
    }));
    await page.locator('#pal-btn').focus();
    await page.keyboard.press('Control+Alt+s');
    const title = page.getByRole('dialog', { name: 'New snippet' }).getByRole('textbox').first();
    await expect(title).toBeFocused();
    const before = await desktop();
    await page.keyboard.press('ControlOrMeta+' + shortcut);
    expect(await desktop()).toBe(before);
    await expect(title).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#pal-btn')).toBeFocused();
    await page.keyboard.press('ControlOrMeta+' + shortcut);
    await expect.poll(desktop).not.toBe(before);
  });
}

test('the privacy shield shortcut works over a dialog', async ({ page }) => {
  await page.keyboard.press('Control+Alt+s');
  await expect(page.getByRole('dialog', { name: 'New snippet' }).getByRole('textbox').first()).toBeFocused();
  const on = () => page.evaluate(() => mx.shield);
  const before = await on();
  await page.keyboard.press('ControlOrMeta+Alt+x');
  await expect.poll(on).not.toBe(before);
});

test('Escape cancels layout deletion before closing Restore layout', async ({ page }) => {
  await page.evaluate(() => localStorage.setItem('td.layouts.v1', JSON.stringify([{ id: 'one', name: 'Desk', savedAt: 1, data: {} }])));
  await page.locator('#pal-btn').click();
  await page.locator('#pal-input').fill('restore layout');
  // Open and dismiss the confirmation before the list's deferred initial focus runs.
  await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.keyboard.press('Enter');
  const layouts = page.getByRole('dialog', { name: 'Restore layout' });
  const del = layouts.getByRole('button', { name: 'Delete layout Desk', exact: true });
  await del.press('Enter');
  const confirm = page.getByRole('dialog', { name: /Delete the saved layout/ });
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toHaveCount(0);
  await page.clock.runFor(25);
  await expect(del).toBeFocused();

  // Even if focus slips behind the confirmation, Escape should return to the list.
  await del.press('Enter');
  await expect(confirm).toBeVisible();
  await page.clock.runFor(25);   // this time let the opening focus settle before moving to search
  await page.clock.resume();
  await page.keyboard.press('Control+f');
  await expect(page.locator('#ss-input')).toBeHidden();
  await page.locator('#search-btn').dispatchEvent('click');   // force background focus without the shortcut
  await expect(page.locator('#ss-input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirm).toHaveCount(0);
  await expect(del).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(layouts).toHaveCount(0);
});

for (const target of ['session search', 'terminal']) {
  test('Enter in the background ' + target + ' neither sends input nor confirms a paste', async ({ page }) => {
    /* global safePaste -- page-side names */
    await page.evaluate(() => {
      const s = [...sessions.values()][0], t = s.tabs[0];
      window.sent = [];
      t.term.onData((d) => window.sent.push(d));
      t.term.paste = (text) => window.sent.push(text);
      safePaste(s, t, 'one\ntwo');
    });
    const paste = page.getByRole('dialog', { name: /Paste 2 lines/ }).getByRole('button', { name: 'Paste' });
    await expect(paste).toBeFocused();
    if (target === 'session search') await page.locator('#search-btn').dispatchEvent('click');
    else await page.locator('.xterm-helper-textarea').focus();
    await expect(page.locator(target === 'session search' ? '#ss-input' : '.xterm-helper-textarea')).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.sent)).toEqual([]);
    await expect(paste).toBeVisible();
    await paste.press('Enter');
    await expect(paste).toHaveCount(0);
    expect(await page.evaluate(() => window.sent)).toEqual(['one\ntwo']);
  });
}

for (const game of ['dino', 'snake']) {
  test(`${game} leaves typing to a snippet prompt opened over it`, async ({ page }) => {
    await page.keyboard.press('Control+Alt+g');
    await page.locator('#game-pick').selectOption(game);
    await expect(page.locator('#game-canvas')).toBeFocused();
    await page.keyboard.press('Control+Alt+s');
    const title = page.getByRole('dialog', { name: 'New snippet' }).getByRole('textbox').first();
    await expect(title).toBeFocused();
    await page.keyboard.type('wasd pause');
    await expect(title).toHaveValue('wasd pause');
    await page.keyboard.press('Escape');
    await expect(page.locator('#game-canvas')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('#game-overlay')).toBeHidden();
  });
}

test('Space on Close game activates the button', async ({ page }) => {
  await page.keyboard.press('Control+Alt+g');
  await expect(page.locator('#game-canvas')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Close game' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('#game-overlay')).toBeHidden();
});
