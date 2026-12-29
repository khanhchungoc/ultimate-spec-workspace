import { expect, test, type Locator, type Page } from '@playwright/test';

const HOST_SELECTOR = '#spec-editor-host';
const SIDEBAR_SELECTOR = '#spec-sidebar-host';

async function openSidebarFile(page: Page, relPath: string): Promise<void> {
  const item = page.locator(`${SIDEBAR_SELECTOR} .sb-tree-item[data-open-path="${relPath}"]`);
  await expect(item).toBeVisible();
  await item.click();
}

async function assertWithinHostBounds(page: Page, locator: Locator, label: string): Promise<void> {
  await expect(locator).toBeVisible();
  const hostBox = await page.locator(HOST_SELECTOR).boundingBox();
  const panelBox = await locator.boundingBox();
  expect(hostBox, `${label}: host bounding box missing`).not.toBeNull();
  expect(panelBox, `${label}: panel bounding box missing`).not.toBeNull();
  if (!hostBox || !panelBox) return;

  expect(panelBox.x, `${label} overflows left of #spec-editor-host`).toBeGreaterThanOrEqual(hostBox.x - 1);
  expect(
    panelBox.x + panelBox.width,
    `${label} overflows right of #spec-editor-host`
  ).toBeLessThanOrEqual(hostBox.x + hostBox.width + 1);
}

test.describe('Ultimate Spec Explorer E2E', () => {
  let consoleErrors: string[] = [];
  let pageErrors: string[] = [];

  test.beforeEach(async ({ page }) => {
    consoleErrors = [];
    pageErrors = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (text.includes('Blocked autofocusing on a <button> element in a cross-origin subframe')) return;
        consoleErrors.push(text);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.goto('/');
    await expect(page.locator(`${HOST_SELECTOR} .sb-root`)).toBeVisible();
    await expect(page.locator(`${HOST_SELECTOR} .sb-doc`)).toBeVisible();
  });

  test.afterEach(() => {
    expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join('; ')}`).toEqual([]);
    expect(pageErrors, `Unexpected page errors: ${pageErrors.join('; ')}`).toEqual([]);
  });

  test('a. @viewer @layout initial load renders sign-up-and-login.md with headings, tables, diagrams, and no horizontal overflow', async ({
    page,
  }) => {
    await expect(page.locator('#ide-active-tab-name')).toHaveText('sign-up-and-login.md');
    await expect(page.locator(`${HOST_SELECTOR} h1`)).toContainText('Sign-up and Login');
    await expect(page.locator(`${HOST_SELECTOR} table`).first()).toBeVisible();
    await expect(page.locator(`${HOST_SELECTOR} .sb-diagram-card`).first()).toBeVisible();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
  });

  test('b. @sidebar @search hides duplicate navbar Home in host mode, omits sidebar search toggle, and searches address bar with Escape', async ({ page }) => {
    await expect(page.locator(`${HOST_SELECTOR} .sb-addr-home`)).toHaveCount(0);
    await expect(page.locator(`${SIDEBAR_SELECTOR} .sb-fb-search-toggle`)).toHaveCount(0);

    await page.locator(`${HOST_SELECTOR} .sb-addr-open`).click({ force: true });
    const dropdown = page.locator(`${HOST_SELECTOR} .sb-colb-drop`);
    const input = dropdown.locator('.sb-colb-field input');
    await input.fill('password');
    const results = dropdown.locator('.sb-colb-results');
    await expect(results.locator('.sb-addr-group').first()).toBeVisible();

    // Escape empties the box first, and closes the columns next.
    await input.press('Escape');
    await expect(input).toHaveValue('');
    await expect(results).toBeHidden();
    await input.press('Escape');
    await expect(dropdown).toHaveCount(0);
  });

  for (const first of [false, true]) {
    test(`@sidebar @search "Search in Folder" of the VS Code sidebar opens the columns there, ${first ? 'with the page' : 'in an open page'}`, async ({ page }) => {
      if (first) {
        // The VS Code adapter hands the waiting folder to the new listener, while the page still starts.
        await page.route('**/demoMain.ts*', async (route) => {
          const response = await route.fetch();
          const setup = `adapter.onSearchInFolder = (cb) => { setTimeout(() => cb('specs')); return () => {}; };
            mountSpecBrowser(editorHost, adapter);`;
          const body = (await response.text()).replace('mountSpecBrowser(editorHost, adapter);', () => setup);
          await route.fulfill({ response, body });
        });
        await page.goto('/');
      } else {
        await expect(page.locator(`${HOST_SELECTOR} .sb-doc h1`).first()).toBeVisible();
        await page.locator(`${SIDEBAR_SELECTOR} .sb-tree-item[data-toggle-dir="specs"]`).click({ button: 'right' });
        await page.getByRole('menuitem', { name: /Search in/ }).click();
      }
      const dropdown = page.locator(`${HOST_SELECTOR} .sb-colb-drop`);
      await expect(dropdown.locator('.sb-colb-scope > span')).toHaveText('specs');
      await expect(dropdown.locator('.sb-colb-field input')).toBeFocused();
      await expect(page.locator(`${HOST_SELECTOR} .sb-doc h1`).first()).toBeVisible();
      await dropdown.locator('.sb-colb-field input').fill('password');
      await expect(dropdown.locator('.sb-colb-results')).toContainText('password-rules.md');
    });
  }

  test('c. @sidebar @bookmarks bookmarks: creating a folder via Enter creates 1 folder and heading-anchored bookmark stays below toolbar', async ({
    page,
  }) => {
    await page.locator(`${SIDEBAR_SELECTOR} [data-bm-action="new-folder"]`).click();
    const folderInput = page.locator(`${SIDEBAR_SELECTOR} .sb-bm-inline-input`);
    await expect(folderInput).toBeVisible();
    await folderInput.fill('QA Folder');
    await folderInput.press('Enter');

    const matchingFolders = page
      .locator(`${SIDEBAR_SELECTOR} .sb-bm-folder`)
      .filter({ hasText: 'QA Folder' });
    await expect(matchingFolders).toHaveCount(1);

    const headingBookmark = page.locator(`${SIDEBAR_SELECTOR} [data-bookmark-id="bm-2"]`).first();
    await expect(headingBookmark).toBeVisible();
    await headingBookmark.click();

    await expect(page.locator('#ide-active-tab-name')).toHaveText('password-rules.md');
    const toolbar = page.locator(`${HOST_SELECTOR} .sb-toolbar`);
    const heading = page.locator(`${HOST_SELECTOR} h2`, { hasText: 'Password requirements' });
    await expect(heading).toBeVisible();

    const toolbarBox = await toolbar.boundingBox();
    const headingBox = await heading.boundingBox();
    expect(toolbarBox).not.toBeNull();
    expect(headingBox).not.toBeNull();
    if (toolbarBox && headingBox) {
      expect(headingBox.y).toBeGreaterThanOrEqual(toolbarBox.y + toolbarBox.height - 1);
    }
  });

  test('d. @sidebar @viewer file switching resets scroll position to top', async ({ page }) => {
    await openSidebarFile(page, 'specs/password-rules.md');
    await expect(page.locator('#ide-active-tab-name')).toHaveText('password-rules.md');

    await page.evaluate((sel) => {
      const host = document.querySelector(sel);
      if (host) host.scrollTop = 320;
    }, HOST_SELECTOR);

    const scrolledTop = await page.evaluate((sel) => {
      return document.querySelector(sel)?.scrollTop ?? 0;
    }, HOST_SELECTOR);
    expect(scrolledTop).toBeGreaterThan(0);

    await openSidebarFile(page, 'specs/profile-settings.md');
    await expect(page.locator('#ide-active-tab-name')).toHaveText('profile-settings.md');

    const resetTop = await page.evaluate((sel) => {
      return document.querySelector(sel)?.scrollTop ?? -1;
    }, HOST_SELECTOR);
    expect(resetTop).toBe(0);
  });

  test('e. @sidebar @viewer @bookmarks outline jump scrolls heading below sticky toolbar and preserves bookmarked state', async ({
    page,
  }) => {
    await expect(page.locator('#ide-active-tab-name')).toHaveText('sign-up-and-login.md');
    const bookmarkBtn = page.locator(`${HOST_SELECTOR} .sb-addr-bookmark`);
    await expect(bookmarkBtn).toHaveAttribute('aria-pressed', 'true');

    const outline = page.locator(HOST_SELECTOR).getByRole('navigation', { name: 'Outline' });
    await outline.locator('.sb-dots-rail').hover();
    const outlineItem = outline.getByRole('button', { name: '6. Login Sequence' });
    await expect(outlineItem).toBeVisible();
    await outlineItem.click();

    const toolbar = page.locator(`${HOST_SELECTOR} .sb-toolbar`);
    const heading = page.locator(`${HOST_SELECTOR} h2`, { hasText: '6. Login Sequence' });
    await expect(heading).toBeVisible();

    const toolbarBox = await toolbar.boundingBox();
    const headingBox = await heading.boundingBox();
    expect(toolbarBox).not.toBeNull();
    expect(headingBox).not.toBeNull();
    if (toolbarBox && headingBox) {
      expect(headingBox.y).toBeGreaterThanOrEqual(toolbarBox.y + toolbarBox.height - 1);
    }

    await expect(bookmarkBtn).toHaveAttribute('aria-pressed', 'true');
  });

  test('f. @viewer @tables table spotlight opens dialog without leaving inline edit mode and closes cleanly', async ({
    page,
  }) => {
    const firstTable = page.locator(`${HOST_SELECTOR} .spec-table-wrap`).first();
    await firstTable.scrollIntoViewIfNeeded();
    await firstTable.hover();

    const spotlightBtn = page.locator(`${HOST_SELECTOR} .sb-table-spotlight-btn`).first();
    await expect(spotlightBtn).toBeVisible();
    await spotlightBtn.click();

    const dialog = page.locator('.sb-table-spotlight-dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('open', '');
    await expect(dialog.locator('.sb-table-spotlight-header')).toHaveCount(0);
    await expect(page.locator(`${HOST_SELECTOR} .sb-editing`)).toHaveCount(0);

    await dialog.locator('.sb-table-spotlight-close').click();
    await expect(dialog).toBeHidden();
    await expect(page.locator(`${HOST_SELECTOR} .sb-editing`)).toHaveCount(0);

    // Re-open and verify clicking outside the table closes spotlight.
    await firstTable.hover();
    await spotlightBtn.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(dialog).toBeHidden();
  });

  test('g. @viewer @layout @search history diff, find & replace, and settings stay within #spec-editor-host bounds', async ({
    page,
  }) => {
    const historyRow = page.locator(`${HOST_SELECTOR} .sb-history-row[data-history-hash]`).first();
    await expect(historyRow).toBeVisible();
    await historyRow.click();
    await expect(historyRow).toHaveAttribute('aria-pressed', 'true');

    const diffHost = page.locator(`${HOST_SELECTOR} .sb-doc`);
    await assertWithinHostBounds(page, diffHost, 'History diff view');

    await page.keyboard.press('Control+f');
    const findBar = page.locator(`${HOST_SELECTOR} .sb-find-bar`);
    await assertWithinHostBounds(page, findBar, 'Find & Replace bar');
    await page.keyboard.press('Escape');
    await expect(findBar).toBeHidden();

    await page.locator('#sb-settings-btn').click();
    const settingsPop = page.locator('#sb-settings-pop');
    await assertWithinHostBounds(page, settingsPop, 'Settings popover');
    await page.locator('#sb-settings-submenu-btn').hover();
    const settingsSubmenu = page.locator('#sb-settings-submenu');
    await assertWithinHostBounds(page, settingsSubmenu, 'Settings submenu');

    const openMonoBtn = settingsSubmenu.locator('[data-code-font-opt="open-mono"]');
    const jetBrainsBtn = settingsSubmenu.locator('[data-code-font-opt="jetbrains"]');
    const vscodeCodeBtn = settingsSubmenu.locator('[data-code-font-opt="vscode"]');
    const sbRoot = page.locator(`${HOST_SELECTOR} .sb-root`);
    await expect(openMonoBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(sbRoot).toHaveAttribute('data-code-font', 'open-mono');

    await jetBrainsBtn.click();
    await expect(sbRoot).toHaveAttribute('data-code-font', 'jetbrains');
    await expect(settingsSubmenu).toBeVisible();
    await expect(jetBrainsBtn).toHaveAttribute('aria-pressed', 'true');
    await vscodeCodeBtn.click();
    await expect(sbRoot).toHaveAttribute('data-code-font', 'vscode');
  });

  test('h. @viewer @tables @comments cite to AI on a table row and resolving a comment in password-rules.md', async ({
    page,
  }) => {
    await openSidebarFile(page, 'specs/password-rules.md');
    await expect(page.locator('#ide-active-tab-name')).toHaveText('password-rules.md');

    const reviewBtn = page.locator('#sb-review-btn');
    await reviewBtn.click();
    await expect(reviewBtn).toHaveAttribute('aria-pressed', 'true');

    const reviewTray = page.locator(`${HOST_SELECTOR} .sb-review-tray`);
    await expect(reviewTray).toBeVisible();

    const tableRow = page.locator(`${HOST_SELECTOR} tbody tr`).filter({ hasText: 'PW-01' });
    await tableRow.scrollIntoViewIfNeeded();
    await tableRow.click();

    const composer = page.locator(`${HOST_SELECTOR} .sb-review-composer`);
    await expect(composer).toBeVisible();
    const textarea = composer.locator('.sb-review-textarea');
    await textarea.fill('Clarify minimum password length with Security.');
    await textarea.press('Control+Enter');

    await expect(reviewTray.locator('.sb-review-item')).toHaveCount(1);

    await reviewBtn.click();
    await expect(reviewBtn).toHaveAttribute('aria-pressed', 'false');

    await page.locator('#sb-rp-tab-comments').click();
    const resolveBtn = page.locator(`${HOST_SELECTOR} [aria-label="Resolve comment"]`).first();
    await expect(resolveBtn).toBeVisible();
    // The icons of a comment show, and take a click, only while the pointer is on it.
    await page.locator(`${HOST_SELECTOR} .sb-comment-entry`).first().hover();
    await resolveBtn.click();

    await expect(page.locator(`${HOST_SELECTOR} .sb-comments-all-resolved`)).toBeVisible();
  });

  test('i. @viewer @editor removes add-new-row bar, moves empty-area clicks to nearest line end, and adds lines via (+) or Enter', async ({
    page,
  }) => {
    await expect(page.locator(`${HOST_SELECTOR} .sb-insert-line`)).toHaveCount(0);

    const firstParagraph = page
      .locator(`${HOST_SELECTOR} .sb-block[data-block-type="paragraph"]:not(.sb-diff-block)`)
      .first();
    await firstParagraph.scrollIntoViewIfNeeded();
    const docBox = await page.locator(`${HOST_SELECTOR} #sb-doc`).boundingBox();
    const paraBox = await firstParagraph.boundingBox();
    expect(docBox).not.toBeNull();
    expect(paraBox).not.toBeNull();
    if (!docBox || !paraBox) return;

    // Click in the empty right padding of #sb-doc aligned with the last line of the first paragraph.
    const emptyX = Math.min(docBox.x + docBox.width - 4, paraBox.x + paraBox.width + 8);
    const emptyY = paraBox.y + paraBox.height - 6;
    await page.mouse.click(emptyX, emptyY);

    await expect(page.locator(`${HOST_SELECTOR} .sb-insert-draft`)).toHaveCount(0);
    await expect(firstParagraph).toHaveClass(/sb-editing/);

    const caretAtEnd = await firstParagraph.evaluate((el) => {
      const editable = el.querySelector('.sb-seamless-editable');
      const sel = window.getSelection();
      if (!editable || !sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
      const range = sel.getRangeAt(0);
      if (!editable.contains(range.startContainer)) return false;
      const after = document.createRange();
      after.setStart(range.startContainer, range.startOffset);
      after.setEnd(editable, editable.childNodes.length);
      return after.toString().trim().length === 0;
    });
    expect(caretAtEnd).toBe(true);

    // Pressing Enter from the end of the line opens a new draft line below.
    await page.keyboard.press('Enter');
    await expect(page.locator(`${HOST_SELECTOR} .sb-insert-draft`)).toHaveCount(1);

    // Clicking the left (+) button also opens a new draft line.
    await firstParagraph.hover();
    const addBtn = firstParagraph.locator('.sb-section-add-btn');
    await addBtn.click({ force: true });
    await expect(page.locator(`${HOST_SELECTOR} .sb-insert-draft`)).toHaveCount(1);
  });

  test('j. @viewer @tables preserves auto column widths across cell edits and resets fitted widths back to auto', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await openSidebarFile(page, 'specs/password-rules.md');
    await expect(page.locator('#ide-active-tab-name')).toHaveText('password-rules.md');

    const tableBlock = page.locator(`${HOST_SELECTOR} .sb-block[data-block-type="table"]`).first();
    await expect(tableBlock).toBeVisible();
    await tableBlock.scrollIntoViewIfNeeded();

    const readColWidths = () =>
      tableBlock.evaluate((el) =>
        Array.from(el.querySelectorAll('thead th')).map((th) => Math.round(th.getBoundingClientRect().width))
      );

    const initialWidths = await readColWidths();
    expect(initialWidths.length).toBe(4);
    expect(initialWidths[0]).toBeLessThan(initialWidths[3]);

    // Click into the Check cell (col 1, row 0), add much longer text, and commit outside.
    const targetCell = tableBlock.locator('tbody tr').first().locator('td').nth(1);
    await targetCell.click();
    await expect(tableBlock).toHaveClass(/sb-editing/);
    const activeEdit = tableBlock.locator('.sb-cell-editable[contenteditable="true"]');
    await activeEdit.fill('Minimum length check with additional verification details for customer passwords');
    await page.locator(`${HOST_SELECTOR} h1`).click();
    await expect(tableBlock).not.toHaveClass(/sb-editing/);

    const widthsAfterEdit = await readColWidths();
    expect(widthsAfterEdit[1]).toBeGreaterThan(initialWidths[1]);

    // Open view-mode column menu: Reset column widths must not appear while auto-sized.
    const header0 = tableBlock.locator('thead th').first();
    await header0.hover();
    await tableBlock.locator('.sb-col-handle-btn').click();
    const ctxMenu = tableBlock.locator('.sb-table-ctx-menu');
    await expect(ctxMenu).toBeVisible();
    await expect(ctxMenu.locator('[data-menu-act="table-reset-widths"]')).toHaveCount(0);

    // Click Fit table to width -> scales table to container width and enables Reset column widths.
    await ctxMenu.locator('[data-menu-act="table-fit"]').click();
    const fittedWidths = await readColWidths();
    expect(fittedWidths).not.toEqual(widthsAfterEdit);

    await header0.hover();
    await tableBlock.locator('.sb-col-handle-btn').click();
    await expect(ctxMenu.locator('[data-menu-act="table-reset-widths"]')).toHaveCount(1);
    await ctxMenu.locator('[data-menu-act="table-reset-widths"]').click();

    const resetWidths = await readColWidths();
    expect(resetWidths).toEqual(widthsAfterEdit);
  });

  test('k. @sidebar folder copy markdown button only shows on hover, not indefinitely after selecting folder', async ({
    page,
  }) => {
    const folderRow = page.locator(`${SIDEBAR_SELECTOR} .sb-tree-dir[data-toggle-dir="specs/reference"]`);
    await expect(folderRow).toBeVisible();

    const hoverActions = folderRow.locator('.sb-tree-hover-actions');
    const copyBtn = folderRow.locator('.sb-tree-copy-btn');
    await expect(copyBtn).toBeAttached();

    // Select the folder and move the pointer away; copy button must hide instead of staying visible on focus.
    await folderRow.click();
    await page.mouse.move(4, 4);
    await expect(folderRow).toHaveClass(/is-selected/);
    await expect(hoverActions).toHaveCSS('opacity', '0');
    await expect(hoverActions).toHaveCSS('pointer-events', 'none');

    // Hovering the selected folder reveals the copy button; leaving hides it again.
    await folderRow.hover();
    await expect(hoverActions).toHaveCSS('opacity', '1');
    await expect(hoverActions).toHaveCSS('pointer-events', 'auto');

    await page.mouse.move(4, 4);
    await expect(hoverActions).toHaveCSS('opacity', '0');
    await expect(hoverActions).toHaveCSS('pointer-events', 'none');
  });

  test('l. @viewer @tables @layout fitting and wrapped tables have no horizontal scrollbar in view, resize, edit, or fit-to-width', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.locator(`${SIDEBAR_SELECTOR} [data-bookmark-id="bm-3"]`).first().click();
    await expect(page.locator('#ide-active-tab-name')).toHaveText('glossary.md');

    const tableBlock = page.locator(`${HOST_SELECTOR} .sb-block[data-block-type="table"]`).first();
    const wrap = tableBlock.locator('.spec-table-wrap');
    await expect(wrap).toBeVisible();

    const readScrollDelta = () =>
      wrap.evaluate((el) => ({ scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));

    // 1. Compact table on wide viewport must not overflow from the last column resize handle.
    const compact = await readScrollDelta();
    expect(compact.scrollWidth).toBeLessThanOrEqual(compact.clientWidth);

    // 2. Long description forces wrapping inside a 2-column table and must still fit without a scrollbar.
    const cell = tableBlock.locator('tbody tr').first().locator('td').nth(1);
    await cell.click();
    await expect(tableBlock).toHaveClass(/sb-editing/);
    await tableBlock
      .locator('.sb-cell-editable[contenteditable="true"]')
      .fill(
        'Has AC, but at least one of: user-story statement derived from the title, AC not in Given/When/Then form, references to PBIs outside this set, an image removed, or very long fused lines.'
      );
    await page.locator(`${HOST_SELECTOR} h1`).click();
    await expect(tableBlock).not.toHaveClass(/sb-editing/);

    const wrappedWide = await readScrollDelta();
    expect(wrappedWide.scrollWidth).toBeLessThanOrEqual(wrappedWide.clientWidth);

    // 3. Narrower viewport re-fits the wrapped table without creating a horizontal scrollbar.
    await page.setViewportSize({ width: 1320, height: 900 });
    await expect
      .poll(async () => {
        const { scrollWidth, clientWidth } = await readScrollDelta();
        return clientWidth < wrappedWide.clientWidth && scrollWidth <= clientWidth;
      })
      .toBe(true);

    // 4. Edit mode grid must also fit without horizontal overflow.
    await tableBlock.locator('tbody tr').first().locator('td').nth(0).click();
    await expect(tableBlock).toHaveClass(/sb-editing/);
    const editOverflow = await tableBlock.locator('.sb-table-grid-wrap').evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(editOverflow.scrollWidth).toBeLessThanOrEqual(editOverflow.clientWidth);
    await page.locator(`${HOST_SELECTOR} h1`).click();
    await expect(tableBlock).not.toHaveClass(/sb-editing/);

    // 5. Explicit Fit table to width must match the container without overflow.
    await tableBlock.locator('thead th').first().hover();
    await tableBlock.locator('.sb-col-handle-btn').click();
    await tableBlock.locator('.sb-table-ctx-menu [data-menu-act="table-fit"]').click();
    const fitted = await readScrollDelta();
    expect(fitted.scrollWidth).toBeLessThanOrEqual(fitted.clientWidth);
  });

  test('m. @viewer @tables table controls omit Move Left/Right and alignments, keep table gutter visible, and support Select/Move whole table', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 960, height: 800 });
    await openSidebarFile(page, 'specs/password-rules.md');
    await expect(page.locator('#ide-active-tab-name')).toHaveText('password-rules.md');

    const tableBlock = page.locator(`${HOST_SELECTOR} .sb-block[data-block-type="table"]`).first();
    await expect(tableBlock).toBeVisible();
    await tableBlock.scrollIntoViewIfNeeded();

    // 1. Left table gutter stays inside #spec-editor-host bounds on narrower viewports
    await tableBlock.hover();
    const gutter = tableBlock.locator(':scope > .sb-block-gutter');
    await assertWithinHostBounds(page, gutter, 'Table block gutter');
    await expect(gutter).toHaveCSS('opacity', '1');

    // 2. View-mode column menu omits Move Left/Right and alignments, includes Select table and Move table up/down
    await tableBlock.locator('thead th').first().hover();
    await tableBlock.locator('.sb-col-handle-btn').click();
    const ctxMenu = tableBlock.locator('.sb-table-ctx-menu');
    await expect(ctxMenu).toBeVisible();
    await expect(ctxMenu.locator('[data-menu-act="col-move-left"]')).toHaveCount(0);
    await expect(ctxMenu.locator('[data-menu-act="col-move-right"]')).toHaveCount(0);
    await expect(ctxMenu.locator('[data-menu-act="col-align"]')).toHaveCount(0);
    await expect(ctxMenu.locator('[data-menu-act="table-select"]')).toHaveCount(1);
    await expect(ctxMenu.locator('[data-menu-act="table-move-up"]')).toHaveCount(1);
    await expect(ctxMenu.locator('[data-menu-act="table-move-down"]')).toHaveCount(1);

    // 3. Select table in view mode selects the table and opens the selection action bar with Copy & Delete
    await ctxMenu.locator('[data-menu-act="table-select"]').click();
    const actionBar = page.locator(`${HOST_SELECTOR} .sb-actionbar`);
    await expect(actionBar).toBeVisible();
    await expect(actionBar.locator('[data-act-id="table:copy-markdown"]')).toHaveCount(1);
    await expect(actionBar.locator('[data-act-id="block:delete"]')).toHaveCount(1);

    // 4. Move table up reorders the table above its preceding block
    const beforeId = await tableBlock.getAttribute('data-block-id');
    const beforeStart = Number(await tableBlock.getAttribute('data-start-line'));
    await tableBlock.locator('thead th').first().hover();
    await tableBlock.locator('.sb-col-handle-btn').click();
    await ctxMenu.locator('[data-menu-act="table-move-up"]').click();
    const movedTable = page.locator(`${HOST_SELECTOR} .sb-block[data-block-type="table"]`).first();
    const afterStart = Number(await movedTable.getAttribute('data-start-line'));
    expect(afterStart).toBeLessThan(beforeStart);
    expect(beforeId).not.toBeNull();

    // 5. Edit-mode column menu also omits Move Left/Right & alignments, keeps gutter visible on hover, and Select table selects all cells
    await movedTable.locator('tbody tr').first().locator('td').first().click();
    await expect(movedTable).toHaveClass(/sb-editing/);
    await movedTable.hover();
    await assertWithinHostBounds(page, movedTable.locator(':scope > .sb-block-gutter'), 'Edit table block gutter');

    await movedTable.locator('thead th').first().hover();
    await movedTable.locator('.sb-col-handle-btn').click();
    const editMenu = movedTable.locator('.sb-table-ctx-menu');
    await expect(editMenu).toBeVisible();
    await expect(editMenu.locator('[data-menu-act="col-move-left"]')).toHaveCount(0);
    await expect(editMenu.locator('[data-menu-act="col-move-right"]')).toHaveCount(0);
    await expect(editMenu.locator('[data-menu-act="col-align-left"]')).toHaveCount(0);
    await expect(editMenu.locator('[data-menu-act="col-align-center"]')).toHaveCount(0);
    await expect(editMenu.locator('[data-menu-act="col-align-right"]')).toHaveCount(0);
    await editMenu.locator('[data-menu-act="table-select"]').click();
    const cellCount = await movedTable.locator('th, td').count();
    await expect(movedTable.locator('.sb-table-cell-selected')).toHaveCount(cellCount);
  });

  test('n. @viewer @editor @sidebar switching files with unsaved text asks to stay, save or discard', async ({ page }) => {
    const host = page.locator(HOST_SELECTOR);
    const dialog = page.locator('.sb-dialog');
    const paragraph = host.locator('.sb-block[data-block-type="paragraph"]:not(.sb-diff-block)').first();
    const type = async (text: string) => {
      await paragraph.click();
      await expect(paragraph).toHaveClass(/sb-editing/);
      await page.keyboard.press('End');
      await page.keyboard.type(text);
    };
    const first = 'specs/sign-up-and-login.md';
    const second = 'specs/profile-settings.md';

    await type(' KEEPME');
    await openSidebarFile(page, second);
    await expect(dialog).toContainText('Unsaved changes');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(host.locator('.sb-doc')).toContainText('KEEPME');

    await openSidebarFile(page, second);
    await dialog.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(host.locator('.sb-doc')).not.toContainText('KEEPME');
    await openSidebarFile(page, first);
    await expect(host.locator('.sb-doc')).toContainText('KEEPME');

    await type(' DROPME');
    await openSidebarFile(page, second);
    await dialog.getByRole('button', { name: 'Discard', exact: true }).click();
    await expect(host.locator('.sb-doc')).not.toContainText('KEEPME');
    await openSidebarFile(page, first);
    await expect(host.locator('.sb-doc')).toContainText('KEEPME');
    await expect(host.locator('.sb-doc')).not.toContainText('DROPME');
  });

  test('@viewer @toolbar Discard drops unsaved text and Undo brings it back', async ({ page }) => {
    const paragraph = page.locator(`${HOST_SELECTOR} .sb-block[data-block-type="paragraph"]`).first();
    await paragraph.click();
    await expect(paragraph).toHaveClass(/sb-editing/);
    await page.keyboard.press('End');
    await page.keyboard.type(' UNSAVED-MARK');

    const discardBtn = page.locator('#sb-cancel-btn');
    const saveBtn = page.locator('#sb-save-btn');
    await expect(discardBtn).toBeVisible();
    await expect(page.locator('#sb-toolbar-edit-sep')).toBeVisible();
    await discardBtn.click();

    const doc = page.locator(`${HOST_SELECTOR} .sb-doc`);
    const status = page.locator('#sb-save-status');
    await expect(doc).not.toContainText('UNSAVED-MARK');
    await expect(saveBtn).toBeHidden();
    await expect(status).toContainText('Changes discarded');

    await status.getByRole('button', { name: 'Undo' }).click();
    await expect(doc).toContainText('UNSAVED-MARK');
    await expect(saveBtn).toBeVisible();
  });

  test('@viewer the board next to a host sidebar marks what Git reports as changed', async ({ page }) => {
    // Adds stories, Git and the board to the demo host, which shows the file list outside the page as VS Code does.
    await page.route('**/demoMain.ts*', async (route) => {
      const response = await route.fetch();
      const setup = `
        for (const n of [1, 2, 3]) files.set('stories/us-' + n + '.us.md', { modifiedAt: '2026-12-01T00:00:00Z', content: '---\\nid: US-' + n + '\\nstatus: Draft\\n---\\n# Story ' + n + (n === 3 ? '\\n\\n[Screen](../pages/screen.html)' : '') });
        const git = window.__GIT__ = { asked: 0, listeners: [], openBoard: [] };
        adapter.readMarkdownFiles = async (paths) => paths.map((path) => ({ path, text: files.get(path)?.content ?? '' }));
        adapter.onOpenBoard = (cb) => git.openBoard.push(cb);
        adapter.git.getSetupState = async () => ({ gitInstalled: true, dontAskAgain: true, trackedRoots: [''], untrackedFolders: [] });
        adapter.git.getStatus = async () => { git.asked++; return [{ path: 'stories/us-1.us.md', status: 'untracked', staged: false }]; };
        adapter.git.onStatusChanged = (cb) => git.listeners.push(cb);
        mountSpecBrowser(editorHost, adapter);`;
      const body = (await response.text()).replace('mountSpecBrowser(editorHost, adapter);', () => setup);
      await route.fulfill({ response, body });
    });
    type Git = { asked: number; listeners: ((c: unknown[]) => void)[]; openBoard: ((scope: string) => void)[] };
    await page.goto('/');
    await expect(page.locator(`${HOST_SELECTOR} .sb-doc h1`).first()).toBeVisible();
    const git = <T>(run: (g: Git) => T) => page.evaluate(`(${run})(window.__GIT__)`) as Promise<T>;
    expect(await git((g) => g.asked), 'a page without the board does not run Git').toBe(0);
    await git((g) => g.openBoard.forEach((cb) => cb('')));
    const marks = page.locator(`${HOST_SELECTOR} .sb-bp-card .sb-tree-change`);
    await expect(page.locator(`${HOST_SELECTOR} .sb-bp-card`)).toHaveCount(3);
    await expect(marks).toHaveCount(1);
    await expect(marks).toHaveAttribute('title', 'New file');
    // A commit of the first story, then an edit of the second.
    await git((g) => g.listeners.forEach((cb) => cb([{ path: 'stories/us-2.us.md', status: 'modified', staged: false }])));
    await expect(marks).toHaveAttribute('title', 'Updated');
    await expect(page.locator(`${HOST_SELECTOR} .sb-bp-card[data-kind]`)).toContainText('US-2');
    expect(await git((g) => g.asked)).toBe(1);
    // A linked wireframe changed, but its story did not.
    await git((g) => g.listeners.forEach((cb) => cb([{ path: 'pages/screen.html', status: 'modified', staged: false }])));
    await expect(page.locator(`${HOST_SELECTOR} .sb-bp-card[data-kind]`)).toHaveCount(0);
    await expect(page.locator(`${HOST_SELECTOR} .sb-bp-card`, { hasText: 'US-3' }).locator('.sb-bp-visuals .sb-tree-change')).toHaveAttribute('title', 'Updated');
  });

  test('@viewer a picked folder outside the workspace shows its specs after Allow, until Remove access', async ({ page }) => {
    // Adds a linked folder to the demo host, and reads it only while it is allowed, as the extension does.
    await page.route('**/demoMain.ts*', async (route) => {
      const response = await route.fetch();
      const setup = `
        for (const n of [1, 2]) files.set('shared/us-' + n + '.us.md', { modifiedAt: '2026-12-01T00:00:00Z', content: '---\\nid: US-' + n + '\\nstatus: Draft\\n---\\n# Shared story ' + n });
        let allowed = false;
        const changed = [];
        const list = adapter.listTree.bind(adapter);
        adapter.listTree = async () => (await list()).map((node) => node.path === 'shared' ? { ...node, symlink: true, link: { real: '/elsewhere/specs', allowed } } : node);
        adapter.readMarkdownFiles = async (paths) => paths.map((path) => ({ path, text: path.startsWith('shared/') && !allowed ? null : files.get(path)?.content ?? '' }));
        const onTreeChanged = adapter.onTreeChanged.bind(adapter);
        adapter.onTreeChanged = (cb) => { changed.push(cb); return onTreeChanged(cb); };
        const allow = (next) => async () => { allowed = next; changed.forEach((cb) => cb()); };
        adapter.allowSpecLinks = allow(true);
        adapter.disallowSpecLinks = allow(false);
        adapter.onOpenSpecFolders = (cb) => { window.__openSpecFolders = cb; };
        mountSpecBrowser(editorHost, adapter);`;
      const body = (await response.text()).replace('mountSpecBrowser(editorHost, adapter);', () => setup);
      await route.fulfill({ response, body });
    });
    await page.goto('/');
    await expect(page.locator(`${HOST_SELECTOR} .sb-doc h1`).first()).toBeVisible();
    await page.evaluate(`window.__openSpecFolders('shared', 'setup')`);

    const note = page.locator(`${HOST_SELECTOR} .sb-sfp-link`);
    const preview = page.locator(`${HOST_SELECTOR} .sb-sfp-preview-status`);
    await expect(note).toContainText('outside your project: /elsewhere/specs');
    await expect(preview).toHaveText('0 specs');
    await note.getByRole('button', { name: 'Allow' }).click();
    await expect(note).toContainText('Allowed on this computer');
    await expect(preview).toHaveText('2 specs');
    await expect(note.getByRole('button', { name: 'Remove access' })).toBeFocused();
    await note.getByRole('button', { name: 'Remove access' }).click();
    await expect(preview).toHaveText('0 specs');
    await expect(note.getByRole('button', { name: 'Allow' })).toBeVisible();
  });

  test('@viewer the columns say who last updated a file that Git has', async ({ page }) => {
    await page.route('**/demoMain.ts*', async (route) => {
      const response = await route.fetch();
      const setup = `
        files.set('specs/notes.txt', { modifiedAt: '2026-12-01T00:00:00Z', content: 'note' });
        const log = adapter.git.getLog;
        adapter.git.getLog = async (path) => path !== 'specs/notes.txt' ? log(path) : { status: 'ok', changedSinceHead: false, hasMore: false,
          commits: [{ hash: 'abc1234', shortHash: 'abc1234', subject: 's', authorName: 'Mai Nguyen', authorDate: '2026-05-02T09:30:00.000Z' }] };
        mountSpecBrowser(editorHost, adapter);`;
      const body = (await response.text()).replace('mountSpecBrowser(editorHost, adapter);', () => setup);
      await route.fulfill({ response, body });
    });
    await page.goto('/');
    const host = page.locator(HOST_SELECTOR);
    await host.locator('.sb-addr-field .sb-crumb[data-crumb="0"]', { hasText: 'specs' }).click();
    await host.locator('.sb-colb-row[data-open-path="specs/notes.txt"]').click();
    await expect(host.getByRole('group', { name: 'Details of notes.txt' })).toContainText(/Last updated by\s*Mai Nguyen/);
  });

  test('@viewer with two workspace folders, an epic is pinned in the file of its own folder', async ({ page }) => {
    // Gives the demo host two workspace folders: every path starts with the folder name.
    await page.route('**/demoMain.ts*', async (route) => {
      const response = await route.fetch();
      const setup = `
        files.clear();
        for (const [folder, id, title] of [['web app', 3, 'Zeta'], ['mobile', 1, 'Alpha'], ['mobile', 2, 'Beta']]) {
          files.set(folder + '/epics/' + title.toLowerCase() + '.epic.md', { modifiedAt: '2026-12-01T00:00:00Z', content: '---\\nid: EP-' + id + '\\ntitle: ' + title + ' epic\\nstatus: Draft\\n---\\n# ' + title + ' epic\\n' });
        }
        const plainTree = adapter.listTree;
        adapter.listTree = async () => (await plainTree()).map((node) => ({ ...node, workspaceRoot: true }));
        adapter.readMarkdownFiles = async (paths) => paths.map((path) => ({ path, text: files.get(path)?.content ?? '' }));
        // As the extension: a name is looked up next to its document only.
        adapter.readTextFile = async (name, doc) => {
          const text = files.get(doc.slice(0, doc.lastIndexOf('/') + 1) + name)?.content;
          if (text === undefined) throw new Error('File not found: ' + name);
          return text;
        };
        window.__PINS__ = { openBoard: [], saved: () => [...files].filter(([path]) => path.endsWith('.yaml')).map(([path, file]) => [path, file.content]) };
        adapter.onOpenBoard = (cb) => window.__PINS__.openBoard.push(cb);
        mountSpecBrowser(editorHost, adapter);`;
      const body = (await response.text()).replace('mountSpecBrowser(editorHost, adapter);', () => setup);
      await route.fulfill({ response, body });
    });
    type Pins = { openBoard: ((scope: string) => void)[]; saved(): [string, string][] };
    const host = <T>(run: (h: Pins) => T) => page.evaluate(`(${run})(window.__PINS__)`) as Promise<T>;
    await page.goto('/?home');
    await expect(page.locator(`${HOST_SELECTOR} .sb-root`)).toBeVisible();
    await host((h) => h.openBoard.forEach((cb) => cb('')));
    const cards = page.locator(`${HOST_SELECTOR} [data-bp-col="open"] .sb-bp-cover`);
    await expect(cards).toHaveCount(3);
    await expect(cards.last()).toContainText('Zeta epic');
    await cards.last().hover();
    await page.getByRole('button', { name: 'Pin Zeta epic to the top' }).click();
    await expect(cards.first()).toContainText('Zeta epic');
    await expect(page.getByRole('button', { name: 'Unpin Zeta epic' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => host((h) => h.saved().map(([path]) => path))).toEqual(['web app/.spec-explorer.yaml']);
    expect((await host((h) => h.saved()))[0][1]).toContain('  - epics/zeta.epic.md');
  });

  test('@viewer the board shows saved specs before it reads the files, then adds the visuals', async ({ page }) => {
    await page.route('**/demoMain.ts*', async (route) => {
      const response = await route.fetch();
      const setup = `
        const path = 'stories/us-1.us.md';
        const story = { key: path, path, heading: null, level: 'story', kind: null, id: 'US-1', title: 'Saved story', status: 'Draft', priority: '', parent: null, parentReason: null, conflict: null, dependsOn: [], stages: null };
        files.set(path, { modifiedAt: '2026-12-01T00:00:00Z', content: '---\\nid: US-1\\nstatus: Draft\\n---\\n# Saved story\\n\\n[Screen](../pages/screen.html)' });
        const host = window.__HOST__ = { reads: 0, refreshed: 0, openBoard: [] };
        const mayRead = new Promise((resolve) => { host.allowReads = resolve; });
        adapter.readMarkdownFiles = async (paths) => { host.reads++; await mayRead; return paths.map((path) => ({ path, text: files.get(path)?.content ?? '' })); };
        adapter.savedSpecs = { load: async () => ({ items: [story], clues: [], unread: [] }), save: async () => {} };
        adapter.refreshFiles = async () => { host.refreshed++; };
        adapter.onOpenBoard = (cb) => host.openBoard.push(cb);
        mountSpecBrowser(editorHost, adapter);`;
      const body = (await response.text()).replace('mountSpecBrowser(editorHost, adapter);', () => setup);
      await route.fulfill({ response, body });
    });
    type Host = { reads: number; refreshed: number; allowReads(): void; openBoard: ((scope: string) => void)[] };
    const host = <T>(run: (h: Host) => T) => page.evaluate(`(${run})(window.__HOST__)`) as Promise<T>;
    await page.goto('/');
    await expect(page.locator(`${HOST_SELECTOR} .sb-doc h1`).first()).toBeVisible();
    expect(await host((h) => h.reads), 'an open file needs only the saved specs').toBe(0);
    await host((h) => h.openBoard.forEach((cb) => cb('')));
    const card = page.locator(`${HOST_SELECTOR} .sb-bp-card`);
    await expect(card).toContainText('Saved story');
    await expect(card.locator('.sb-bp-visuals')).toHaveCount(0);
    await host((h) => h.allowReads());
    await expect(card.locator('.sb-bp-visuals')).toHaveCount(1);
    await page.locator('#sb-settings-btn').click();
    await page.locator('#sb-nav-reload').click();
    await expect.poll(() => host((h) => h.refreshed), { message: 'Reload reads the real files' }).toBe(1);
  });

  test('@viewer @editor a JSON file changed on disk during unsaved edits asks what to keep', async ({ page }) => {
    const jsonPath = 'specs/global.json';
    const original = '{\n  "a": 1,\n  "b": 2,\n  "c": 3,\n  "d": 4\n}\n';
    const outside = original.replace('"d": 4', '"d": 40');
    // Adds a JSON file to the demo workspace and exposes its list of simulated outside edits.
    await page.route('**/readmeFixtures.ts*', async (route) => {
      const response = await route.fetch();
      const entry = JSON.stringify({ modifiedAt: '2026-12-01T00:00:00Z', content: original });
      const body = `${await response.text()}\nREADME_FILES[${JSON.stringify(jsonPath)}] = ${entry};\nwindow.__AI_EDITS__ = README_AI_EDITS;`;
      await route.fulfill({ response, body });
    });
    await page.goto('/');
    await openSidebarFile(page, jsonPath);

    const editOutside = (content: string) =>
      page.evaluate(
        ([path, text]) => {
          const w = window as unknown as {
            __AI_EDITS__: { path: string; content: string }[];
            __DEMO__: { triggerAiBatchEdit(): void };
          };
          w.__AI_EDITS__.splice(0, w.__AI_EDITS__.length, { path: path!, content: text! });
          w.__DEMO__.triggerAiBatchEdit();
        },
        [jsonPath, content]
      );
    const editor = page.locator(`${HOST_SELECTOR} .sb-doc .cm-content`);
    const banner = page.locator(`${HOST_SELECTOR} .sb-notice-banner`);
    const saveBtn = page.locator('#sb-save-btn');

    await editor.click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.type(' ');
    await expect(saveBtn).toBeVisible();

    await editOutside(outside);
    await expect(banner).toContainText('changed outside the editor');

    // The file on disk goes back to what we loaded: nothing left to ask.
    await editOutside(original);
    await expect(banner).toHaveCount(0);

    await editOutside(outside);
    await banner.getByRole('button', { name: 'Merge both' }).click();
    await expect(banner).toHaveCount(0);
    await expect(editor).toContainText('"d": 40');
    await expect(editor.locator('.cm-line').first()).toHaveText(' {');
    await saveBtn.click();
    await expect(saveBtn).toBeHidden();

    await editor.click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.type(' ');
    await editOutside(original);
    await banner.getByRole('button', { name: 'Use theirs' }).click();
    await expect(banner).toHaveCount(0);
    await expect(saveBtn).toBeHidden();
    await expect(editor).toContainText('"d": 4');
    await expect(editor).not.toContainText('"d": 40');

    await page.keyboard.press('Escape');
    await editor.click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.type(' ');
    await editOutside(outside);
    await banner.getByRole('button', { name: 'Keep mine' }).click();
    await saveBtn.click();
    await expect(saveBtn).toBeHidden();
    await expect(banner).toHaveCount(0);
  });

  test('a tab hidden by the host stops reloading the file list and catches up once when shown', async ({ page }) => {
    // The demo host with a VS Code-like tab: its own file list, and a way to hide the tab.
    await page.route('**/demoMain.ts*', async (route) => {
      const response = await route.fetch();
      const mount = 'mountSpecBrowser(editorHost, adapter);';
      const source = await response.text();
      expect(source).toContain(mount);
      const body = source.replace(
        mount,
        `const listTree = adapter.listTree;
        window.__TAB__ = { lists: 0, setVisible: null, treeChanged: () => treeChangedListeners.forEach((cb) => cb()) };
        ${mount.replace(
          'adapter',
          `{ ...adapter,
            capabilities: { ...adapter.capabilities, sidebarFileBrowser: true },
            listTree: (...args) => { window.__TAB__.lists++; return listTree.apply(adapter, args); },
            onTabVisibility: (cb) => { window.__TAB__.setVisible = cb; return () => {}; } }`
        )}`
      );
      await route.fulfill({ response, body });
    });
    await page.goto('/');
    await expect(page.locator(`${HOST_SELECTOR} .sb-block`).first()).toBeVisible();

    type Tab = { lists: number; setVisible(visible: boolean): void; treeChanged(): void };
    const lists = () => page.evaluate(() => (window as unknown as { __TAB__: Tab }).__TAB__.lists);
    const act = (step: 'hide' | 'show' | 'change') =>
      page.evaluate((s) => {
        const tab = (window as unknown as { __TAB__: Tab }).__TAB__;
        if (s === 'change') tab.treeChanged();
        else tab.setVisible(s === 'show');
      }, step);

    await expect.poll(lists).toBeGreaterThan(0);
    await page.waitForTimeout(1000);
    const start = await lists();
    await act('change');
    await expect.poll(lists).toBe(start + 1);

    await act('hide');
    await act('change');
    await act('change');
    await page.waitForTimeout(600);
    expect(await lists()).toBe(start + 1);

    await act('show');
    await expect.poll(lists).toBe(start + 2);
    await page.waitForTimeout(600);
    expect(await lists()).toBe(start + 2);
  });
});
