/** The folder columns: the pinned pane, drag and drop, Home, the keyboard, menus and scrollbars. */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { FOLDER, openFile, openFolder, readFile } from './webFolder';

const GUIDE = '# Guide\n\nFirst paragraph.\n\n## Setup\n\nInstall it.\n\n## Usage\n\nRun it.\n';
const TREE: Record<string, string> = {
  'docs/guide.md': GUIDE,
  'docs/other.md': '# Other\n\n## Details\n\nText.\n',
  'docs/plans/roadmap.md': '# Roadmap\n',
  'archive/old.md': '# Old\n',
};

const columns = (page: Page) => page.locator('#app .sb-colb');
const row = (page: Page, path: string) =>
  columns(page).locator(`.sb-colb-row[data-open-path="${path}"], .sb-colb-row[data-toggle-dir="${path}"]`);
const column = (page: Page, dir: string) => columns(page).locator(`.sb-colb-col[data-dir-children="${dir}"]`);
const title = (page: Page) => page.locator('#app .sb-doc h1');
const crumb = (page: Page, name: string) => page.locator('#app .sb-addr-field .sb-crumb', { hasText: name });
const pinButton = (page: Page) => page.locator('#app #sb-folder-pane-btn');
const heightOf = async (el: Locator): Promise<number> => Math.round((await el.boundingBox())!.height);

/** Removes a file or folder from the folder, as another program would. */
function removeEntry(page: Page, path: string): Promise<void> {
  return page.evaluate(
    async ({ folder, path }) => {
      const parts = path.split('/');
      let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
      for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
      await dir.removeEntry(parts[parts.length - 1], { recursive: true });
    },
    { folder: FOLDER, path }
  );
}

/** The app reads the whole file list again when the window gets the focus, else after 20 seconds. */
const rescan = (page: Page) => page.evaluate(() => void window.dispatchEvent(new Event('focus')));

/**
 * Drags with the pointer. A real browser repeats `dragover` while the pointer rests, the emulated one
 * sends it for a move only, so the pointer moves a little on the target before the drop.
 */
async function drag(page: Page, source: Locator, target: Locator): Promise<void> {
  await source.hover();
  await page.mouse.down();
  await target.hover();
  const box = (await target.boundingBox())!;
  for (const dx of [-2, 0, 2]) await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2);
  await page.mouse.up();
}

async function open(page: Page, extra: Record<string, string> = TREE, file = 'docs/guide.md'): Promise<void> {
  await openFolder(page, extra);
  await openFile(page, file);
  await expect(page.locator('#app .sb-addr-field .sb-crumb-file')).toHaveText(file.split('/').pop()!);
}

async function openColumns(page: Page, extra?: Record<string, string>): Promise<void> {
  await open(page, extra);
  await crumb(page, 'docs').click();
  await expect(columns(page)).toBeVisible();
}

test.describe('@web folder columns', () => {
  let errors: string[] = [];

  test.beforeEach(async ({ page }) => {
    // The pin button is hidden for now. Show it, so the pinned pane stays tested, also after a reload.
    await page.addInitScript(() => {
      new MutationObserver(() => {
        document.querySelector('#sb-folder-pane-btn[hidden]')?.removeAttribute('hidden');
      }).observe(document, { childList: true, subtree: true });
    });
    errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      // The browser says so when it stops a preview that takes the focus by script.
      const blocked = /^Blocked autofocusing|focus-without-user-activation/.test(msg.text());
      if (msg.type() === 'error' && !blocked) errors.push(msg.text());
    });
  });

  test.afterEach(() => {
    expect(errors, `Unexpected page or console errors: ${errors.join('; ')}`).toEqual([]);
  });

  test('the path and the current row stay visible with an accent as dark as the background', async ({ page }) => {
    await openColumns(page);
    await page.addStyleTag({
      content: ':root, .sb-root { --sb-bg: #2d2d2d !important; --sb-pop-bg: #2d2d2d !important; --sb-fg: #e0e0e0 !important; --sb-accent: #2d2d2d !important; }',
    });
    await row(page, 'docs/plans').click();
    await page.keyboard.press('ArrowRight');
    await expect(row(page, 'docs/plans/roadmap.md')).toBeFocused();

    /** Contrast (WCAG) of the left bar and of the keyboard frame with the fill of their row. */
    const contrast = (path: string) =>
      row(page, path).evaluate((el) => {
        const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        const luminance = (...layers: string[]): number => {
          for (const color of layers) {
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, 1, 1);
          }
          const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((n) =>
            n / 255 <= 0.04045 ? n / 255 / 12.92 : ((n / 255 + 0.055) / 1.055) ** 2.4
          );
          return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
        };
        const style = getComputedStyle(el);
        const fill = luminance('#2d2d2d', style.backgroundColor);
        const ratio = (width: string, line: string, color: string): number => {
          if (line !== 'solid' || parseFloat(width) < 1) return 1;
          const other = luminance(color);
          return Math.max(fill, other) / Math.min(fill, other);
        };
        const bar = getComputedStyle(el, '::before');
        return {
          bar: ratio(bar.borderInlineStartWidth, bar.borderInlineStartStyle, bar.borderInlineStartColor),
          frame: ratio(style.outlineWidth, style.outlineStyle, style.outlineColor),
        };
      });

    expect((await contrast('docs')).bar).toBeGreaterThanOrEqual(3);
    expect((await contrast('docs/plans')).bar).toBeGreaterThanOrEqual(3);
    const current = await contrast('docs/plans/roadmap.md');
    expect(current.bar).toBeGreaterThanOrEqual(3);
    expect(current.frame).toBeGreaterThanOrEqual(3);
  });

  test('a file without headings shows its details, and a press in the preview closes the columns', async ({ page }) => {
    await openColumns(page, {
      ...TREE,
      'docs/page.html': '<!doctype html><html><body style="height:900px"><input autofocus><p id="out"></p>' +
        '<script>document.querySelector("input").focus(); document.getElementById("out").textContent = "Prototype page";</script></body></html>\n',
      'docs/plain.md': 'A note without a heading.\n',
    });
    for (const name of ['plain.md', 'page.html']) {
      await row(page, `docs/${name}`).click();
      const details = columns(page).getByRole('group', { name: `Details of ${name}` });
      await expect(details).toContainText(/Modified.*\d{4}/s);
      await expect(details).not.toContainText('Last updated by');
      await expect(columns(page)).toBeVisible();
    }
    const preview = page.locator('#app .sb-doc iframe');
    // The preview may nest frames, so look in every frame of the page.
    await expect
      .poll(async () => {
        const texts = await Promise.all(page.frames().slice(1).map((f) => f.locator('#out').textContent({ timeout: 500 }).catch(() => null)));
        return texts.find((text) => text !== null) ?? null;
      })
      .toBe('Prototype page');
    const frame = (await preview.boundingBox())!;
    const over = (await columns(page).boundingBox())!;
    // The page has asked for the focus by script, and the columns are still there.
    await expect(columns(page)).toBeVisible();
    await page.mouse.move(frame.x + frame.width / 2, over.y + over.height + 40);
    // A frame that has not drawn yet takes no press, so let the frames draw first.
    for (const f of page.frames().slice(1)) await f.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await page.mouse.down();
    await page.mouse.up();
    // The press was in the frame, not on the page around it.
    await expect(preview).toBeFocused();
    await expect(columns(page)).toHaveCount(0);
  });

  test('the dropdown opens already at the open file, and no line follows the last column', async ({ page }) => {
    const files = Array.from({ length: 80 }, (_, i) => [`docs/file-${String(i).padStart(2, '0')}.md`, `# File ${i}\n`]);
    await open(page, Object.fromEntries(files), 'docs/file-60.md');
    // Read in the same step as the click: a wait would hide a list that scrolls after it opens.
    // Found and clicked in one step too: the path bar draws again while the file list loads.
    const seen = await page.evaluate(async () => {
      const openRow = () => document.querySelector('.sb-colb-drop .sb-colb-row.is-open')!;
      const scroller = () => openRow().closest('.sb-colb-col')!;
      // Told in the same task as the drawing, before the next frame.
      const drawn = new Promise<void>((done) => {
        const watch = new MutationObserver(() => {
          if (openRow()) done(watch.disconnect());
        });
        watch.observe(document.body, { childList: true, subtree: true });
      });
      [...document.querySelectorAll<HTMLElement>('#app .sb-addr-field .sb-crumb')].find((c) => c.textContent!.trim() === 'docs')!.click();
      await drawn;
      const row = openRow().getBoundingClientRect();
      const box = scroller().getBoundingClientRect();
      const first = scroller().scrollTop;
      for (let i = 0; i < 30; i++) await new Promise(requestAnimationFrame);
      const line = document.querySelector('.sb-colb-drop .sb-colb-wrap:last-child > .sb-colb-resize')!;
      return {
        inside: row.top >= box.top && row.bottom <= box.bottom,
        moved: scroller().scrollTop - first,
        line: getComputedStyle(line).backgroundImage,
      };
    });
    expect(seen).toEqual({ inside: true, moved: 0, line: 'none' });
  });

  test('one click on a folder of the path ends the typing and opens the columns', async ({ page }) => {
    await open(page);
    const paragraph = page.locator('#app .sb-doc p', { hasText: 'First paragraph.' });
    const barWidth = () => page.locator('#app .sb-addr-crumbs').evaluate((el) => el.clientWidth);
    await paragraph.click();
    await expect(page.locator('#app .sb-doc [contenteditable="true"]:focus')).toBeVisible();
    await page.keyboard.press('End');
    await page.keyboard.type(' Typed text.');
    const box = (await crumb(page, 'docs').boundingBox())!;
    const width = await barWidth();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    // The press ends the editor. Release only after the bar has its new width and the page has seen it.
    await expect.poll(barWidth).not.toBe(width);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    await page.mouse.up();
    await expect(columns(page)).toBeVisible();
    await expect(page.locator('#app .sb-doc')).toContainText('First paragraph. Typed text.');
  });

  test('the pinned pane stays, follows the open file, keeps its height over a reload, and unpins', async ({ page }) => {
    await open(page);
    const pane = page.locator('#app .sb-folder-pane');
    const bar = pane.locator('.sb-folder-pane-resize');
    await expect(pane).toBeHidden();
    await pinButton(page).click();
    await expect(pane).toBeVisible();
    await expect(pinButton(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(row(page, 'docs/guide.md')).toHaveAttribute('aria-current', 'page');
    // The page starts below the pane.
    const below = async () => (await title(page).boundingBox())!.y >= (await pane.boundingBox())!.y + (await pane.boundingBox())!.height;
    expect(await below()).toBe(true);

    await row(page, 'docs/guide.md').focus();
    await page.keyboard.press('Escape');
    await title(page).click();
    await page.mouse.click(600, 600);
    await expect(pane).toBeVisible();
    await expect(row(page, 'docs/guide.md')).toHaveAttribute('aria-selected', 'true');

    await openFile(page, 'archive/old.md');
    await expect(row(page, 'archive/old.md')).toHaveAttribute('aria-current', 'page');
    await expect(columns(page).locator('.sb-colb-heading')).toHaveText(['Old']);

    expect(await heightOf(pane)).toBe(240);
    const box = (await bar.boundingBox())!;
    await page.mouse.move(box.x + 100, box.y + 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 100, box.y + 62, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => heightOf(pane)).toBe(300);
    await bar.focus();
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => heightOf(pane)).toBe(324);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => heightOf(pane)).toBe(276);

    await page.reload();
    await expect(pane).toBeVisible();
    await expect.poll(() => heightOf(pane)).toBe(276);
    await expect(pinButton(page)).toHaveAttribute('aria-pressed', 'true');

    await pane.getByRole('button', { name: 'Close' }).click();
    await expect(pane).toBeHidden();
    await expect(columns(page)).toHaveCount(0);
    await expect(pinButton(page)).toHaveAttribute('aria-pressed', 'false');
    await page.reload();
    await expect(page.locator('#app .sb-root')).toBeVisible();
    await expect(pane).toBeHidden();
  });

  test('a dragged file moves to a folder row or a path folder, once, and a drop elsewhere moves nothing', async ({ page }) => {
    await openColumns(page);
    await pinButton(page).click();
    const moved = async (from: string, to: string, text: string) => {
      await expect.poll(() => readFile(page, to)).toBe(text);
      expect(await readFile(page, from)).toBeNull();
      await expect(row(page, to)).toHaveCount(1);
      await expect(row(page, from)).toHaveCount(0);
    };

    // Outside every target: nothing moves, and no text lands in the document.
    await drag(page, row(page, 'docs/other.md'), page.locator('#app .sb-doc h1'));
    await expect(title(page)).toHaveText(/^Guide/);
    expect(await readFile(page, 'docs/other.md')).toBe(TREE['docs/other.md']);
    expect(await readFile(page, 'docs/guide.md')).toBe(GUIDE);

    await drag(page, row(page, 'docs/other.md'), row(page, 'docs/plans'));
    await moved('docs/other.md', 'docs/plans/other.md', TREE['docs/other.md']);

    // A folder of the path: "docs", from the folder below it.
    await row(page, 'docs/plans').click();
    await row(page, 'docs/plans/roadmap.md').click();
    await expect(title(page)).toContainText('Roadmap');
    await drag(page, row(page, 'docs/plans/other.md'), crumb(page, 'docs'));
    await moved('docs/plans/other.md', 'docs/other.md', TREE['docs/other.md']);

    // Resting on a closed folder opens it, and the drop goes into its column.
    await row(page, 'docs').click();
    await expect(column(page, 'archive')).toHaveCount(0);
    const from = (await row(page, 'docs/other.md').boundingBox())!;
    const folder = (await row(page, 'archive').boundingBox())!;
    await page.mouse.move(from.x + 20, from.y + 10);
    await page.mouse.down();
    // A real browser repeats `dragover` while the pointer rests, the emulated one sends it for a move only.
    let step = 0;
    await page.mouse.move(folder.x + 20, folder.y + 10, { steps: 5 });
    await expect(async () => {
      await page.mouse.move(folder.x + 20 + (step++ % 4), folder.y + 10);
      await expect(column(page, 'archive')).toBeVisible({ timeout: 50 });
    }).toPass();
    const inside = (await column(page, 'archive').boundingBox())!;
    await page.mouse.move(inside.x + 40, inside.y + inside.height - 20, { steps: 5 });
    await page.mouse.move(inside.x + 45, inside.y + inside.height - 20);
    await page.mouse.up();
    await moved('docs/other.md', 'archive/other.md', TREE['docs/other.md']);
  });

  test('Home shows the folders while there are no specs, keeps them over a redraw, and drops them for specs', async ({ page }) => {
    await openFolder(page, TREE);
    const home = page.locator('#app .sb-home');
    const homeColumns = home.locator('.sb-home-columns > .sb-colb');
    await expect(homeColumns).toBeVisible();
    await expect(columns(page)).toHaveCount(1);
    // Pinned on Home: the folders are not shown twice.
    await pinButton(page).click();
    await expect(columns(page)).toHaveCount(1);
    await expect(page.locator('#app .sb-folder-pane')).toBeHidden();

    // A file opened from Home adds a recent file: Home is drawn again around the same columns.
    await row(page, 'docs').click();
    await row(page, 'docs/guide.md').click();
    await expect(title(page)).toContainText('Guide');
    await expect(page.locator('#app .sb-folder-pane .sb-colb')).toBeVisible();
    await page.locator('#app #sb-nav-back').click();
    await expect(homeColumns).toBeVisible();
    await expect(home.locator('[data-rel-path="docs/guide.md"]')).toBeVisible();
    await expect(page.locator('#app .sb-folder-pane')).toBeHidden();
    await expect(columns(page).filter({ visible: true })).toHaveCount(1);
    await pinButton(page).click();
    await expect(columns(page)).toHaveCount(1);

    // A bookmark from a row draws Home again: the columns stay the same element, in the same folder.
    await homeColumns.evaluate((el) => (el.dataset.mark = 'kept'));
    await row(page, 'docs').click();
    await row(page, 'docs/plans').click();
    await row(page, 'docs/plans/roadmap.md').click({ button: 'right' });
    await page.getByRole('menuitem', { name: /Bookmark/ }).click();
    await expect(home.locator('.sb-home-tree-row', { hasText: 'roadmap' })).toBeVisible();
    await expect(home.locator('.sb-home-columns > .sb-colb[data-mark="kept"]')).toBeVisible();
    await expect(column(page, 'docs/plans')).toBeVisible();

    await page.evaluate(async (folder) => {
      let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
      dir = await dir.getDirectoryHandle('user-stories', { create: true });
      const file = await (await dir.getFileHandle('us-1.us.md', { create: true })).createWritable();
      await file.write('---\nid: US-1\ntitle: Sign in\nstatus: Draft\n---\n# Story 1\n');
      await file.close();
    }, FOLDER);
    await rescan(page);
    await expect(home.getByRole('heading', { name: 'Story map' })).toBeVisible({ timeout: 15_000 });
    await expect(home.locator('.sb-home-columns')).toHaveCount(0);
    await expect(columns(page)).toHaveCount(0);
  });

  test('the keyboard moves in the columns: arrows select, Enter opens, Right and Left go in and out, letters find', async ({ page }) => {
    await openColumns(page);
    // The cursor starts in the search box. Down goes into the columns, on the folder they opened at.
    await expect(columns(page).locator('.sb-colb-field input')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(row(page, 'docs')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(row(page, 'docs/plans')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(row(page, 'docs/guide.md')).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(row(page, 'docs/other.md')).toBeFocused();
    await expect(row(page, 'docs/other.md')).toHaveAttribute('aria-selected', 'true');
    // Selecting does not open.
    await expect(title(page)).toContainText('Guide');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(title(page)).toContainText('Other');
    await expect(columns(page)).toBeVisible();

    await page.keyboard.press('ArrowRight');
    await expect(columns(page).locator('.sb-colb-heading', { hasText: 'Other' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(columns(page).locator('.sb-colb-heading', { hasText: 'Details' })).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(row(page, 'docs/other.md')).toBeFocused();
    await expect(columns(page).locator('.sb-colb-heading')).toHaveCount(0);
    await page.keyboard.press('ArrowLeft');
    await expect(row(page, 'docs')).toBeFocused();

    await page.keyboard.press('ArrowRight');
    await page.keyboard.type('gu');
    await expect(row(page, 'docs/guide.md')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(columns(page)).toHaveCount(0);
  });

  test('Ctrl-click and middle click open a new tab, the path menu and the cite button copy', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openColumns(page);
    const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
    for (const how of [{ modifiers: ['ControlOrMeta' as const] }, { button: 'middle' as const }]) {
      const [tab] = await Promise.all([context.waitForEvent('page'), row(page, 'docs/other.md').click(how)]);
      expect(new URL(tab.url()).hash).toContain('file=docs%2Fother.md');
      await tab.close();
      // The file in this tab is the same.
      await expect(title(page)).toContainText('Guide');
    }

    await row(page, 'docs/other.md').hover();
    await row(page, 'docs/other.md').locator('.sb-tree-copy-btn').click();
    await expect(row(page, 'docs/other.md').locator('.sb-tree-copy-btn')).toHaveClass(/is-copied/);
    await expect.poll(clipboard).toBe('[other.md](docs/other.md)');
    await expect(title(page)).toContainText('Guide');
    await page.keyboard.press('Escape');

    const copy = async (label: string) => {
      await crumb(page, 'docs').click({ button: 'right' });
      await page.getByRole('menuitem', { name: label }).click();
    };
    await copy('Copy Relative Path');
    await expect.poll(clipboard).toBe('docs');
    await copy('Copy Markdown Link');
    await expect.poll(clipboard).toBe('[docs](docs)');
    await copy('Copy Full Path');
    await expect.poll(clipboard).toMatch(/(^|\/)web-e2e\/docs$|^docs$/);
  });

  test('a column is resized by drag and fits on double-click, a narrow window shows one column, a removed folder is left', async ({ page }) => {
    const long = 'docs/a-rather-long-file-name-for-fitting-the-column.md';
    await openColumns(page, { ...TREE, [long]: '# Long\n' });
    await pinButton(page).click();
    const wrap = columns(page).locator('.sb-colb-wrap[data-colb-key="docs"]');
    const width = async () => Math.round((await wrap.boundingBox())!.width);
    const handle = wrap.locator('.sb-colb-resize');
    const fitted = await width();
    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + 4, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x + 4 - 500, box.y + 100, { steps: 5 });
    await page.mouse.up();
    // Not below the least width.
    await expect.poll(width).toBe(120);
    await expect(row(page, long).locator('.sb-tree-item-label')).toContainText('…');
    await handle.dblclick();
    await expect.poll(width).toBeGreaterThanOrEqual(fitted);
    await expect(row(page, long).locator('.sb-tree-item-label')).toHaveText(long.slice(5));

    await row(page, 'docs/plans').click();
    await page.setViewportSize({ width: 420, height: 720 });
    await expect(columns(page).locator('.sb-colb-col')).toHaveCount(1);
    await expect(column(page, 'docs/plans')).toBeVisible();
    const back = columns(page).locator('.sb-colb-back');
    await expect(back).toHaveText('docs');
    await back.click();
    await expect(column(page, 'docs')).toBeVisible();
    await expect(columns(page).locator('.sb-colb-col')).toHaveCount(1);
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(columns(page).locator('.sb-colb-col')).toHaveCount(2);

    await row(page, 'docs/plans').click();
    await expect(column(page, 'docs/plans')).toBeVisible();
    await removeEntry(page, 'docs/plans');
    await rescan(page);
    await expect(column(page, 'docs/plans')).toHaveCount(0, { timeout: 15_000 });
    await expect(row(page, 'docs/plans')).toHaveCount(0);
    await expect(columns(page).locator('.sb-colb-scope > span')).toHaveText('docs');
    await expect(column(page, 'docs')).toBeVisible();
  });

  test('the overlay scrollbars show on hover only, and a drag scrolls without selecting text', async ({ page }) => {
    const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`docs/a/b/c/d/e/f/note-${String(i).padStart(2, '0')}.md`, '# Note\n']));
    await open(page, many, 'docs/a/b/c/d/e/f/note-00.md');
    await pinButton(page).click();
    const list = column(page, 'docs/a/b/c/d/e/f');
    const wrap = columns(page).locator('.sb-colb-wrap[data-colb-key="docs/a/b/c/d/e/f"]');
    const cols = columns(page).locator('.sb-colb-cols');
    const down = wrap.locator('.sb-colb-bar-y > .sb-tree-scrollbar-thumb');
    const across = columns(page).locator('.sb-colb-bar-x > .sb-tree-scrollbar-thumb');
    await expect(list).toBeVisible();

    await page.mouse.move(5, 700);
    for (const thumb of [down, across]) await expect(thumb).toHaveCSS('opacity', '0');
    const scrolled = (el: Locator, key: 'scrollTop' | 'scrollLeft') => el.evaluate((node, k) => node[k], key);
    const drag = async (thumb: Locator, dx: number, dy: number) => {
      const box = (await thumb.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await expect(thumb).toHaveCSS('opacity', '1');
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + dy, { steps: 5 });
      await page.mouse.up();
      expect(await page.evaluate(() => window.getSelection()!.toString())).toBe('');
    };
    await list.hover();
    await expect(down).toHaveCSS('opacity', '1');
    const top = await scrolled(list, 'scrollTop');
    await drag(down, 0, 60);
    expect(await scrolled(list, 'scrollTop')).toBeGreaterThan(top + 50);

    // The newest column is in view, so the columns are at their right end.
    await expect.poll(() => scrolled(cols, 'scrollLeft')).toBeGreaterThan(0);
    const left = await scrolled(cols, 'scrollLeft');
    await drag(across, -80, 0);
    expect(await scrolled(cols, 'scrollLeft')).toBeLessThan(left - 50);

    await page.mouse.move(5, 700);
    for (const thumb of [down, across]) await expect(thumb).toHaveCSS('opacity', '0');

    // At the bottom of a column, the last row stays above the sideways bar.
    await list.evaluate((node) => (node.scrollTop = node.scrollHeight));
    const last = (await list.locator('.sb-colb-row').last().boundingBox())!;
    const bar = (await columns(page).locator('.sb-colb-bar-x').boundingBox())!;
    expect(last.y + last.height).toBeLessThanOrEqual(bar.y);
  });

  test('a bookmark under the search box keeps the columns open, and a heading bookmark closes them', async ({ page }) => {
    await open(page);
    const drawer = page.locator('#app #sb-drawer');
    if (/\bopen\b/.test((await drawer.getAttribute('class')) ?? '')) await page.locator('#app #sb-drawer-btn').click();
    await expect(drawer).not.toHaveClass(/\bopen\b/);
    await crumb(page, 'docs').click();
    for (const path of ['docs/plans', 'docs/other.md', 'docs/guide.md']) {
      await row(page, path).click({ button: 'right' });
      await page.getByRole('menuitem', { name: /Bookmark/ }).click();
    }
    // Point the bookmark of the guide at a heading, then load the saved settings again.
    await expect
      .poll(() =>
        page.evaluate(() => {
          for (const key of Object.keys(localStorage)) {
            const value = localStorage.getItem(key)!;
            const next = value.replace(/("absPath":"[^"]*guide\.md")/, '$1,"anchor":{"headingSlug":"setup"}');
            if (next === value) continue;
            localStorage.setItem(key, next);
            return true;
          }
          return false;
        })
      )
      .toBe(true);
    await page.reload();
    await expect(title(page)).toContainText('Guide');
    await expect(drawer).not.toHaveClass(/\bopen\b/);
    await crumb(page, 'docs').click();
    const chip = (name: string) => columns(page).locator('.sb-colb-quick [data-bookmark]', { hasText: name });

    await chip('plans').click();
    await expect(column(page, 'docs/plans')).toBeVisible();
    await chip('other').click();
    await expect(title(page)).toContainText('Other');
    await expect(row(page, 'docs/other.md')).toBeVisible();
    await expect(columns(page)).toBeVisible();
    await expect(drawer).not.toHaveClass(/\bopen\b/);

    // A heading of another file opens as a link does, on the web in a new tab.
    const tab = page.waitForEvent('popup');
    await chip('guide').click();
    await expect(columns(page)).toBeHidden();
    await expect(await tab).toHaveURL(/guide\.md&h=setup/);
    await expect(drawer).not.toHaveClass(/\bopen\b/);
  });

  test('the dropdown is dragged taller, keeps the height over a reload, and a double-click resets it', async ({ page }) => {
    await open(page);
    const drop = page.locator('#app .sb-colb-drop');
    const handle = drop.locator('.sb-colb-drop-resize');
    const openDrop = async () => {
      await crumb(page, 'docs').click();
      await expect(drop).toBeVisible();
    };
    await openDrop();
    const fitted = await heightOf(drop);
    await page.mouse.move(5, 700);
    await expect(handle).toHaveCSS('background-image', 'none');

    const box = (await handle.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 150, { steps: 5 });
    await page.mouse.up();
    const dragged = await heightOf(drop);
    expect(dragged).toBeGreaterThan(fitted + 100);

    await page.keyboard.press('Escape');
    await expect(drop).toHaveCount(0);
    await openDrop();
    expect(await heightOf(drop)).toBe(dragged);
    await page.reload();
    await openDrop();
    expect(await heightOf(drop)).toBe(dragged);

    await handle.dblclick();
    await expect.poll(() => heightOf(drop)).toBe(fitted);
  });

  test('the path bar opens the columns, the search covers the chosen folder, × widens it, a result opens', async ({ page }) => {
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`long/file-${String(i).padStart(2, '0')}.md`, '# Long\n']));
    await open(page, { ...TREE, ...many, 'docs/other.md': '# Other\n\nA booking.\n', 'archive/old.md': '# Old\n\nAn old booking.\n' });
    await page.locator('#app .sb-addr-open').click({ force: true });
    const drop = page.locator('#app .sb-colb-drop');
    const input = drop.locator('.sb-colb-field input');
    const scope = drop.locator('.sb-colb-scope > span');
    await expect(input).toBeFocused();
    await expect(scope).toHaveText('web-e2e');

    await row(page, 'docs').click();
    await expect(scope).toHaveText('docs');
    await input.fill('booking');
    const results = drop.locator('.sb-colb-results');
    await expect(results).toContainText('A booking.');
    await expect(results).not.toContainText('An old booking.');

    await drop.getByRole('button', { name: 'Search the whole workspace' }).click();
    await expect(input).toHaveValue('booking');
    await expect(input).toBeFocused();
    await expect(results).toContainText('An old booking.');
    // With a file open, the web app opens a result in a new tab.
    const [tab] = await Promise.all([page.context().waitForEvent('page'), results.getByRole('option', { name: /An old booking/ }).click()]);
    expect(new URL(tab.url()).hash).toContain('file=archive%2Fold.md');
    await tab.close();
    await expect(drop).toHaveCount(0);

    await page.keyboard.press('Control+l');
    await row(page, 'long').click();
    // A long folder stops at the maximum, and its column scrolls.
    await expect.poll(() => heightOf(drop)).toBe(380);
    expect(await column(page, 'long').evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);

    // In a narrow window one column shows: a folder with one file keeps the 180px minimum height.
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 420, height: 720 });
    // The narrow path bar has no room for the folder, so the file list asks for it.
    await page.locator('#app .sb-file-browser .sb-tree-item[data-toggle-dir="archive"]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Search in This Folder' }).click();
    await expect(scope).toHaveText('archive');
    await expect(column(page, 'archive')).toBeVisible();
    await expect.poll(() => heightOf(drop)).toBe(180);
  });
});
