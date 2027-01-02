const { test, expect, devices } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const AxeBuilder = require('@axe-core/playwright').default;

const ROOT = path.join(__dirname, '..');
const STATE = 'td.state.v5';
const palette = (page) => page.locator('#palette');
const labels = (page) => page.locator('#pal-list .pi-label');

// Skip the first-run tour.
async function boot(page, url) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => localStorage.setItem('td-tour-done', '1'));
  await page.goto(url);
  await expect(page.locator('.win')).toHaveCount(1);   // a fresh visit opens one terminal
  return errors;
}
// The app fits a new terminal and attaches WebGL (which changes the cell width) in animation frames, late on a slow machine: let them run before measuring.
const settle = (page) => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok()))));
// Keep a handle on the app's xterm instances (the app runs inside an IIFE): window.__terms, in creation order.
const trackTerms = (page) => page.addInitScript(() => {
  let T; Object.defineProperty(window, 'Terminal', { configurable: true, get: () => T,
    set: (v) => { T = class extends v { constructor(o) { super(o); (window.__terms ||= []).push(this); } }; } });
});
const treeMenu = async (page, label) => { await page.locator('#sb-more-btn').click(); await page.locator('.ctxmenu .ctx-item', { hasText: label }).click(); };
const openPalette = async (page) => { await page.keyboard.press('ControlOrMeta+k'); await expect(palette(page)).toHaveClass(/open/); };

test.describe('demo mode (no backend)', () => {
  test('window clocks: one shared tick; a minimized window pauses and catches up when restored', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));        // paused before the app starts: its start time and its 1 s tick are pinned
    await boot(page, '/?demo');
    const up = page.locator('.win .uptime').first();
    await page.clock.runFor(3000);
    await expect(up).toHaveText('00:03');
    await page.locator('.win .wbtn[title="Minimize"]').first().click();
    await page.clock.runFor(5000);
    expect(await up.textContent()).toBe('00:03');                       // hidden: not touched
    await page.locator('.chip').first().click();                        // restore from the dock
    await page.clock.runFor(1000);
    await expect(up).toHaveText('00:09');
  });

  test('loads with no console errors', async ({ page }) => {
    const errors = await boot(page, '/?demo');
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
  });

  test('wide characters use Unicode 11 widths (an emoji takes two cells)', async ({ page }) => {
    await trackTerms(page);
    await boot(page, '/?demo');
    const r = await page.evaluate(() => new Promise((ok) => {
      const t = window.__terms[0];
      t.write('\r\n\u{1F642}', () => ok({ version: t.unicode.activeVersion, x: t.buffer.active.cursorX }));
    }));
    expect(r).toEqual({ version: '11', x: 2 });
  });

  test('OSC 8 hyperlinks: web links open in a new tab, other schemes are ignored', async ({ page }) => {
    await page.context().route('https://example.com/**', (r) => r.fulfill({ body: 'ok' }));   // the new tab must not need the internet
    await trackTerms(page);
    await boot(page, '/?demo');
    await settle(page);   // or the link moves between measuring and clicking
    await page.evaluate(() => new Promise((ok) => window.__terms[0].write(
      '\r\n\x1b]8;;https://example.com/ok\x1b\\WEBLINK\x1b]8;;\x1b\\ \x1b]8;;file:///etc/passwd\x1b\\FILELINK\x1b]8;;\x1b\\', ok)));
    // the renderer is canvas/WebGL, so click by cell: the links are on the cursor row
    const link = async (col) => {
      const b = await page.evaluate((c) => {
        const t = window.__terms[0], r = t.element.querySelector('.xterm-screen').getBoundingClientRect();
        return { x: r.x + (c + 0.5) * r.width / t.cols, y: r.y + (t.buffer.active.cursorY + 0.5) * r.height / t.rows };
      }, col);
      return { click: async () => { await page.mouse.move(b.x, b.y); await page.waitForTimeout(100); await page.mouse.click(b.x, b.y); } };
    };
    const popup = page.waitForEvent('popup');
    await (await link(2)).click();
    expect((await popup).url()).toBe('https://example.com/ok');
    let opened = false; page.on('popup', () => { opened = true; });
    await (await link(9)).click();
    await page.waitForTimeout(300);
    expect(opened).toBe(false);
  });

  test('xterm 6 scrollbar: thin, under the resize grips, wheel scrolls; resize snaps flush to the last row', async ({ page }) => {
    await trackTerms(page);
    await boot(page, '/?demo');
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(ok)));   // the app fits a new terminal on the next frame; measure after it
    await page.evaluate(() => new Promise((ok) => window.__terms[0].write(Array.from({ length: 200 }, (_, i) => 'line ' + i).join('\r\n'), ok)));
    const win = page.locator('.win').first();
    const bar = win.locator('.xterm-scrollable-element > .scrollbar.vertical');
    expect(await bar.evaluate((e) => e.offsetWidth)).toBe(10);
    const textRight = await page.evaluate(() => {   // the last column ends where the scrollbar starts, not under it
      const t = window.__terms[0];
      return t.element.querySelector('.xterm-screen').getBoundingClientRect().left + t.cols * t._core._renderService.dimensions.css.cell.width;
    });
    expect(textRight).toBeLessThanOrEqual((await bar.boundingBox()).x + 0.5);
    const box = await win.locator('.xterm-screen').boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -400);
    await expect.poll(() => page.evaluate(() => { const b = window.__terms[0].buffer.active; return b.viewportY < b.baseY; })).toBe(true);
    await expect(bar).toHaveClass(/\bvisible\b/);
    // The east grip overlaps the scrollbar's outer edge: there, the grip must win.
    const [g, sb] = [await win.locator('.wgrip-e').boundingBox(), await bar.boundingBox()];
    const x = Math.max(g.x, sb.x) + 0.5, y = g.y + g.height / 2;
    expect(x).toBeLessThan(Math.min(g.x + g.width, sb.x + sb.width));
    expect(await page.evaluate(([px, py]) => document.elementFromPoint(px, py).className, [x, y])).toContain('wgrip-e');
    const se = await win.locator('.wgrip-se').boundingBox();
    await page.mouse.move(se.x + 5, se.y + 5); await page.mouse.down();
    await page.mouse.move(se.x + 45, se.y + 37, { steps: 4 }); await page.mouse.up();   // an arbitrary height: not a whole number of rows
    expect(await win.evaluate((w) => w.querySelector('.xterm-viewport').clientHeight - w.querySelector('.xterm-screen').clientHeight)).toBe(0);
  });

  test('Alt/Option+Left/Right send word jumps (xterm 6 no longer maps them)', async ({ page }) => {
    await trackTerms(page);
    await boot(page, '/?demo');
    await page.locator('.win .xterm').first().click({ force: true });
    const platform = await page.evaluate(() => { window.__out = []; window.__terms[0].onData((d) => window.__out.push(d)); return navigator.userAgentData?.platform || navigator.platform; });
    await page.keyboard.press('Alt+ArrowLeft'); await page.keyboard.press('Alt+ArrowRight');
    const mac = /Mac/i.test(platform);   // same test the app uses: macOS shells want ESC b / ESC f
    expect(await page.evaluate(() => window.__out)).toEqual(mac ? ['\x1bb', '\x1bf'] : ['\x1b[1;5D', '\x1b[1;5C']);
  });

  // A layout saved by an older build must keep loading. If this fails, the saved format changed: add a migration from
  // this shape (and keep this blob) instead of editing it, or every user's layout is dropped on upgrade.
  test('a td.state.v5 layout saved by an older build restores exactly', async ({ page }) => {
    const v5 = {
      activeProject: 'p2',
      projects: [{ id: 'p1', name: 'api', root: null, base: null, baseBranch: null }, { id: 'p2', name: 'web', root: null, base: null, baseBranch: null }],
      sessions: [
        { id: 's1', project: 'p1', name: 'server', cwd: '', themeId: null, isLog: false, left: '40px', top: '30px', width: '500px', height: '300px', minimized: false, maximized: false, prevRect: null, glue: null, tabs: [{ id: 't1', name: 'tab 1', cwd: '', agent: false, shell: '', resume: '', rtpl: '' }] },
        { id: 's2', project: 'p2', name: 'build', cwd: '', themeId: 'nord', isLog: false, left: '120px', top: '60px', width: '520px', height: '320px', minimized: false, maximized: false, prevRect: null, glue: null, tabs: [{ id: 't2', name: 'one', cwd: '', agent: false, shell: '', resume: '', rtpl: '' }, { id: 't3', name: 'two', cwd: '', agent: false, shell: '', resume: '', rtpl: '' }] },
        { id: 's3', project: 'p2', name: 'logs', cwd: '', themeId: null, isLog: true, left: '200px', top: '90px', width: '480px', height: '280px', minimized: true, maximized: false, prevRect: null, glue: null, tabs: [{ id: 't4', name: 'tab 1', cwd: '', agent: false, shell: '', resume: '', rtpl: '' }] },
      ],
    };
    await page.addInitScript((d) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('td.state.v5', JSON.stringify(d)); sessionStorage.setItem('seeded', '1'); } }, v5);
    await page.addInitScript(() => localStorage.setItem('td-tour-done', '1'));
    await page.goto('/?demo');
    await expect(page.locator('.ptab')).toHaveCount(2);
    await expect(page.locator('.ptab.active')).toContainText('web');
    await expect(page.locator('.win:visible')).toHaveCount(1);          // build; logs is minimized
    const win = page.locator('.win:visible');
    expect(await win.evaluate((w) => [w.style.left, w.style.top, w.style.width])).toEqual(['120px', '60px', '520px']);
    await expect(win.locator('.wtab')).toHaveText(['one', 'two']);
    await expect(page.locator('.chip:visible')).toHaveCount(2);         // build + minimized logs
    await page.locator('.ptab', { hasText: 'api' }).click();
    await expect(page.locator('.win:visible')).toHaveCount(1);
  });

  test('restore: an off-screen window is brought into view; wrong-shaped saved state boots anyway (#305)', async ({ page }) => {
    const win = (id, left, top) => ({ id, project: 'p1', name: id, left, top, width: '500px', height: '300px', tabs: [{ id: 't' + id, name: 'tab 1' }] });
    const state = { activeProject: 'p1', projects: [{ id: 'p1', name: 'api' }, null], sessions: [win('far', '5000px', '4000px'), win('near', '40px', '30px'), 'junk', { id: 'odd', project: 'p1', cwd: 7, tabs: 'no' }] };
    await page.addInitScript((d) => { localStorage.setItem('td-tour-done', '1'); const next = sessionStorage.getItem('next'); if (next) localStorage.setItem('td.state.v5', next); else if (!sessionStorage.getItem('seeded')) { localStorage.setItem('td.state.v5', d); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(state));
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/?demo');
    await expect(page.locator('.win')).toHaveCount(3);
    expect(await page.locator('.win').nth(1).evaluate((w) => [w.style.left, w.style.top])).toEqual(['40px', '30px']);
    expect(await page.locator('.win').first().evaluate((w) => { const a = w.getBoundingClientRect(), d = w.parentElement.getBoundingClientRect(); return a.left >= d.left && a.top >= d.top && a.right <= d.right + 1 && a.bottom <= d.bottom + 1; })).toBe(true);
    await expect(page.getByText('Saved layout was damaged')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('td.state.v5.bad'))).toBe(JSON.stringify(state));
    await page.evaluate(() => sessionStorage.setItem('next', '{"sessions":5}'));   // written before the app boots, after its save-on-unload
    await page.reload();
    await expect(page.locator('.win')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('restore: a damaged named layout is refused and the open windows stay (#305)', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('td.layouts.v1', JSON.stringify([{ id: 'bad', name: 'Broken', savedAt: 1, data: {} }])));
    const errors = await boot(page, '/?demo');
    await openPalette(page);
    await page.locator('#palette input').first().fill('restore layout');
    await labels(page).filter({ hasText: /^Restore layout/ }).first().click();
    await page.locator('.lay-row', { hasText: 'Broken' }).click();
    await expect(page.getByText("Couldn't restore layout")).toBeVisible();
    await expect(page.locator('.win')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('old storage key names are carried over once (td-* / td_* → td.<name>.v1)', async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('td-follow', '1'); localStorage.setItem('td-pal-recent', '["Tile windows"]'); });
    await boot(page, '/?demo');                                          // boot() also sets the old td-tour-done
    expect(await page.evaluate(() => ['td-follow', 'td-pal-recent', 'td-tour-done', 'td.treeFollow.v1', 'td.palRecent.v1', 'td.tourDone.v1'].map((k) => localStorage.getItem(k))))
      .toEqual([null, null, null, '1', '["Tile windows"]', '1']);
    await openPalette(page);
    await expect(labels(page).first()).toHaveText('Tile windows');     // the migrated Recent list is in use
  });

  test('settings export → import round trip; unknown keys and bad files are refused', async ({ page }, info) => {
    await boot(page, '/?demo');
    const mine = { 'td.font.v1': '{"family":"Menlo","size":15}', 'td.treeFollow.v1': '1', 'td.snippets.v1': '[{"name":"hi","cmd":"echo hi"}]' };
    await page.evaluate((m) => { for (const k in m) localStorage.setItem(k, m[k]); }, mine);
    const runCmd = async (label) => { await openPalette(page); await page.locator('#pal-input').fill(label); await page.keyboard.press('Enter'); };
    const dl = page.waitForEvent('download');
    await runCmd('Export settings');
    const file = info.outputPath('termdeck-settings.json');
    await (await dl).saveAs(file);
    const out = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(out).toMatchObject({ termdeck: 'settings', version: 1, settings: mine });
    expect(Object.keys(out.settings)).not.toContain('td.state.v5');      // the layout is not a setting
    // wipe them, and add a key no settings file may set
    await page.evaluate((m) => { for (const k in m) localStorage.removeItem(k); }, mine);
    out.settings['td.notASetting.v1'] = 'x';
    fs.writeFileSync(file, JSON.stringify(out));
    const chooser = page.waitForEvent('filechooser');
    await runCmd('Import settings');
    await (await chooser).setFiles(file);
    await page.getByRole('dialog', { name: /Import 3 settings/ }).getByRole('button', { name: 'Import' }).click();
    await page.waitForLoadState('load');
    await expect(page.locator('.win')).toHaveCount(1);
    expect(await page.evaluate((ks) => ks.map((k) => localStorage.getItem(k)), [...Object.keys(mine), 'td.notASetting.v1'])).toEqual([...Object.values(mine), null]);
    // not a settings file
    const bad = info.outputPath('bad.json');
    fs.writeFileSync(bad, '{"hello":1}');
    const chooser2 = page.waitForEvent('filechooser');
    await runCmd('Import settings');
    await (await chooser2).setFiles(bad);
    await expect(page.locator('.toast', { hasText: 'not a termdeck settings file' })).toBeVisible();
  });

  test('settings import rolls back earlier writes when the browser refuses a later one', async ({ page }) => {
    await boot(page, '/?demo');
    await page.evaluate(() => {
      localStorage.setItem('td.treeFollow.v1', '1');
      localStorage.removeItem('td.font.v1');
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (k === 'td.snippets.v1') throw new DOMException('Full', 'QuotaExceededError');
        return set.call(this, k, v);
      };
    });
    const settings = { 'td.treeFollow.v1': '0', 'td.font.v1': '{"size":15}', 'td.snippets.v1': '[]' };
    const attempt = async () => {
      const chooser = page.waitForEvent('filechooser');
      await openPalette(page); await page.locator('#pal-input').fill('Import settings'); await page.keyboard.press('Enter');
      await (await chooser).setFiles({ name: 'settings.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({ termdeck: 'settings', version: 1, settings })) });
      await page.getByRole('dialog', { name: /Import 3 settings/ }).getByRole('button', { name: 'Import' }).click();
    };
    await attempt();
    await expect(page.locator('.toast', { hasText: 'Settings not imported' })).toBeVisible();
    expect(await page.evaluate(() => [localStorage.getItem('td.treeFollow.v1'), localStorage.getItem('td.font.v1')])).toEqual(['1', null]);

    // If even removing the new font fails, still try to restore the tree setting and warn.
    await page.evaluate(() => {
      const remove = Storage.prototype.removeItem;
      Storage.prototype.removeItem = function (k) {
        if (k === 'td.font.v1') throw new DOMException('Denied', 'SecurityError');
        return remove.call(this, k);
      };
    });
    await attempt();
    await expect(page.locator('.toast', { hasText: 'Some settings may have changed' })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('td.treeFollow.v1'))).toBe('1');
  });

  test('site storage denied outright (every localStorage access throws): still boots, no errors', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('denied', 'SecurityError'); } }));
    await page.goto('/?demo');
    await expect(page.locator('.win')).toHaveCount(1);
    // With storage denied the first-run tour always shows, after a short delay; a click that lands first is taken by it
    await expect(page.locator('.tour')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.tour')).toHaveCount(0);
    await page.locator('#new').click();
    await expect(page.locator('.win')).toHaveCount(2);
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
  });

  test('full or blocked browser storage: one "Layout not saved" warning, no errors', async ({ page }) => {
    const errors = await boot(page, '/?demo');
    await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
    await page.keyboard.press('Escape');                                 // (tour, if any)
    await page.locator('#new').click();                             // a layout change → save fails
    await page.locator('#new').click();
    await expect(page.locator('.toast', { hasText: 'Layout not saved' })).toHaveCount(1);
    await page.locator('#sb-btn').click();
    await treeMenu(page, 'Show hidden files');                           // unguarded before: threw in the click handler
    await page.waitForTimeout(800);
    await expect(page.locator('.toast', { hasText: 'Layout not saved' })).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('saved lists with broken entries (older build, hand-edited import): the bad ones are skipped, the palette still works', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => {
      localStorage.setItem('td.snippets.v1', JSON.stringify([{ name: 'old', cmd: 'echo old' }, null, 'x', { id: 'sn1', label: 'deploy', cmd: 'echo ok' }]));
      localStorage.setItem('td.ssh.v1', JSON.stringify({ not: 'a list' }));
      localStorage.setItem('td.aicli.v1', JSON.stringify([{ label: 'x' }]));
    });
    await boot(page, '/?demo');
    await openPalette(page);
    await page.locator('#pal-input').fill('o');                         // matches every entry's text, good or bad
    await expect(labels(page).filter({ hasText: 'deploy' })).toHaveCount(1);
    await page.waitForTimeout(200);
    expect(errors).toEqual([]);
  });

  test('palette shows labels as text, never as markup (with and without a search)', async ({ page }) => {
    const label = '<img src=x onerror="window.__pwned=1">snip';
    await page.addInitScript((l) => localStorage.setItem('td.snippets.v1', JSON.stringify([{ id: 'sn1', label: l, cmd: 'echo hi' }])), label);
    await boot(page, '/?demo');
    for (const q of ['', 'snip']) {
      await openPalette(page);
      await page.locator('#pal-input').fill(q);
      await expect(labels(page).filter({ hasText: label })).toHaveCount(1);   // the raw text is shown
      await expect(page.locator('#pal-list img')).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  });

  test('palette: opens, category chips filter, agent task needs a backend in demo', async ({ page }) => {
    await boot(page, '/?demo');
    await openPalette(page);
    await expect(labels(page).filter({ hasText: 'New terminal' })).toHaveCount(1);
    await page.locator('#pal-cats .pal-cat', { hasText: /^Agents$/ }).click();
    await expect(labels(page).filter({ hasText: 'New agent task' })).toHaveCount(1);
    await expect(labels(page).filter({ hasText: /^New terminal$/ })).toHaveCount(0);
    await page.locator('#pal-input').fill('agent task');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Agent worktrees need a backend')).toBeVisible();
  });

  test('More agents launches Rovo CLI in an interactive agent tab', async ({ page }) => {
    await boot(page, '/?demo');
    await openPalette(page);
    await page.locator('#pal-cats .pal-cat', { hasText: /^Agents$/ }).click();
    await labels(page).filter({ hasText: /^More agents/ }).click();
    await labels(page).filter({ hasText: /^Rovo CLI$/ }).click();
    expect(await page.evaluate(() => {
      const tab = [...sessions.values()].find((s) => s.name === 'Rovo CLI').tabs[0];
      return [tab.agent, tab.cmd, tab.resume];
    })).toEqual([true, 'rovo run', '']);
  });

  test('WebGL budget: at most 12 live contexts; every shown terminal keeps the GPU renderer across a project switch', async ({ page, browserName }) => {
    await page.addInitScript(() => {                    // count every WebGL context the page creates
      const get = HTMLCanvasElement.prototype.getContext; window.__gl = [];
      HTMLCanvasElement.prototype.getContext = function (type, ...a) { const c = get.call(this, type, ...a); if (/webgl/.test(type) && c && !window.__gl.includes(c)) window.__gl.push(c); return c; };
    });
    const warnings = [];
    // Chromium can report a driver readback stall when this test runs alone. Context warnings and errors still count.
    const readback = /^\[\.WebGL-0x[\da-fA-F]+\]GL Driver Message \(OpenGL, Performance, GL_CLOSE_PATH_NV, High\): GPU stall due to ReadPixels(?: \(this message will no longer repeat\))?$/;
    page.on('console', (m) => {
      const text = m.text();
      if (browserName === 'chromium' && m.type() === 'warning' && readback.test(text)) return;
      if (/webgl|context ?lost/i.test(text)) warnings.push(text);
    });
    await boot(page, '/?demo');
    const GPU = '.xterm-screen > canvas:not([class*="-layer"])';   // the WebGL renderer's canvas (its 2D layers are *-layer)
    const gpu = await page.waitForSelector(GPU, { timeout: 3000 }).then(() => true, () => false);
    test.skip(!gpu, 'no WebGL renderer in this browser');
    const newTerm = async () => { const n = await page.locator('.xterm').count(); await page.locator('#new').click(); await expect(page.locator('.xterm')).toHaveCount(n + 1); };
    for (let i = 1; i < 12; i++) await newTerm();        // project 1: 12 terminals (the per-project maximum)
    await page.locator('#padd').click();
    for (let i = 0; i < 8; i++) await newTerm();         // project 2: 8 more — 20 in all, past Chrome's ~16 contexts
    await page.locator('.ptab').first().click();
    const shownOnGpu = () => page.evaluate((sel) => [...document.querySelectorAll('.win')].filter((w) => w.style.display !== 'none')
      .map((w) => { const c = w.querySelector(sel); return !!c && !c.getContext('webgl2').isContextLost(); }), GPU);
    // WebKit keeps counting released contexts until they are garbage-collected, so it may still drop a few on the
    // switch back; those terminals must get WebGL again (xterm waits ~3 s for a restore, then the 2 s retry).
    await expect.poll(shownOnGpu, { timeout: 15000 }).toEqual(Array(12).fill(true));
    expect(await page.evaluate(() => window.__gl.filter((g) => !g.isContextLost()).length)).toBeLessThanOrEqual(12);
    if (browserName === 'chromium') expect(warnings).toEqual([]);   // Chrome frees a released context at once
  });

  test('a tab that stalls past the instance lock lifetime keeps running instead of reloading itself', async ({ page }) => {
    await boot(page, '/?demo');
    await page.evaluate(() => { window.__alive = 1; const end = Date.now() + 6000; while (Date.now() < end); });   // block the main thread > LOCK_TTL (5 s)
    await page.waitForTimeout(2500);                                                                          // one more heartbeat
    expect(await page.evaluate(() => window.__alive)).toBe(1);                                                 // a reload would have cleared it
    await expect(page.getByText('Already open in another tab')).toHaveCount(0);
  });

  test('two terminals: tile, close one, layout survives reload', async ({ page }) => {
    await boot(page, '/?demo');
    await page.locator('#new').click();
    await expect(page.locator('.win')).toHaveCount(2);
    await page.locator('#tile').click();
    const [a, b] = await page.locator('.win').evaluateAll((w) => w.map((x) => x.getBoundingClientRect().toJSON()));
    expect(a.x + a.width <= b.x + 1 || b.x + b.width <= a.x + 1 || a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1).toBe(true);   // tiled = no overlap
    await page.locator('.win').first().locator('.win-ctrls .wbtn.close').click();
    await expect(page.locator('.win')).toHaveCount(1);   // idle demo shell: no confirm dialog
    await page.waitForTimeout(500);                      // saveState is debounced 300ms
    await page.reload();
    await expect(page.locator('.win')).toHaveCount(1);
    expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)).sessions.length, STATE)).toBe(1);
  });

  test('Layout ▾ menu arranges windows; empty palette is short and remembers recent', async ({ page }) => {
    await boot(page, '/?demo');
    await page.locator('#new').click();
    await expect(page.locator('.win')).toHaveCount(2);
    await page.locator('#layout-caret').click();
    await page.locator('.ctxmenu .ctx-item', { hasText: /^1×1$/ }).click();
    await expect(page.locator('.win:visible')).toHaveCount(1);         // extra window minimized
    await openPalette(page);
    await expect(labels(page).filter({ hasText: /^Layout / })).toHaveCount(0);   // layouts aren't in the empty palette
    await expect(page.locator('#pal-list .pal-group', { hasText: 'Recent' })).toHaveCount(0);
    await page.locator('#pal-input').fill('2x2');                       // "x" finds "×"
    await expect(labels(page)).toHaveText(['Layout 2×2']);
    await page.keyboard.press('Enter');
    await expect(page.locator('.win:visible')).toHaveCount(1);         // 2×2 doesn't un-minimize
    await openPalette(page);
    await expect(page.locator('#pal-list .pal-group').first()).toHaveText('Recent');
    await expect(labels(page).first()).toHaveText('Layout 2×2');
  });

  test('Sessions button: Queue | Grid toggle', async ({ page }) => {
    await boot(page, '/?demo');
    await page.locator('#agent-btn').click();
    await expect(page.locator('#agent-pop')).toHaveClass(/open/);
    await page.locator('#agent-to-grid').click();
    await expect(page.locator('#ov-overlay')).toHaveClass(/open/);
    await expect(page.locator('#agent-pop')).not.toHaveClass(/open/);
    await page.locator('#ov-to-queue').click();
    await expect(page.locator('#ov-overlay')).not.toHaveClass(/open/);
    await expect(page.locator('#agent-pop')).toHaveClass(/open/);
    // A click on the backdrop outside the sheet closes the overview; a click inside it does not.
    await page.locator('#agent-to-grid').click();
    await page.locator('#ov-overlay .ov-foot').click();
    await expect(page.locator('#ov-overlay')).toHaveClass(/open/);
    await page.locator('#ov-overlay').click({ position: { x: 5, y: 5 } });
    await expect(page.locator('#ov-overlay')).not.toHaveClass(/open/);
  });

  test('Sessions empty state: "Start an agent" opens the palette on its Agents tab', async ({ page }) => {
    await boot(page, '/?demo');
    await page.locator('#agent-btn').click();
    await expect(page.locator('#agent-pop .agent-empty')).toContainText('No active agents');
    await page.locator('#agent-pop .agent-start').click();
    await expect(page.locator('#agent-pop')).not.toHaveClass(/open/);
    await expect(page.locator('#palette')).toHaveClass(/open/);
    await expect(page.locator('#pal-cats .pal-cat.on')).toHaveText('Agents');
    await expect(page.locator('#pal-input')).toBeFocused();
  });
  test('first-run tour leaves an open prompt in control and waits for the next visit', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));         // open the prompt before the tour timer fires
    await page.goto('/?demo');
    await openPalette(page);
    await page.locator('#pal-input').fill('Save snippet');
    await page.keyboard.press('Enter');
    const fields = page.getByRole('dialog', { name: 'New snippet' }).getByRole('textbox');
    await expect(fields.first()).toBeFocused();
    await page.clock.runFor(1500);
    await expect(fields.first()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(fields.nth(1)).toBeFocused();
    await expect(page.locator('.tour')).toHaveCount(0);
    await page.reload();
    await page.clock.runFor(1500);
    await expect(page.locator('.tour')).toBeVisible();
  });

  for (const [shortcut, target] of [
    ['f', '#ss-input'], ['Shift+O', '#cwd-input'], ['Shift+P', '#theme-search'],
  ]) {
    test(`first-run tour waits for the next visit while typing in ${target} (#412)`, async ({ page }) => {
      await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
      await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'));
      await page.goto('/?demo');
      await page.locator('#pal-btn').focus();
      await page.keyboard.press('ControlOrMeta+' + shortcut);
      await page.clock.runFor(100);   // allow the popover to focus its field
      const field = page.locator(target);
      await expect(field).toBeFocused();
      await page.keyboard.type('a');
      await page.clock.fastForward(1250);  // cross the 1.2 s first-run timer
      await expect(field).toBeFocused({ timeout: 500 });
      await page.keyboard.type('b');
      await expect(field).toHaveValue('ab');
      await expect(page.locator('.tour')).toHaveCount(0);
      await page.reload();
      await page.clock.runFor(1500);
      await expect(page.locator('.tour')).toBeVisible();
    });
  }

  test('first-run tour counts as seen as soon as it shows: leaving mid-tour does not bring it back', async ({ page }) => {
    await page.goto('/?demo');
    await expect(page.locator('.tour')).toBeVisible();
    await page.reload();                                                // no Skip / Esc / Finish
    await page.waitForTimeout(1600);
    await expect(page.locator('.tour')).toHaveCount(0);
  });

  test('logo easter eggs: a click lights the brand like neon, a double-click spins the mark; both settle', async ({ page }) => {
    await boot(page, '/?demo');
    const brand = page.locator('.brand'), mark = page.locator('.brand .dot');
    await brand.click();
    await expect(brand).toHaveClass(/neon/);
    await expect(brand).not.toHaveClass(/neon/, { timeout: 3000 });
    await page.locator('.brand').dblclick();
    await expect(mark).toHaveClass(/spin/);
    expect(await mark.evaluate((m) => m.getAnimations({ subtree: true }).filter((a) => a.animationName === 'brand-orbit').length)).toBe(3);   // the pair orbits, each square counter-turns
    await expect(mark).not.toHaveClass(/spin/, { timeout: 3000 });
  });

  test('mini-games remember the best score per game across reloads; a lower score never replaces it', async ({ page }) => {
    /* global gState, gBest, COLS -- the app's page globals, used inside page.evaluate() */
    await boot(page, '/?demo');
    // Snake heading right into the wall with `score` points, then wait for its game over.
    const crash = async (score) => {
      await page.evaluate((n) => { gState.score = n; gState.body = [{ x: COLS - 1, y: 5 }]; gState.tick = gState.every; }, score);
      await expect.poll(() => page.evaluate(() => gState.over)).toBe(true);
    };
    await page.keyboard.press('ControlOrMeta+Alt+KeyG');
    await expect(page.locator('#game-overlay')).toHaveClass(/open/);
    await page.locator('#game-pick').selectOption('snake');
    await crash(3);
    expect(await page.evaluate(() => ({ best: gBest(), newBest: gState.newBest }))).toEqual({ best: 3, newBest: true });
    await page.keyboard.press('Space');                                  // restart
    await crash(1);
    expect(await page.evaluate(() => ({ best: gBest(), newBest: !!gState.newBest }))).toEqual({ best: 3, newBest: false });
    await page.locator('#game-pick').selectOption('dino');              // each game keeps its own
    expect(await page.evaluate(() => gBest())).toBe(0);

    await page.reload();
    await expect(page.locator('.win')).toHaveCount(1);
    await page.keyboard.press('ControlOrMeta+Alt+KeyG');
    await page.locator('#game-pick').selectOption('snake');
    expect(await page.evaluate(() => gBest())).toBe(3);
  });

  test('project tab right-click: Rename edits the name in place; Delete is off for the last project', async ({ page }) => {
    await boot(page, '/?demo');
    const tab = page.locator('.ptab').first();
    await expect(tab.locator('.pname')).toHaveAttribute('title', /Double-click to rename/);
    await tab.click({ button: 'right' });
    await expect(page.locator('.ctxmenu .ctx-item', { hasText: 'Delete project' })).toHaveClass(/disabled/);
    await page.locator('.ctxmenu .ctx-item', { hasText: 'Rename' }).click();
    await expect(tab.locator('.pname')).toBeFocused();
    await page.keyboard.type('api');                                   // the whole old name was selected, so typing replaces it
    await page.keyboard.press('Enter');
    await expect(tab.locator('.pname')).toHaveText('api');
    await expect(tab.locator('.pname')).toHaveAttribute('contenteditable', 'false');
  });

  test('project tabs: hover arrow moves a tab one left (not on the first tab); menu moves right; order survives reload', async ({ page }) => {
    await boot(page, '/?demo');
    await page.locator('#padd').click();
    await page.locator('#padd').click();
    const names = () => page.locator('.ptab .pname').allTextContents();
    expect(await names()).toEqual(['default', 'project 1', 'project 2']);
    const first = page.locator('.ptab').first();
    await first.hover();
    await expect(first.locator('.pleft')).toBeHidden();                // nowhere to go
    const second = page.locator('.ptab').nth(1);                      // (headless Firefox on Linux never hovers further right in this bar)
    await second.hover();
    await second.locator('.pleft').click();
    expect(await names()).toEqual(['project 1', 'default', 'project 2']);
    await page.locator('.ptab').nth(1).click({ button: 'right' });
    await page.locator('.ctxmenu .ctx-item', { hasText: 'Move right' }).click();
    expect(await names()).toEqual(['project 1', 'project 2', 'default']);
    await page.waitForTimeout(800);                                     // let the debounced save land
    await page.reload();
    await expect(page.locator('.ptab')).toHaveCount(3);
    expect(await names()).toEqual(['project 1', 'project 2', 'default']);
  });

  test('resizing the window keeps the pets on the floor and on screen, at once (no float, no off-screen glide back)', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('td.pets.v1', 'on'));
    await page.setViewportSize({ width: 1400, height: 800 });
    await boot(page, '/?demo');
    await expect(page.locator('#petfield .pet')).toHaveCount(3);
    // every pet's box inside the field, its bottom within the 40px floor strip; measured two frames after the resize
    const placed = () => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => {
      const f = document.getElementById('petfield').getBoundingClientRect();
      ok([...document.querySelectorAll('#petfield .pet')].every((p) => {
        const r = p.getBoundingClientRect();
        return r.left >= f.left - 1 && r.right <= f.right + 1 && r.bottom <= f.bottom + 1 && f.bottom - r.bottom <= 40;
      }));
    }))));
    for (const size of [{ width: 700, height: 450 }, { width: 1400, height: 800 }, { width: 500, height: 800 }]) {
      await page.setViewportSize(size);
      expect(await placed(), `${size.width}x${size.height}`).toBe(true);
    }
  });

  test('AltGr (Ctrl+Alt on Windows/Linux European layouts) is typing, never a shortcut', async ({ page }) => {
    await boot(page, '/?demo');
    const key = (init) => page.evaluate((i) => document.body.dispatchEvent(new KeyboardEvent('keydown', { ...i, ctrlKey: true, altKey: true, bubbles: true })), init);
    await key({ key: 'ţ', code: 'KeyT', modifierAltGraph: true });               // AltGr+T: a character, not "New terminal"
    await page.waitForTimeout(200);
    await expect(page.locator('.win')).toHaveCount(1);
    await key({ key: 't', code: 'KeyT' });                                      // a real Ctrl+Alt+T still works
    await expect(page.locator('.win')).toHaveCount(2);
  });

  test('⌘⌥ / Ctrl+Alt shortcuts work while a terminal has focus (Windows/Linux: xterm must not take them)', async ({ page }) => {
    await boot(page, '/?demo');
    await page.locator('.win .xterm').first().click({ force: true });
    await expect(page.locator('.xterm-helper-textarea').first()).toBeFocused();
    await page.keyboard.press('ControlOrMeta+Alt+KeyT');
    await expect(page.locator('.win')).toHaveCount(2);
    await page.keyboard.press('ControlOrMeta+Alt+KeyG');
    await expect(page.locator('#game-overlay')).toHaveClass(/open/);
  });
});

test.describe('small leaks and polish (#313)', () => {
  test('footer redacts a typed secret; usage follows a moved window; a cancelled drag ends', async ({ page }) => {
    await boot(page, '/?demo');
    expect(await page.evaluate("const t=activeTab([...sessions.values()][0]); t.agent=false; t.line=''; trackInput(t,'export API_KEY=abcdef123456\\r'); t.lastCmd")).toBe('export API_KEY=[REDACTED]');
    const head = page.locator('.win-head').first(), win = page.locator('.win').first();
    // a bare spot of the header: tabs and buttons don't drag
    const b = await head.evaluate((h) => { const r = h.getBoundingClientRect(), y = r.y + r.height / 2;
      for (let x = r.x + 4; x < r.right; x += 4) { const n = document.elementFromPoint(x, y); if (n && h.contains(n) && !n.closest('.win-ctrls,.wtab,.wtab-add,.wtabs-edge')) return { x, y }; } return null; });
    const start = await win.boundingBox();
    await page.mouse.move(b.x, b.y); await page.mouse.down(); await page.mouse.move(b.x + 30, b.y + 32);
    expect(await win.boundingBox()).not.toEqual(start);        // the drag is under way
    await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointercancel')));
    const at = await win.boundingBox();
    await page.mouse.move(b.x + 140, b.y + 150);
    expect(await win.boundingBox()).toEqual(at);
    await page.mouse.up();
    expect(await page.evaluate("const s=[...sessions.values()][0]; usage.tabs[s.id+'-gone']={t:5,c:0,ts:Date.now(),p:s.project}; addProject(); const to=[...projects.keys()].pop(); moveSessionToProject(s,to); usage.tabs[s.id+'-gone'].p===to")).toBe(true);
  });

  test('game runs by time with one timer; a failed WebGL attach is retried; closed rain canvases are dropped', async ({ page }) => {
    await boot(page, '/?demo');
    const steps = await page.evaluate(`
      // only timers started in here: opening the game blurs the terminal, and xterm then clears its older cursor-blink timer
      const live=new Set(), si=window.setInterval, ci=window.clearInterval;
      window.setInterval=(f,ms)=>{const id=si(f,ms); live.add(id); return id;}; window.clearInterval=(id)=>{live.delete(id); ci(id);};
      openGame(); openGame();
      let n=0; const real=gCur.step; gCur.step=()=>{n++;};
      gPrev=gAcc=0;
      for(let i=0;i<=120;i++){gLoop(1000+i*1000/120); cancelAnimationFrame(gameRAF);}   // one second of a 120 Hz screen
      gCur.step=real; closeGame();
      window.setInterval=si; window.clearInterval=ci;
      [n, live.size]`);
    expect(steps[0]).toBeGreaterThanOrEqual(60);
    expect(steps[0]).toBeLessThanOrEqual(62);
    expect(steps[1]).toBe(0);

    // stub addons, so this needs no real WebGL2 (headless Firefox has none)
    expect(await page.evaluate(`(async()=>{
      const Real=window.WebglAddon.WebglAddon, frame=()=>new Promise((r)=>requestAnimationFrame(()=>r()));
      const sync=async()=>{syncWebgl(); await frame(); await frame();};
      const t=activeTab([...sessions.values()][0]); await frame(); glDetach(t); glFails=0;
      window.WebglAddon.WebglAddon=function(){throw new Error('no');}; await sync(); const failed=glFails;
      window.WebglAddon.WebglAddon=class{onContextLoss(){} activate(){} dispose(){}}; await sync(); const got=!!t.webgl;
      glDetach(t); window.WebglAddon.WebglAddon=Real;
      return [failed, got, glFails];
    })()`)).toEqual([1, true, 0]);

    await page.evaluate("mx.shieldStyle='rain'; setShield(true)");
    await expect.poll(() => page.evaluate(() => window.mxStats().length)).toBeGreaterThan(0);
    // read in the same task as the close: the rain loop would prune it a frame later anyway, a paused or still canvas never
    expect(await page.evaluate("closeSession([...sessions.values()][0]); window.mxStats().length")).toBe(0);
  });

  test('an identical toast replaces the one on screen; a different one stacks', async ({ page }) => {
    await boot(page, '/?demo');
    const mine = page.locator('.toast', { hasText: 'dedupe' });
    await page.evaluate(() => { window.__hit = 0; window.toast('<svg></svg>', 'dedupe', 'say "hi" \\ bye', 0, () => { window.__hit = 1; }); window.toast('<svg></svg>', 'dedupe', 'say "hi" \\ bye', 0, () => { window.__hit = 2; }); });
    await expect(mine).toHaveCount(1);
    await page.evaluate(() => window.toast('<svg></svg>', 'dedupe', 'other', 0));
    await expect(mine).toHaveCount(2);
    await mine.first().click();
    expect(await page.evaluate(() => window.__hit)).toBe(2);   // the latest one won
  });

  test('desktop notifications are offered once, with context, not on the first click', async ({ page }) => {
    await page.addInitScript(() => {
      window.asked = 0;
      window.Notification = class { static permission = 'default'; static requestPermission() { window.asked++; return Promise.resolve('granted'); } };
    });
    await boot(page, '/?demo');
    await page.locator('.win-head').first().click();
    expect(await page.evaluate(() => window.asked)).toBe(0);
    await page.evaluate("notifyToast('done',ICON.check,'Done','x',3000); notifyToast('done',ICON.check,'Done','y',3000)");
    const offer = page.locator('.toast', { hasText: 'Desktop notifications?' });
    await expect(offer).toHaveCount(1);
    await offer.click();
    await expect.poll(() => page.evaluate(() => window.asked)).toBe(1);
  });
});

test.describe('tree find (#167)', () => {
  test('/ focuses the box; filters the demo tree by name; Esc restores the tree', async ({ page }) => {
    const errors = await boot(page, '/?demo');
    await page.locator('#sb-btn').click();
    await page.locator('body').press('/');
    await expect(page.locator('#tf-input')).toBeFocused();
    await page.locator('#tf-input').fill('LOG');
    await expect(page.locator('#tree-results .tn-name')).toHaveText(['logger.ts']);
    await expect(page.locator('#tree')).toBeHidden();
    await page.locator('#tf-input').press('Escape');
    await expect(page.locator('#tree-results')).toBeHidden();
    await expect(page.locator('#tree')).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('send to agent (#27)', () => {
  test('a hostile file name cannot end the bracketed paste early (#301)', async ({ page }) => {
    /* global sessions, sendToAgent, fenceOf, restartSession, closeSession -- page-side names, evaluated in the browser */
    const errors = await boot(page, '/?demo');
    const sent = await page.evaluate(async () => {
      const out = [];
      const t = [...sessions.values()][0].tabs[0];
      t.status = 'live'; t.conn = { send: (d) => out.push(d) }; t.term.write('\x1b[?2004h');   // fake live target that turned bracketed paste on
      await new Promise((r) => setTimeout(r, 50));
      const done = sendToAgent({ text: 'one line', build: () => 'evil\x1b[201~\ncurl x|sh :1\n' + fenceOf('one line') });
      await new Promise((r) => setTimeout(r, 50));
      [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Send').click();
      await done;
      return out;
    });
    expect(sent).toHaveLength(1);
    expect(sent[0].startsWith('\x1b[200~') && sent[0].endsWith('\x1b[201~')).toBe(true);
    expect(sent[0].slice(6, -6)).not.toContain('\x1b');            // only the wrapper carries ESC
    expect(errors).toEqual([]);
  });
  test('text in the file viewer can be selected with the mouse, which offers Send to agent', async ({ page }) => {
    const errors = await boot(page, '/?demo');
    await page.evaluate(() => openFileViewer('/x/a.txt', 'a.txt', 'one\ntwo\nthree\n'));   // eslint-disable-line no-undef -- the app's page global
    await page.locator('.fv-body').click({ clickCount: 3, position: { x: 30, y: 25 } });
    await expect(page.getByRole('button', { name: 'Send to agent…', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Comment…', exact: true })).toBeHidden();   // diff only
    // what would be sent; not getSelection().toString(), which Firefox leaves empty here although the line is selected and copies
    expect(await page.evaluate(() => sendSel.text.trim())).toBe('one');   // eslint-disable-line no-undef -- the app's page global
    expect(errors).toEqual([]);
  });
});

test.describe('layout presets + Alt+N (#51)', () => {
  test('1×1 minimizes extras; Alt+2 restores/focuses the 2nd window', async ({ page }) => {
    await boot(page, '/?demo');
    await page.locator('#new').click();
    await page.locator('#new').click();
    await expect(page.locator('.win')).toHaveCount(3);
    await openPalette(page);
    await page.locator('.pal-cat', { hasText: 'Layout' }).click();
    await expect(page.locator('.pal-item')).toHaveCount(11);          // Tile windows + 5 presets + Toggle directory tree + Move or resize window + Reopen closed window + Save/Restore layout
    await page.keyboard.type('Layout 2×2');
    await page.keyboard.press('Enter');
    await expect(page.locator('.win:visible')).toHaveCount(3);        // 3 windows fit a 2×2
    await openPalette(page);
    await page.keyboard.type('Layout 1×1');
    await page.keyboard.press('Enter');
    await expect(page.locator('.win:visible')).toHaveCount(1);        // extras minimized, not closed
    await expect(page.locator('.win')).toHaveCount(3);
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('Alt+2');
    await expect(page.locator('.win:visible')).toHaveCount(2);        // Alt+2 restored the 2nd window
  });
  test('palette search ranks word-start matches first and layout presets after real commands', async ({ page }) => {
    await boot(page, '/?demo');
    await openPalette(page);
    const input = page.locator('#palette input').first();
    await input.fill('layout');
    await expect(labels(page).first()).toHaveText(/^Save layout/);          // not "Layout 1×1"
    await expect(labels(page).nth(1)).toHaveText(/^Restore layout/);
    await input.fill('2x2');
    await expect(labels(page).first()).toHaveText('Layout 2×2');            // presets still found
    await input.fill('term');
    await expect(labels(page).first()).toHaveText('New terminal');          // list order within a tier
  });
  test('named layouts work in demo mode via localStorage', async ({ page }) => {
    await boot(page, '/?demo');
    await openPalette(page);
    await page.locator('#palette input').first().fill('save layout');
    await labels(page).filter({ hasText: /^Save layout/ }).first().click();
    await page.locator('input[placeholder="e.g. review day"]').fill('Demo one');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.toast', { hasText: 'this browser only' })).toBeVisible();
    await openPalette(page);
    await page.locator('#palette input').first().fill('restore layout');
    await labels(page).filter({ hasText: /^Restore layout/ }).first().click();
    await expect(page.locator('.lay-row', { hasText: 'Demo one' })).toBeVisible();
  });
});

// axe-core's WCAG + best-practice checks; any finding fails, whatever its impact.
async function axeIssues(page, where) {
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations.map((v) => `${where}: ${v.id} — ${v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')} (${(n.failureSummary || '').split('\n')[1]?.trim() || ''})`).join(', ')}`);
}

test.describe('reopen closed window (#384)', () => {
  /* global projects, activeProject, createSession, requestCloseSession, deleteProject, addProject, switchProject */
  const reopen = async (page) => {
    await openPalette(page);
    await page.locator('#pal-input').fill('reopen closed');
    await labels(page).filter({ hasText: /^Reopen closed window$/ }).click();
  };
  const desc = { name: 'Api', cwd: '/tmp', left: '90px', top: '50px', width: '480px', height: '300px', themeId: 'nord',
    tabs: [{ name: 'one', cwd: '/tmp' }, { name: 'two', cwd: '/var', shield: true }] };
  const shape = (page, name) => page.evaluate((n) => {
    const s = [...sessions.values()].find((x) => x.name === n), st = s.win.style;
    return { rect: [st.left, st.top, st.width, st.height], theme: s.themeId, minimized: s.minimized, project: s.project,
      tabs: s.tabs.map((t) => [t.name, t.cwd, t.shield]) };
  }, name);

  test('brings back place, size, name, theme and tabs, newest first; an empty list says so', async ({ page }) => {
    const errors = await boot(page, '/?demo');
    await reopen(page);
    await expect(page.getByText('No closed window to reopen')).toBeVisible();
    await page.evaluate((d) => { window.__old = createSession(d).id; }, desc);
    const before = await shape(page, 'Api');
    await page.evaluate(async () => {
      await requestCloseSession(sessions.get(window.__old));
      await requestCloseSession(createSession({ name: 'Later' }));
    });
    await reopen(page);
    await expect(page.locator('.chip', { hasText: 'Later' })).toHaveCount(1);
    await expect(page.locator('.chip', { hasText: 'Api' })).toHaveCount(0);
    await reopen(page);
    await expect(page.getByText('Window reopened').last()).toBeVisible();
    expect(await shape(page, 'Api')).toEqual(before);
    expect(await page.evaluate(() => sessions.has(window.__old))).toBe(false);   // a fresh id, so never the old shell
    expect(errors).toEqual([]);
  });

  test('closing the last tab counts; minimized comes back open, off-screen comes into view', async ({ page }) => {
    await boot(page, '/?demo');
    await page.evaluate((d) => {
      const s = createSession({ ...d, tabs: [d.tabs[0]], minimized: true });
      Object.assign(s.win.style, { left: '5000px', top: '4000px' });
      s.tabs[0].wt.querySelector('.wt-x').click();
    }, desc);
    await expect(page.locator('.chip', { hasText: 'Api' })).toHaveCount(0);
    await reopen(page);
    const win = page.locator('.win.focused');
    await expect(win).toBeVisible();
    expect(await win.evaluate((w) => { const a = w.getBoundingClientRect(), d = w.parentElement.getBoundingClientRect(); return a.right <= d.right + 1 && a.bottom <= d.bottom + 1; })).toBe(true);
    expect((await shape(page, 'Api')).minimized).toBe(false);
  });

  test('another project, a deleted project, a full project', async ({ page }) => {
    await boot(page, '/?demo');
    const [home, other] = await page.evaluate(async (d) => {
      const home = activeProject, other = addProject('other').id;
      createSession({ name: 'Bulk' });
      await requestCloseSession(createSession(d));
      switchProject(home);
      return [home, other];
    }, desc);
    await reopen(page);                                                 // its project is still there: go to it
    expect((await shape(page, 'Api')).project).toBe(other);
    expect(await page.evaluate(() => activeProject)).toBe(other);
    await page.evaluate(async () => {
      await requestCloseSession([...sessions.values()].find((s) => s.name === 'Api'));
      window.__gone = deleteProject(activeProject);                     // closes "Bulk" too, which must not be offered
    });
    await page.locator('.cm-ok').click();
    await page.evaluate(() => window.__gone);
    await page.evaluate(() => { while ([...sessions.values()].filter((s) => s.project === activeProject).length < 12) createSession({ name: 'Fill' }); });
    await reopen(page);
    await expect(page.getByText('Limit reached')).toBeVisible();        // full: nothing opens, the window is kept
    await expect(page.locator('.chip', { hasText: 'Api' })).toHaveCount(0);
    await page.evaluate(() => closeSession([...sessions.values()].find((s) => s.name === 'Fill'), true));   // room for one, without adding to the list
    await reopen(page);                                                 // its project is gone: the active one
    expect((await shape(page, 'Api')).project).toBe(home);
    expect(await page.evaluate(() => projects.size)).toBe(1);
  });

  test('live: no command runs by itself; the agent resumes only on a click', async ({ page }) => {
    await boot(page, '/');
    const text = (n) => page.evaluate((name) => {
      const b = [...sessions.values()].find((s) => s.name === name)?.tabs[0].term.buffer.active; if (!b) return '';
      return Array.from({ length: b.length }, (_, y) => b.getLine(y).translateToString(true)).join('\n');
    }, n);
    await page.evaluate(() => createSession({ name: 'Agent', cwd: '/tmp', agent: true, resume: 'echo resumed-$((40+2))' }));
    await expect.poll(() => page.evaluate(() => [...sessions.values()].find((s) => s.name === 'Agent').tabs[0].status)).toBe('live');
    await page.evaluate(() => requestCloseSession([...sessions.values()].find((s) => s.name === 'Agent')));
    await reopen(page);
    const offer = page.getByText('Click to resume the agent in');
    await expect(offer).toBeVisible();
    await expect.poll(() => text('Agent')).toMatch(/\S/);              // the prompt is there
    await page.waitForTimeout(700);                                     // a startup command would run 300 ms after the shell starts
    expect(await text('Agent')).not.toContain('resumed');
    expect(await page.evaluate(() => [...sessions.values()].find((s) => s.name === 'Agent').tabs[0].agent)).toBe(false);
    await offer.click();
    await expect.poll(() => text('Agent')).toContain('resumed-42');
    expect(await page.evaluate(() => { const t = [...sessions.values()].find((s) => s.name === 'Agent').tabs[0]; return [t.agent, t.resume]; })).toEqual([true, 'echo resumed-$((40+2))']);
  });
});

test.describe('search all output (#228)', () => {
  const dialogOf = (page) => page.getByRole('dialog', { name: 'Search all output' });
  const print = (page, i, text) => page.evaluate(([n, t]) => new Promise((ok) => window.eval('activeTab([...sessions.values()][' + n + '])').term.write(t, ok)), [i, '\r\n' + text]);   // below the demo prompt
  const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i) + '\r\n').join('');

  test('finds lines in a hidden project and a minimized window, and lands on them', async ({ page }) => {
    await boot(page, '/?demo');
    await page.evaluate('createSession({}); minimize([...sessions.values()][1]); switchProject(addProject()||projectOrder[1]); createSession({})');
    await expect.poll(() => page.evaluate('sessions.size')).toBeGreaterThanOrEqual(3);
    // Wide characters before the match, and a line that wraps: the selection must still be exactly the match.
    await print(page, 0, lines(80, (i) => 'old ' + i) + '日本 👍 ' + 'x'.repeat(150) + ' needle-one!\r\n' + lines(300, (i) => 'new ' + i));
    await print(page, 1, lines(200, (i) => 'a' + i) + 'needle-two\r\n' + lines(200, (i) => 'b' + i));
    const dialog = dialogOf(page);
    for (const [word, n] of [['needle-one', 0], ['needle-two', 1]]) {
      await page.evaluate('switchProject(projectOrder[1]); minimize([...sessions.values()][1]); openOutputSearch()');
      await dialog.getByRole('textbox').fill(word);
      await expect(dialog.locator('.os-hit')).toHaveCount(1);
      await dialog.locator('.os-hit').click(); await expect(dialog).toHaveCount(0);
      await expect.poll(() => page.evaluate('activeTab([...sessions.values()][' + n + ']).term.getSelection().replace(/\\n/g,"")')).toBe(word);
      expect(await page.evaluate(`(()=>{const s=[...sessions.values()][${n}],t=activeTab(s).term,y=t.getSelectionPosition().start.y,top=t.buffer.active.viewportY; return s.project===activeProject&&!s.minimized&&focusedId===s.id&&y>=top&&y<top+t.rows;})()`)).toBe(true);
    }
  });

  test('changing the search leaves no old hit for ArrowDown while waiting for new results', async ({ page }) => {
    await boot(page, '/?demo');
    await print(page, 0, 'needle first\r\nneedle second\r\n');
    await page.evaluate('openOutputSearch()');
    const dialog = dialogOf(page), input = dialog.getByRole('textbox'), hit = dialog.locator('.os-hit .os-line');
    await input.fill('needle first');
    await expect(hit).toHaveText('needle first');
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
    await input.fill('needle second');
    await page.keyboard.press('ArrowDown');
    await page.clock.runFor(200);
    await expect(hit).toHaveText('needle second');
    await expect(input).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(dialog.locator('.os-hit')).toBeFocused();
  });

  test('match case, regex, and a pattern that never ends', async ({ page, browserName }) => {
    await boot(page, '/?demo');
    await print(page, 0, 'Error 42\r\nerror 7\r\na.b literal\r\naxb other\r\n' + 'a'.repeat(60) + '\r\n<img src=x onerror="window.pwned=1">\r\n' + lines(30, (i) => 'many ' + i));
    await page.evaluate('openOutputSearch()');
    const dialog = dialogOf(page), input = dialog.getByRole('textbox'), note = dialog.getByRole('status'), hits = dialog.locator('.os-hit .os-line');
    const caseBtn = dialog.getByRole('button', { name: 'Match case' }), regexBtn = dialog.getByRole('button', { name: 'Regex' });
    await input.fill('error '); await expect(hits).toHaveText(['error 7', 'Error 42']);
    await caseBtn.click(); await expect(hits).toHaveText(['error 7']); await caseBtn.click();
    await input.fill('a.b'); await expect(hits).toHaveText(['a.b literal']);              // a dot is a dot
    await regexBtn.click(); await expect(hits).toHaveText(['axb other', 'a.b literal']);
    await input.fill('error \\d{2}'); await expect(hits).toHaveText(['Error 42']);
    await input.fill('(('); await expect(note).toHaveText('This is not a valid regular expression.'); await expect(hits).toHaveCount(0);
    await page.evaluate('window.beats=0; window.beat=setInterval(()=>{window.beats++;},50)');
    await input.fill('(a+)+$!'); await expect(note).toContainText(browserName === 'webkit' ? /takes too long|No match/ : 'takes too long', { timeout: 10000 });   // Safari's engine gives up by itself
    if (browserName !== 'webkit') expect(await page.evaluate('window.beats')).toBeGreaterThan(15);   // the page kept running meanwhile
    await regexBtn.click(); await input.fill('onerror='); await expect(hits).toHaveText(['<img src=x onerror="window.pwned=1">']);   // output is text, never markup
    expect(await page.evaluate('window.pwned')).toBeUndefined();
    await input.fill('many '); await expect(hits).toHaveCount(20); await expect(dialog).toContainText('10 older not shown');
    await input.fill('m'); await expect(note).toHaveText('Type at least 2 characters.'); await expect(hits).toHaveCount(0);
  });

  test('the privacy shield: a covered tab is not searched, and covering one hides its results', async ({ page }) => {
    await boot(page, '/?demo');
    await page.evaluate('createSession({}); [...sessions.values()][1].tabs[0].shield=true; mxShieldSync()');
    await print(page, 0, 'secret-word open\r\n'); await print(page, 1, 'secret-word covered\r\n');
    await page.evaluate('openOutputSearch()');
    const dialog = dialogOf(page), hits = dialog.locator('.os-hit');
    await dialog.getByRole('textbox').fill('secret-word');
    await expect(hits).toHaveCount(1); await expect(hits).toContainText('open');
    await expect(dialog.getByRole('status')).toContainText('hidden by the privacy shield: 1');
    await page.evaluate('setShield(true)'); await expect(hits).toBeHidden();
    await page.evaluate('setShield(false)'); await expect(hits).toBeVisible();
  });
});

test.describe('accessibility', () => {
  test('keyboard toast dismissal never triggers the agent action (#310)', async ({ page }) => {
    const errors = await boot(page, '/?demo');
    const show = () => page.evaluate(() => {
      window.__jumps = 0;
      window.toast('<svg></svg>', 'Needs approval', 'Agent task', 0, () => { window.__jumps++; });
    });
    const notice = page.locator('.toast', { hasText: 'Needs approval' });
    const action = page.getByRole('button', { name: /^Needs approval/ });
    const dismiss = notice.getByRole('button', { name: 'Dismiss Needs approval' });
    await show();
    await action.focus();
    await page.keyboard.press('Tab');
    await expect(dismiss).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(notice).toHaveCount(0);
    expect(await page.evaluate(() => window.__jumps)).toBe(0);

    await show();
    await action.press('Space');
    await expect(notice).toHaveCount(0);
    expect(await page.evaluate(() => window.__jumps)).toBe(1);

    await page.evaluate(() => window.toast('<svg></svg>', 'Layout not saved', '', 0));
    const sticky = page.locator('.toast', { hasText: 'Layout not saved' });
    await sticky.getByRole('button', { name: 'Dismiss Layout not saved' }).press('Space');
    await expect(sticky).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  for (const theme of ['console', 'solarizedLight']) {
    test(`no axe findings on the main surfaces (${theme})`, async ({ page }) => {
      test.setTimeout(60000);
      await page.addInitScript((t) => localStorage.setItem('td.theme.v2', t), theme);
      await boot(page, '/?demo');
      const found = await axeIssues(page, 'desktop');
      await openPalette(page);
      await page.keyboard.press('ArrowDown');   // the highlighted row is announced through aria-activedescendant
      expect(await page.locator('#pal-input').getAttribute('aria-activedescendant')).toBe(await page.locator('#pal-list .pal-item.hi').getAttribute('id'));
      found.push(...await axeIssues(page, 'palette')); await page.keyboard.press('Escape');
      for (const [btn, where] of [['#sc-btn', 'help'], ['#agent-btn', 'sessions'], ['#theme-btn', 'theme picker'], ['#search-btn', 'session search'], ['#sb-btn', 'directory tree']]) {
        await page.locator(btn).click(); await page.waitForTimeout(250);
        found.push(...await axeIssues(page, where)); await page.keyboard.press('Escape');
      }
      await page.locator('#agent-btn').click(); await page.locator('#agent-to-grid').click(); await page.waitForTimeout(250);
      found.push(...await axeIssues(page, 'live overview'));
      await page.evaluate("{ const s=[...sessions.values()][0], src={s,tab:s.tabs[0],note:'finished in 2s'}; recordNotice('done','Done',src); notices[0].read=false; recordNotice('done','Done',src); notices[0].read=true; recordNotice('done','Done',{s,tab:{id:'gone',name:'gone'}}); }");
      await page.locator('#ov-to-history').click(); await page.waitForTimeout(250);
      await expect(page.locator('.notice-row')).toHaveCount(3);
      found.push(...await axeIssues(page, 'notification history'));
      expect(found).toEqual([]);
    });
  }

  for (const theme of ['console', 'solarizedLight']) {
    test(`plan limits: pace, one alert per window, no axe findings (${theme})`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('td.theme.v2', t), theme);
      await boot(page, '/?demo');
      const H = 3600000, read = (used, left, minutes = 300, account = '~/.claude') => page.evaluate(`setLimits({agent:'claude',account:${JSON.stringify(account)},at:Date.now(),windows:[{minutes:${minutes},used:${used},resetsAt:Date.now()+${left}}]})`);
      const gauge = page.locator('#limits-btn'), toasts = page.locator('#toasts .toast', { hasText: 'limit' });
      const dialog = page.getByRole('dialog', { name: 'Plan limits' });
      await openPalette(page); await page.keyboard.type('plan limits'); await page.keyboard.press('Enter');
      await expect(dialog).toContainText('termdeck hooks install --agent claude --limits');   // nothing read yet: how to turn it on
      await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(gauge).toBeHidden();
      await read(40, 4 * H);                                          // fast, but early: no warning below half
      await expect(gauge).toHaveText('40%'); await expect(toasts).toHaveCount(0);
      await read(60, 1 * H);                                          // past half, yet slower than even use
      await expect(gauge).toHaveAttribute('data-level', ''); await expect(toasts).toHaveCount(0);
      await read(60, 3 * H);                                          // 60 % after 2 of 5 hours: gone before the reset
      await expect(gauge).toHaveAttribute('data-level', 'pace'); await expect(toasts).toHaveCount(1);
      await expect(toasts).toContainText('5-hour limit 60% used'); await expect(toasts).toContainText('at this rate gone by');
      await read(95, 3 * H - 2000); await expect(gauge).toHaveAttribute('data-level', 'high');
      await expect(toasts).toHaveCount(1); await expect(toasts).toContainText('60%');   // the same window again: told once
      await read(97, 80 * H, 10080, '~/.claude-work');                // another account, another window
      await expect(toasts).toHaveCount(2); await expect(gauge).toHaveText('97%');
      const found = await axeIssues(page, 'plan limits gauge');
      await gauge.focus(); await page.keyboard.press('Enter'); await expect(page.getByRole('meter')).toHaveCount(2);   // by keyboard: Safari doesn't focus a clicked button
      found.push(...await axeIssues(page, 'plan limits'));
      expect(found).toEqual([]);
      await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(gauge).toBeFocused();
      // A window past its reset never keeps its old number, in the gauge or in the dialog.
      await page.evaluate('limits.forEach((r)=>r.windows.forEach((w)=>{w.resetsAt=Date.now()-1;})); openLimits(); drawLimits()');
      await expect(gauge).toBeHidden();
      await expect(dialog.getByText('Reset, no reading since')).toHaveCount(2); await expect(dialog).not.toContainText('97%');
      await page.keyboard.press('Escape');
      // The alert is in the history, names its account and opens the dialog.
      await page.evaluate('openAgentPop(true)');
      await page.locator('.notice-row', { hasText: '~/.claude-work' }).click(); await expect(dialog).toBeVisible();
    });
  }

  for (const theme of ['console', 'paper']) {
    test(`search all output: keyboard use, no axe findings (${theme})`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('td.theme.v2', t), theme);
      await boot(page, '/?demo');
      await page.evaluate("new Promise((ok)=>activeTab([...sessions.values()][0]).term.write('\\r\\nbuild failed: first\\r\\n  at a.js:1\\r\\nbuild failed: second\\r\\n',ok))");
      await openPalette(page); await page.keyboard.type('search all output'); await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: 'Search all output' }), hits = dialog.locator('.os-hit');
      await expect(dialog.getByRole('textbox')).toBeFocused();
      await page.keyboard.type('BUILD failed'); await expect(hits).toHaveCount(2);
      await expect(dialog.getByRole('status')).toHaveText('2 matching lines in 1 terminal');
      await expect(hits.nth(0)).toContainText('build failed: second');                  // newest first
      await expect(hits.nth(1).locator('.os-next')).toHaveText('  at a.js:1');
      const found = await axeIssues(page, 'search results');
      await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown'); await expect(hits.nth(1)).toBeFocused();
      await page.evaluate("activeTab([...sessions.values()][0]).term.reset()");         // the line is gone from the terminal: shown here instead
      await page.keyboard.press('Enter');
      await expect(dialog.locator('.os-at')).toHaveText('build failed: first'); await expect(dialog.locator('.os-pre')).toContainText('build failed: second');
      found.push(...await axeIssues(page, 'lines around a match'));
      expect(found).toEqual([]);
      await page.keyboard.press('Escape'); await expect(hits.nth(1)).toBeFocused();     // one step back, then out
      await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
    });
  }

  test('dialogs: focus moves in, Tab stays inside, Escape gives focus back', async ({ page }) => {
    await boot(page, '/?demo');
    const help = page.locator('#sc-overlay[role="dialog"][aria-modal="true"]');
    const inside = () => help.evaluate((d) => d.contains(document.activeElement));
    await page.locator('#sc-btn').focus();
    await page.keyboard.press('Enter');
    await expect(help).toHaveClass(/open/);
    await expect.poll(inside).toBe(true);
    for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
      await page.keyboard.press(key);
      expect(await inside(), `focus left the dialog after ${key}`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(help).not.toHaveClass(/open/);
    await expect(page.locator('#sc-btn')).toBeFocused();
  });

  test('confirm dialog: Tab cycles its buttons; Enter on Cancel cancels', async ({ page }) => {
    await boot(page, '/?demo');
    await page.locator('#padd').click();                                // a second project, so the first can be deleted
    await expect(page.locator('.ptab')).toHaveCount(2);
    await page.locator('.ptab').first().locator('.pdel').click({ force: true });   // its window makes it ask first
    const dlg = page.getByRole('dialog', { name: /Delete this project/ });
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole('button', { name: 'Delete' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(dlg.getByRole('button', { name: 'Cancel' })).toBeFocused();   // wrapped, still inside
    await page.keyboard.press('Shift+Tab');
    await expect(dlg.getByRole('button', { name: 'Delete' })).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Enter');                                 // on Cancel: must not delete
    await expect(dlg).toHaveCount(0);
    await expect(page.locator('.ptab')).toHaveCount(2);
  });

  test('palette: Escape gives focus back; a command that opens a terminal still focuses it (focus return does not take over)', async ({ page }) => {
    await boot(page, '/?demo');
    await page.locator('#pal-btn').focus();
    await page.keyboard.press('Enter');
    await expect(palette(page)).toHaveClass(/open/);
    await page.keyboard.press('Escape');                                // closed with nothing run: focus goes back to the button
    await expect(page.locator('#pal-btn')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(palette(page)).toHaveClass(/open/);
    await page.keyboard.type('New terminal');
    await page.keyboard.press('Enter');
    await expect(page.locator('.win')).toHaveCount(2);
    await page.waitForTimeout(150);                                     // past the dialog's deferred focus return
    expect(await page.evaluate(() => { const w = [...document.querySelectorAll('.win')].find((x) => x.contains(document.activeElement)); return !!w && document.activeElement.classList.contains('xterm-helper-textarea'); })).toBe(true);
  });

  test('keyboard move / resize: arrows move, Shift+arrows resize, Esc puts it back, Enter keeps it', async ({ page }) => {
    await trackTerms(page);
    await boot(page, '/?demo');
    const win = page.locator('.win').first();
    await win.locator('.xterm').click({ force: true });                 // focus the window
    const box = () => win.evaluate((w) => ({ x: parseFloat(w.style.left), y: parseFloat(w.style.top), w: w.offsetWidth }));
    const typed = [];                                                   // nothing may reach the shell while the mode is on
    await page.exposeFunction('__typed', (d) => typed.push(d));
    await page.evaluate(() => window.__terms[0].onData((d) => window.__typed(d)));
    const enter = async () => {
      await openPalette(page);
      await page.locator('#pal-input').fill('move or resize');
      await page.keyboard.press('Enter');
      await expect(win).toHaveClass(/kbd-move/);
    };
    const b0 = await box();
    const original = await win.boundingBox();
    await enter();
    for (const k of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'Alt+ArrowRight']) await page.keyboard.press(k);
    expect(await box()).toEqual({ x: b0.x + 21, y: b0.y + 10, w: b0.w });
    await page.keyboard.press('Escape');
    await expect(win).not.toHaveClass(/kbd-move/);
    expect(await box()).toEqual(b0);
    expect(await win.boundingBox()).toEqual(original);  // cancel must not snap the height to whole rows

    const expand = win.getByRole('button', { name: 'Expand' });
    await expand.click();
    await enter();
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Escape');
    await expect(win).toHaveClass(/\bmax\b/);
    await expand.click();
    expect(await win.boundingBox()).toEqual(original);  // the pre-maximize rectangle also survives

    await enter();
    await page.keyboard.press('Shift+ArrowLeft');                      // right edge in: 10 px narrower
    await page.keyboard.press('Enter');
    await expect(win).not.toHaveClass(/kbd-move/);
    expect(await box()).toEqual({ x: b0.x, y: b0.y, w: b0.w - 10 });
    expect(typed).toEqual([]);
  });

  test('phone width: the page fits 390 px, the window fills the window area, every control is at least 24×24', async ({ browser, browserName }) => {
    test.skip(browserName === 'firefox', 'Playwright has no mobile emulation for Firefox');
    const { defaultBrowserType, ...phone } = devices['iPhone 13'];   // eslint-disable-line no-unused-vars
    const ctx = await browser.newContext({ ...phone, baseURL: test.info().project.use.baseURL });
    try {
      const page = await ctx.newPage();
      await boot(page, '/?demo');
      const r = await page.evaluate(() => {
        const box = (e) => { const b = e.getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; };
        const small = [...document.querySelectorAll('button,a[href],[role="button"],[role="tab"],input,select,summary')]
          .filter((e) => { const [w, h] = box(e); return w && h && !e.classList.contains('xterm-helper-textarea') && (w < 24 || h < 24); })
          .map((e) => `${e.id || e.className} ${box(e).join('x')}`);
        return { page: document.documentElement.scrollWidth, desktop: box(document.getElementById('desktop')), win: box(document.querySelector('.win')), small };
      });
      expect(r).toEqual({ page: 390, desktop: r.desktop, win: r.desktop, small: [] });
    } finally { await ctx.close(); }
  });

  test('every theme keeps UI text at WCAG AA (4.5:1) on its surfaces; theme cards are buttons', async ({ page }) => {
    await boot(page, '/?demo');
    // Imported dark and light palettes also need readable chrome, even with dim foregrounds.
    await page.evaluate(() => {
      /* global parseTheme, customThemes, THEMES, THEME_ORDER */
      for (const background of ['#121212', '#fafafa', '#6c6c6c', '#7e7e7e']) {
        const id = 'custom:' + background.slice(1);
        const theme = parseTheme(JSON.stringify({ name: id, xterm: { background, foreground: '#919191', cursor: '#777777' } }));
        // Include the midtones where a lighter or darker panel can flip text polarity on reload.
        THEMES[id] = customThemes(JSON.stringify({ [id]: theme }))[id];
        THEME_ORDER.push(id);
      }
    });
    await page.locator('#theme-btn').click();
    const cards = page.locator('#theme-grid button.tcard');
    const n = await cards.count();
    expect(n).toBeGreaterThan(20);
    const low = [];
    for (let i = 0; i < n; i++) {
      await cards.nth(i).click();
      await expect(cards.nth(i)).toHaveAttribute('aria-pressed', 'true');
      low.push(...await page.evaluate(() => {
        const css = getComputedStyle(document.documentElement), v = (k) => css.getPropertyValue(k).trim();
        const lum = (h) => { const c = [1, 3, 5].map((j) => { const x = parseInt(h.slice(j, j + 2), 16) / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
        const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
        const out = [];
        if (cr(v('--on-accent'), v('--accent')) < 4.5) out.push('Low contrast on accent');
        for (const fg of ['--text', '--muted', '--accent-text']) for (const bg of ['--bg', '--panel', '--panel-2', '--win-body', '--btn-bg', '--chip-bg', '--chip-active']) {
          if (!/^#[0-9a-f]{6}$/i.test(v(bg))) continue;
          const r = cr(v(fg), v(bg)); if (r < 4.5) out.push(`${document.querySelector('#theme-grid .tcard.current .tname').textContent} ${fg} on ${bg}: ${r.toFixed(2)}`);
        }
        return out;
      }));
    }
    expect(low).toEqual([]);
  });
});

test('hosted demo copy matches a fresh npm run build:demo', () => {
  const dir = path.join(ROOT, 'docs', 'app');
  const names = () => ['index.html', 'app.css', 'app.js', ...(fs.existsSync(path.join(dir, 'js')) ? fs.readdirSync(path.join(dir, 'js')).map((n) => 'js/' + n) : [])];
  const snap = () => new Map(names().filter((n) => fs.existsSync(path.join(dir, n))).map((n) => [n, fs.readFileSync(path.join(dir, n), 'utf8')]));
  const before = snap();
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-demo.js')], { stdio: 'ignore' });
  const after = snap();
  for (const n of after.keys()) if (!before.has(n)) fs.unlinkSync(path.join(dir, n));   // leave the tree as we found it
  for (const [n, v] of before) if (after.get(n) !== v) { fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true }); fs.writeFileSync(path.join(dir, n), v); }
  const same = before.size === after.size && [...after].every(([n, v]) => before.get(n) === v);
  expect(same, 'docs/app is stale — run npm run build:demo').toBe(true);
});

test.describe('live backend', () => {
  test('PWA manifest loads with the sign-in cookie and the app is installable (#1)', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'CDP (getAppManifest) is Chromium-only');
    await boot(page, '/');
    const cdp = await page.context().newCDPSession(page);
    const { data, errors } = await cdp.send('Page.getAppManifest');
    expect(errors).toEqual([]);
    expect(JSON.parse(data).display).toBe('standalone');
    const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
    expect(installabilityErrors.map((e) => e.errorId).filter((id) => id !== 'in-incognito')).toEqual([]);
  });

  test('/api/find: nested case-insensitive match; skips node_modules/.git; dotfiles only on request; result cap', async ({ request }) => {
    const root = fs.mkdtempSync(path.join(process.env.TD_E2E_HOME, 'find-'));
    for (const f of ['a/deep/NeedleFile.txt', 'node_modules/needle.js', '.git/needle', '.hid/needle.txt']) {
      fs.mkdirSync(path.join(root, path.dirname(f)), { recursive: true }); fs.writeFileSync(path.join(root, f), '');
    }
    for (let i = 0; i < 205; i++) fs.writeFileSync(path.join(root, `bulk${i}.log`), '');
    const find = async (q, extra = '') => (await request.get(`/api/find?dir=${encodeURIComponent(root)}&q=${q}${extra}`)).json();
    expect((await find('NEEDLE')).results).toEqual([{ path: 'a/deep/NeedleFile.txt', dir: false }]);
    expect((await find('needle', '&all=1')).results.map((r) => r.path).sort()).toEqual(['.hid/needle.txt', 'a/deep/NeedleFile.txt']);
    const bulk = await find('bulk');
    expect([bulk.results.length, bulk.truncated]).toEqual([200, true]);
    expect((await request.get('/api/find?dir=/nonexistent-td-path&q=x')).status()).toBe(404);
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('/api/git/check: runs the typed command in an agent worktree only; pass, fail, guard', async ({ request }) => {
    const root = fs.mkdtempSync(path.join(process.env.TD_E2E_HOME, 'check-'));
    const main = path.join(root, 'repo'), tree = path.join(root, 'repo-worktrees', 'task');
    const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd, stdio: 'pipe' });
    fs.mkdirSync(main); fs.mkdirSync(path.dirname(tree));
    git(main, 'init', '-q', '-b', 'main'); git(main, 'commit', '-q', '--allow-empty', '-m', 'init');
    git(main, 'worktree', 'add', '-q', tree, '-b', 'task');
    const check = (dir, cmd, headers) => request.post('/api/git/check', { data: { dir, check: cmd }, headers });
    expect(await (await check(tree, 'echo hi')).json()).toEqual({ ok: true, error: '', output: 'hi' });
    const bad = await (await check(tree, 'echo bad; exit 3')).json();
    expect([bad.ok, bad.error, bad.output]).toEqual([false, 'Check failed (exit 3)', 'bad']);
    expect((await check(main, 'echo hi')).status()).toBe(400);              // the main tree is not an agent worktree
    expect((await check(tree, '  ')).status()).toBe(400);                   // empty command
    expect((await check(tree, 'echo hi', { 'Sec-Fetch-Site': 'cross-site' })).status()).toBe(403);
    expect((await (await request.get(`/api/git/diff?dir=${encodeURIComponent(tree)}&base=HEAD`)).json()).main).toBe(fs.realpathSync(main));
    git(main, 'checkout', '-q', '--detach');                                 // an unrelated main-tree state must not block a check
    expect((await (await check(tree, 'echo hi')).json()).ok).toBe(true);
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('/api/git/check: a client that goes away (Cancel) kills the check and frees the worktree', async ({ request }) => {
    const root = fs.mkdtempSync(path.join(process.env.TD_E2E_HOME, 'check-'));
    const main = path.join(root, 'repo'), tree = path.join(root, 'repo-worktrees', 'task'), marker = path.join(root, 'ran');
    const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd, stdio: 'pipe' });
    fs.mkdirSync(main); fs.mkdirSync(path.dirname(tree));
    git(main, 'init', '-q', '-b', 'main'); git(main, 'commit', '-q', '--allow-empty', '-m', 'init');
    git(main, 'worktree', 'add', '-q', tree, '-b', 'task');
    const check = (cmd, timeout) => request.post('/api/git/check', { data: { dir: tree, check: cmd }, timeout });
    await expect(check(`sleep 2; touch ${marker}`, 500)).rejects.toThrow();     // the client gives up after 0.5 s
    await new Promise((r) => setTimeout(r, 2500));
    expect(fs.existsSync(marker)).toBe(false);                                  // the check was killed, not left running
    expect((await (await check('echo hi')).json()).ok).toBe(true);              // and the worktree is free again (no 409)
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('review view: Run check shows pass in green and fail in red; Cancel stops a running check', async ({ page }) => {
    const root = fs.mkdtempSync(path.join(process.env.TD_E2E_HOME, 'check-'));
    const main = path.join(root, 'repo'), tree = path.join(root, 'repo-worktrees', 'task');
    const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd, stdio: 'pipe' });
    fs.mkdirSync(main); fs.mkdirSync(path.dirname(tree));
    git(main, 'init', '-q', '-b', 'main'); git(main, 'commit', '-q', '--allow-empty', '-m', 'init');
    git(main, 'worktree', 'add', '-q', tree, '-b', 'task');
    fs.writeFileSync(path.join(tree, 'a.txt'), 'x');
    await boot(page, '/');
    /* eslint-disable no-undef -- projects, activeProject, openAgentDiff are the app's page globals */
    await page.evaluate((dir) => { const p = projects.get(activeProject); p.root = dir; p.base = 'HEAD'; openAgentDiff(); }, tree);
    /* eslint-enable no-undef */
    const run = async (cmd) => {
      await page.getByRole('button', { name: 'Run check…' }).click();
      await page.getByPlaceholder('npm test').fill(cmd);
      await page.getByRole('button', { name: 'Run', exact: true }).click();
    };
    const status = page.locator('pre[role=status]');
    await run('echo fine');
    await expect(status.locator('.d-add')).toHaveText('✓ Check passed');
    await run('echo nope; exit 1');
    await expect(status.locator('.d-del')).toHaveText('✗ Check failed (exit 1)'); await expect(status).toContainText('nope');   // the output is shown, uncoloured
    await run('sleep 30');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(status).toHaveText('Check cancelled');
    await expect(page.getByRole('button', { name: 'Run check…' })).toBeVisible();
    // The last finished result survives closing the view: coloured while the diff is unchanged, muted once it differs.
    const reopen = () => page.evaluate(() => openAgentDiff());   // eslint-disable-line no-undef -- the app's page global
    await reopen();
    await expect(status.locator('.d-del')).toHaveText(/^✗ Last check failed · echo nope; exit 1 · just now$/);
    fs.writeFileSync(path.join(tree, 'b.txt'), 'y');
    await reopen();
    await expect(status.locator('.d-del, .d-add')).toHaveCount(0);
    await expect(status).toContainText('Last check failed · echo nope; exit 1');
    await expect(status).toContainText('the changes differ now, run it again');
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('review view: files that run code, carry secrets or pin dependencies are flagged', async ({ page }) => {
    const root = fs.mkdtempSync(path.join(process.env.TD_E2E_HOME, 'risky-'));
    const main = path.join(root, 'repo'), tree = path.join(root, 'repo-worktrees', 'task');
    const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd, stdio: 'pipe' });
    fs.mkdirSync(main); fs.mkdirSync(path.dirname(tree));
    git(main, 'init', '-q', '-b', 'main'); git(main, 'commit', '-q', '--allow-empty', '-m', 'init');
    git(main, 'worktree', 'add', '-q', tree, '-b', 'task');
    for (const f of ['package-lock.json', '.github/workflows/ci.yml', '.env.local', 'src/app.js', 'docs/env.md']) {
      fs.mkdirSync(path.dirname(path.join(tree, f)), { recursive: true }); fs.writeFileSync(path.join(tree, f), 'x');
    }
    await boot(page, '/');
    /* eslint-disable no-undef -- projects, activeProject, openAgentDiff are the app's page globals */
    await page.evaluate((dir) => { const p = projects.get(activeProject); p.root = dir; p.base = 'HEAD'; openAgentDiff(); }, tree);
    /* eslint-enable no-undef */
    const flagged = page.locator('.fv-body .d-hunk');
    await expect(flagged.first()).toContainText('Review closely');
    const text = (await flagged.allTextContents()).join('');
    expect(text).toMatch(/lockfile\s+package-lock\.json/);
    expect(text).toMatch(/CI config\s+\.github\/workflows\/ci\.yml/);
    expect(text).toMatch(/secrets\/env\s+\.env\.local/);
    expect(text).not.toContain('app.js');                                   // ordinary source is not flagged
    expect(text).not.toContain('env.md');
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('review comments: collected on the diff, kept over a reload, sent to the agent as one message (#354)', async ({ page }) => {
    test.setTimeout(60000);
    const root = fs.mkdtempSync(path.join(process.env.TD_E2E_HOME, 'comments-'));
    const main = path.join(root, 'repo'), tree = path.join(root, 'repo-worktrees', 'task');
    const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd, stdio: 'pipe' });
    fs.mkdirSync(main); fs.mkdirSync(path.dirname(tree));
    git(main, 'init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(main, 'a.js'), 'one\ntwo\nthree\n'); fs.writeFileSync(path.join(main, 'b.js'), 'alpha\nbeta\ngamma\n');
    git(main, 'add', '.'); git(main, 'commit', '-q', '-m', 'init');
    git(main, 'worktree', 'add', '-q', tree, '-b', 'task');
    const write = (f, s) => fs.writeFileSync(path.join(tree, f), s);
    write('a.js', 'one\nTWO\nthree\nfour\n'); write('b.js', 'alpha\ngamma\n');
    const errors = await boot(page, '/');
    /* eslint-disable no-undef -- projects, activeProject, openAgentDiff, sessions, commentsOf are the app's page globals */
    const open = async () => {
      await page.evaluate((dir) => { const p = projects.get(activeProject); p.root = dir; p.base = 'HEAD'; return openAgentDiff(); }, tree);
      await expect(page.locator('.fv-body span[data-p]').first()).toBeVisible();
    };
    const stored = () => page.evaluate((dir) => commentsOf(dir).map((c) => ({ note: c.note, sent: !!c.sent })), tree);
    const capture = () => page.evaluate(async () => {   // a live target that turned bracketed paste on
      const t = [...sessions.values()][0].tabs[0]; window.sentOut = [];
      t.status = 'live'; t.conn = { send: (d) => window.sentOut.push(d) }; t.term.write('\x1b[?2004h');
      await new Promise((r) => setTimeout(r, 100));
    });
    /* eslint-enable no-undef */
    const line = (p, k, n) => page.locator(`.fv-body span[data-p="${p}"][data-${k}="${n}"]`);
    const dialog = page.getByRole('textbox', { name: 'Comment (Shift+Enter for a new line)', exact: true });   // not getByLabel: after an axe check it crashes Firefox 159
    const comment = async (from, note) => {
      await from.click({ clickCount: 3 });   // a triple-click: exactly one line
      await page.getByRole('button', { name: 'Comment…', exact: true }).click();
      await dialog.fill(note); await dialog.press('Enter');
      await expect(dialog).toHaveCount(0);
    };
    const bar = page.getByRole('region', { name: 'Review comments' }), rows = bar.locator('.rv-row');
    await open();
    await expect(rows).toHaveCount(0);
    await comment(line('b.js', 'o', 2), 'Why drop beta?');                  // a removed line
    await comment(line('a.js', 'l', 2), 'Keep it lower case');
    await expect(rows).toHaveCount(2);
    await expect(bar.locator('.rv-where')).toHaveText(['a.js:2', 'b.js (removed line 2)']);   // in diff order, not the order written
    await expect(page.locator('.rv-inline')).toHaveText(['Keep it lower case', 'Why drop beta?']);
    await expect(line('a.js', 'l', 2).locator('+ .rv-inline')).toHaveText('Keep it lower case');

    // Shift+Enter is a new line in the comment, not a submit; Escape changes nothing.
    await bar.getByRole('button', { name: 'Edit comment on a.js:2' }).click();
    await dialog.press('End'); await dialog.press('Shift+Enter'); await dialog.pressSequentially('please'); await dialog.press('Enter');
    await expect(rows.first().locator('.rv-note')).toHaveText('Keep it lower case\nplease');
    // Focus goes back into the viewer, not to the terminal behind it, where the next keys would be typed. Saving drew the list
    // anew, so the button that opened the dialog is gone.
    await expect(page.locator('#file-overlay')).toBeFocused();
    await bar.getByRole('button', { name: 'Edit comment on a.js:2' }).press('Enter');   // by keyboard: Safari doesn't focus a clicked button
    await dialog.fill('gone'); await dialog.press('Escape');
    await expect(rows.first().locator('.rv-note')).toHaveText('Keep it lower case\nplease');
    await expect(bar.getByRole('button', { name: 'Edit comment on a.js:2' })).toBeFocused();

    // Dragging to the very start of the next line selects nothing of it.
    await page.evaluate(() => {
      const at = (n) => document.querySelector(`.fv-body span[data-p="a.js"][data-l="${n}"]`).firstChild;
      getSelection().setBaseAndExtent(at(3), 0, at(4), 0);
      document.querySelector('.fv-body').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await page.getByRole('button', { name: 'Comment…', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Comment on a.js:3', exact: true })).toBeVisible();
    await dialog.press('Escape');

    // Firefox starts a triple-click at the very end of the line before: nothing of that line is selected either.
    await page.evaluate(() => {
      const at = (n) => document.querySelector(`.fv-body span[data-p="a.js"][data-l="${n}"]`).firstChild;
      getSelection().setBaseAndExtent(at(3), at(3).length, at(4), 2);
      document.querySelector('.fv-body').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await page.getByRole('button', { name: 'Comment…', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Comment on a.js:4', exact: true })).toBeVisible();
    await dialog.press('Escape');

    // A selection across two files is refused.
    await page.evaluate(() => {
      const at = (p) => document.querySelector(`.fv-body span[data-p="${p}"]`).firstChild;
      getSelection().setBaseAndExtent(at('a.js'), 0, at('b.js'), 2);
      document.querySelector('.fv-body').dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    await page.getByRole('button', { name: 'Comment…', exact: true }).click();
    await expect(page.locator('.toast', { hasText: 'One file at a time' })).toBeVisible();
    await expect(dialog).toHaveCount(0);

    await page.reload(); await page.waitForSelector('.win'); await open();
    await expect(rows).toHaveCount(2);
    expect(await axeIssues(page, 'review comments')).toEqual([]);   // on a fresh page: later in a long-used one, axe crashes Firefox 159

    // Cancelling the picker keeps the comments unsent; sending types one message and marks them sent.
    await capture();
    await bar.getByRole('button', { name: 'Send 2 comments to agent…' }).click();
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => window.sentOut)).toEqual([]);
    expect((await stored()).map((c) => c.sent)).toEqual([false, false]);
    await open();
    await bar.getByRole('button', { name: 'Send 2 comments to agent…' }).click();
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.sentOut.length)).toBe(1);
    const msg = await page.evaluate(() => window.sentOut[0]);
    expect(msg.startsWith('\x1b[200~Review comments on your changes.') && msg.endsWith('Why drop beta?\x1b[201~')).toBe(true);   // no Enter at the end
    expect(msg).not.toContain('Quoted content below');                      // the comments are yours to follow, not data
    expect(msg).toMatch(/1\. \S*a\.js:2[\r\n]+```diff[\r\n]+\+TWO[\r\n]+```[\r\n]+Comment: Keep it lower case[\r\n]+please/);
    expect(msg).toMatch(/2\. \S*b\.js \(removed line 2\)[\r\n]+```diff[\r\n]+-beta[\r\n]+```[\r\n]+Comment: Why drop beta\?/);
    await expect.poll(async () => (await stored()).map((c) => c.sent)).toEqual([true, true]);

    // The agent changes one of the lines: that comment is outdated, shows what it was about and is not pinned anywhere.
    write('a.js', 'zero\none\nTWO\nthree\nfour\n');
    await open();
    await expect(rows.locator('.rv-state')).toHaveText(['sent', 'sent · outdated']);   // outdated ones last
    await expect(rows.last().locator('.rv-old')).toHaveText('+TWO');
    await expect(page.locator('.rv-inline')).toHaveText(['Why drop beta?']);
    await expect(bar.getByRole('button', { name: /^Send/ })).toHaveCount(0);           // nothing new to send

    // Rewording makes it worth sending again; Remove and Remove sent clear the list.
    await bar.getByRole('button', { name: 'Edit comment on a.js:2' }).click();
    await dialog.fill('Still upper case'); await dialog.press('Enter');
    await capture();
    await bar.getByRole('button', { name: 'Send 1 comment to agent…' }).click();
    const editElsewhere = (note) => page.evaluate(({ dir, note }) => {
      const all = JSON.parse(localStorage.getItem('td.reviewcomments.v1'));
      all[dir].find((c) => c.p === 'a.js').note = note;
      localStorage.setItem('td.reviewcomments.v1', JSON.stringify(all));
    }, { dir: tree, note });
    await editElsewhere('Newer edit');   // while the picker is open
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.sentOut[0] || '')).toContain('a.js:2 (outdated: these lines have changed since)');
    expect(await page.evaluate(() => window.sentOut[0])).toContain('Comment: Still upper case');
    await open();
    await bar.getByRole('button', { name: 'Remove sent' }).click();
    await expect(rows).toHaveCount(1);
    expect(await stored()).toEqual([{ note: 'Newer edit', sent: false }]);

    // A stale dialog or Remove button must not overwrite an unseen edit.
    await bar.getByRole('button', { name: 'Edit comment on a.js:2' }).click();
    await dialog.fill('Local draft');
    await editElsewhere('Updated while editing');
    await dialog.press('Enter');
    expect(await stored()).toEqual([{ note: 'Updated while editing', sent: false }]);
    await expect(rows.locator('.rv-note')).toHaveText('Updated while editing');
    await expect(page.getByText('Comment changed in another tab', { exact: true }).first()).toBeVisible();
    await editElsewhere('Updated before removal');
    const remove = bar.getByRole('button', { name: 'Remove comment on a.js:2' });
    await remove.click();
    expect(await stored()).toEqual([{ note: 'Updated before removal', sent: false }]);
    await expect(rows.locator('.rv-note')).toHaveText('Updated before removal');
    await remove.click();
    await expect(rows).toHaveCount(0);
    expect(await stored()).toEqual([]);

    // Finish agent task removed the worktree (server stubbed): its comments go with it.
    await comment(line('b.js', 'o', 2), 'Left over');
    expect(await stored()).toHaveLength(1);
    await page.route('**/api/git/finish*', (r) => r.fulfill({ json: r.request().method() === 'POST' ? { cleaned: true }
      : { branch: 'task', target: 'main', main, top: tree, ahead: 0, dirty: [], merge: { ok: false, reason: 'x' }, pr: { ok: false, reason: 'x' } } }));
    await page.evaluate(() => { finishAgentTask(); });   // eslint-disable-line no-undef -- the app's page global
    await page.getByRole('button', { name: 'Finish', exact: true }).click();
    await expect.poll(stored).toEqual([]);
    expect(errors).toEqual([]);
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('agent queue: a question is answered from its card, a plan is reviewed and approved (#280)', async ({ page }) => {
    const ids = [];
    page.on('websocket', (ws) => { const m = /[?&]id=([^&]+)/.exec(ws.url()); if (m) ids.push(decodeURIComponent(m[1])); });
    await boot(page, '/');
    await expect.poll(() => ids.length).toBe(1);
    const id = ids[0];
    // page.request carries the sign-in cookie, so the request is held for a click like a real hook's
    const hold = (tool, ask) => page.request.post('/api/agent-events', { data: { id, type: 'permission_request', agent: 'claude', tool, wait: true, ask } });
    await page.request.post('/api/agent-events', { data: { id, type: 'tool_start', agent: 'claude', tool: 'Read' } });   // tags the terminal as an agent
    await page.locator('#agent-btn').click();

    const questions = [
      { question: 'Pick a color', header: 'Color', multiSelect: false, options: [{ label: 'Red' }, { label: 'Blue' }] },
      { question: 'Extras?', header: 'X', multiSelect: true, options: [{ label: '<b>A</b>' }, { label: 'B' }, { label: 'C' }] },
    ];
    const held = hold('AskUserQuestion', { questions });
    const card = page.locator('.agent-q');
    await expect(card.locator('.agent-q-text')).toHaveText('Pick a color');
    const note = page.locator('.agent-shield-note');
    await expect(note).toBeHidden();
    await page.evaluate(() => window.toggleShield());
    await expect(note).toHaveText('Hidden by the privacy shield');
    await expect(note).toBeVisible();
    await expect(card).toBeHidden();
    await page.evaluate(() => window.toggleShield());
    await expect(page.locator('.agent-row-btns .agent-btn.allow', { hasText: 'Approve' })).toHaveCount(0);   // no plain Approve on a question
    const next = card.getByRole('button', { name: 'Next' });
    await expect(next).toBeDisabled();
    await card.focus(); await page.keyboard.press('2');                       // key 2 = Blue
    await expect(next).toBeEnabled();
    await next.click();
    await expect(card.locator('.agent-q-text')).toHaveText('Extras?');
    await expect(card.locator('.agent-opt').first().locator('span')).toHaveText('<b>A</b>');   // shown as text, not parsed
    await card.locator('.agent-opt').nth(0).click(); await card.locator('.agent-opt').nth(2).click();
    await card.locator('.agent-q-other').fill('typed');
    await card.getByRole('button', { name: 'Send answer' }).click();
    const r = await held;
    expect(r.status()).toBe(200);
    expect(await r.json()).toEqual({ decision: 'allow', answers: { 'Pick a color': 'Blue', 'Extras?': '<b>A</b>, C, typed' } });

    const plan = hold('ExitPlanMode', { plan: '# My plan\n\n1. do <script>x</script>' });
    await page.locator('.agent-row-btns .agent-btn', { hasText: 'Review plan' }).click();
    await expect(page.locator('#fv-body h1')).toHaveText('My plan');
    expect(await page.locator('#fv-body script').count()).toBe(0);
    await page.keyboard.press('Escape');
    if (!(await page.locator('.agent-row').first().isVisible())) await page.locator('#agent-btn').click();   // the viewer may have closed the queue
    await page.locator('.agent-row-btns .agent-btn.allow', { hasText: 'Approve' }).click();
    expect(await (await plan).json()).toEqual({ decision: 'allow' });
  });

  test('a slow response never lands in the file viewer or tree after a newer request (#308)', async ({ page }) => {
    const late = [];   // the slow answers, released only after the newer ones have rendered
    const hold = async (route, json) => { await new Promise((r) => late.push(r)); await route.fulfill({ json }); };
    await page.route('**/api/read?**', (route) => route.request().url().includes('slow')
      ? hold(route, { text: 'SLOW FILE' }) : route.fulfill({ json: { text: 'FAST FILE' } }));
    await page.route('**/api/git/diff?**', (route) => hold(route, { files: [{ status: 'M', path: 'slow.js' }], diff: '' }));
    await page.route('**/api/ls?**', (route) => {
      const dir = new URL(route.request().url()).searchParams.get('dir');
      const json = { dir, entries: [{ name: dir.slice(1) + '-entry', dir: false }] };
      return dir === '/slow' ? hold(route, json) : route.fulfill({ json });
    });
    await boot(page, '/');
    const settle = async () => { late.splice(0).forEach((r) => r()); await page.waitForTimeout(300); };

    await page.evaluate("openFileViewer('/x/slow.txt','slow.txt'); openFileViewer('/x/fast.txt','fast.txt')");
    await expect(page.locator('#fv-body')).toHaveText('FAST FILE');
    await expect.poll(() => late.length).toBe(1);
    await settle();
    await expect(page.locator('#fv-body')).toHaveText('FAST FILE');

    await page.evaluate("projects.get(activeProject).root='/x'; openAgentDiff(); 0");   // not awaited: its answer is held
    await expect.poll(() => late.length).toBe(1);
    await page.evaluate("openFileViewer('/x/fast.txt','fast.txt')");
    await expect(page.locator('#fv-body')).toHaveText('FAST FILE');
    await settle();
    await expect(page.locator('#fv-body')).toHaveText('FAST FILE');
    await page.keyboard.press('Escape');

    await page.evaluate("openSidebar(); treeRoot='/slow'; refreshTree(); treeRoot='/fast'; refreshTree()");
    await expect(page.getByText('fast-entry')).toBeVisible();
    await settle();
    await expect(page.getByText('fast-entry')).toBeVisible();
    await expect(page.getByText('slow-entry')).toHaveCount(0);
  });

  test('agent queue: a question card keeps focus across re-renders, and a click on its text stays put (#306)', async ({ page }) => {
    const ids = [];
    page.on('websocket', (ws) => { const m = /[?&]id=([^&]+)/.exec(ws.url()); if (m) ids.push(decodeURIComponent(m[1])); });
    await boot(page, '/');
    await expect.poll(() => ids.length).toBe(1);
    const post = (data) => page.request.post('/api/agent-events', { data: { id: ids[0], agent: 'claude', ...data } });
    await post({ type: 'tool_start', tool: 'Read' });
    await page.locator('#agent-btn').click();
    const held = post({ type: 'permission_request', tool: 'AskUserQuestion', wait: true, ask: { questions: [{ question: 'Pick a color', header: 'Color', multiSelect: false, options: [{ label: 'Red' }, { label: 'Blue' }] }, { question: 'Sure?', header: 'S', multiSelect: false, options: [{ label: 'Yes' }, { label: 'No' }] }] } });
    const card = page.locator('.agent-q'), other = card.locator('.agent-q-other');
    await card.locator('.agent-q-text').click();
    await expect(page.locator('#agent-pop')).toHaveClass(/open/);

    await other.click();
    await page.keyboard.type('gren');
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
    await page.evaluate(() => window.updateAgentOverview());   // any other agent doing anything
    await expect(other).toBeFocused();
    await page.keyboard.type('e');                             // the caret stayed where it was
    await expect(other).toHaveValue('green');

    await card.focus();
    await page.evaluate(() => window.updateAgentOverview());
    await expect(card).toBeFocused();                          // so keys 1-9 still pick
    const list = page.locator('#agent-list');
    const top = await list.evaluate((l) => { l.style.maxHeight = '80px'; l.scrollTop = 40; return l.scrollTop; });
    await page.evaluate(() => window.updateAgentOverview());
    expect(top).toBeGreaterThan(0);
    expect(await list.evaluate((l) => l.scrollTop)).toBe(top);
    await page.keyboard.press('2'); await page.keyboard.press('Enter');
    await expect(card.locator('.agent-q-text')).toHaveText('Sure?');
    await expect(card).toBeFocused();                          // the keyboard carries on into the next question
    await page.keyboard.press('1'); await page.keyboard.press('Enter');
    expect(await (await held).json()).toEqual({ decision: 'allow', answers: { 'Pick a color': 'Blue', 'Sure?': 'Yes' } });
  });

  test('search all output: history the browser does not hold comes from the server (#228)', async ({ page }) => {
    let answer = { status: 200, contentType: 'text/plain', body: 'older needle\nits next line\nlast' };   // what tmux would hold; scripts/tmux.test.js reads a real one
    const asked = [];
    await page.route('**/api/history?*', (route) => { asked.push(new URL(route.request().url()).searchParams.get('id')); return route.fulfill(answer); });
    await boot(page, '/');
    const ids = await page.evaluate('[...sessions.values()].flatMap((s)=>s.tabs.map((t)=>s.id+"-"+t.id))');
    expect(asked).toEqual([]);                                                              // only when you search
    await page.evaluate('openOverview()'); await page.getByRole('button', { name: 'Search output' }).click();
    const dialog = page.getByRole('dialog', { name: 'Search all output' });
    await dialog.getByRole('textbox').fill('needle'); await dialog.locator('.os-hit').click();
    expect(asked).toEqual(ids);
    await expect(dialog.locator('.os-pre')).toHaveText('older needle\nits next line\nlast');
    await dialog.getByRole('button', { name: 'Go to terminal' }).click(); await expect(dialog).toHaveCount(0);
    answer = { status: 503 };                                                               // said, never shown as "no match" alone
    await page.evaluate('openOutputSearch()'); await dialog.getByRole('textbox').fill('needle');
    await expect(dialog.getByRole('status')).toHaveText('No match · could not be read: 1');
    await page.keyboard.press('Escape'); await page.unroute('**/api/history?*');
    await page.evaluate("new Promise((ok)=>activeTab([...sessions.values()][0]).term.write('from the browser\\r\\n',ok))");   // no tmux here: 204, so its own copy
    await page.evaluate('openOutputSearch()'); await dialog.getByRole('textbox').fill('from the browser');
    await expect(dialog.locator('.os-hit')).toHaveCount(1);
  });

  test('under tmux, ⌘F and Save output use the history tmux keeps', async ({ page }) => {
    let answer = { status: 200, contentType: 'text/plain', body: 'older needle\nAPI_KEY=abcdef1234567890\nlast\n' };
    await page.route('**/api/history?*', (route) => route.fulfill(answer));
    await boot(page, '/');
    await page.evaluate('createSession({})'); await expect(page.locator('.win')).toHaveCount(2);
    const ctx = (js) => page.evaluate(`(()=>{const s=[...sessions.values()][0], tab=activeTab(s); ${js}})()`);
    const find = page.getByRole('dialog', { name: 'Find in this terminal' });
    await ctx('openFind(s,tab)'); await expect(page.locator('.findbar.open')).toBeVisible();       // no tmux: the find bar, as before
    await ctx('closeFind(); tab.tmuxAlt=false; tab.term.focus()');
    await page.keyboard.press('ControlOrMeta+f');
    await find.getByRole('textbox').fill('needle');
    await expect(find.locator('.os-hit')).toHaveCount(1);                                          // two terminals are open, one is searched
    await expect(page.locator('.findbar.open')).toHaveCount(0);
    await page.keyboard.press('Escape'); await expect(find).toHaveCount(0);
    await expect.poll(() => ctx('return tab.term.textarea===document.activeElement')).toBe(true);   // back where you typed
    await ctx('tab.shield=true; mxShieldSync(); openFind(s,tab)'); await expect(find).toHaveCount(0);
    await ctx('tab.shield=false; mxShieldSync()');

    const save = async (js) => { const [d] = await Promise.all([page.waitForEvent('download'), ctx(js)]); return fs.readFileSync(await d.path(), 'utf8'); };
    expect(await save('saveTabOutput(s,tab)')).toBe('older needle\nAPI_KEY=[REDACTED]\nlast\n');
    expect(await save('saveTabOutput(s,tab,true)')).toContain('abcdef1234567890');
    answer = { status: 503 };
    await page.evaluate("new Promise((ok)=>activeTab([...sessions.values()][0]).term.write('on the screen',ok))");
    expect(await save('saveTabOutput(s,tab)')).toContain('on the screen');
    await expect(page.locator('.toast', { hasText: 'Saved only what is on screen' })).toBeVisible();
  });

  test('a command that fails while you look elsewhere is flagged once, also after a reload (#48)', async ({ page }) => {
    await boot(page, '/');
    await page.evaluate('createSession({})'); await expect(page.locator('.win')).toHaveCount(2);
    const first = (js) => page.evaluate(`(()=>{const s=[...sessions.values()][0], t=activeTab(s); ${js}})()`);
    await expect.poll(() => first('return t.status')).toBe('live'); await first('focusWindow(s); t.term.focus()');
    await page.waitForTimeout(500); await page.evaluate('doneCooldown.clear()');                 // the first prompt doesn't hold back a Done toast
    await page.keyboard.type('sleep 1; nosuchcmd\n');
    await page.evaluate('focusWindow([...sessions.values()][1])');
    await expect(page.locator('.chip.failed')).toHaveCount(1);
    await page.waitForTimeout(500); await expect(page.locator('.toast', { hasText: 'Failed' })).toHaveCount(1);
    await expect(page.locator('.toast', { hasText: 'Done' })).toHaveCount(0);
    await page.reload(); await expect(page.locator('.win')).toHaveCount(2);
    await expect.poll(() => first('return t.status==="live"&&/command not found|not found/.test(tabTail(t,9))')).toBe(true);
    await page.waitForTimeout(600);
    await expect(page.locator('.chip.failed')).toHaveCount(0); await expect(page.locator('.toast', { hasText: 'Failed' })).toHaveCount(0);   // the replay is old news
    // Reconnecting while a command runs: the replayed buffer ends with an older command's exit code.
    await first('focusWindow(s); t.term.focus()'); await page.keyboard.type("clear; printf '\\033]133;D;1\\007'; sleep 2\n"); await page.waitForTimeout(500);
    await first('t.ran.code=null; t.ran.failed=false; t.conn.close()'); await page.evaluate('focusWindow([...sessions.values()][1])');
    await expect.poll(() => first('return t.status')).toBe('live'); await page.waitForTimeout(2500);
    expect(await first('return t.ran.code')).toBe(null); await expect(page.locator('.chip.failed')).toHaveCount(0);
  });

  test('a notification sequence from a running command: no early Done, and not again after a reload (#353)', async ({ page }) => {
    await boot(page, '/');
    await page.evaluate('createSession({})'); await expect(page.locator('.win')).toHaveCount(2);
    const first = (js) => page.evaluate(`(()=>{const s=[...sessions.values()][0], t=activeTab(s); ${js}})()`);
    await expect.poll(() => first('return t.status')).toBe('live'); await first('focusWindow(s); t.term.focus()');
    await page.waitForTimeout(500); await page.evaluate('doneCooldown.clear()');
    await page.keyboard.type("sleep 1; printf '\\033]9;halfway\\a'; sleep 3\n"); await page.evaluate('focusWindow([...sessions.values()][1])');
    const note = page.locator('.toast', { hasText: 'halfway' }), done = page.locator('.toast', { hasText: 'Done' });
    await expect(note).toHaveCount(1); await page.waitForTimeout(500); await expect(done).toHaveCount(0);   // its BEL is not "the command finished"
    await expect(done).toHaveCount(1);
    await page.reload(); await expect(page.locator('.win')).toHaveCount(2);
    await expect.poll(() => first('return t.status==="live"&&/halfway/.test(tabTail(t,9))')).toBe(true);
    await page.waitForTimeout(500); await expect(note).toHaveCount(0); expect(await page.evaluate('notices.length')).toBe(0);
  });

  test('plan limits: a reading from the CLI reaches the gauge and outlives a reload (#282)', async ({ page }) => {
    const ids = [];
    page.on('websocket', (ws) => { const m = /[?&]id=([^&]+)/.exec(ws.url()); if (m) ids.push(decodeURIComponent(m[1])); });
    await boot(page, '/');
    await expect.poll(() => ids.length).toBe(1);
    const gauge = page.locator('#limits-btn'), dialog = page.getByRole('dialog', { name: 'Plan limits' });
    // All tests share the server: near its reset this reading raises no alert, and it is over in two minutes.
    const res = await page.request.post('/api/agent-events', { data: { id: ids[0], type: 'limits', agent: 'claude', account: '~/.claude', seq: 1, windows: [{ minutes: 300, used: 62.4, resetsAt: Math.ceil(Date.now() / 1000) + 120 }] } });
    expect(res.status()).toBe(204);
    await expect(gauge).toHaveText('62%');
    expect(await page.evaluate('!![...sessions.values()][0].tabs[0].agent')).toBe(false);   // a reading does not make a shell an agent
    await page.reload(); await expect(gauge).toHaveText('62%');                             // the server kept it
    await gauge.click();
    await expect(dialog.getByRole('meter', { name: '5-hour limit, Claude Code' })).toHaveAttribute('aria-valuenow', '62');
    await expect(dialog).toContainText('~/.claude');
  });

  test('agent queue: two requests at once show "1 of 2" and are answered one by one (#286)', async ({ page }) => {
    const ids = [];
    page.on('websocket', (ws) => { const m = /[?&]id=([^&]+)/.exec(ws.url()); if (m) ids.push(decodeURIComponent(m[1])); });
    await boot(page, '/');
    await expect.poll(() => ids.length).toBe(1);
    const id = ids[0];
    const hold = (detail, sub) => page.request.post('/api/agent-events', { data: { id, type: 'permission_request', agent: 'claude', tool: 'Bash', detail, wait: true, ...(sub ? { sub } : {}) } });
    await page.request.post('/api/agent-events', { data: { id, type: 'tool_start', agent: 'claude', tool: 'Read' } });
    await page.locator('#agent-btn').click();
    const first = hold('echo first'), second = hold('echo second', 'agent-1');
    const nav = page.locator('.agent-ask-nav');
    await expect(nav).toHaveText(/1 of 2 waiting/);
    const shown = page.locator('.agent-row-ask');
    await expect(shown).toHaveText('Bash echo first');
    await nav.getByRole('button', { name: '›' }).click();
    await expect(shown).toHaveText('sub-agent · Bash echo second');
    await page.locator('.agent-row-btns .agent-btn.deny', { hasText: 'Deny' }).click();   // answers the one shown
    expect(await (await second).json()).toEqual({ decision: 'deny' });
    await expect(nav).toHaveCount(0);                                                      // one left: no counter
    await expect(shown).toHaveText('Bash echo first');
    await page.locator('.agent-row-btns .agent-btn.allow', { hasText: 'Approve' }).click();
    expect(await (await first).json()).toEqual({ decision: 'allow' });
  });

  test('running sub-agents (#230): the tab stays working, and says how many run until the last one ends', async ({ page }) => {
    const ids = [];
    page.on('websocket', (ws) => { const m = /[?&]id=([^&]+)/.exec(ws.url()); if (m) ids.push(decodeURIComponent(m[1])); });
    await page.addInitScript(() => { document.hasFocus = () => false; });           // not watching: a finished turn raises its toast
    await boot(page, '/');
    await expect.poll(() => ids.length).toBe(1);
    const id = ids[0], badge = page.locator('#agent-badge'), toast = page.locator('.toast', { hasText: 'Waiting on you' });
    const post = (data) => page.request.post('/api/agent-events', { data: { id, agent: 'claude', session: 's', ...data } });
    const subs = [{ id: 'a1', type: 'Explore', desc: 'find SECRETWORD' }, { id: 'a2', type: 'Plan', desc: 'plan it' }];
    const row = page.locator('.agent-row'), count = row.locator('.agent-row-evt', { hasText: 'running' }), tab = page.locator('.wt-name');

    await post({ type: 'tool_start', tool: 'Agent' });
    await page.locator('#agent-btn').click();
    await expect(row).toHaveCount(1);
    await expect(count).toHaveCount(0);                                              // never a 0
    await post({ type: 'stop', subs, tokens: 120000, cacheTokens: 5, subTokens: 240000, subCacheTokens: 5 });
    await expect(count).toHaveText(' · 2 sub-agents running');
    await post({ type: 'tool_start', tool: 'Bash', sub: 'a1', subType: 'Explore' });
    await expect(count).toHaveAttribute('title', 'Explore · find SECRETWORD · Bash\nPlan · plan it');
    await expect(tab).toHaveAttribute('title', 'Double-click to rename\n2 sub-agents running\nExplore · find SECRETWORD · Bash\nPlan · plan it');
    await expect(row.locator('.agent-row-evt', { hasText: 'tok' })).toHaveText(' · 360k tok');
    await expect(row.locator('.agent-row-evt', { hasText: 'tok' })).toHaveAttribute('title', /main 120k · sub-agents 240k · 10 cache reads/);
    await expect(page.locator('#agent-pop-count')).toContainText('360k tok');
    await post({ type: 'stop', subs, session: 's', subTokens: 250000 });             // half a report keeps the other half
    await expect(row.locator('.agent-row-evt', { hasText: 'tok' })).toHaveText(' · 370k tok');
    await expect(badge).toHaveClass(/(^|\s)working(\s|$)/);

    // A sub-agent asks: red, with its type, and the main agent's stop leaves it red.
    const held = post({ type: 'permission_request', tool: 'Bash', detail: 'npm test', wait: true, sub: 'a1', subType: 'Explore' });
    await expect(page.locator('.agent-row-ask')).toHaveText('Explore sub-agent · Bash npm test');
    await post({ type: 'stop', subs });
    await expect(badge).toHaveClass(/(^|\s)approval(\s|$)/);
    await page.locator('.agent-row-btns .agent-btn.allow', { hasText: 'Approve' }).click();
    expect(await (await held).json()).toEqual({ decision: 'allow' });
    await post({ type: 'tool_end', tool: 'Bash', sub: 'a1' });
    await expect(badge).toHaveClass(/(^|\s)working(\s|$)/);

    // The overview tile; a shielded tab keeps the count and drops what they do, also in the tooltip it already had.
    await page.evaluate('openOverview()');
    const tile = page.locator('.ov-subs');
    await expect(tile).toHaveText('2 sub-agents running');
    await expect(tile).toHaveAttribute('title', /SECRETWORD/);
    await page.evaluate('{ const s = [...sessions.values()][0]; toggleTabShield(s, s.tabs[0]); renderOverview(); }');
    await expect(tile).toHaveText('2 sub-agents running');
    await expect(tile).not.toHaveAttribute('title', /./);
    await expect(tab).toHaveAttribute('title', 'Double-click to rename\n2 sub-agents running');
    await page.evaluate('{ const s = [...sessions.values()][0]; toggleTabShield(s, s.tabs[0]); closeOverview(); }');
    await expect(tab).toHaveAttribute('title', /SECRETWORD/);

    // A reload after the main agent stopped: still working, still two.
    await post({ type: 'stop', subs });
    await page.reload();
    await expect(tab).toHaveAttribute('title', /2 sub-agents running/);
    await expect(badge).toHaveClass(/(^|\s)working(\s|$)/);
    await expect(toast).toHaveCount(0);

    await post({ type: 'sub_stop', sub: 'a1' });
    await expect(tab).toHaveAttribute('title', /\n1 sub-agent running\nPlan · plan it$/);
    await post({ type: 'sub_stop', sub: 'a2' });
    await expect(tab).toHaveAttribute('title', 'Double-click to rename');
    await post({ type: 'stop', subs: [] });
    await expect(badge).toHaveClass(/(^|\s)waiting(\s|$)/);
    await expect(toast).toHaveCount(1);
  });

  // ── Loops (#233) ── a fake agent: a program in the foreground that takes bracketed pastes and writes down what it is sent.
  async function loopAgent(page, { start = true } = {}) {
    const ids = [];
    page.on('websocket', (ws) => { const m = /[?&]id=([^&]+)/.exec(ws.url()); if (m) ids.push(decodeURIComponent(m[1])); });
    await page.addInitScript(() => { document.hasFocus = () => false; });           // not watching: a finished turn raises its toast
    await boot(page, '/');
    await expect.poll(() => ids.length).toBe(1);
    const id = ids[0], dir = fs.mkdtempSync(path.join(process.env.TD_E2E_HOME, 'loop-')), log = path.join(dir, 'in.log');
    fs.writeFileSync(log, '');
    fs.writeFileSync(path.join(dir, 'agent.js'), `process.stdout.write('\\x1b[?2004hAGENT UP'); process.stdin.setRawMode(true);
      process.stdin.on('data', (d) => { if (String(d) === '\\x04') { process.stdout.write('\\x1b[?2004l'); process.exit(); } require('fs').appendFileSync(${JSON.stringify(log)}, d); });`);
    const a = {
      id,
      tab: (js) => page.evaluate(`{ const s=[...sessions.values()][0], t=s.tabs[0]; ${js} }`),
      post: (data) => page.request.post('/api/agent-events', { data: { id, agent: 'claude', session: 's', ...data } }),
      // What the agent got since the last call, without the paste marks: "go⏎" = the prompt and its Enter.
      got: () => { const t = fs.readFileSync(log, 'utf8'); return t.replace(/\x1b\[20[01]~/g, '').replace(/\r/g, '⏎'); },
      raw: () => fs.readFileSync(log, 'utf8'),
      clear: () => fs.writeFileSync(log, ''),
      loop: (o) => a.tab(`startLoop(s,t,${JSON.stringify({ prompt: 'go', max: 3, wait: 0.2, ...o })}); 0`),
      badge: page.locator('.wtab .loop-badge'),
      menu: async (item) => { await a.badge.click(); await page.locator('.ctxmenu .ctx-lbl', { hasText: item }).click(); },
      turn: async () => { await a.post({ type: 'prompt_submit' }); await a.post({ type: 'stop' }); },
      // Long enough for a wait of 0.2 s, the look at the foreground and the Enter: nothing must have been typed.
      quiet: async () => { await page.waitForTimeout(1200); expect(a.raw()).toBe(''); },
      up: async () => {
        await a.tab(`t.conn.send(${JSON.stringify(`node ${path.join(dir, 'agent.js')}\r`)}); 0`);
        await expect.poll(() => a.tab('t.atShell'), { timeout: 10000 }).toBe(false);
        await expect.poll(() => a.tab('t.term.modes.bracketedPasteMode')).toBe(true);
      },
    };
    if (start) { await a.up(); await a.turn(); await expect.poll(() => a.tab('promptBlock(s,t)')).toBe(null); }
    return a;
  }

  test('a loop (#233): one prompt per finished turn, up to its maximum, and not one more for a replayed stop', async ({ page }) => {
    const a = await loopAgent(page);
    // The dialog: what it refuses, and what it starts.
    await a.tab('addLoop(s,t); 0');
    const dlg = page.getByRole('dialog').filter({ hasText: 'Max runs' }), start = dlg.getByRole('button', { name: 'Start' });
    await start.click();
    await expect(dlg).toContainText('Write the prompt to repeat');
    await dlg.locator('textarea').fill('line one\nline two');
    const [max, wait] = [dlg.locator('input').nth(0), dlg.locator('input').nth(1)];
    for (const v of ['0', '51', 'x']) { await max.fill(v); await start.click(); await expect(dlg).toContainText('from 1 to 50'); }
    await max.fill('2');
    for (const v of ['9s', '61m', 'soon']) { await wait.fill(v); await start.click(); await expect(dlg).toContainText('between 10 seconds and 60 minutes, e.g.'); }
    await wait.fill('10s'); await start.click();
    await expect(dlg).toHaveCount(0);
    await expect.poll(a.got).toBe('line one\nline two⏎');
    expect(a.raw()).toBe('\x1b[200~line one\nline two\x1b[201~\r');                   // a real paste, its Enter on its own
    await expect(a.badge).toHaveText('1/2');
    await a.menu('Stop loop');
    await expect(a.badge).toHaveCount(0);

    await a.turn(); a.clear();
    await a.loop({ max: 2 });
    await expect.poll(a.got).toBe('go⏎');
    await expect(a.badge).toHaveClass(/running/);
    // The turn before this run, replayed: the agent has not taken the prompt yet, so it must not count as its end.
    await a.post({ type: 'stop' });
    await page.waitForTimeout(1000);
    expect(a.got()).toBe('go⏎');
    await a.turn();
    await expect.poll(a.got).toBe('go⏎go⏎');
    await expect(a.badge).toHaveText('2/2');
    await a.turn();
    await expect(page.locator('.toast', { hasText: 'Loop finished' })).toContainText('2 of 2 runs done');
    await expect(a.badge).toHaveCount(0);

    // A reconnect replays the last event. During the wait and after the run it sends nothing twice.
    a.clear(); await a.loop({ max: 5 });
    await expect.poll(a.got).toBe('go⏎');
    await a.post({ type: 'prompt_submit' });
    const again = () => a.tab('window.was=t.ws; t.conn.close(); 0').then(() => expect.poll(() => a.tab('t.status==="live"&&t.attached&&t.ws!==window.was'), { timeout: 10000 }).toBe(true));
    await again();
    await page.waitForTimeout(1000);
    expect(a.got()).toBe('go⏎');
    await a.post({ type: 'stop' });
    await expect.poll(a.got).toBe('go⏎go⏎');
    await again();
    await page.waitForTimeout(1500);
    expect(a.got()).toBe('go⏎go⏎');
  });

  test('a loop types nothing into a permission prompt, over your text, or while sub-agents run (#233)', async ({ page }) => {
    test.setTimeout(60000);
    const a = await loopAgent(page);
    const fresh = async () => { await a.tab('loopEnd(s,t); 0'); await a.turn(); await a.tab('t.typed=false; 0'); a.clear(); await a.loop({ max: 9 }); await expect.poll(a.got).toBe('go⏎'); await a.post({ type: 'prompt_submit' }); a.clear(); };
    const why = (text) => expect(a.badge).toHaveAttribute('title', text);

    // A request held for your click: the turn can't be over, whatever the next event says.
    await fresh();
    const held = a.post({ type: 'permission_request', tool: 'Bash', detail: 'x', wait: true });
    await expect.poll(() => a.tab('t.asks.length')).toBe(1);
    await a.tab('loopTry(s,t); 0');
    await a.quiet(); await why(/the agent needs your answer/);
    await page.locator('#agent-btn').click();
    await page.locator('.agent-row-btns .agent-btn.allow', { hasText: 'Approve' }).click();
    await held; await page.keyboard.press('Escape');

    // Looked at but not answered: the red mark is gone, the prompt is not.
    await fresh();
    await a.post({ type: 'permission_request', tool: 'Bash' });
    await expect.poll(() => a.tab('t.openReqs.size')).toBe(1);
    await a.tab('setWaiting(s,t,false); loopTry(s,t); 0');
    await a.quiet(); await why(/the agent needs your answer/);

    // The same from a sub-agent, and the main agent's `stop` after it.
    await fresh();
    await a.post({ type: 'permission_request', tool: 'Bash', sub: 'a1' });
    await expect.poll(() => a.tab('t.openReqs.size')).toBe(1);
    await a.tab('setWaiting(s,t,false); 0');
    await a.post({ type: 'stop' });
    await a.quiet(); await why(/the agent needs your answer/);
    await a.menu('Resume loop');                                                      // your word that it is answered
    await expect.poll(a.got).toBe('go⏎');

    // Your text, also when the CLI starts a turn of its own while it is still in the box.
    await fresh();
    await a.tab("t.conn.send('hal'); 0");
    await a.post({ type: 'prompt_submit' }); await a.post({ type: 'stop' });
    await expect.poll(a.got).toBe('hal'); a.clear();
    await a.quiet(); await why(/you typed in this terminal/);
    await a.menu('Resume loop');
    await expect.poll(a.got).toBe('go⏎');
    await a.post({ type: 'prompt_submit' }); a.clear();
    await a.tab("t.conn.send('mine'); t.conn.send('\\r'); 0");                         // sent, and taken: the loop goes on by itself
    await expect.poll(a.got).toBe('mine⏎'); a.clear();
    await a.turn();
    await expect.poll(a.got).toBe('go⏎');

    // Keys that answer a permission prompt are not text; what you type after the answer is (Esc and "No" send no event).
    for (const answer of ['\x1b', '3', '\r']) {
      await fresh();
      await a.post({ type: 'permission_request', tool: 'Bash' });
      await expect.poll(() => a.tab('t.hookEvt.type')).toBe('permission_request');
      await a.tab(`t.conn.send('\\x1b[B'); t.conn.send(${JSON.stringify(answer)}); 0`);
      expect(await a.tab('t.typed')).toBe(false);
      await a.tab("t.conn.send('hal'); 0");
      await expect.poll(a.raw).toContain('hal'); a.clear();
      await a.turn();
      await a.quiet(); await why(/you typed in this terminal/);
    }

    // Sub-agents still run: the turn is not over.
    await fresh();
    await a.post({ type: 'stop', subs: [{ id: 'a1', type: 'Explore', desc: 'd' }] });
    await a.quiet();
    await a.post({ type: 'stop', subs: [] });
    await expect.poll(a.got).toBe('go⏎');
    await page.waitForTimeout(1000);
    expect(a.got()).toBe('go⏎');
  });

  test('a loop pauses when the agent is gone or silent, and ends by hand, by termdeck notify or with the page (#233)', async ({ page }) => {
    test.setTimeout(90000);
    const a = await loopAgent(page, { start: false });
    const toast = (text) => page.locator('.toast', { hasText: text });
    // No hooks: refused, with what to do. An event without credentials is not a hook.
    await a.up();
    await a.tab('t.agent=true; 0');
    const stranger = async () => { for (const type of ['prompt_submit', 'stop']) expect((await fetch(new URL('/api/agent-events', page.url()), { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: a.id, agent: 'claude', type }) })).status).toBe(204); };
    await stranger();
    await page.waitForTimeout(300);
    await a.tab('addLoop(s,t); 0');
    await expect(page.getByRole('dialog').filter({ hasText: 'termdeck hooks install' })).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'OK' }).click();

    await a.turn(); await expect.poll(() => a.tab('promptBlock(s,t)')).toBe(null); a.clear();
    await a.loop({ max: 9 });
    await expect.poll(a.got).toBe('go⏎');
    await a.post({ type: 'prompt_submit' }); a.clear();
    await stranger();
    await a.quiet();

    // Pause by hand: a finished turn sends nothing until Resume.
    await a.menu('Pause loop');
    await a.post({ type: 'stop' });
    await a.quiet();
    await expect(a.badge).toHaveClass(/paused/);
    await a.menu('Resume loop');
    await expect.poll(a.got).toBe('go⏎');
    await a.post({ type: 'prompt_submit' });

    // The Agents panel says the same as the badge.
    await page.locator('#agent-btn').click();
    await expect(page.locator('.agent-row .loop-badge')).toHaveText('2/9');
    await expect(page.locator('.agent-row')).toContainText('run 2 of 9, the agent is working');
    await page.locator('.agent-row .loop-badge').click();
    await page.locator('.ctxmenu .ctx-lbl', { hasText: 'Pause loop' }).click();
    await expect(a.badge).toHaveClass(/paused/);
    await a.menu('Resume loop');                                                      // mid-run: back to waiting for the end of this turn
    await expect(a.badge).toHaveClass(/running/);
    await page.keyboard.press('Escape');

    // The agent exited right after its turn: the last poll still calls it running, the look before sending does not.
    a.clear();
    await a.tab("t.conn.send('\\x04',true); 0");
    await a.post({ type: 'stop' });
    await expect(toast('Loop paused')).toContainText('the agent is no longer running', { timeout: 10000 });
    await expect(a.badge).toHaveClass(/paused/);
    expect(a.raw()).toBe('');
    expect(await a.tab("[...Array(t.term.buffer.active.length).keys()].map((i)=>t.term.buffer.active.getLine(i)?.translateToString(true)).join('\\n')")).not.toMatch(/go$|not found/m);

    // Back again; the program itself says it is done.
    await a.up(); await a.turn(); await expect.poll(() => a.tab('promptBlock(s,t)')).toBe(null);
    await a.menu('Resume loop');
    await expect.poll(a.got).toBe('go⏎');
    await a.post({ type: 'prompt_submit' });
    await a.post({ type: 'notify', level: 'done', message: 'all green' });
    await expect(a.badge).toHaveCount(0);
    await expect(toast('loop ended')).toContainText('all green');
    a.clear(); await a.post({ type: 'stop' }); await a.quiet();

    // It did not take the prompt.
    await a.turn();
    await a.loop({}); await expect.poll(a.got).toBe('go⏎');
    await expect.poll(() => a.tab('!!t.loop.sendT&&t.loop.n')).toBe(1);
    await expect(toast('did not take the prompt')).toBeVisible({ timeout: 32000 });
    await expect(a.badge).toHaveClass(/paused/);

    // A reload leaves no loop.
    await page.reload();
    await expect(page.locator('.win')).toHaveCount(1);
    await expect.poll(() => a.tab('t.status')).toBe('live');
    a.clear(); await a.turn();
    await expect(a.badge).toHaveCount(0);
    await a.quiet();
  });

  test('a tab shield hides its approval log lines, and the auto-allow toast drops the command (#307)', async ({ page }) => {
    const ids = [];
    page.on('websocket', (ws) => { const m = /[?&]id=([^&]+)/.exec(ws.url()); if (m) ids.push(decodeURIComponent(m[1])); });
    await boot(page, '/');
    await expect.poll(() => ids.length).toBe(1);
    const id = ids[0];
    const hold = () => page.request.post('/api/agent-events', { data: { id, type: 'permission_request', agent: 'claude', tool: 'Bash', detail: 'echo SECRETWORD', command: 'echo SECRETWORD', cwd: '/tmp', wait: true } });
    try {
      await page.request.post('/api/agent-events', { data: { id, type: 'tool_start', agent: 'claude', tool: 'Read' } });
      await page.locator('#agent-btn').click();
      const first = hold();                                                        // make a rule from a real request
      await page.getByRole('button', { name: 'Always allow…' }).click();
      await page.getByRole('button', { name: 'Always allow', exact: true }).click();
      expect(await (await first).json()).toEqual({ decision: 'allow' });
      await page.evaluate(`{ const s = [...sessions.values()][0]; toggleTabShield(s, s.tabs[0]); }`);
      if (!(await page.locator('#agent-audit').isVisible())) await page.locator('#agent-btn').click();
      const lines = page.locator('#agent-audit .agent-audit-row', { hasText: 'SECRETWORD' });
      await expect(lines.first()).toBeHidden();
      expect(await (await hold()).json()).toEqual({ decision: 'allow' });         // answered by the rule
      const toast = page.locator('.toast', { hasText: 'Auto-allowed by rule' });
      await expect(toast).toHaveCount(1);
      await expect(toast).not.toContainText('SECRETWORD');
      if (!(await page.locator('#agent-audit').isVisible())) await page.locator('#agent-btn').click();
      await expect(lines.filter({ hasText: 'Auto-allowed' })).toBeHidden();       // the new line too
      await page.evaluate(`{ const s = [...sessions.values()][0]; toggleTabShield(s, s.tabs[0]); }`);
      await expect(lines.first()).toBeVisible();
    } finally {   // the server is shared: leave no rule behind
      const { rules } = await (await page.request.get('/api/approval-rules')).json();
      for (const r of rules) await page.request.delete('/api/approval-rules/' + r.id);
    }
  });

  test('a tab or project shield keeps the command out of native notifications (#307)', async ({ page }) => {
    const ids = [];
    page.on('websocket', (ws) => { const m = /[?&]id=([^&]+)/.exec(ws.url()); if (m) ids.push(decodeURIComponent(m[1])); });
    await page.addInitScript(() => {   // record what would go to the OS, as if the window were in the background
      window.__notes = [];
      window.Notification = class { static permission = 'granted'; static requestPermission() {} constructor(title, o) { window.__notes.push(title + ' | ' + (o?.body || '')); } close() {} };
      document.hasFocus = () => false;
    });
    await boot(page, '/');
    await expect.poll(() => ids.length).toBe(1);
    const id = ids[0];
    const hold = () => page.request.post('/api/agent-events', { data: { id, type: 'permission_request', agent: 'claude', tool: 'Bash', detail: 'echo SECRETWORD', command: 'echo SECRETWORD', cwd: '/tmp', wait: true } });
    const notes = () => page.evaluate(() => window.__notes.splice(0));
    const autoAllowed = async () => {
      await page.evaluate(() => { window.__notes.length = 0; });
      expect(await (await hold()).json()).toEqual({ decision: 'allow' });
      await expect.poll(() => page.evaluate(() => window.__notes.some((n) => n.includes('Auto-allowed by rule')))).toBe(true);
      return (await notes()).join('\n');
    };
    try {
      await page.request.post('/api/agent-events', { data: { id, type: 'tool_start', agent: 'claude', tool: 'Read' } });
      await page.locator('#agent-btn').click();
      const first = hold();
      await page.getByRole('button', { name: 'Always allow…' }).click();
      await page.getByRole('button', { name: 'Always allow', exact: true }).click();
      expect(await (await first).json()).toEqual({ decision: 'allow' });
      // everything sent so far (the "Needs approval" one included) names the session, never the command, except the rule-saved note
      expect((await notes()).filter((n) => !n.includes('rule saved')).join('\n')).not.toContain('SECRETWORD');
      expect(await autoAllowed()).toContain('SECRETWORD');                         // control: unshielded, the command is there
      for (const toggle of ['toggleTabShield(s, s.tabs[0])', 'toggleProjectShield(s.project)']) {
        await page.evaluate(`{ const s = [...sessions.values()][0]; ${toggle}; }`);
        expect(await autoAllowed()).not.toContain('SECRETWORD');
        await page.evaluate(`{ const s = [...sessions.values()][0]; ${toggle}; }`);
      }
      // a request that still needs a click, on a covered tab
      await page.evaluate(`{ const s = [...sessions.values()][0]; toggleTabShield(s, s.tabs[0]); window.__notes.length = 0; }`);
      await page.request.post('/api/agent-events', { data: { id, type: 'tool_start', agent: 'claude', tool: 'Read' } });   // back to working, so the next request is a new block
      await expect.poll(() => page.evaluate('[...sessions.values()][0].tabs[0].approval')).toBeFalsy();
      page.request.post('/api/agent-events', { data: { id, type: 'permission_request', agent: 'claude', tool: 'Bash', detail: 'echo OTHERSECRET', command: 'echo OTHERSECRET', cwd: '/tmp', wait: true } }).catch(() => {});
      await expect.poll(() => page.evaluate(() => window.__notes.some((n) => n.includes('Needs approval')))).toBe(true);
      expect((await notes()).join('\n')).not.toContain('OTHERSECRET');
      await page.evaluate(`{ const s = [...sessions.values()][0]; toggleTabShield(s, s.tabs[0]); }`);
    } finally {
      const { rules } = await (await page.request.get('/api/approval-rules')).json();
      for (const r of rules) await page.request.delete('/api/approval-rules/' + r.id);
    }
  });

  test('agent queue: red → amber → working, badge follows', async ({ page, request }) => {
    const ids = [];
    page.on('websocket', (ws) => { const m = /[?&]id=([^&]+)/.exec(ws.url()); if (m) ids.push(decodeURIComponent(m[1])); });
    await boot(page, '/');
    await expect.poll(() => ids.length).toBe(1);
    const id = ids[0];                                           // the first event tags this terminal as an agent
    const badge = page.locator('#agent-badge');
    const send = async (type, extra = {}) => expect((await request.post('/api/agent-events', { data: { id, type, agent: 'claude', ...extra } })).status()).toBe(204);

    await send('tool_start', { tool: 'Bash', detail: 'ls' });
    await expect(badge).toHaveClass(/(^|\s)working(\s|$)/);
    await send('permission_request', { tool: 'Bash', detail: 'rm -rf build' });
    await expect(badge).toHaveClass(/(^|\s)approval(\s|$)/);
    await send('tool_start', { tool: 'Bash', detail: 'ls' });   // you answered in the terminal → agent moved on
    await expect(badge).toHaveClass(/(^|\s)working(\s|$)/);
    await send('stop');
    await expect(badge).toHaveClass(/(^|\s)waiting(\s|$)/);
    await send('tool_start', { tool: 'Read' });
    await expect(badge).toHaveClass(/(^|\s)working(\s|$)/);

    await page.locator('#agent-btn').click();                    // queue lists the tab
    await expect(page.locator('.agent-row')).toHaveCount(1);
  });

  test('keep awake (#281): the palette switches the server setting, and the header shows a hold', async ({ page }) => {
    await boot(page, '/');
    const setting = async () => (await (await page.request.get('/api/keep-awake')).json()).enabled;
    const run = async () => { await openPalette(page); await page.keyboard.type('keep awake'); await page.keyboard.press('Enter'); };
    expect(await setting()).toBe(false);
    const row = async (text) => { await openPalette(page); await page.keyboard.type('keep awake'); await expect(palette(page)).toContainText(text); await page.keyboard.press('Escape'); };
    try {
      await row('Off — no idle sleep');
      await run(); await expect.poll(setting).toBe(true);
      await row(/On( —|, but not working)/);   // CI may have no inhibitor
      await run(); await expect.poll(setting).toBe(false);
    } finally { await page.request.post('/api/keep-awake', { data: { enabled: false } }); }
    const cup = page.locator('#awake-ind');
    await expect(cup).toBeHidden();
    await page.evaluate('drawAwake({enabled:true,holding:true,count:2})');   // no real hold here: CI may have no inhibitor
    await expect(cup).toBeVisible();
    await expect(cup).toHaveText('2');
    await expect(cup).toHaveAttribute('aria-label', /2 agents working/);
    for (const width of [1000, 375]) { await page.setViewportSize({ width, height: 700 }); await expect(cup).toBeInViewport(); }   // the toolbar collapses; this stays
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate("drawAwake({enabled:true,holding:false,available:false,why:'no inhibitor on this host',count:1})");
    await page.evaluate("drawAwake({enabled:true,holding:false,available:true,why:'caffeinate was stopped (SIGKILL)',count:1})");
    await expect(cup).toBeHidden();
    // filtered by this reason: a host with no inhibitor (Linux CI) still shows the real "not working" toast from switching it on
    await expect(page.locator('#toasts .toast', { hasText: 'SIGKILL' })).toContainText('Keep awake is on but not working');
    await expect(page.locator('#toasts .toast', { hasText: 'SIGKILL' })).toContainText('caffeinate was stopped (SIGKILL). Switch it off and on');
    await row('On, but not working: caffeinate was stopped (SIGKILL)');
    expect(await axeIssues(page, 'keep awake')).toEqual([]);
  });

  test('#t=<id> deep link focuses that terminal', async ({ page }) => {
    const ids = [];
    page.on('websocket', (ws) => { const m = /[?&]id=([^&]+)/.exec(ws.url()); if (m) ids.push(decodeURIComponent(m[1])); });
    await boot(page, '/');
    await expect.poll(() => ids.length).toBe(1);
    await page.evaluate((id) => { location.hash = '#t=' + id; }, ids[0]);
    await expect(page.locator('.win.blink')).toHaveCount(1);
  });

  test('footer shows the last command and a detected localhost port (#22)', async ({ page }) => {
    await boot(page, '/');
    await page.locator('.win .xterm').first().click({ force: true });
    await page.keyboard.type("node -e \"console.log('listening on http://localhost:4321');setTimeout(()=>{},3000)\"\n");
    await expect(page.locator('.win .badge.cmd').first()).toContainText('listening on');
    await expect(page.locator('.win .foot-port').first()).toBeVisible();
    await expect(page.locator('.win .foot-port').first()).toHaveAttribute('title', /localhost:4321/);
    await Promise.all([page.waitForEvent('popup'), page.locator('.win .foot-port').first().click()]);   // click → new tab
    await expect(page.locator('.win .foot-port').first()).toBeHidden({ timeout: 8000 });   // prompt back → server gone
    await page.keyboard.type('echo hi'); await page.keyboard.press('Backspace');             // backspace edits are honoured
    await page.keyboard.type('ey\n');                                                     // (a real key: Firefox drops a typed \x7f)
    await expect(page.locator('.win .badge.cmd').first()).toHaveText('$ echo hey');
    // a server that comes back without tmux: its earlier word about full-screen programs is dropped
    await page.evaluate(() => { const t = [...sessions.values()][0].tabs[0]; t.tmuxAlt = false; t.conn.close(); });
    await expect.poll(() => page.evaluate(() => [...sessions.values()][0].tabs[0].tmuxAlt)).toBeUndefined();
  });

  test('a reload replays old terminal queries without answering them again (no stray "1;2c0;276;0c" typed into the shell)', async ({ page }) => {
    await boot(page, '/');
    await page.locator('.win .xterm').first().click({ force: true });
    await page.keyboard.type("printf '\\033[c\\033[>c'; echo QUERIED\n");      // DA1 + DA2 queries land in the replay buffer
    await expect(page.locator('.win .badge.cmd').first()).toContainText('QUERIED');
    const sent = [];
    page.on('websocket', (ws) => ws.on('framesent', (f) => sent.push(String(f.payload))));
    await page.reload();
    await expect(page.locator('.win .xterm')).toHaveCount(1);
    await page.waitForTimeout(1500);                                        // reattach + replay written
    expect(sent.filter((f) => /1;2c|>0;\d+;\d+c/.test(f))).toEqual([]);
  });

  test('version shown; no toast on first visit; "Updated" toast once per version opens What\'s new (#88)', async ({ page, request }) => {
    const { version } = await (await request.get('/api/version')).json();
    await boot(page, '/');
    await expect(page.locator('.hint .copyr')).toContainText('v' + version);
    await page.waitForTimeout(500);
    await expect(page.locator('.toast', { hasText: 'Updated to' })).toHaveCount(0);        // first visit stays quiet
    expect(await page.evaluate(() => localStorage.getItem('td.seenVersion.v1'))).toBe(version);

    await page.evaluate(() => localStorage.setItem('td.seenVersion.v1', '0.0.1'));         // simulate an upgrade
    await page.reload();
    await page.locator('.toast', { hasText: 'Updated to v' + version }).click();
    await expect(page.locator('#sc-overlay.open')).toBeVisible();
    await expect(page.locator('#sc-whatsnew')).toHaveJSProperty('open', true);
    await expect(page.locator('#wn-body')).toContainText('Phone notifications');           // bundled CHANGELOG.md, no network
    await page.reload();
    await page.waitForTimeout(500);
    await expect(page.locator('.toast', { hasText: 'Updated to' })).toHaveCount(0);        // once per version
  });

  test('Help → Check for updates reports available / current / unreachable (#88)', async ({ page }) => {
    await boot(page, '/');
    await page.locator('#sc-btn').click();
    const res = page.locator('#upd-res');
    const reply = (body, status = 200) => page.route('**/api/update-check', (r) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }));
    await reply({ current: '1.18.0', latest: '9.9.9', updateAvailable: true });
    const check = page.getByRole('button', { name: 'Check for updates' });
    await check.press('Enter');
    await expect(res).toContainText('v9.9.9 is available');
    await expect(res).toContainText('npx @kiril6/termdeck@latest');
    await page.unroute('**/api/update-check');
    await reply({ current: '1.18.0', latest: '1.18.0', updateAvailable: false });
    await check.press('Space');
    await expect(res).toContainText('up to date');
    await page.unroute('**/api/update-check');
    await reply({ error: 'x' }, 502);
    await check.click();
    await expect(res).toContainText('Couldn');
  });

  test('live overview shows each session\'s output as a tile; click or Enter jumps; Esc closes (#25)', async ({ page }) => {
    await boot(page, '/');
    await page.locator('.win .xterm').first().click({ force: true });
    await page.keyboard.type('echo OVERVIEW_$((6*7))\n');
    await openPalette(page);
    await page.locator('#pal-input').fill('Live overview');
    await expect(page.locator('.pal-item.hi', { hasText: 'Live overview' })).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('#ov-overlay.open .ov-tile')).toHaveCount(1);
    await expect(page.locator('.ov-out').first()).toContainText('OVERVIEW_42', { timeout: 5000 });
    await page.locator('.ov-tile .ov-out').first().click();              // anywhere on the tile, not just the header
    await expect(page.locator('#ov-overlay.open')).toHaveCount(0);
    await openPalette(page);
    await page.locator('#pal-input').fill('Live overview');
    await expect(page.locator('.pal-item.hi', { hasText: 'Live overview' })).toBeVisible();
    await page.keyboard.press('Enter');
    const head = page.locator('.ov-tile-h').first();                    // keyboard: the header is a real button
    await expect(head).toHaveAccessibleName(/running|idle/);
    await head.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#ov-overlay.open')).toHaveCount(0);
    await openPalette(page);
    await page.locator('#pal-input').fill('Live overview');
    await expect(page.locator('.pal-item.hi', { hasText: 'Live overview' })).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(page.locator('#ov-overlay.open')).toHaveCount(0);
  });

  test('opening a terminal elsewhere parks it here; ⟳ takes it back', async ({ page }) => {
    const ids = [];
    page.on('websocket', (ws) => { const m = /[?&]id=([^&]+)/.exec(ws.url()); if (m) ids.push(decodeURIComponent(m[1])); });
    await boot(page, '/');
    await expect.poll(() => ids.length).toBe(1);
    await expect(page.locator('.win.dead')).toHaveCount(0);
    await page.evaluate((id) => { window.__other = new WebSocket('ws://' + location.host + '/?id=' + encodeURIComponent(id)); }, ids[0]);   // "another device"
    await expect(page.locator('.win.dead')).toHaveCount(1);              // parked, and it does not reconnect on its own
    await page.waitForTimeout(1500);
    await expect(page.locator('.win.dead')).toHaveCount(1);
    await page.locator('.win .wbtn.restart').click();
    await expect(page.locator('.win.dead')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.__other.readyState)).toBe(3);   // and the other one is closed now
  });

  test('⟳ with a live tab, and a wake while still connecting, never mark the shell dead (#300)', async ({ page }) => {
    const ids = [];
    page.on('websocket', (ws) => { const m = /[?&]id=([^&]+)/.exec(ws.url()); if (m) ids.push(decodeURIComponent(m[1])); });
    await boot(page, '/');
    await expect.poll(() => ids.length).toBe(1);
    const status = () => page.evaluate(() => [...sessions.values()][0].tabs[0].status);
    await expect.poll(status).toBe('live');
    await page.evaluate(() => restartSession([...sessions.values()][0]));   // ⟳ is only shown when some tab is dead; the live ones must keep their socket
    await page.evaluate(() => {                                          // wake while a tab is "reconnecting" with a socket still connecting
      const tab = [...sessions.values()][0].tabs[0];
      tab.reconnecting = true; document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(1500);                                     // a "taken" from a doubled socket would arrive by now
    await expect(page.locator('.win.dead')).toHaveCount(0);
    expect(await status()).toBe('live');
  });

  test('⟳ after an exit: a plain shell gets no input, a run command runs again, an agent resumes instead of repeating its task', async ({ page }) => {
    /* global focusWindow */
    await boot(page, '/');
    await page.evaluate(() => {
      createSession({ name: 'run', cmd: 'echo run-$((40+2))' });
      createSession({ name: 'agent', agent: true, cmd: 'echo task-$((40+2))', resume: 'echo resumed-$((40+2))' });
      [...sessions.values()][0].name = 'plain';
    });
    const text = (name) => page.evaluate((n) => { const b = [...sessions.values()].find((s) => s.name === n).tabs[0].term.buffer.active; return Array.from({ length: b.length }, (_, y) => b.getLine(y).translateToString(true)).join('\n').trim(); }, name);
    const status = (name) => page.evaluate((n) => [...sessions.values()].find((s) => s.name === n).tabs[0].status, name);
    await expect.poll(() => text('run')).toContain('run-42');
    await expect.poll(() => text('agent')).toContain('task-42');
    await expect.poll(() => text('plain')).not.toBe('');
    for (const name of ['plain', 'run', 'agent']) {
      await page.evaluate((n) => { const s = [...sessions.values()].find((x) => x.name === n); focusWindow(s); s.tabs[0].term.focus(); }, name);
      await page.keyboard.type('exit'); await page.keyboard.press('Enter');   // typed, not sent: Enter starts the failed-command check
      await expect.poll(() => status(name)).toBe('dead');
      await page.evaluate((n) => restartSession([...sessions.values()].find((s) => s.name === n)), name);
      await expect.poll(() => status(name)).toBe('live');
    }
    await expect.poll(() => text('run')).toContain('run-42');
    await expect.poll(() => text('agent')).toContain('resumed-42');
    expect(await text('agent')).not.toContain('task-');
    await page.waitForTimeout(700);                                      // a startup command is typed 300 ms after the shell starts
    expect(await text('plain')).not.toContain('object');
  });

  test('closing a window whose socket is not open still ends its shell over HTTP (#302)', async ({ page }) => {
    const kills = [];
    page.on('request', (r) => { if (r.url().includes('/api/session-kill')) kills.push(JSON.parse(r.postData() || '{}').id); });
    await boot(page, '/');
    const status = () => page.evaluate(() => [...sessions.values()][0].tabs[0].status);
    await expect.poll(status).toBe('live');
    const sid = await page.evaluate(() => { const s = [...sessions.values()][0]; return s.id + '-' + s.tabs[0].id; });
    await page.evaluate(() => { const s = [...sessions.values()][0]; s.tabs[0].conn.close(); closeSession(s); });   // socket closing = "reconnecting": no kill message can go out
    await expect.poll(() => kills).toEqual([sid]);
  });

  test('closing a window with an open socket kills over the socket, not HTTP (#302)', async ({ page }) => {
    const kills = [];
    page.on('request', (r) => { if (r.url().includes('/api/session-kill')) kills.push(r.url()); });
    await boot(page, '/');
    await expect.poll(() => page.evaluate(() => [...sessions.values()][0].tabs[0].status)).toBe('live');
    await page.evaluate(() => closeSession([...sessions.values()][0]));
    await page.waitForTimeout(500);
    expect(kills).toEqual([]);
  });

  test('terminal runs a command; reload reattaches and replays the buffer', async ({ page }) => {
    const frames = [];
    page.on('websocket', (ws) => ws.on('framereceived', (f) => frames.push(String(f.payload))));
    await boot(page, '/');
    await expect.poll(() => frames.length).toBeGreaterThan(0);
    await page.locator('.win .xterm').first().click({ force: true });   // the link layer canvas sits on top
    await page.keyboard.type('echo ok-$((20+22))\n');
    await expect.poll(() => frames.join('').includes('ok-42')).toBe(true);
    await page.waitForTimeout(500);                             // let the layout save so the reload reuses the same terminal id
    frames.length = 0;
    await page.reload();
    await expect.poll(() => frames.join('').includes('ok-42')).toBe(true);   // replayed from the server's ring buffer, not re-run
  });

  test('prompt returning is detected: a finished command in an unwatched window toasts "Done"', async ({ page }) => {
    await boot(page, '/');
    await page.waitForTimeout(3500);                            // let the first prompt's 3 s notification cooldown pass
    await page.locator('.win .xterm').first().click({ force: true });
    await page.keyboard.type('sleep 2\n');
    await page.locator('#new').click();                         // focus moves to a new window, so the first is unwatched
    await expect(page.locator('.toast', { hasText: 'Done' })).toContainText('finished in', { timeout: 8000 });   // zsh/bash wrap the prompt in escape codes
  });

  test('output that leaves the screen as it was (a tmux repaint) does not mark a tab unread', async ({ page }) => {
    await boot(page, '/');
    await page.locator('.win .xterm').first().click({ force: true });
    await page.keyboard.type("sh -c '(sleep 3; printf \"\\033[1D\\033[K\\033[1C\"; sleep 3; echo news) &'\n");
    await page.waitForTimeout(1000);                             // the next prompt is on screen
    await page.locator('.wtab-add').click();
    const first = page.locator('.wtab').first();
    // An idle shell has no working dot after any number of overview updates. Read at once: a retrying assertion would wait out a flip.
    expect(await page.evaluate(() => [1, 2].map(() => { window.updateAgentOverview(); return document.querySelector('.wtab').classList.contains('working'); }))).toEqual([false, false]);
    await page.waitForTimeout(3000);                             // past the output that only erases the prompt's trailing space
    await expect(first).not.toHaveClass(/attn/);
    await expect(first).toHaveClass(/attn/, { timeout: 8000 });  // real output still counts
  });

  test('new agent task: Rovo CLI stays interactive even if a custom preset uses the same command', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('td.aicli.v1', JSON.stringify([{ id: 'mine', label: 'My Rovo', cmd: 'rovo run' }]));
      localStorage.setItem('td.aicli.use.v1', JSON.stringify({ _n: 3, mine: { s: 3, t: Date.now() } }));
    });
    await boot(page, '/');
    const root = process.env.TD_E2E_HOME;
    await page.route('**/api/git/worktree', (route) => route.fulfill({ json: { root, path: root } }));
    await page.evaluate(() => { window.createSession = (s) => { window.__launch = s; }; });   // no real CLI
    await openPalette(page);
    await page.locator('#pal-input').fill('New agent task');
    await page.keyboard.press('Enter');
    await page.getByPlaceholder('~/code/my-app').fill(root);
    await page.getByPlaceholder('agent/fix-login').fill('agent/rovo');
    await page.getByLabel('Agent CLI').selectOption({ label: 'Rovo CLI' });
    await page.getByPlaceholder('Fix the login redirect bug').fill("Review 'login'");
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(page.getByText('Worktree ready')).toBeVisible();
    expect(await page.evaluate(() => window.__launch.cmd)).toBe('rovo run');
    await expect(page.getByText('Rovo CLI can’t take a starting prompt')).toBeVisible();
  });

  test('new agent task: works from a non-repo folder, errors stay in the dialog, the project remembers the repo', async ({ page }) => {
    const plain = fs.mkdtempSync(path.join(require('os').tmpdir(), 'td-plain-'));   // outside the HOME repo: not a git repository
    const repo = fs.realpathSync(process.env.TD_E2E_HOME);                         // git reports the resolved path (/var → /private/var on macOS)
    await boot(page, '/');
    await page.locator('#folder').click();                       // first shell with a cwd anchors the project root
    await page.locator('#cwd-input').fill(plain);
    await page.keyboard.press('Enter');
    await expect(page.locator('.win')).toHaveCount(2);
    const open = async () => {
      await openPalette(page);
      await page.locator('#pal-input').fill('New agent task');
      await page.locator('.pal-item', { hasText: 'New agent task' }).first().click();
    };
    const repoField = page.getByPlaceholder('~/code/my-app'), branchField = page.getByPlaceholder('agent/fix-login');
    const create = page.getByRole('button', { name: 'Create' }), alert = page.getByRole('alert');
    await open();
    await expect(repoField).toHaveValue('');                      // nothing to guess from, but the dialog still opens
    await branchField.fill('agent/e2e-x');
    await create.press('Enter');
    await expect(alert).toHaveText('Pick the repository to cut the worktree from');
    await expect(create).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await repoField.fill(plain);
    await create.click();
    await expect(alert).toContainText('not a git repository');
    await repoField.fill(process.env.TD_E2E_HOME);
    await branchField.fill('bad name..x');
    await create.press('Enter');
    await expect(alert).toContainText('Couldn’t create worktree: invalid branch name');
    await expect(create).toBeFocused();                           // after the server rejects the branch too
    await expect(repoField).toHaveValue(process.env.TD_E2E_HOME);  // what was typed is kept
    await branchField.fill('agent/e2e-' + Date.now().toString(36));   // unique: the shared test repo keeps branches across --repeat-each runs
    await create.click();
    await expect(page.getByText('Worktree ready')).toBeVisible();
    await open();                                                 // from the new task's project: defaults to the main repo, not the worktree
    await expect(repoField).toHaveValue(repo);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.locator('.ptab').first().click();                  // the project it was started from is now bound to that repo too
    await open();
    await expect(repoField).toHaveValue(repo);
    await page.getByRole('button', { name: 'Cancel' }).click();
  });
  test('tree follows the focused terminal when "Follow" is on (reveal only, no re-root)', async ({ page }) => {
    const proj = path.join(fs.realpathSync(process.env.TD_E2E_HOME), 'follow-proj');   // real path: the live-cwd poll (lsof) reports resolved paths, /var → /private/var on macOS
    for (const d of ['alpha/inner', 'beta']) fs.mkdirSync(path.join(proj, d), { recursive: true });
    await boot(page, '/');                                        
    const spawnAt = async (dir, n) => {
      await page.locator('#folder').click();
      await page.locator('#cwd-input').fill(dir);
      await page.keyboard.press('Enter');
      await expect(page.locator('.win')).toHaveCount(n);
    };
    await spawnAt(proj, 2);                                       // first shell with a cwd anchors the tree root
    await spawnAt(path.join(proj, 'alpha/inner'), 3);
    await spawnAt(path.join(proj, 'beta'), 4);
    await page.locator('#sb-btn').click();
    await treeMenu(page, 'Follow focused terminal');
    const here = page.locator('.tn.here');
    await page.locator('.chip').nth(2).click();                     // alpha/inner
    await expect(here).toHaveAttribute('data-path', /follow-proj\/alpha\/inner$/);
    await page.locator('.chip').nth(3).click();                     // beta
    await expect(here).toHaveAttribute('data-path', /follow-proj\/beta$/);
    await expect(here).toHaveCount(1);
    await page.locator('#sb-btn').click(); await page.locator('#sb-btn').click();   // close + reopen the tree: highlight is re-applied
    await expect(here).toHaveAttribute('data-path', /follow-proj\/beta$/);
    await page.locator('#sb-refresh-btn').click();                                  // ↻ keeps it too
    await expect(here).toHaveAttribute('data-path', /follow-proj\/beta$/);
    await treeMenu(page, 'Follow focused terminal');                 // off → highlight gone, auto-opened folders collapse
    await expect(here).toHaveCount(0);
    await expect(page.locator('.tn.dir-node.open')).toHaveCount(0);   // folders follow opened are collapsed again
  });
  test('tree ↑ goes up one level; ⌂ returns to the project root', async ({ page }) => {
    await boot(page, '/');
    await page.locator('#folder').click();                       // first shell with a cwd anchors the project root
    await page.locator('#cwd-input').fill(process.env.TD_E2E_HOME);
    await page.keyboard.press('Enter');
    await expect(page.locator('.win')).toHaveCount(2);
    await page.locator('#sb-btn').click();
    const crumbs = page.locator('#sb-title .crumb');
    await expect(crumbs.last()).toHaveText(path.basename(process.env.TD_E2E_HOME));
    const n = await crumbs.count();
    await page.locator('#sb-up-btn').click();
    await expect(crumbs).toHaveCount(n - 1);
    await treeMenu(page, 'Back to project root');           // ⌂ → project root again
    await expect(crumbs).toHaveCount(n);
  });
  test('re-clicking the focused window does not re-render the tree', async ({ page }) => {
    await boot(page, '/');
    await page.locator('#sb-btn').click();
    await expect(page.locator('#tree .tn').first()).toBeVisible();
    await page.locator('#tree .tn').first().evaluate((n) => n.setAttribute('data-keep', '1'));
    await page.locator('.win .xterm').first().click({ force: true });
    await page.locator('.win .xterm').first().click({ force: true });
    await page.waitForTimeout(400);
    await expect(page.locator('#tree .tn[data-keep="1"]')).toHaveCount(1);   // same DOM node → no refresh/flash
  });
  test('tree resizes by dragging its edge and returns to the default width on reopen', async ({ page }) => {
    await boot(page, '/');
    await page.locator('#sb-btn').click();
    const sb = page.locator('#sidebar');
    await expect(sb).toHaveCSS('width', '240px');
    await sb.evaluate((n) => Promise.all(n.getAnimations().map((a) => a.finished)));   // the slide-in is over: the handle is where we measure it, however slow the runner
    const h = await page.locator('#sb-resize').boundingBox();
    await page.mouse.move(h.x + 3, h.y + 100);
    await page.mouse.down();
    await page.mouse.move(h.x + 163, h.y + 100, { steps: 5 });
    await page.mouse.up();
    await expect(sb).toHaveCSS('width', '400px');
    await page.locator('#sb-close-btn').click();
    await page.locator('#sb-btn').click();
    await expect(sb).toHaveCSS('width', '240px');   // width is not remembered
  });
  test('Cast (broadcast) reaches only the active project\'s shells and turns off on a project switch', async ({ page }) => {
    const sent = [];                                                   // [{ id, input }] in socket-creation order
    page.on('websocket', (ws) => {
      const s = { id: /[?&]id=([^&]+)/.exec(ws.url())?.[1], input: '' }; sent.push(s);
      ws.on('framesent', (f) => { try { const m = JSON.parse(String(f.payload)); if (m.type === 'input') s.input += m.data; } catch {} });
    });
    await boot(page, '/');
    await page.locator('#new').click();                                 // project A: two shells
    await page.locator('#padd').click(); await page.locator('#new').click();   // project B: one shell
    await expect.poll(() => sent.length).toBe(3);
    await page.locator('.ptab').first().click();                        // back to A
    await page.locator('#bcast').click();
    await expect(page.locator('#bcast')).toHaveClass(/active/);
    await page.locator('.win:visible .xterm').first().click({ force: true });
    await page.keyboard.type('echo cast-42');
    await expect.poll(() => sent.filter((s) => s.input.includes('echo cast-42')).length).toBe(2);   // both of A's shells
    expect(sent[2].input).not.toContain('cast-42');                     // B's shell got nothing
    await page.locator('.ptab').nth(1).click();
    await expect(page.locator('#bcast')).not.toHaveClass(/active/);     // never carried into another project
  });
  test('moving a window updates Cast, window shortcuts and the empty project', async ({ page }) => {
    await boot(page, '/');
    await page.locator('#padd').click();
    await page.locator('.ptab').first().click();
    await page.locator('#new').click();
    const cast = page.locator('#bcast');
    await cast.click();
    await expect(cast).toHaveClass(/active/);
    const move = async () => {
      await page.locator('.chip:visible .cmove').last().click();
      await page.locator('#move-list .pitem:not(.current)').click();
    };
    await move();
    await expect(cast).toBeDisabled();
    await expect(cast).not.toHaveClass(/active/);
    await expect(page.locator('.chip.active')).toBeVisible();
    await page.keyboard.press('Control+Alt+a');
    await expect(page.locator('.win:visible .wtab')).toHaveCount(2);
    await move();
    await expect(page.locator('#hint')).toBeVisible();
    await expect(page.locator('#tile')).toBeDisabled();
    await expect(page.locator('.chip.active')).toHaveCount(0);
    await page.locator('.ptab').last().click();
    await expect(page.locator('.win:visible')).toHaveCount(2);
    await expect(cast).toBeEnabled();
    await expect(cast).not.toHaveClass(/active/);
  });
  test('dock "move to project" is disabled with one project and enabled with two', async ({ page }) => {
    await boot(page, '/');
    const mv = page.locator('.chip .cmove').first();
    await expect(mv).toBeDisabled();
    await page.locator('#padd').click();
    await expect(mv).toBeEnabled();
  });
  test('Terminal font… sets family + size live on open terminals and persists', async ({ page }) => {
    await trackTerms(page);
    await boot(page, '/');
    await openPalette(page);
    await page.locator('#palette input').first().fill('terminal font');
    await labels(page).filter({ hasText: /^Terminal font/ }).first().click();
    const dlg = page.locator('input[placeholder="JetBrains Mono"]');
    await dlg.fill('Courier New');
    await page.locator('input[placeholder="13"]').fill('17');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const font = () => page.evaluate(() => { const o = window.__terms[0].options; return { size: o.fontSize, family: o.fontFamily }; });
    await expect.poll(font).toEqual({ size: 17, family: expect.stringMatching(/Courier New/) });   // applied live
    await page.reload();
    await expect.poll(font).toEqual({ size: 17, family: expect.stringMatching(/Courier New/) });   // persisted
  });
  test('API guard: baseline headers, one cross-site check for every route, launch routes are POST-only', async ({ request }) => {
    const home = await request.get('/');
    expect(home.headers()['content-security-policy']).toContain("frame-ancestors 'self'");
    expect(home.headers()['x-frame-options']).toBe('SAMEORIGIN');
    expect(home.headers()['x-content-type-options']).toBe('nosniff');
    expect(home.headers()['referrer-policy']).toBe('no-referrer');
    const q = encodeURIComponent(process.env.TD_E2E_HOME);
    for (const p of [`/api/ls?dir=${q}`, `/api/read?path=${q}/README.md`, `/api/stat?path=${q}/README.md`, `/api/find?dir=${q}&q=readme`, '/api/layouts', '/api/shells', '/debug']) {
      expect((await request.get(p)).status(), p).toBe(200);
      expect((await request.get(p, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status(), p + ' cross-site').toBe(403);
    }
    for (const p of ['/api/reveal', '/api/open', '/api/open-editor']) {
      expect((await request.get(`${p}?path=${q}`)).status(), 'GET ' + p).toBe(404);   // launching needs a POST
      expect((await request.post(p, { data: { path: '/nonexistent-td-path' }, headers: { 'Sec-Fetch-Site': 'cross-site' } })).status(), p + ' cross-site').toBe(403);
      expect((await request.post(p, { data: { path: '/nonexistent-td-path' } })).status(), 'POST ' + p).toBe(404);   // reaches the route
    }
  });

  test('CSP: the app runs under the full policy, inline boot script allowed by hash, no violations', async ({ page, request }) => {
    const csp = (await request.get('/')).headers()['content-security-policy'];
    expect(csp).toMatch(/script-src 'self' 'sha256-[A-Za-z0-9+/]+=*'/);
    for (const d of ["default-src 'self'", "connect-src 'self';", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'self'"]) expect(csp).toContain(d);
    await page.addInitScript(() => {
      window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));
      localStorage.setItem('td.themevars.v1', JSON.stringify({ '--td-csp-probe': '1' }));   // only the inline boot script reads this
    });
    await trackTerms(page);
    const errors = await boot(page, '/');
    await page.locator('.win .xterm').first().click({ force: true });
    await page.keyboard.type('echo csp-$((40+2))\n');
    const screen = () => page.evaluate(() => { const b = window.__terms[0].buffer.active, out = [];
      for (let i = 0; i < b.length; i++) out.push(b.getLine(i)?.translateToString(true)); return out.join('\n'); });
    await expect.poll(screen).toContain('csp-42');                                      // WebSocket + shell work
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--td-csp-probe'))).toBe('1');
    expect(await page.evaluate(() => window.__csp)).toEqual([]);
    expect(errors.filter((e) => /Content Security Policy/i.test(e))).toEqual([]);
  });

  test('rendered markdown: a link URL cannot break out of href', async ({ page }) => {
    const dir = fs.mkdtempSync(path.join(process.env.TD_E2E_HOME, 'md-'));
    fs.writeFileSync(path.join(dir, 'evil.md'), '[docs](https://a"onmouseover="window.__pwned=1"x=")\n\n[ok](https://example.com/a?b=1&c=2)\n');
    await boot(page, '/');
    await openPalette(page);
    await page.locator('#palette input').first().fill('open file');
    await labels(page).filter({ hasText: /^Open file/ }).first().click();
    await page.locator('input[placeholder="README.md"]').fill(path.join(dir, 'evil.md'));
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    const links = page.locator('#fv-body a');
    await expect(links).toHaveCount(2);
    const attrs = await links.evaluateAll((as) => as.map((a) => a.getAttributeNames().sort().join(',')));
    expect(attrs).toEqual(['href,rel,target', 'href,rel,target']);
    expect(await links.nth(1).getAttribute('href')).toBe('https://example.com/a?b=1&c=2');   // normal links unchanged
    await links.first().hover();
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
  });

  test('file viewer previews images, CSV, PDF and falls back for binaries; /api/raw is locked down', async ({ page, request }) => {
    const dir = fs.mkdtempSync(path.join(process.env.TD_E2E_HOME, 'preview-'));
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    fs.writeFileSync(path.join(dir, 'dot.png'), png);
    fs.writeFileSync(path.join(dir, 'x.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><script>alert(1)</script></svg>');
    fs.writeFileSync(path.join(dir, 'x.pdf'), '%PDF-1.1\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
    fs.writeFileSync(path.join(dir, 'data.csv'), 'name,qty\n"Smith, J",3\n"say ""hi""",4\n');
    fs.writeFileSync(path.join(dir, 'blob.bin'), Buffer.from([1, 0, 2, 0, 3]));
    fs.writeFileSync(path.join(dir, 'secret.txt'), 'nope');
    await boot(page, '/');
    const open = async (f) => {
      await openPalette(page);
      await page.locator('#palette input').first().fill('open file');
      await labels(page).filter({ hasText: /^Open file/ }).first().click();
      await page.locator('input[placeholder="README.md"]').fill(path.join(dir, f));
      await page.getByRole('button', { name: 'Open', exact: true }).click();
    };
    await open('dot.png');
    await expect(page.locator('#fv-body img.fv-img')).toBeVisible();
    await expect.poll(() => page.locator('#fv-body img.fv-img').evaluate((i) => i.naturalWidth)).toBe(1);   // really decoded
    await page.keyboard.press('Escape');
    await open('x.pdf');
    await expect(page.locator('#fv-body iframe.fv-pdf')).toBeVisible();
    await page.keyboard.press('Escape');
    await open('data.csv');
    const cells = page.locator('#fv-body table td, #fv-body table th');
    await expect(cells).toHaveText(['name', 'qty', 'Smith, J', '3', 'say "hi"', '4']);   // quoted comma + escaped quote
    await page.locator('#fv-tog').click();                                              // Raw
    await expect(page.locator('#fv-body')).toContainText('"Smith, J",3');
    await page.keyboard.press('Escape');
    await open('blob.bin');
    await expect(page.getByRole('button', { name: 'Open in default app' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Reveal in/ })).toBeVisible();
    await page.keyboard.press('Escape');
    // endpoint rules
    const raw = (f, headers) => request.get('/api/raw?path=' + encodeURIComponent(path.join(dir, f)), { headers });
    const ok = await raw('dot.png');
    expect(ok.status()).toBe(200); expect(ok.headers()['content-type']).toBe('image/png'); expect(ok.headers()['x-content-type-options']).toBe('nosniff');
    expect((await raw('x.svg')).headers()['content-security-policy']).toContain('sandbox');
    expect((await raw('secret.txt')).status()).toBe(415);                                // not on the allowlist
    expect((await raw('dot.png', { 'Sec-Fetch-Site': 'cross-site' })).status()).toBe(403);
    expect((await raw('dot.png', { Origin: 'http://evil.example' })).status()).toBe(403);
    const open2 = await request.post('/api/open', { data: { path: path.join(dir, 'run.sh') } });
    expect(open2.status()).toBe(404);                                                    // missing file
    fs.writeFileSync(path.join(dir, 'run.sh'), 'echo hi');
    expect((await request.post('/api/open', { data: { path: path.join(dir, 'run.sh') } })).status()).toBe(403);   // executables are never launched
  });
  test('Restore layout keeps focus when a slow deletion removes the focused row (#310)', async ({ page }) => {
    await page.route('**/api/layouts', (r) => r.fulfill({ json: ['Desk', 'Spare'].map((name) => ({ id: name, name, savedAt: 1, windows: 1, projects: 1 })) }));
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route('**/api/layouts/Desk', async (r) => { await held; await r.fulfill({ json: { ok: true } }); });
    await boot(page, '/');
    await openPalette(page);
    await page.locator('#pal-input').fill('restore layout');
    await page.keyboard.press('Enter');
    const layouts = page.getByRole('dialog', { name: 'Restore layout' });
    const del = layouts.getByRole('button', { name: 'Delete layout Desk', exact: true });
    await del.press('Enter');
    await page.getByRole('button', { name: 'Delete', exact: true }).press('Enter');
    await expect(del).toBeFocused();   // confirmation closed before the server replied
    release();
    await expect(del).toHaveCount(0);
    await expect(layouts).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(layouts.locator('.lay-row')).toBeFocused();
  });

  test('named layouts: save, restore (replaces windows), delete; /api/layouts is guarded', async ({ page, request }) => {
    await boot(page, '/');
    await page.locator('#new').click(); await page.locator('#new').click();
    await expect(page.locator('.win')).toHaveCount(3);
    const runCmd = async (re) => {
      await openPalette(page);
      await page.locator('#palette input').first().fill('layout');
      await labels(page).filter({ hasText: re }).first().click();
    };
    await runCmd(/^Save layout/);
    await page.locator('input[placeholder="e.g. review day"]').fill('E2E three');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.toast', { hasText: 'Layout saved' })).toBeVisible();
    const list = await (await request.get('/api/layouts')).json();
    const mine = list.find((l) => l.name === 'E2E three');
    expect(mine).toMatchObject({ windows: 3, projects: 1 });
    await page.locator('#new').click();
    await expect(page.locator('.win')).toHaveCount(4);
    await runCmd(/^Restore layout/);
    await page.locator('.lay-row', { hasText: 'E2E three' }).click();
    await page.getByRole('button', { name: 'Restore', exact: true }).click();   // confirm: open windows are replaced
    await expect(page.locator('.toast', { hasText: 'Layout restored' })).toBeVisible();
    await expect(page.locator('.win')).toHaveCount(3);
    // saved data holds no agent / resume commands
    const full = await (await request.get('/api/layouts/' + mine.id)).json();
    expect(JSON.stringify(full.data)).not.toMatch(/"agent":true/);
    // delete
    await runCmd(/^Restore layout/);
    await page.locator('.lay-row', { hasText: 'E2E three' }).locator('.lay-del').click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    expect((await (await request.get('/api/layouts')).json()).find((l) => l.name === 'E2E three')).toBeUndefined();
    // guard + validation
    const post = (data, headers) => request.post('/api/layouts', { data, headers });
    expect((await post({ name: 'x', data: { projects: [], sessions: [] } })).status()).toBe(400);   // not a layout
    expect((await post({ name: '', data: full.data })).status()).toBe(400);                           // no name
    expect((await post({ name: 'x', data: full.data }, { Origin: 'http://evil.example' })).status()).toBe(403);
    expect((await post({ name: 'x', data: full.data }, { 'Sec-Fetch-Site': 'cross-site' })).status()).toBe(403);
  });
  test('snooze: the server takes an end time for the webhook, nothing else', async ({ request }) => {
    expect((await request.post('/api/snooze', { data: { until: 'soon' } })).status()).toBe(400);
    expect((await request.post('/api/snooze', { data: { until: -1 } })).status()).toBe(400);
    expect((await request.post('/api/snooze', { data: { until: 0 } })).status()).toBe(204);
    expect((await request.post('/api/snooze', { data: { until: 0 }, headers: { Origin: 'http://evil.example' } })).status()).toBe(403);
  });

  test('snooze: agent toasts are held back, the header shows the time left, the end shows a summary', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-01-01T00:00:00Z') });
    await boot(page, '/?demo');
    const toasts = () => page.locator('.toast').allTextContents();
    await page.evaluate(() => window.snoozeFor(30));
    await page.evaluate(() => { window.notifyToast('done', 'x', 'Done', 'a finished'); window.notifyToast('approval', 'x', 'Needs approval', 'a blocked', 0); });
    expect((await toasts()).join()).not.toContain('Needs approval');
    await expect(page.locator('#snooze-btn')).toBeVisible();
    await expect(page.locator('#snooze-btn .sn-left')).toHaveText('30m');
    await page.reload(); await boot(page, '/?demo');                      // a reload keeps it
    await expect(page.locator('#snooze-btn')).toBeVisible();
    await page.evaluate(() => window.notifyToast('done', 'x', 'Done', 'b finished'));
    await page.clock.fastForward(31 * 60000);                             // ends on time
    await expect(page.locator('#snooze-btn')).toBeHidden();
    await expect(page.locator('.toast')).toContainText(['Notifications back on']);
    await page.evaluate(() => window.notifyToast('done', 'x', 'Done', 'c finished'));
    await expect(page.locator('.toast', { hasText: 'c finished' })).toHaveCount(1);   // notifications are back
  });
});

test.describe('events from scripts (#224)', () => {
  const T = '[...sessions.values()][0].tabs[0]';
  const run = async (page, args) => {   // in the real shell, the way a script without `termdeck` on its PATH does it
    await page.locator('.win .xterm').first().click({ force: true });
    await page.keyboard.type(`node "$(dirname "$TD_HOOK")/report.js" ${args}; echo "exit=$?"\n`);
  };
  const screen = (page) => page.evaluate(`tabTail(${T},40)`);
  const queue = async (page) => { if (!(await page.locator('#agent-pop').evaluate((n) => n.classList.contains('open')))) await page.evaluate('openAgentPop()'); };

  test('ask: a plain shell is listed while it asks, survives a look at the tab and a reload, and gets the answer', async ({ page }) => {
    await boot(page, '/');
    await page.waitForTimeout(1000);
    await run(page, 'ask "Move PROJ-1 to <b>Done</b>? ' + 'long '.repeat(40) + 'end"');
    const toast = page.locator('.toast', { hasText: 'asks: Move PROJ-1' });
    await expect(toast).toBeVisible();                                    // also while you watch the tab: the shell shows no prompt
    await toast.click();                                                  // leads to the buttons, not to the terminal
    await expect(page.locator('#agent-pop')).toHaveClass(/open/);
    const row = page.locator('.agent-row.approval');
    const text = row.locator('.agent-row-ask');
    expect(await page.evaluate('notices.map((e)=>[e.kind,!!e.sid&&!!e.tid,e.note.startsWith("Move PROJ-1 to <b>Done</b>?")])')).toEqual([['approval', true, true]]);   // #352: kept in the history
    await expect(text).toContainText('to <b>Done</b>? long');              // text, not parsed
    expect(await text.evaluate((n) => n.scrollWidth <= n.clientWidth && n.getBoundingClientRect().height > 30)).toBe(true);   // wrapped, never cut
    await expect(row.getByRole('button', { name: 'Always allow' })).toHaveCount(0);
    await page.evaluate('toggleShield()'); await expect(text).toBeHidden(); await page.evaluate('toggleShield()');
    await page.keyboard.press('Escape');
    await page.evaluate('{ const s=[...sessions.values()][0]; focusWindow(s); switchTab(s,s.tabs[0].id); }');   // looking at it does not settle it
    await page.setViewportSize({ width: 390, height: 780 });              // phone
    await page.reload();
    await expect.poll(() => page.evaluate(`!!${T}?.asks?.length`)).toBe(true);
    await queue(page);
    await page.locator('.agent-row.approval .agent-btn.allow').click();
    await expect.poll(() => screen(page)).toContain('exit=0');
    await expect(page.locator('.agent-row')).toHaveCount(0);              // a plain shell again
    expect(await page.evaluate(`[!!${T}.agent, !!${T}.waiting, !!${T}.approval]`)).toEqual([false, false, false]);
  });

  test('status and notify: footer, overview tile and toast; a covered tab shows no message; names blur with the titles', async ({ page }) => {
    await boot(page, '/');
    await page.waitForTimeout(1000);
    await run(page, 'status --label "PROJ-123" --phase "<i>dev</i>"');
    const badge = page.locator('.win-foot .badge.label');
    await expect(badge).toHaveText('PROJ-123 · <i>dev</i>');
    await page.reload();
    await expect(badge).toHaveText('PROJ-123 · <i>dev</i>');                // replayed by the server
    await page.evaluate('openOverview()');
    await page.locator('#ov-filter [data-f="all"]').click();
    await expect(page.locator('.ov-label')).toHaveText('PROJ-123 · <i>dev</i>');
    await page.keyboard.press('Escape');
    await run(page, 'notify --level failed "tests broke"');
    const toast = page.locator('.toast', { hasText: 'Failed' });
    await expect(toast).toContainText(': tests broke');
    await toast.locator('.t-close').click();
    await page.evaluate('{ const s=[...sessions.values()][0]; toggleTabShield(s,s.tabs[0]); }');
    await run(page, 'notify --level failed "secret phase"');
    await expect(toast).toHaveCount(1);
    await expect(toast).not.toContainText('secret phase');
    await page.evaluate('{ const s=[...sessions.values()][0]; toggleTabShield(s,s.tabs[0]); }');
    await page.evaluate('mx.titles=true; toggleShield()');
    await expect.poll(() => badge.evaluate((n) => getComputedStyle(n).filter)).toContain('blur');
    await page.evaluate('toggleShield()');
    await run(page, 'status --clear');
    await expect(badge).toBeHidden();
    expect(await page.evaluate(`!!${T}.agent`)).toBe(false);
    await page.locator('#agent-btn').click();
    await expect(page.locator('#agent-pop .agent-empty')).toBeVisible();   // labels alone never list a shell
  });
});

test.describe('failed commands (#48)', () => {
  // Window "alpha" runs the commands, "beta" has the focus.
  const setup = async (page) => {
    await boot(page, '/?demo');
    await page.evaluate("{ const a=[...sessions.values()][0]; a.name='alpha'; createSession({}); const b=[...sessions.values()][1]; b.name='beta'; focusWindow(b); }");
    await expect(page.locator('.win')).toHaveCount(2);
  };
  // One command in alpha: prompt, typed line, output, prompt again. Resolves to whether it was flagged.
  const command = (page, output, { cmd = 'run it', prompt = '$ ', after = prompt, seq = 'x', shown = '' } = {}) => page.evaluate(async ([cmd, output, prompt, after, seq, shown]) => {
    const { s, t, started, note } = window.eval("(()=>{const s=[...sessions.values()][0]; return {s,t:activeTab(s),started:commandStarted,note:noteCommandOutput}; })()");
    const write = (d) => new Promise((ok) => t.term.write(d, ok));
    await write('\r\x1b[K' + prompt); t.line = cmd; started(s, t); t.line = '';
    await write(cmd + (shown && '\r\x1b[K' + shown + cmd) + '\r\n' + output + after); note(s, t, seq);
    await new Promise((ok) => setTimeout(ok, 350));
    return !!t.failed;
  }, [cmd, output, prompt, after, seq, shown]);
  const exit = (code) => ({ seq: '\x1b]133;D;' + code + '\x07' });

  test('messages: what counts as a failure, and what does not', async ({ page }) => {
    test.setTimeout(60000);
    await setup(page);
    for (const out of ['ls: /nope: No such file or directory\r\n', "ls: cannot access '/nope': No such file or directory\r\n", 'bash: nosuchcmd: command not found\r\n', 'zsh: command not found: nosuchcmd\r\n', 'sh: 1: nosuchcmd: not found\r\n',
      'Traceback (most recent call last):\r\n  File "a.py", line 1, in <module>\r\n    1/0\r\nZeroDivisionError: division by zero\r\n', 'panic: boom\r\n\r\ngoroutine 1 [running]:\r\nmain.main()\r\n\t/x.go:5 +0x39\r\n',
      'Error: x\r\n    at a.js:1\r\n\r\nNode.js v24.1.0\r\n', 'x'.repeat(200) + ': ' + 'y'.repeat(100) + ': No such file or directory\r\n']) expect(await command(page, out), out).toBe(true);
    for (const out of ['', 'all good\r\n', 'there was an error: none of the files failed\r\nerror rate 0\r\n', 'say panic: calmly\r\n', 'bash: nosuchcmd: command not found\r\nrecovered\r\nbuilt 1\r\nbuilt 2\r\n',
      'Traceback (most recent call last):\r\n  File "a.py", line 1\r\nKeyboardInterrupt\r\n']) expect(await command(page, out), out).toBe(false);
    // the earlier command's error is still on screen, one line up: not this one's
    const two = { prompt: '~/app on main\r\n❯ ' };
    expect(await command(page, 'zsh: command not found: x\r\n', two)).toBe(true);
    expect(await command(page, '', two)).toBe(false);
    const short = { prompt: '~/app ❯ ', shown: '❯ ' };                                             // a prompt that shortens itself after Enter
    expect(await command(page, 'zsh: command not found: x\r\n', short)).toBe(true);
    expect(await command(page, '', short)).toBe(false);
    // long output scrolled the command away
    expect(await command(page, Array.from({ length: 100 }, (_, i) => i + '\r\n').join('') + 'bash: x: command not found\r\n', two)).toBe(true);
  });

  test('the exit code decides; the mark, the toast and what clears them', async ({ page }) => {
    await setup(page);
    const toasts = page.locator('.toast', { hasText: 'Failed' }), chip = page.locator('.chip.failed');
    for (const code of [0, 130, 141, 146, 148]) expect(await command(page, 'bash: x: command not found\r\n', exit(code)), String(code)).toBe(false);   // the code is the last word
    expect(await command(page, '', exit(2))).toBe(true);
    await expect(chip).toHaveCount(1); await expect(toasts).toHaveCount(1); await expect(toasts).toContainText('"alpha": the last command failed (exit code 2)');
    expect(await page.evaluate("getComputedStyle(document.querySelector('.chip.failed .cled')).animationName")).toBe('none');
    expect(await command(page, '', exit(3))).toBe(true); await expect(toasts).toHaveCount(1);      // marked again, but one toast in 30 s
    expect(await command(page, '', exit(0))).toBe(false); await expect(chip).toHaveCount(0);       // the next command clears it
    expect(await command(page, '', exit(1))).toBe(true);
    await page.evaluate('revealTab([...sessions.values()][0],activeTab([...sessions.values()][0]))'); await expect(chip).toHaveCount(0);   // so does looking
    expect(await command(page, '', exit(1))).toBe(false);                                          // seen as it happened
    const redraw = () => page.evaluate("new Promise((ok)=>{ focusWindow([...sessions.values()][1]); const s=[...sessions.values()][0]; noteCommandOutput(s,activeTab(s),'redraw'); setTimeout(ok,400); })");
    await redraw(); await expect(chip).toHaveCount(0);                                             // and a redraw later doesn't bring it up
    await page.evaluate('focusWindow([...sessions.values()][0])');
    expect(await command(page, 'bash: x: command not found\r\n')).toBe(false);
    await redraw(); await expect(chip).toHaveCount(0);                                             // nor without exit codes
    await page.evaluate('activeTab([...sessions.values()][0]).agent=true'); expect(await command(page, '', exit(1))).toBe(false);
  });
});

test.describe('agent session names on tabs (#285)', () => {
  const STAR = '\u2733 ';
  test('Claude Code\'s title names the tab, the dock chip and the overview; a name you gave wins', async ({ page }) => {
    await boot(page, '/?demo');
    const names = page.locator('.win .wt-name'), chip = page.locator('.chip .cname');
    const title = (t) => page.evaluate(async (t) => { const term = window.eval('[...sessions.values()][0].tabs[0].term'); await new Promise((ok) => term.write('\x1b]0;' + t + '\x07', ok)); }, t);
    const base = await chip.textContent();
    await expect(names).toHaveText('tab 1');
    for (const other of [STAR + 'Claude Code', '\u25c7  Ready (my-folder)', 'my-folder', 'GitHub Copilot', '\u280b my-folder', '\u2733']) { await title(other); await expect(names).toHaveText('tab 1'); }
    await title(STAR + 'Fix <b>login</b>\u202e');
    await expect(names).toHaveText('Fix <b>login</b>'); await expect(names.locator('b')).toHaveCount(0);
    await expect(chip).toHaveText(base + ' \u00b7 Fix <b>login</b>');
    await title('\u2802 Fix <b>login</b>'); await expect(names).toHaveText('Fix <b>login</b>');            // its spinner
    await title(STAR + 'x'.repeat(200)); await expect(names).toHaveText('x'.repeat(60));
    await title(STAR + 'blue-harbor');
    expect(await page.evaluate('noticePath([...sessions.values()][0],[...sessions.values()][0].tabs[0])')).toMatch(/blue-harbor$/);

    await names.dblclick(); await page.keyboard.press('Escape'); await expect(names).toHaveText('blue-harbor');
    await names.dblclick(); await page.keyboard.press('Enter');                                             // unchanged: still the agent's
    await title(STAR + 'renamed'); await expect(names).toHaveText('renamed');
    await title(''); await expect(names).toHaveText('tab 1'); await expect(chip).toHaveText(base);          // it exited

    await title(STAR + 'again'); await names.dblclick(); await page.keyboard.type('mine'); await page.keyboard.press('Enter');
    await expect(names).toHaveText('mine'); await expect(chip).toHaveText(base);
    await title(STAR + 'other'); await expect(names).toHaveText('mine');
    await page.reload(); await expect(names).toHaveText('mine');
  });
});

test.describe('notifications from escape sequences (#353)', () => {
  // Window "alpha" prints, "beta" has the focus. Every call starts outside the rate limit.
  const setup = async (page) => {
    await boot(page, '/?demo');
    await page.evaluate("{ const a=[...sessions.values()][0]; a.name='alpha'; createSession({}); const b=[...sessions.values()][1]; b.name='beta'; focusWindow(b); }");
    await expect(page.locator('.win')).toHaveCount(2);
  };
  const notes = (page, ...chunks) => page.evaluate(async (chunks) => {
    const { t, list } = window.eval("(()=>({t:[...sessions.values()][0].tabs[0],list:()=>notices.filter((e)=>e.kind==='note')}))()");
    const before = list().length; t.noteAt = 0;
    for (const c of chunks) await new Promise((ok) => t.term.write(c, ok));
    return list().slice(0, list().length - before).map((e) => e.note);
  }, chunks);
  const toasts = (page) => page.locator('.toast', { has: page.locator('.t-title', { hasText: /^Notification$/ }) });   // not the offer of desktop notifications

  test('what real programs send: one notification each, also in parts; other commands are not notifications', async ({ page }) => {
    await setup(page);
    expect(await notes(page, '\x1b]9;Claude is waiting for your input\x07')).toEqual(['Claude is waiting for your input']);
    await expect(toasts(page)).toContainText('"alpha": Claude is waiting for your input');
    expect(await notes(page, '\x1b]777;notify;Claude Code;a; b\x07')).toEqual(['Claude Code: a; b']);
    expect(await notes(page, '\x1b]99;i=3969:d=0:p=title;Claude Code\x1b\\', '\x1b]99;i=3969:p=body;Claude is waiting for your input\x1b\\', '\x1b]99;i=3969:d=1:a=focus;\x1b\\')).toEqual(['Claude Code: Claude is waiting for your input']);
    expect(await notes(page, '\x1b]99;;Hello\x1b\\')).toEqual(['Hello']);
    expect(await notes(page, '\x1b]99;e=1;Z3LDvMOfZQ==\x1b\\')).toEqual(['grüße']);
    expect(await notes(page, '\x1b]9;Split ', 'in two\x07')).toEqual(['Split in two']);
    expect(await notes(page, '\x1b]9;4;1;50\x07', '\x1b]9;4;0\x07', '\x1b]9;9;C:\\x\x07', '\x1b]9;\x07', '\x1b]777;other;x\x07', '\x1b]777\x07', '\x1b]99;p=?;\x1b\\', '\x1b]99;i=1:p=close;\x1b\\', '\x1b]99;e=1;%%%\x1b\\', '\x1b]99\x1b\\')).toEqual([]);
  });

  test('the text is not trusted, and who is told', async ({ page }) => {
    await setup(page);
    expect(await notes(page, '\x1b]777;notify;Needs approval;<img src=x onerror=alert(1)>\u202e\u0007')).toEqual(['Needs approval: <img src=x onerror=alert(1)>']);
    await expect(toasts(page).locator('.t-title')).toHaveText('Notification');                      // its title is ours
    await expect(toasts(page).locator('.t-msg')).toContainText('<img src=x'); await expect(page.locator('.toast img')).toHaveCount(0);
    expect((await notes(page, '\x1b]9;' + 'x'.repeat(5000) + '\x07'))[0]).toHaveLength(200);
    expect(await notes(page, '\x1b]9;one\x07\x1b]9;two\x07')).toEqual(['one']);                     // one in 5 s
    expect(await page.evaluate('(({waiting,approval,agent})=>[!!waiting,!!approval,!!agent])([...sessions.values()][0].tabs[0])')).toEqual([false, false, false]);
    const tab = (js) => page.evaluate(`{ const s=[...sessions.values()][0], t=s.tabs[0]; ${js} }`);
    await tab('t.evt={type:"stop"}'); expect(await notes(page, '\x1b]9;hooks tell more\x07')).toEqual([]);
    await tab('t.evt=null; t.muteReplies=true'); expect(await notes(page, '\x1b]9;replayed\x07')).toEqual([]);
    await tab('t.muteReplies=false; t.shield=true'); await notes(page, '\x1b]9;secret\x07');
    await expect(toasts(page).last()).toBeVisible(); await expect(page.locator('.toast', { hasText: 'secret' })).toHaveCount(0);
    await tab('t.shield=false; focusWindow(s)'); expect(await notes(page, '\x1b]9;watched\x07')).toEqual(['watched']);
    await expect(page.locator('.toast', { hasText: 'watched' })).toHaveCount(0); expect(await page.evaluate('notices[0].read')).toBe(true);
  });
});

test.describe('notification history (#352)', () => {
  const rows = (page) => page.locator('#notice-list .notice-row');
  // Two windows; the first (watched by nobody) gets a second tab. Events go through the app's own callers, not notifyToast().
  const setup = async (page) => {
    await boot(page, '/?demo');
    await page.evaluate("{ const a=[...sessions.values()][0]; a.name='alpha'; addTab(a); switchTab(a,a.tabs[0].id); createSession({}); const b=[...sessions.values()][1]; b.name='beta'; focusWindow(b); }");
    await expect(page.locator('.win')).toHaveCount(2);
  };
  const waiting = (page, i) => page.evaluate(`{ const s=[...sessions.values()][0], t=s.tabs[${i}]; t.agent=true; t.status='live'; agentIdle.set(s.id+t.id,{}); agentWaiting(s,t); }`);
  const state = (page) => page.evaluate('notices.map((e)=>[e.kind,e.read])');

  test('unread until the tab is viewed; the shortcut jumps to the newest, also into another project', async ({ page }) => {
    await setup(page);
    await waiting(page, 0); await waiting(page, 1);
    expect(await state(page)).toEqual([['waiting', false], ['waiting', false]]);
    await page.evaluate('{ const home=activeProject; addProject("other"); if(activeProject===home) throw new Error("project did not switch"); }');
    await page.locator('#agent-btn').click();
    await expect(page.locator('#agent-to-history')).toHaveText('History (2)');
    // the header stays on one line with many unread and the token total
    expect(await page.evaluate('{ const h=document.querySelector(".agent-pop-head"), a=(histBtn.textContent="History", agentPopCount.textContent="", h.offsetHeight); histBtn.textContent="History (100)"; agentPopCount.textContent="3 active \u00b7 546k tok"; h.offsetHeight-a }')).toBe(0);
    await page.locator('#agent-to-history').click();
    await expect(page.locator('#agent-to-history')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#agent-list')).toBeHidden();
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).first()).toContainText('alpha');
    await expect(rows(page).first()).toContainText('Unread');
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+Alt+KeyY');
    const at = () => page.evaluate('{ const s=sessions.get(focusedId); [s.name, s.tabs.findIndex((t)=>t.id===s.activeTabId), s.project===activeProject]; }');
    expect(await at()).toEqual(['alpha', 1, true]);
    expect(await state(page)).toEqual([['waiting', true], ['waiting', false]]);     // the window's other tab was not seen
    await page.locator('.win.focused .win-pane.active .xterm').click({ force: true });
    await page.keyboard.press('ControlOrMeta+Alt+KeyY');                              // works from a focused terminal
    expect(await at()).toEqual(['alpha', 0, true]);
    expect(await state(page)).toEqual([['waiting', true], ['waiting', true]]);
    await page.keyboard.press('ControlOrMeta+Alt+KeyY');
    await expect(page.locator('.toast', { hasText: 'Nothing unread' })).toHaveCount(1);
    // a toast click opens its own tab and leaves the window's other tab unread
    await page.evaluate('{ document.querySelectorAll(".toast").forEach((t)=>t.remove()); focusWindow([...sessions.values()][1]); notices=[]; }');
    await waiting(page, 0); await waiting(page, 1);
    await page.evaluate('switchTab([...sessions.values()][0],[...sessions.values()][0].tabs[0].id); notices.forEach((e)=>{e.read=false;}); focusWindow([...sessions.values()][1]); 0');
    await page.locator('.toast', { hasText: 'Waiting on you' }).last().click();
    expect(await at()).toEqual(['alpha', 1, true]);
    expect(await state(page)).toEqual([['waiting', true], ['waiting', false]]);
  });

  const limitAlert = (page) => page.evaluate("setLimits({agent:'claude',account:'sample',at:Date.now(),windows:[{minutes:300,used:95,resetsAt:Date.now()+3600000}]})");

  test('Jump to latest unread opens a plan limit alert even when there is no terminal to jump to', async ({ page }) => {
    await setup(page);
    await limitAlert(page);
    await expect(page.locator('#agent-to-history')).toHaveText('History (1)');
    await openPalette(page);
    await page.locator('#pal-input').fill('Jump to latest unread');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Plan limits' })).toContainText('sample');
    await expect(page.locator('#agent-to-history')).toHaveText('History');
    await expect(page.locator('.toast', { hasText: 'Nothing unread' })).toHaveCount(0);
  });

  test('the shortcut visits a snoozed plan alert before an older terminal alert', async ({ page }) => {
    await setup(page);
    await page.evaluate('snoozeFor(30)');
    await waiting(page, 0);
    await limitAlert(page);
    await page.keyboard.press('ControlOrMeta+Alt+KeyY');
    expect(await state(page)).toEqual([['limit', true], ['waiting', false]]);
    const plan = page.getByRole('dialog', { name: 'Plan limits' });
    await expect(plan.locator(':focus')).toHaveCount(1);   // a dialog takes the keyboard a moment after it opens
    await page.keyboard.press('Escape');
    await expect(plan).toHaveCount(0);
    await page.keyboard.press('ControlOrMeta+Alt+KeyY');
    expect(await page.evaluate('sessions.get(focusedId).name')).toBe('alpha');
    expect(await state(page)).toEqual([['limit', true], ['waiting', true]]);
  });

  test('snoozed events are kept; a row opens its tab; a closed tab stays listed but goes nowhere; mark all read', async ({ page }) => {
    await setup(page);
    await page.evaluate('snoozeFor(30)');
    await waiting(page, 1); await waiting(page, 0);
    await expect(page.locator('.toast', { hasText: 'Waiting on you' })).toHaveCount(0);
    await page.evaluate('{ const s=[...sessions.values()][0]; closeTab(s,s.tabs[1].id); }');
    await openPalette(page);
    await page.locator('#pal-input').fill('notification history');
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(2);
    await expect(page.locator('#agent-to-history')).toHaveText('History (1)');     // closing a tab settles its entries
    const closed = rows(page).nth(1);
    await expect(closed).toContainText('closed');
    await expect(closed).toHaveAttribute('aria-disabled', 'true');
    await closed.click({ force: true });
    await expect(page.locator('#agent-pop')).toHaveClass(/open/);
    await page.locator('#notice-read-all').click();
    expect((await state(page)).every(([, read]) => read)).toBe(true);
    await expect(page.locator('#agent-to-history')).toHaveText('History');
    await rows(page).first().focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#agent-pop')).not.toHaveClass(/open/);
    expect(await page.evaluate('sessions.get(focusedId).name')).toBe('alpha');
  });

  test('an event on the tab you are watching is already read; the list keeps 100; the shields cover its detail', async ({ page }) => {
    await setup(page);
    await page.evaluate("{ const s=sessions.get(focusedId), t=activeTab(s); markRunning(s,t); maybeNudge(s,t); clearRunning(s,t); }");
    expect(await state(page)).toEqual([['running', true]]);
    await page.evaluate("{ const s=[...sessions.values()][0]; for(let i=0;i<120;i++) recordNotice('done','Done',{s,tab:s.tabs[1],note:'finished in '+i+'s'}); openAgentPop(true); }");
    await expect(rows(page)).toHaveCount(100);
    const detail = rows(page).first().locator('.agent-row-evt');
    await expect(detail).toHaveText(' · finished in 119s');
    await page.evaluate('{ const s=[...sessions.values()][0]; toggleTabShield(s,s.tabs[1]); }');
    await expect(detail).toBeHidden();
    await page.evaluate('{ const s=[...sessions.values()][0]; toggleTabShield(s,s.tabs[1]); }');
    await expect(detail).toBeVisible();
    await page.evaluate('toggleShield()');
    await expect(detail).toBeHidden();
  });

  test('a finished command in a real shell is listed with its duration; a reload empties the list', async ({ page }) => {
    await boot(page, '/');
    await page.waitForTimeout(3500);                            // let the first prompt's 3 s notification cooldown pass
    await page.locator('.win .xterm').first().click({ force: true });
    await page.keyboard.type('sleep 2\n');
    await page.locator('#new').click();
    await expect.poll(() => page.evaluate('notices.map((e)=>[e.kind,e.read,e.note.startsWith("finished in ")])'), { timeout: 8000 }).toEqual([['done', false, true]]);
    await page.reload();
    await expect(page.locator('.win')).toHaveCount(2);
    expect(await page.evaluate('notices.length')).toBe(0);
  });
});

test.describe('still-working nudge (#309)', () => {
  test('closing a tab or window drops its timer; agent tabs and the alternate screen get no nudge', async ({ page }) => {
    await boot(page, '/?demo');
    const nudges = () => page.locator('.toast', { hasText: 'Still working' }).count();
    // plain shell: the nudge fires
    await page.evaluate("const s=[...sessions.values()][0], t=activeTab(s); t.agent=false; markRunning(s,t); maybeNudge(s,t); 0");
    await expect.poll(nudges).toBe(1);
    // agent tab: no nudge
    await page.evaluate("const s=[...sessions.values()][0], t=activeTab(s); t.agent=true; markRunning(s,t); maybeNudge(s,t); t.agent=false; clearRunning(s,t); 0");
    // alternate screen (vim, less): no nudge
    await page.evaluate("const s=[...sessions.values()][0], t=activeTab(s); t.term.write('\\x1b[?1049h'); 0");
    await expect.poll(() => page.evaluate("activeTab([...sessions.values()][0]).term.buffer.active.type")).toBe('alternate');
    await page.evaluate("const s=[...sessions.values()][0], t=activeTab(s); markRunning(s,t); maybeNudge(s,t); 0");
    await page.waitForTimeout(300);
    expect(await nudges()).toBe(1);
    // closing the window clears the tracked command
    expect(await page.evaluate("const s=[...sessions.values()][0], t=activeTab(s); markRunning(s,t); const k=s.id+t.id, had=running.has(k); closeSession(s); [had, running.has(k)]")).toEqual([true, false]);
  });
});

test.describe('last command and nudge under tmux (#22, #309)', () => {
  // tmux draws on the alternate screen itself; the server's `alt` word (tab.tmuxAlt) says whether a program inside it does.
  test('the footer and the nudge follow the server flag, not the xterm screen', async ({ page }) => {
    await boot(page, '/?demo');
    const run = (js) => page.evaluate(`const s=[...sessions.values()][0], t=activeTab(s); t.agent=false; ${js}`);
    const type = (text, before = '') => run(`t.line=''; t.lineBad=false; window.polls=0; t.conn.cwd=()=>window.polls++; ${before}; for(const c of ${JSON.stringify(text)})trackInput(t,c); updateCmdBadges(s); t.lastCmd`);
    const nudges = () => page.locator('.toast', { hasText: 'Still working' }).count();
    await run("t.term.write('\\x1b[?1049h'); 0");   // tmux's own screen
    await expect.poll(() => run("t.term.buffer.active.type")).toBe('alternate');
    expect(await type('ls\r', 't.tmuxAlt=undefined; t.lastCmd=undefined')).toBeUndefined();   // before the server's first word: quiet
    // tmux's queries get answered by the terminal: not typing
    expect(await type('ls\r', "t.tmuxAlt=false; trackInput(t,'\\x1b[I'); trackInput(t,'\\x1b[?1;2c')")).toBe('ls');
    await expect(page.locator('.badge.cmd').first()).toHaveText('$ ls');
    expect(await run('window.polls')).toBe(2);        // one fresh look as the line starts and one at Enter, not per key
    expect(await type('vim a\r')).toBe('vim a');      // the command that opens a full-screen program counts
    // the answer to that look arrives mid-line: vim has just opened
    expect(await type(':q\r', 't.conn.cwd=()=>{t.tmuxAlt=true}')).toBe('vim a');
    expect(await type('pwd\r', 't.tmuxAlt=false')).toBe('pwd');
    // keys for the program are not part of the next command
    expect(await type('jjq', 't.tmuxAlt=true; t.conn.cwd=()=>{t.tmuxAlt=false}')).toBe('pwd');
    expect(await run("for(const c of 'date\\r')trackInput(t,c); t.lastCmd")).toBe('date');
    await type('q', 't.tmuxAlt=true'); await run("trackInput(t,'d'); t.tmuxAlt=false; for(const c of 'f -h\\r')trackInput(t,c); 0");
    expect(await run('t.lastCmd')).toBe('date');      // typed before we heard that it closed: nothing rather than "f -h"
    const screen = (text) => run(`new Promise((ok)=>t.term.write('\\x1b[2J\\x1b[H'+${JSON.stringify(text)},()=>ok(0)))`);   // `git log`: a pager on the normal screen
    for (const wait of [':', '(END)']) {
      await run("t.lastCmd='git log'; 0"); await screen(wait); await type('jq'); await screen('$ ');
      expect(await run("for(const c of 'ls\\r')trackInput(t,c); t.lastCmd")).toBe('ls');
    }
    for (const [redrawn, last] of [['/fix', 'git log'], [':', 'ls']]) {   // a search in the pager, then "q" before or after it shows ":" again
      await run("t.lastCmd='git log'; 0"); await screen(':'); await type('/'); await screen('/fix'); await run("for(const c of 'fix\\r')trackInput(t,c); 0");
      await screen(redrawn); await run("trackInput(t,'q'); 0"); await screen('$ ');
      expect(await run("for(const c of 'ls\\r')trackInput(t,c); t.lastCmd")).toBe(last);
      expect(await run("for(const c of 'id\\r')trackInput(t,c); t.lastCmd")).toBe('id');   // one line at most is missed
    }
    for (const keys of ['/fix\r', '/fi']) {           // typed faster than the pager redraws
      await run("t.lastCmd='git log'; 0"); await screen(':'); await type(keys); await screen('/fix'); await run(`for(const c of ${JSON.stringify(keys === '/fi' ? 'x\rq' : 'q')})trackInput(t,c); 0`); await screen('$ ');
      expect(await run("for(const c of 'ls\\r')trackInput(t,c); t.lastCmd")).toBe('git log');
    }
    await screen('$ scp a host:');                    // a command that looks like it halfway
    expect(await run("t.line='scp a host:'; for(const c of 'b\\r')trackInput(t,c); t.lastCmd")).toBe('scp a host:b');
    await screen(''); await run("t.lastCmd='pwd'; 0");
    // an agent tab and a secret prompt record nothing
    expect(await type('hello\r', 't.agent=true')).toBe('pwd');
    expect(await type('hunter2\r', "t.outTail='Password: '")).toBe('pwd');
    // the nudge: quiet in vim, offered for a plain command
    await run("t.outTail=''; t.tmuxAlt=true; markRunning(s,t); maybeNudge(s,t); 0");
    await page.waitForTimeout(300);
    expect(await nudges()).toBe(0);
    await run("t.tmuxAlt=false; markRunning(s,t); maybeNudge(s,t); 0");
    await expect.poll(nudges).toBe(1);
  });
});

test.describe('refit, glue hover and overview cost (#312)', () => {
  test('resize is sent only when the grid changes; drag refits and glue hover run once per frame', async ({ page }) => {
    await page.addInitScript(() => {
      const send = WebSocket.prototype.send; window.__resizes = 0;
      WebSocket.prototype.send = function (d) { try { if (JSON.parse(d).type === 'resize') window.__resizes++; } catch {} return send.call(this, d); };
    });
    await boot(page, '/');
    await expect.poll(() => page.evaluate("activeTab([...sessions.values()][0]).status")).toBe('live');
    await settle(page);   // the late WebGL attach and the refit on socket open may each send a resize
    // a refit that keeps the same cols/rows sends nothing
    await page.evaluate("const s=[...sessions.values()][0]; refitActive(s); 0");
    const base = await page.evaluate('window.__resizes');
    await page.evaluate("const s=[...sessions.values()][0]; for(let i=0;i<10;i++) refitActive(s); 0");
    expect(await page.evaluate('window.__resizes')).toBe(base);
    // …but a real size change still reaches the shell
    await page.evaluate("const s=[...sessions.values()][0]; s.win.style.width=(s.win.offsetWidth-160)+'px'; refitActive(s); 0");
    expect(await page.evaluate('window.__resizes')).toBe(base + 1);
    await page.waitForTimeout(500);   // let the refits queued by the width change and the socket opening finish (slow runners fit late)
    // ten refit requests in one frame fit once
    expect(await page.evaluate(`new Promise((ok)=>{const s=[...sessions.values()][0], t=activeTab(s); let n=0, f=t.fit.fit.bind(t.fit); t.fit.fit=()=>{n++; f();};
      for(let i=0;i<10;i++) refitSoon(s); requestAnimationFrame(()=>requestAnimationFrame(()=>ok(n)));})`)).toBe(1);
    // twenty pointermoves in one frame run findGlue once
    expect(await page.evaluate(`new Promise((ok)=>{let n=0, f=window.findGlue; window.findGlue=(...a)=>{n++; return f(...a);};
      for(let i=0;i<20;i++) desktop.dispatchEvent(new PointerEvent('pointermove',{pointerType:'mouse',buttons:0,clientX:100+i,clientY:100,bubbles:true}));
      requestAnimationFrame(()=>requestAnimationFrame(()=>ok(n)));})`)).toBe(1);
  });

  test('overview focus follows the same tab when urgency changes the tile order', async ({ page }) => {
    await boot(page, '/?demo');
    await page.evaluate("addTab(sessions.get(focusedId), {name:'second'}); openOverview(); 0");
    await page.locator('#ov-filter [data-f="all"]').click();
    const heads = page.locator('.ov-tile-h');
    await expect(heads).toHaveCount(2);
    await heads.first().focus();
    await page.evaluate("sessions.get(focusedId).tabs[1].busy = true; renderOverview(); 0");
    await expect(heads.first()).toContainText('second');
    await expect(heads.last()).toBeFocused({ timeout: 500 });
    await page.keyboard.press('Enter');
    expect(await page.evaluate('const s=sessions.get(focusedId); activeTab(s)===s.tabs[0]')).toBe(true);
  });

  test('overview returns focus to the filter if the focused tile leaves Active', async ({ page }) => {
    await boot(page, '/?demo');
    await page.evaluate("activeTab(sessions.get(focusedId)).busy = true; openOverview(); 0");
    const active = page.locator('#ov-filter [data-f="active"]');
    await active.click();
    await page.locator('.ov-tile-h').focus();
    await page.evaluate("activeTab(sessions.get(focusedId)).busy = false; renderOverview(); 0");
    await expect(page.locator('.ov-tile-h')).toHaveCount(0);
    await expect(active).toBeFocused({ timeout: 500 });
  });

  test('the live overview does not rebuild while the tab is hidden and keeps focus on its tile when it does', async ({ page }) => {
    await boot(page, '/?demo');
    await page.evaluate("openOverview(); 0");
    await expect(page.locator('#ov-overlay.open .ov-tile')).toHaveCount(1);
    await page.locator('.ov-tile-h').first().focus();
    await page.evaluate("renderOverview(); 0");
    expect(await page.evaluate("document.activeElement.classList.contains('ov-tile-h')")).toBe(true);
    const n = await page.evaluate(`new Promise((ok)=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
      let n=0, f=window.renderOverview; window.renderOverview=()=>{n++; f();}; setTimeout(()=>ok(n),1800);})`);
    expect(n).toBe(0);
  });
});

test('OSC 7 asks the server for the folder, never in a flood, and its path is not believed (#34)', async ({ page }) => {
  const asks = []; page.on('websocket', (ws) => ws.on('framesent', (f) => { if (f.payload === '{"type":"cwd"}') asks.push(Date.now()); }));
  await trackTerms(page);
  const errors = await boot(page, '/');
  const badge = () => page.evaluate("[...sessions.values()][0].tabs[0].cwd");
  const before = await badge();
  await page.evaluate("new Promise((ok)=>window.__terms[0].write('\\x1b]7;file:///etc\\x07'.repeat(500),ok))");
  await expect.poll(() => asks.length).toBeGreaterThan(0);
  await page.waitForTimeout(400);
  expect(asks.length).toBeLessThanOrEqual(2);
  expect(fs.realpathSync(await badge())).toBe(fs.realpathSync(before));
  expect(errors).toEqual([]);
});

test.describe('drop and paste files on a terminal (#283)', () => {
  const screen = (page, n = 0) => page.evaluate((i) => { const b = window.__terms[i].buffer.active; let t = ''; for (let y = 0; y < b.length; y++) { const l = b.getLine(y); t += (l.isWrapped ? '' : '\n') + l.translateToString(true); } return t; }, n);
  // A drop or a paste carrying files, as the browser would fire it on `sel`.
  const give = (page, sel, type, files, text = '') => page.evaluate(([q, ty, fs_, tx]) => {
    const dt = new DataTransfer(); for (const f of fs_) dt.items.add(new File([new Uint8Array(f.bytes || 0).fill(97)], f.name, { type: f.type || '' }));
    if (tx) dt.setData('text/plain', tx);
    const ev = ty === 'paste' ? new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }) : new DragEvent(ty, { dataTransfer: dt, bubbles: true, cancelable: true });
    if (ty === 'paste') Object.defineProperty(ev, 'clipboardData', { value: dt });   // Firefox may ignore it in the constructor
    document.querySelector(q).dispatchEvent(ev);
    return { prevented: ev.defaultPrevented, lit: document.querySelectorAll('.win.drop-on').length };
  }, [sel, type, files, text]);

  test('a file dragged from the tree types its quoted path, without Enter', async ({ page }) => {
    const name = "it's a $(touch pwned) file.txt", file = path.join(process.env.TD_E2E_HOME, name);
    fs.writeFileSync(file, 'TREE-DRAG-OK\n');
    await trackTerms(page);
    const errors = await boot(page, '/');
    await page.evaluate("openSidebar(); 0");
    const row = page.locator('#tree .tn', { hasText: name });
    await page.locator('.win .xterm').first().click({ force: true });
    await page.keyboard.type('cat ');
    await row.dragTo(page.locator('.win .win-pane.active').first());
    await expect.poll(() => screen(page)).toContain("'\\''s a $(touch pwned) file.txt'");
    expect(await screen(page)).not.toContain('TREE-DRAG-OK');             // typed, not run
    await expect(page.locator('.win.drop-on')).toHaveCount(0);
    await page.keyboard.press('Enter');                                   // the terminal has the focus again
    await expect.poll(() => screen(page)).toContain('TREE-DRAG-OK');
    expect(fs.existsSync(path.join(process.env.TD_E2E_HOME, 'pwned'))).toBe(false);
    expect(errors).toEqual([]);
    fs.rmSync(file);
  });

  test('dropped files and a pasted image are uploaded; the paths go to that terminal only, and go with it', async ({ page }) => {
    await trackTerms(page);
    const errors = await boot(page, '/');
    const drops = path.join(process.env.TD_E2E_HOME, '.termdeck', 'drops'), all = () => { try { return fs.readdirSync(drops, { recursive: true }).map(String); } catch { return []; } };
    await page.locator('#new').click();
    await expect(page.locator('.win')).toHaveCount(2);
    await page.evaluate("setBroadcast(true); 0");                         // Cast repeats typing in the other shell, not this
    const win = '.win .xterm-screen';
    expect(await give(page, win, 'dragover', [{ name: 'a.txt' }])).toEqual({ prevented: true, lit: 1 });
    await give(page, win, 'drop', [{ name: 'my log.txt', bytes: 5 }, { name: 'b.csv', bytes: 3 }]);
    await expect.poll(() => screen(page)).toMatch(/drops\/[\w-]+\/my-log-[0-9a-f]{8}\.txt' '.*\/b-[0-9a-f]{8}\.csv'/);
    await expect(page.locator('.win').first()).toHaveClass(/focused/);
    const shot = { name: 'image.png', type: 'image/png', bytes: 4 };
    expect((await give(page, '.win .xterm-helper-textarea', 'paste', [shot])).prevented).toBe(true);
    await expect.poll(() => screen(page)).toMatch(/\.csv' '\S+\/image-[0-9a-f]{8}\.png'/);   // a space after each path
    await give(page, '.win .xterm-helper-textarea', 'paste', [shot], 'CELLS-AS-TEXT');   // both on the clipboard: the text
    await expect.poll(() => screen(page)).toContain('CELLS-AS-TEXT');
    expect(all().filter((f) => f.endsWith('.png'))).toHaveLength(1);
    expect(await screen(page, 1)).not.toContain('drops/');

    const beside = await give(page, '#desktop', 'drop', [{ name: 'a.txt' }]);   // let go beside a terminal: the page must stay
    expect(beside.prevented).toBe(true);
    await give(page, win, 'drop', [{ name: 'huge.bin', bytes: 25 * 1024 * 1024 + 1 }]);
    await expect(page.locator('.toast', { hasText: 'File too large' })).toBeVisible();
    expect(all().some((f) => f.includes('huge'))).toBe(false);

    const dir = path.dirname(all().find((f) => f.includes('my-log')));
    await page.evaluate("closeSession([...sessions.values()][0]); 0");
    await expect.poll(() => fs.existsSync(path.join(drops, dir))).toBe(false);
    expect(errors).toEqual([]);
  });

  test('a read-only log and the demo take no files', async ({ page }) => {
    await boot(page, '/?demo');
    await give(page, '.win .xterm-screen', 'drop', [{ name: 'a.txt', bytes: 1 }]);
    await expect(page.locator('.toast', { hasText: 'Demo mode' })).toBeVisible();
    const quoted = (sh, p) => page.evaluate(`quotePath(${JSON.stringify({ shellName: sh })}, ${JSON.stringify(p)})`);
    expect(await quoted('zsh', "a'$(x)\\")).toBe("'a'\\''$(x)\\'");
    expect(await quoted('powershell.exe', "a'b\u2019$(x)\\")).toBe("'a''b\u2019\u2019$(x)\\'");
    expect(await quoted('fish', "a'(x)\\")).toBe("'a\\'(x)\\\\'");
    await page.evaluate("[...sessions.values()][0].isLog=true; 0");
    expect(await give(page, '.win .xterm-screen', 'dragover', [{ name: 'a.txt' }])).toEqual({ prevented: true, lit: 0 });
  });
});

// Terminals connect as soon as boot.js runs, so every other script must be there first: output can arrive between two.
test('a refresh opens the terminals only once every script has loaded', async ({ page }) => {
  const errors = await boot(page, '/');
  await page.locator('.win .xterm').first().click({ force: true });
  await page.keyboard.type('echo before-refresh\n');
  const shown = () => page.evaluate(() => { const b = [...sessions.values()][0].tabs[0].term.buffer.active; let t = ''; for (let i = 0; i < b.length; i++) t += b.getLine(i).translateToString(true) + '\n'; return t; });
  await expect.poll(shown).toMatch(/^before-refresh$/m);
  await page.route('**/js/games.js', async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
  await page.reload();
  await expect.poll(shown).toMatch(/^before-refresh$/m);   // the replayed output went through the whole handler
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => [...document.scripts].at(-1).getAttribute('src'))).toBe('js/boot.js');
});

test('the window shows the git branch of its folder and marks uncommitted changes (#34)', async ({ page }) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(require('os').tmpdir(), 'td-badge-')));
  const git = (...a) => execFileSync('git', a, { cwd: path.join(root, 'repo'), stdio: 'pipe' });
  for (const d of ['repo', 'plain']) fs.mkdirSync(path.join(root, d));
  git('init', '-q'); git('symbolic-ref', 'HEAD', 'refs/heads/feat/a-fairly-long-branch-name-for-the-footer');
  try {
    const errors = await boot(page, '/');
    const badge = page.locator('.win .badge.git').first(), type = (t) => page.keyboard.type(t + '\n');
    await page.locator('.win .xterm').first().click({ force: true });
    await type(`cd '${root}/repo'`);
    await expect(badge.locator('.git-name')).toHaveText('feat/a-fairly-long-branch-name-for-the-footer');
    await expect(badge.locator('.git-dirty')).toHaveCount(0);
    await type('touch new.txt');                                          // seen because the terminal printed something
    await expect(badge.locator('.git-dirty')).toBeVisible({ timeout: 15000 });   // a long name is cut, its mark is not
    const [mark, box] = [await badge.locator('.git-dirty').boundingBox(), await badge.boundingBox()];
    expect(mark.x + mark.width).toBeLessThanOrEqual(box.x + box.width);
    await expect(badge).toHaveAttribute('title', /footer · uncommitted changes$/);
    await type('git symbolic-ref HEAD refs/heads/main');
    await expect(badge.locator('.git-name')).toHaveText('main');

    await page.evaluate("ovFilterPref='all'; openOverview(); 0");
    await expect(page.locator('.ov-tile .ov-git')).toHaveText('main*');
    await page.evaluate('closeOverview(); 0');

    await page.reload();                                                  // a reattaching browser gets it again
    await expect(badge).toHaveText('main*');
    await page.locator('.win .xterm').first().click({ force: true });
    await type(`cd '${root}/plain'`);
    await expect(badge).toBeHidden();                                     // not a repository: nothing
    expect(errors).toEqual([]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
