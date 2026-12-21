const { test, expect } = require('@playwright/test');
const AxeBuilder = require('@axe-core/playwright').default;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('td.tourDone.v1', '1');
    for (const key of ['snippets', 'ssh', 'aicli']) {
      const entry = { id: key, label: 'Trial ' + key, cmd: 'echo example', target: 'example.invalid' };
      localStorage.setItem('td.' + key + '.v1', JSON.stringify([entry]));
    }
  });
  await page.goto('/?demo');
  await expect(page.locator('.win')).toBeVisible();
});

test('palette actions are separate from the result and Tab still cycles categories (#310)', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+k');
  const input = page.locator('#pal-input');
  await input.fill('Trial');
  await input.press('Tab');
  await expect(page.locator('.pal-cat.on')).toHaveText('Terminals');
  await input.press('Shift+Tab');
  await expect(page.locator('.pal-cat.on')).toHaveText('All');
  await expect(input).toBeFocused();
  await expect(page.locator('.pal-item.hi')).toHaveAttribute('id', await input.getAttribute('aria-activedescendant'));
  const result = await new AxeBuilder({ page }).include('#palette').analyze();
  expect(result.violations).toEqual([]);
  await page.locator('.pal-item.hi .pi-actions kbd').click();
  await expect(page.locator('.pal-item.hi .pi-edit')).toBeFocused(); // the hint never launches the row
});

test('the palette shortcut cannot take Tab behind a prompt (#310)', async ({ page }) => {
  await page.locator('#sc-btn').click();
  await expect(page.locator('#sc-close')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+k');   // the palette can still replace Help
  const input = page.locator('#pal-input');
  await expect(input).toBeFocused();
  await input.fill('Save snippet');
  await input.press('Enter');
  const fields = page.getByRole('dialog', { name: 'New snippet' }).getByRole('textbox');
  await expect(fields.first()).toBeFocused();
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.press('Tab');
  await expect(fields.last()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(fields.first()).toBeFocused();
  await expect(input).toBeHidden();
  await page.keyboard.press('Escape');
  await expect(fields).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+k');
  await expect(input).toBeFocused();
});

for (const [key, type] of [['snippets', 'snippet'], ['ssh', 'host'], ['aicli', 'preset']]) {
  test(`palette keyboard actions edit and delete a ${type} without running it (#310)`, async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+k');
    const input = page.locator('#pal-input');
    const row = page.locator('.pal-item.hi');
    const edit = row.getByRole('button', { name: 'Edit ' + type });
    const remove = row.getByRole('button', { name: 'Delete ' + type });
    await input.fill('Trial ' + key);
    await input.press('ArrowLeft'); // Home and End may leave the caret in place on macOS
    await input.press('ArrowRight');
    await expect(input).toBeFocused(); // still editing the search
    await input.press('ArrowRight');
    await expect(edit).toBeFocused();
    await expect(edit).toHaveCSS('opacity', '1');
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: /^Edit/ });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('ControlOrMeta+k');   // do not toggle the palette underneath the editor
    await dialog.getByRole('textbox').first().fill('Trial ' + key + ' renamed');
    await dialog.getByRole('button', { name: 'Save' }).press('Enter');
    await expect(input).toBeFocused();
    await expect(row).toContainText('renamed');

    await input.press('ArrowRight');
    await page.keyboard.press('Tab');
    await expect(remove).toBeFocused();
    await expect(remove).toHaveCSS('opacity', '1');
    await page.keyboard.press('Escape');
    await expect(input).toBeFocused();
    await input.press('ArrowRight');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    await expect(input).toBeFocused();
    await expect(page.locator('.pal-empty')).toBeVisible();
    expect(await page.evaluate(k => localStorage.getItem('td.' + k + '.v1'), key)).toBe('[]');
  });
}

test('What is this? opens Help from the empty desktop with the keyboard (#310)', async ({ page }) => {
  await page.evaluate("addProject('Empty')");
  await page.locator('#hint-tour').focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'What is this?' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Help' })).toBeVisible();
});

test('palette and empty-desktop buttons keep 24px touch targets at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate("addProject('Empty')");
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('#pal-input').fill('Trial');
  await expect(page.locator('.pi-edit').last()).toHaveCSS('opacity', '1');
  const buttons = page.locator('#palette button, #hint .hint-link');
  const small = await buttons.evaluateAll(els => els.filter(e => e.offsetWidth < 24 || e.offsetHeight < 24).map(e => e.id || e.title));
  expect(small).toEqual([]);
});
