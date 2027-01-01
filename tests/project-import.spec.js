/* global projects, addProject */
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

test('imports chosen projects and enforces the project limit', async ({ page }) => {
  const root = path.join(process.env.TD_E2E_HOME, 'imports');
  for (const name of ['one', 'two', 'three']) { fs.mkdirSync(path.join(root, name), { recursive:true }); fs.writeFileSync(path.join(root, name, 'package.json'), '{}'); }
  await page.addInitScript(() => localStorage.setItem('td-tour-done', '1'));
  await page.goto('/');
  await page.keyboard.press('ControlOrMeta+k'); await page.locator('#pal-input').fill('Import projects from folder');
  await page.locator('.pal-item', { hasText:'Import projects from folder' }).click();
  const input = page.getByRole('dialog', { name:'Import projects from folder' });
  await input.getByLabel('Parent directory').fill(root); await input.getByRole('button', { name:'Scan' }).click();
  const picker = page.getByRole('dialog', { name:'Choose projects' });
  for (const name of ['one', 'two', 'three']) await picker.getByLabel(name, { exact:true }).check();
  await picker.getByRole('button', { name:'Open selected' }).click();
  expect(await page.evaluate(() => [...projects.values()].map((p) => p.root).filter(Boolean))).toEqual(expect.arrayContaining(['one', 'two', 'three'].map((name) => path.join(root, name))));
  await page.evaluate(() => { while (projects.size < 9) addProject(); });
  await page.keyboard.press('ControlOrMeta+k'); await page.locator('#pal-input').fill('Import projects from folder');
  await page.locator('.pal-item', { hasText:'Import projects from folder' }).click();
  await page.getByLabel('Parent directory').fill(root); await page.getByRole('button', { name:'Scan' }).click();
  await picker.getByLabel('one', { exact:true }).check(); await picker.getByLabel('two', { exact:true }).check();
  await picker.getByRole('button', { name:'Open selected' }).click(); await expect(picker.getByRole('alert')).toContainText('Select no more than 1');
});

test('explains that import needs a backend in demo mode', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('td-tour-done', '1'));
  await page.goto('/?demo'); await page.keyboard.press('ControlOrMeta+k'); await page.locator('#pal-input').fill('Import projects from folder');
  await page.locator('.pal-item', { hasText:'Import projects from folder' }).click(); await expect(page.getByText('Run TermDeck locally to import projects.')).toBeVisible();
});
