const { test, expect } = require('@playwright/test');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('td.tourDone.v1', '1'));
  await page.route('**/api/ls?*', (route) => route.fulfill({ json: {
    dir: new URL(route.request().url()).searchParams.get('dir'), entries: [],
  } }));
  await page.goto('/');
  await expect(page.locator('.win')).toHaveCount(1);
  await page.locator('#sb-btn').click();
});

test('Windows tree breadcrumbs navigate to the drive root after a folder search (#311)', async ({ page }) => {
  /* global setProjectRoot -- page-side name */
  await page.evaluate(() => setProjectRoot('C:\\Work Space'));
  await page.route('**/api/find?*', (route) => route.fulfill({ json: {
    dir: 'C:\\Work Space', results: [{ path: 'src/lib', dir: true }], truncated: false,
  } }));
  await page.locator('#tf-input').fill('lib');
  await page.locator('#tree-results .tn-name').click();
  const crumbs = page.locator('#sb-title .crumb');
  await expect(crumbs).toHaveText(['C:', 'Work Space', 'src', 'lib']);
  await crumbs.nth(2).click();
  await expect(crumbs).toHaveText(['C:', 'Work Space', 'src']);
  await expect(crumbs.last()).toHaveAttribute('title', 'C:\\Work Space\\src');
  await crumbs.first().click();
  await expect(crumbs).toHaveText(['C:']);
  await expect(page.locator('#sb-title')).toHaveAttribute('title', 'C:\\');
  await expect(page.locator('#sb-up-btn')).toBeDisabled();
});

test('Up keeps the root separator on a drive (#311)', async ({ page }) => {
  const listings = [];
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.pathname === '/api/ls') listings.push(url.searchParams.get('dir'));
  });
  for (const root of ['D:\\', 'D:/']) {
    await page.evaluate((r) => setProjectRoot(r + 'docs'), root);
    const up = page.locator('#sb-up-btn');
    await up.click();
    await expect.poll(() => listings.at(-1)).toBe(root);
    await expect(up).toBeDisabled();
  }
});

test('the server and share form one UNC root, with or without the final separator', async ({ page }) => {
  const share = '\\\\files\\Team docs';
  const up = page.locator('#sb-up-btn');
  await page.evaluate((r) => setProjectRoot(r), share);
  await expect(up).toBeDisabled();
  await page.evaluate((r) => setProjectRoot(r + '\\child\\'), share);
  await expect(page.locator('#sb-title .crumb')).toHaveText([share, 'child']);
  await up.click();
  await expect(page.locator('#sb-title')).toHaveAttribute('title', share + '\\');
  await expect(up).toBeDisabled();
});

test('a backslash in a POSIX folder name stays part of the name', async ({ page }) => {
  await page.evaluate(() => setProjectRoot('/work/one\\two/'));
  await expect(page.locator('#sb-title .crumb')).toHaveText(['work', 'one\\two']);
  await page.locator('#sb-up-btn').click();
  await expect(page.locator('#sb-title')).toHaveAttribute('title', '/work');
});

for (const [cwd, root] of [
  ['D:\\docs', 'D:\\'],
  ['C:\\Users\\sam\\work\\docs', 'C:\\Users\\sam'],
  ['\\\\files\\team\\docs', '\\\\files\\team\\'],
]) {
  test('Follow reveals ' + cwd + ' outside the project (#311)', async ({ page }) => {
    /* global activeTab, sessions, focusedId, treeHome, toggleFollow */
    await page.route('**/api/ls?*', (route) => {
      const dir = new URL(route.request().url()).searchParams.get('dir');
      if (dir === '~') return route.fulfill({ json: { dir: 'C:\\Users\\sam', entries: [] } });
      const name = dir === 'C:\\Users\\sam' ? 'work' : 'docs';
      return route.fulfill({ json: { dir, entries: dir === cwd ? [] : [{ name, dir: true }] } });
    });
    await page.evaluate(() => setProjectRoot('~'));
    await expect.poll(() => page.evaluate(() => treeHome)).toBe('C:\\Users\\sam');
    await page.evaluate((dir) => {
      setProjectRoot('C:\\other');
      // The server reports the shell's real folder a moment later; it must not replace the fake one.
      Object.defineProperty(activeTab(sessions.get(focusedId)), 'cwd', { get: () => dir, set() {} });
      toggleFollow();
    }, cwd);
    await expect(page.locator('#sb-title')).toHaveAttribute('title', root);
    await expect(page.locator('.tn.here')).toHaveAttribute('data-path', cwd);
  });
}
