/* global THEMES, sessions, defaultThemeId, setSessionTheme, parseSettingsFile, parseTheme, exportSettings */
const { test, expect } = require('@playwright/test');
const fs = require('fs');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('td-tour-done', '1'));
  await page.goto('/?demo');
  await expect(page.locator('.win')).toHaveCount(1);
});

async function command(page, name) {
  await page.locator('#pal-btn').click();
  await page.locator('#pal-input').fill(name);
  await expect(page.locator('#pal-list .pi-label').first()).toHaveText(name + '…');
  await page.locator('#pal-input').press('Enter');
}

async function importFile(page, data, name = 'Night.toml') {
  const picker = page.waitForEvent('filechooser');
  await command(page, 'Import theme');
  await (await picker).setFiles({ name, mimeType: 'text/plain', buffer: Buffer.from(data) });
  await expect(page.locator('#theme-pop')).toHaveClass(/open/);
}

for (const [scope, opener, key] of [['dashboard', '#theme-btn', 'Enter'], ['terminal', '[title="Terminal theme…"]', 'Space']]) {
  test(`choosing a ${scope} theme keeps focus on its card`, async ({ page }) => {
    await page.locator(opener).click();
    await expect(page.locator('#theme-search')).toBeFocused();
    const cards = page.locator('#theme-grid .tcard');
    await cards.nth(1).press(key);
    await expect(cards.nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(cards.nth(1)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(cards.nth(2)).toBeFocused();
  });
}

test('export a dashboard theme and import it by content, preserving terminal colours', async ({ page }) => {
  const download = page.waitForEvent('download');
  await command(page, 'Export theme');
  const data = fs.readFileSync(await (await download).path(), 'utf8');
  await importFile(page, data);
  await expect(page.locator('#theme-grid .tcard.current')).toHaveCount(1);
  expect(await page.evaluate(() => defaultThemeId)).toMatch(/^custom:/);
  expect(await page.evaluate(() => THEMES[defaultThemeId].xterm)).toEqual(JSON.parse(data).xterm);
});

test('TOML and plist themes, window override, reload and deletion', async ({ page }) => {
  const toml = `# Dark theme
[colors.primary]
background = '#123' # short hex
foreground = "#d9ebff"
[colors.normal]
red = "#b82"
[colors.cursor]
cursor = "#aec"`;
  await importFile(page, toml, 'Night.json');
  const night = await page.evaluate(() => THEMES[defaultThemeId].xterm);
  expect(night).toMatchObject({ background: '#112233', foreground: '#d9ebff', red: '#bb8822',
    brightRed: '#bb8822', cursor: '#aaeecc' });
  await page.evaluate(() => setSessionTheme([...sessions.values()][0], defaultThemeId));
  await page.locator('#theme-search').press('Escape');
  const rgb = (r, g, b) => '<dict>' + ['Red', 'Green', 'Blue'].map((c, i) =>
    `<key>${c} Component</key><real>${[r, g, b][i]}</real>`).join('') + '</dict>';
  await importFile(page, `<plist><dict><key>Background Color</key>${rgb(1, 1, .8)}
    <key>Foreground Color</key>${rgb(.1, .1, .1)}
    <key>Ansi 12 Color</key>${rgb(.5, .4, .2)}</dict></plist>`, 'Day.toml');
  expect(await page.evaluate(() => THEMES[defaultThemeId].xterm)).toMatchObject({
    background: '#ffffcc', foreground: '#1a1a1a', brightBlue: '#806633' });
  await expect.poll(() => page.evaluate(() => localStorage.getItem('td.state.v5'))).toContain('custom:night');
  await page.reload();
  await expect(page.locator('.win')).toHaveCount(1);
  const colours = () => page.evaluate(() => [defaultThemeId, [...sessions.values()][0].tabs[0].term.options.theme.background]);
  expect(await colours()).toEqual(['custom:day', '#112233']);
  await page.locator('#theme-btn').click();
  await page.locator('#theme-search').fill('night');
  const del = page.getByRole('button', { name: 'Delete theme Night' });
  await del.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Custom theme: Night' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(del).toBeFocused();
  await del.press('Enter');
  await page.locator('.cm-ok').press('Enter');
  expect(await colours()).toEqual(['custom:day', '#ffffcc']);
  await expect(del).toHaveCount(0);
  await page.locator('#theme-search').fill('');
  await page.getByRole('button', { name: 'Delete theme Day' }).click();
  await page.locator('.cm-ok').click();
  expect(await colours()).toEqual(['console', '#05090d']);
  expect(await page.evaluate(() => localStorage.getItem('td.themes.v1'))).toBe('{}');
});

test('invalid files and settings cannot apply a theme', async ({ page }) => {
  const theme = { name: 'Night', xterm: { background: '#001', foreground: '#aaa' } };
  const bad = JSON.stringify({ ...theme, ui: { '--text': 'var(--unknown)' } });
  for (const text of ['{', 'x'.repeat(65537), bad, JSON.stringify({ ...theme, name: '<img>' })]) {
    await importFile(page, text);
    await expect(page.locator('#theme-error')).not.toBeEmpty();
    expect(await page.evaluate(() => [defaultThemeId, localStorage.getItem('td.themes.v1')])).toEqual(['console', null]);
    await page.locator('#theme-search').press('Escape');
  }
  const settings = (id, value) => page.evaluate(([id, value]) => {
    const file = { termdeck: 'settings', version: 1, settings: { 'td.themes.v1': JSON.stringify({ [id]: value }) } };
    return parseSettingsFile(JSON.stringify(file));
  }, [id, value]);
  expect(await settings('custom:night', theme)).toEqual([['td.themes.v1', expect.stringContaining('#000011')]]);
  await expect(settings('console', theme)).rejects.toThrow();
  await expect(settings('custom:night', JSON.parse(bad))).rejects.toThrow();
});

test('every built-in round-trips, including translucent GitHub selections', async ({ page }) => {
  const builtins = await page.evaluate(() => Object.values(THEMES));
  expect(await page.evaluate(() => Object.values(THEMES).map((t) => parseTheme(JSON.stringify(t))))).toEqual(builtins);
});

test('rejects duplicate TOML colours and malformed iTerm2 dictionaries', async ({ page }) => {
  const rgb = '<dict>' + ['Red', 'Green', 'Blue'].map((c) =>
    `<key>${c} Component</key><real>0.5</real>`).join('') + '</dict>';
  const plist = `<plist><dict><key>Background Color</key>${rgb}<key>Foreground Color</key>${rgb}</dict></plist>`;
  for (const text of [
    '[colors.primary]\nbackground="#abc"\nforeground="#123"\nbackground="#def"',
    plist.replace('</plist>', '<dict/></plist>'),
    plist.replace('<real>0.5</real>', '<real><string>0.5</string></real>'),
    plist.replace('Blue Component', 'Red Component'),
    plist.replace('0.5', '1.2'),
  ]) {
    await expect(page.evaluate((data) => parseTheme(data, 'Broken'), text)).rejects.toThrow();
  }
});

test('Alacritty skips unrelated tables, indexed colours and symbolic values', async ({ page }) => {
  const data = `[colors.primary]
background = "#112233"
foreground = "#abcdef"
[colors.search.matches]
background = "#aaa"
foreground = "CellBackground"
[colors.cursor]
cursor = "CellForeground"
text = "#456"
[[colors.indexed_colors]]
index = 16
color = "#123456"
[colors.normal]
extra = "#abc"
blue = "#def"`;
  await importFile(page, data);
  expect(await page.evaluate(() => THEMES[defaultThemeId].xterm)).toMatchObject({
    background: '#112233', foreground: '#abcdef', cursor: '#abcdef', cursorAccent: '#445566', blue: '#ddeeff',
  });
  for (const key of ['background', 'foreground']) {
    const incomplete = data.replace(new RegExp('^' + key + ' = .*', 'm'), '');
    await expect(page.evaluate((s) => parseTheme(s, 'Missing'), incomplete)).rejects.toThrow(/background and foreground/);
  }
});

test('filename-derived names drop angle brackets and have a fallback', async ({ page }) => {
  await importFile(page, '[colors.primary]\nbackground="#123"\nforeground="#abc"', '<Night>.toml');
  expect(await page.evaluate(() => THEMES[defaultThemeId].name)).toBe('Night');
  await page.locator('#theme-search').press('Escape');
  await importFile(page, '[colors.primary]\nbackground="#abc"\nforeground="#123"', '<>.toml');
  expect(await page.evaluate(() => THEMES[defaultThemeId].name)).toBe('Imported theme');
});

test('a long filename is shortened without splitting a Unicode character', async ({ page }) => {
  const prefix = 'a'.repeat(63);
  await importFile(page, '[colors.primary]\nbackground="#123"\nforeground="#abc"', prefix + '🌙 night.toml');
  expect(await page.evaluate(() => THEMES[defaultThemeId].name)).toBe(prefix);
});

test('one invalid saved theme does not discard the others on reload or import', async ({ page }) => {
  await page.evaluate(() => {
    const saved = { name: 'Saved', xterm: { background: '#001', foreground: '#aaa' } };
    localStorage.setItem('td.themes.v1', JSON.stringify({ 'custom:broken': {}, 'custom:saved': saved }));
    localStorage.setItem('td.theme.v2', 'custom:saved');
  });
  await page.reload();
  await expect(page.locator('.win')).toHaveCount(1);
  expect(await page.evaluate(() => defaultThemeId)).toBe('custom:saved');
  const download = page.waitForEvent('download');
  await page.evaluate(() => exportSettings());
  const backup = fs.readFileSync(await (await download).path(), 'utf8');
  const saved = await page.evaluate((data) => Object.fromEntries(parseSettingsFile(data)), backup);
  expect(Object.keys(JSON.parse(saved['td.themes.v1']))).toEqual(['custom:saved']);
  expect(saved['td.theme.v2']).toBe('custom:saved');
  expect(await page.evaluate(() => localStorage.getItem('td.themes.v1'))).toContain('custom:broken');
  await importFile(page, '[colors.primary]\nbackground="#123"\nforeground="#abc"');
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('td.themes.v1'))).sort()))
    .toEqual(['custom:night', 'custom:saved']);
});
