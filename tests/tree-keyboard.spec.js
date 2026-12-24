const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

async function openTree(page, url) {
  await page.addInitScript(() => localStorage.setItem('td.tourDone.v1', '1'));
  await page.goto(url);
  await expect(page.locator('.win')).toHaveCount(1);
  await page.locator('#sb-btn').click();
}

test('the tree search shortcut waits until the dialog closes (#310)', async ({ page }) => {
  await openTree(page, '/?demo');
  const find = page.locator('#tf-input');
  const help = page.locator('#sc-btn');
  await help.press('Enter');
  await expect(page.locator('#sc-close')).toBeFocused();
  await page.keyboard.press('/');
  await expect(page.locator('#sc-close')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(help).toBeFocused();
  await page.keyboard.press('/');
  await expect(find).toBeFocused();
});

test('Tab reaches tree names and search results, Enter and Space activate them', async ({ page }) => {
  await openTree(page, '/?demo');
  const find = page.locator('#tf-input');
  const src = page.locator('#tree').getByRole('button', { name: 'src', exact: true });
  await find.press('Tab');
  await expect(src).toBeFocused();
  await expect(src).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Enter');
  await expect(page.locator('#tree .tn-name', { hasText: 'index.ts' })).toBeHidden();
  await expect(src).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Space');
  await expect(page.locator('#tree .tn-name', { hasText: 'index.ts' })).toBeVisible();

  const match = page.locator('#tree-results .tn-name');
  await find.fill('src');
  await expect(match).toBeDisabled();   // demo folders cannot re-root the tree
  await find.fill('README');
  await expect(match).toHaveText('README.md');
  await page.keyboard.press('Tab');
  await expect(match).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#file-overlay')).toBeVisible();
});

test('live tree names and row actions stay separate, file and folder menus work by keyboard', async ({ page }) => {
  const dir = fs.mkdtempSync(path.join(process.env.TD_E2E_HOME, 'keyboard-'));
  await openTree(page, '/');
  const tree = page.locator('#tree'), folder = tree.getByRole('button', { name: path.basename(dir), exact: true });
  await expect(folder).toHaveAttribute('aria-expanded', 'false');
  await folder.press('Space');
  await expect(folder).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Tab');
  const add = tree.locator('.tn', { hasText: path.basename(dir) }).locator('.tn-act');
  await expect(add).toBeFocused();
  await expect(add).toHaveCSS('opacity', '1');
  await folder.press('Shift+F10');
  await expect(page.getByRole('menuitem', { name: 'New terminal here' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(folder).toBeFocused();
  await expect(page.locator('.win')).toHaveCount(1);

  const file = tree.getByRole('button', { name: 'README.md', exact: true });
  await file.press('ContextMenu');
  await expect(page.getByRole('menuitem', { name: 'Open file' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('menuitem', { name: 'Reveal in file manager' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('#file-overlay')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(file).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#file-overlay')).toBeVisible();
});

test('shared menus skip disabled items, expose row actions and give focus back', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('td.snippets.v1', JSON.stringify([{ id: '1', label: 'Example', cmd: 'example' }])));
  await openTree(page, '/?demo');
  const more = page.locator('#sb-more-btn');
  await more.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Follow focused terminal' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'Show hidden files' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(more).toBeFocused();
  expect(await page.evaluate(() => localStorage.getItem('td.treeHidden.v1'))).toBe('1');

  await page.locator('.ptab').first().click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Delete project' })).toBeDisabled();
  await page.keyboard.press('End');
  await expect(page.getByRole('menuitem', { name: 'Rename' })).toBeFocused();
  await page.keyboard.press('Escape');
  await page.locator('.foot-snip').click();
  await page.keyboard.press('ArrowDown');
  const edit = page.getByRole('menuitem', { name: 'Edit Example' });
  await expect(edit).toBeFocused();
  await expect(edit).toHaveCSS('opacity', '1');
  await page.keyboard.press('Tab');
  await expect(page.locator('.ctxmenu')).toHaveCount(0);
});
