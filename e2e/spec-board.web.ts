import { expect, test, type Page } from '@playwright/test';
import { ASSET_PAGE, ASSET_PAGE_LOADED, assetPageStates } from './htmlPageFixture';

const FOLDER = 'web-e2e-specs';
const story = (n: number, epic: string, status: string, more = '') =>
  `---\nid: US-${n}\ntitle: ${['Pick a date', 'See free rooms', 'Cancel a booking', 'Invite people', 'Export the month', 'Set a reminder'][n % 6]} ${n}\nepic-id: ${epic}\nstatus: ${status}\n${more}---\n# Story ${n}\n\nBody of story ${n}.\n`;
const SPECS: Record<string, string> = {
  'README.md': '# Read me\n',
  'epics/room-booking/room-booking.epic.md': '---\nid: EP-1\ntitle: Room booking\nstatus: In Progress\n---\n# Room booking\n',
  'epics/reports/reports.epic.md': '---\nid: EP-2\ntitle: Reports and exports for office managers\nstatus: Draft\n---\n# Reports\n',
  ...Object.fromEntries(
    Array.from({ length: 40 }, (_, i) => {
      const n = i + 1;
      const status = n <= 25 ? 'Draft' : n <= 32 ? 'In Progress' : n <= 38 ? 'Done' : 'Waiting for Bob';
      const more = `priority: ${['High', 'Medium', 'Low'][n % 3]}\n${n === 26 ? 'depends-on: [US-1]\n' : n === 27 ? 'depends-on: [US-4]\n' : ''}`;
      return [`user-stories/us-${n}.us.md`, story(n, n % 4 ? 'EP-1' : 'EP-2', status, more)];
    })
  ),
};

async function openFolder(page: Page, files: Record<string, string>): Promise<void> {
  await page.addInitScript((folder) => {
    window.showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
  }, FOLDER);
  await page.goto('/');
  await page.evaluate(
    async ({ folder, files }) => {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
      for (const [path, text] of Object.entries(files)) {
        const parts = path.split('/');
        let dir = root;
        for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
        const writable = await (await dir.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
        await writable.write(text);
        await writable.close();
      }
    },
    { folder: FOLDER, files }
  );
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('#app .sb-root')).toBeVisible();
}

const allSpecs = (page: Page) => page.locator('.sb-tree-item[data-spec-key=":all"]');

/** The stories of an epic are cards on its own board. A press on its card, beside the title, opens that board. */
const openEpic = (page: Page, title: string) => page.locator('.sb-bp-card', { hasText: title }).click({ position: { x: 4, y: 4 } });

const optionsButton = (page: Page) => page.getByRole('button', { name: 'Board options' });

const sortBy = async (page: Page, name: string) => {
  await optionsButton(page).click();
  await page.getByRole('menuitemradio', { name, exact: true }).click();
};

/** A spec always shows in the sheet first. Its button opens the full page. */
const openFull = async (page: Page) => {
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(sheet).toHaveCount(0);
};

const scrollTop = (page: Page) =>
  page.evaluate(() => Math.max(window.scrollY, ...[...document.querySelectorAll('*')].filter((el) => el.contains(document.querySelector('.sb-bp'))).map((el) => el.scrollTop)));

test.describe('@web spec board', () => {
  test('List view: switch, expand, search, sort, and stay on the list after Back', async ({ page }) => {
    await openFolder(page, SPECS);
    await allSpecs(page).click();
    // Cards stay inside their column.
    const column = (await page.locator('[data-bp-col="progress"]').first().boundingBox())!;
    const card = (await page.locator('[data-bp-col="progress"] .sb-bp-card').first().boundingBox())!;
    expect(card.width).toBeLessThanOrEqual(column.width + 1);

    await page.getByRole('tab', { name: 'List', exact: true }).click();
    const rows = page.locator('.sb-bp-list tbody tr');
    await expect(rows).toHaveCount(2);
    const toggle = page.getByRole('button', { name: 'Items in Room booking' });
    await toggle.press('Enter');
    await expect(rows).toHaveCount(32);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toBeFocused();
    // One menu entry: close all rows, then open all.
    await optionsButton(page).click();
    await page.getByRole('menuitem', { name: 'Collapse all', exact: true }).click();
    await expect(rows).toHaveCount(2);
    await expect(optionsButton(page)).toBeFocused();
    await optionsButton(page).click();
    await page.getByRole('menuitem', { name: 'Expand all', exact: true }).click();
    await expect(rows).toHaveCount(42);
    await sortBy(page, 'Title');
    await expect(rows.nth(1)).toContainText('Cancel a booking');
    await page.getByRole('searchbox', { name: 'Search epics and stories' }).fill('US-26');
    await expect(rows).toHaveCount(2);
    await rows.nth(1).locator('.sb-bp-name').click();
    await openFull(page);
    await expect(page.locator('#sb-doc')).toContainText('Body of story 26.');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(rows).toHaveCount(2);
    await expect(page.getByRole('tab', { name: 'List', exact: true })).toHaveAttribute('aria-selected', 'true');
  });

  test('an epic card opens its board, its stories open inside it, and the search and newest file work', async ({ page }) => {
    await openFolder(page, SPECS);
    await allSpecs(page).click();
    const cards = page.locator('.sb-bp-card');
    await expect(cards).toHaveCount(2);
    const reports = cards.filter({ hasText: 'Reports and exports' });
    const toggle = reports.getByRole('button', { name: /stor(y|ies) in Reports and exports/ });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(reports.locator('.sb-bp-file').first()).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // A sheet that opens and closes while the list still slides shut: the focus stays on the card.
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await reports.evaluate((card) => {
      card.querySelector<HTMLElement>('.sb-bp-files-toggle')!.click();
      card.querySelector<HTMLElement>('.sb-bp-full')!.click();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await expect(reports.locator('.sb-bp-fold')).toHaveCount(0);
    await expect(reports.locator('.sb-bp-cover')).toBeFocused();
    // The title shows the spec in the sheet, and the rest of the card opens the board.
    for (const part of ['.sb-bp-full', '.sb-bp-id']) {
      await reports.locator(part).first().click();
      await expect(page.getByRole('dialog')).toContainText('Reports and exports');
      await page.keyboard.press('Escape');
      await expect(reports.locator('.sb-bp-cover')).toBeFocused();
    }
    await reports.locator('.sb-bp-full').click();
    await openFull(page);
    await expect(page.locator('#sb-doc')).toContainText('Reports and exports');
    await page.keyboard.press('Alt+ArrowLeft');
    await reports.click({ position: { x: 4, y: 4 } });
    await expect(page.locator('.sb-bp h1')).toContainText('Reports and exports');
    await allSpecs(page).click();

    const filter = page.getByRole('searchbox', { name: 'Search epics and stories' });
    await filter.fill('office rep');
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('Reports and exports');
    await expect(filter).toBeFocused();
    await page.screenshot({ path: test.info().outputPath('board-filter.png') });
    await filter.fill('nothing');
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(cards).toHaveCount(2);
    await expect(filter).toBeFocused();

    await page.evaluate(
      async ({ folder, text }) => {
        const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
        const writable = await (await (await root.getDirectoryHandle('user-stories')).getFileHandle('us-8.us.md')).createWritable();
        await writable.write(text);
        await writable.close();
      },
      { folder: FOLDER, text: story(8, 'EP-2', 'Draft') }
    );
    await sortBy(page, 'Last updated');
    await expect(cards.first()).toContainText('Reports and exports');
    await page.getByRole('tab', { name: 'List', exact: true }).click();
    const rows = page.locator('.sb-bp-list tbody tr');
    await page.getByRole('button', { name: 'Items in Reports and exports' }).click();
    await expect(rows.nth(1)).toContainText('US-8');
    // The state is a dot, as in the sidebar. A row has no button for the visuals.
    await expect(rows.nth(1).locator('.sb-bp-status svg')).toBeHidden();
    await expect(page.locator('.sb-bp-list .sb-bp-visuals')).toHaveCount(0);
    // The empty space of a row does what its name does.
    await rows.nth(1).locator('td').nth(2).click();
    await expect(page.getByRole('dialog')).toContainText('Body of story 8.');
    await page.keyboard.press('Escape');
    await expect(rows.nth(1).locator('.sb-bp-name')).toBeFocused();
    await rows.first().locator('td').nth(1).click();
    await expect(page.locator('.sb-bp h1')).toContainText('Reports and exports');
  });

  test('a story folder shows its files in the sidebar, on the card and in the list, and the columns can be resized', async ({ page, context }) => {
    const folder = 'user-stories/us-50-export';
    await openFolder(page, {
      ...SPECS,
      [`${folder}/us-50-export.md`]: story(50, 'EP-2', 'In Progress'),
      [`${folder}/plan.md`]: '# Plan\n\nThe plan.\n',
      [`${folder}/research/notes.md`]: '# Notes\n',
      ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`epics/reports/research/r${i + 10}.md`, `# Research ${i + 10}\n`])),
    });
    const specs = page.locator('.sb-fb-specs');
    await specs.locator('[data-spec-key="epics/reports/reports.epic.md"] .sb-tree-type-icon').click();
    await specs.locator(`[data-spec-key="${folder}/us-50-export.md"] .sb-tree-chevron`).click();
    await specs.locator(`[data-spec-key="${folder}/research"]`).click();
    await expect(specs.locator(`[data-spec-key="${folder}/research/notes.md"]`)).toBeVisible();
    await specs.locator(`[data-spec-key="${folder}/plan.md"]`).click();
    await expect(page.locator('#sb-doc')).toContainText('The plan.');

    await allSpecs(page).click();
    // The files are no stories.
    await expect(allSpecs(page)).toHaveAttribute('title', /of 41 closed/);
    const epicCard = page.locator('.sb-bp-card', { hasText: 'Reports and exports' });
    // A parent has its files too.
    await epicCard.getByRole('button', { name: /^12 files in the folder of Reports/ }).click();
    await expect(epicCard.locator('.sb-bp-file')).toHaveCount(12);
    await epicCard.click({ position: { x: 4, y: 4 } });
    const card = page.locator('.sb-bp-card', { hasText: 'US-50' });
    await card.getByRole('button', { name: /^2 files/ }).click();
    await expect(card.locator('.sb-bp-file')).toHaveText(['plan.md', 'research/notes.md']);
    // A file opens over the board, and the board stays as it is.
    const sheet = page.locator('.sb-link-modal');
    await card.locator('.sb-bp-file', { hasText: 'plan.md' }).click();
    await expect(sheet.locator('h1')).toHaveText('Plan');
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(card.locator('.sb-bp-file', { hasText: 'plan.md' })).toBeFocused();
    await allSpecs(page).click();
    await page.getByRole('tab', { name: 'List', exact: true }).click();
    await page.getByRole('button', { name: 'Items in Reports and exports' }).click();
    await page.getByRole('button', { name: 'Files in Cancel a booking 50' }).click();
    // Two files of the story, and all twelve of the epic.
    await expect(page.locator('.sb-bp-file-row')).toHaveCount(14);
    // A file starts below the ID of its story.
    const left = async (selector: string) => (await page.locator(selector).first().boundingBox())!.x;
    expect(Math.abs((await left('.sb-bp-file-row .sb-bp-file')) - (await left('tr:has(+ .sb-bp-file-row) .sb-bp-id')))).toBeLessThan(2);

    const parent = page.locator('.sb-bp-branch').first();
    expect(await parent.evaluate((el) => getComputedStyle(el).cursor)).toBe('pointer');
    const width = async (n: number) => (await page.locator('.sb-bp-list thead th').nth(n).boundingBox())!.width;
    const [item, status] = [await width(0), await width(1)];
    const edge = page.getByRole('separator', { name: 'Resize Item' });
    const box = (await edge.boundingBox())!;
    await page.mouse.move(box.x + 5, box.y + 10);
    await page.mouse.down();
    await page.mouse.move(box.x + 5 - 40, box.y + 10, { steps: 3 });
    await page.mouse.up();
    expect(Math.abs((await width(0)) - (item - 40))).toBeLessThan(3);
    expect(Math.abs((await width(1)) - (status + 40))).toBeLessThan(3);
    await page.reload();
    await allSpecs(page).click();
    expect(Math.abs((await width(1)) - (status + 40))).toBeLessThan(3);
    await edge.focus();
    await page.keyboard.press('ArrowRight');
    await expect(edge).toBeFocused();
    expect(Math.abs((await width(1)) - (status + 24))).toBeLessThan(3);
    await edge.dblclick();
    expect(await width(1)).toBeLessThan(status);
    await page.getByRole('button', { name: 'Items in Reports and exports' }).click();
    expect(Math.abs((await width(1)) - status)).toBeLessThan(3);
    await page.getByRole('button', { name: 'Files in Cancel a booking 50' }).click();
    await page.locator('.sb-bp-file', { hasText: 'plan.md' }).click();
    const [tab] = await Promise.all([context.waitForEvent('page'), sheet.getByRole('button', { name: 'Open in Tab' }).click()]);
    await expect(tab.locator('#sb-doc')).toContainText('The plan.');
  });

  test('the blocking card is marked, and search results open on the board or in this tab', async ({ page }) => {
    await openFolder(page, {
      ...SPECS,
      'user-stories/us-90.us.md': '---\nid: US-90\ntitle: Clean the rooms\nstatus: In Progress\ndepends-on: [US-1]\n---\n# Story 90\n',
    });
    await allSpecs(page).click();
    await sortBy(page, 'ID');
    const blockedBy = (id: string) => page.locator('.sb-bp-blocked .sb-bp-ref', { hasText: new RegExp(`^${id}$`) });
    const booking = page.locator('.sb-bp-card', { hasText: 'Room booking' });
    // The stories inside an epic card do not show what blocks them.
    await booking.getByRole('button', { name: /stories in Room booking/ }).click();
    await expect(booking.locator('.sb-bp-files')).toBeVisible();
    await expect(booking.locator('.sb-bp-blocked')).toHaveCount(0);
    // The blocking story is inside an epic card: the card is marked.
    await blockedBy('US-1').first().hover();
    await expect(booking).toHaveClass(/is-blocker/);
    await page.locator('.sb-bp h1').hover();
    await expect(page.locator('.is-blocker')).toHaveCount(0);

    const search = async (text: string, option: RegExp) => {
      await page.keyboard.press('Control+l');
      await page.locator('.sb-colb-field input').fill(text);
      await page.locator('.sb-colb-results').getByRole('option', { name: option }).first().click();
    };
    // An epic, by file and by folder, opens its board.
    await search('room-booking.epic', /room-booking\.epic\.md/);
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');
    await search('reports', /^Expand reports/);
    await expect(page.locator('.sb-bp h1')).toContainText('Reports and exports');
    // A story opens its file, and Back returns to the board.
    await search('us-7', /us-7\.us\.md/);
    await expect(page.locator('#sb-doc')).toContainText('Body of story 7.');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.locator('.sb-bp h1')).toContainText('Reports and exports');
    // A folder that is no item opens in the columns.
    await search('user-stories', /^Expand user-stories/);
    await expect(page.locator('.sb-colb').getByRole('option', { name: 'us-1.us.md' })).toBeVisible();
  });

  test('an epic without stories is a card, and its items open inside it', async ({ page }) => {
    await openFolder(page, {
      ...SPECS,
      'epics/parking/parking.epic.md': '---\nid: EP-3\ntitle: Parking\nstatus: Draft\n---\n# Parking\n\nText of parking.\n\n[Parking map](map.html)\n',
      'epics/parking/map.html': '<!doctype html><h1>Map page</h1>',
      'epics/parking/notes.md': '# Notes\n',
    });
    await allSpecs(page).click();
    const card = page.locator('[data-bp-col="open"] .sb-bp-card', { hasText: 'Parking' });
    // A linked visual has the same button as on a story card.
    await card.getByRole('button', { name: /^Visuals/ }).click();
    await expect(page.getByRole('dialog').frameLocator('iframe').locator('h1')).toHaveText('Map page');
    await page.keyboard.press('Escape');
    await card.getByRole('button', { name: /^2 files/ }).click();
    await expect(card.locator('.sb-bp-file')).toHaveText(['map.html', 'notes.md']);
    await card.locator('.sb-bp-full').click();
    await openFull(page);
    await expect(page.locator('#sb-doc')).toContainText('Text of parking.');
  });

  test('a story card shows the sheet from every part, and only the sheet or a new tab opens the full page', async ({ page, context }) => {
    await openFolder(page, SPECS);
    await allSpecs(page).click();
    await page.locator('.sb-bp-card', { hasText: 'Room booking' }).click({ position: { x: 4, y: 4 } });
    await sortBy(page, 'ID');
    const card = page.locator('.sb-bp-card', { hasText: 'Cancel a booking 2' }).first();
    const title = card.locator('.sb-bp-cover');
    const id = card.locator('.sb-bp-id');
    const sheet = page.getByRole('dialog');
    const doc = page.locator('#sb-doc');
    await card.click({ position: { x: 4, y: 4 } });
    await expect(sheet).toContainText('Body of story 2.');
    await expect(page.locator('.sb-bp')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(card.locator('.sb-bp-cover')).toBeFocused();

    // Keyboard: Enter shows the sheet, and Ctrl+Enter opens a new tab.
    await page.keyboard.press('Enter');
    await expect(sheet).toContainText('Body of story 2.');
    await sheet.getByRole('button', { name: 'Open', exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(doc).toContainText('Body of story 2.');
    await page.keyboard.press('Alt+ArrowLeft');
    const [byKey] = await Promise.all([context.waitForEvent('page'), title.press('Control+Enter')]);
    await expect(byKey.locator('#sb-doc')).toContainText('Body of story 2.');
    await byKey.close();

    for (const part of [title, id]) {
      await part.click();
      await expect(sheet).toContainText('Body of story 2.');
      await expect(page.locator('.sb-bp')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(title).toBeFocused();
    }

    // The ID of a blocking story shows that story, and gets the focus back.
    const ref = page.locator('.sb-bp-ref', { hasText: /^US-1$/ });
    await ref.click();
    await expect(sheet).toContainText('Body of story 1.');
    await page.keyboard.press('Escape');
    await expect(ref).toBeFocused();

    // Ctrl+click opens a new tab from anywhere on the card.
    const [tab] = await Promise.all([context.waitForEvent('page'), card.click({ position: { x: 4, y: 4 }, modifiers: ['Control'] })]);
    await expect(tab.locator('#sb-doc')).toContainText('Body of story 2.');
    await tab.close();
    await expect(sheet).toHaveCount(0);
  });

  test('a background edit moves a card without losing the place, and updates its epic', async ({ page }) => {
    await openFolder(page, SPECS);
    await allSpecs(page).click();
    await page.locator('.sb-bp-card', { hasText: 'Room booking' }).click({ position: { x: 4, y: 4 } });
    const row = page.locator('.sb-bp-results');
    await sortBy(page, 'ID');
    const card = row.locator('[data-bp-col="open"] .sb-bp-cover', { hasText: 'See free rooms 1' }).first();
    await card.focus();
    await page.evaluate(
      async ({ folder, text }) => {
        const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
        const writable = await (await (await root.getDirectoryHandle('user-stories')).getFileHandle('us-1.us.md')).createWritable();
        await writable.write(text);
        await writable.close();
      },
      { folder: FOLDER, text: story(1, 'EP-1', 'Done') }
    );
    await expect(page.locator('.sb-bp-head')).toContainText('6 of 30 closed', { timeout: 20_000 });
    await expect(row.locator('[data-bp-col="closed"] .sb-bp-cover').first()).toHaveText('Story: See free rooms 1');
    await expect(row.locator('[data-bp-col="closed"] .sb-bp-cover').first()).toBeFocused();
    // The card has the mark of the file list until its file is opened.
    const done = row.locator('[data-bp-col="closed"] .sb-bp-card').first();
    await expect(done.locator('.sb-tree-change')).toHaveAttribute('title', 'Updated', { timeout: 10_000 });
    await expect(page.locator('.sb-bp-card .sb-tree-change')).toHaveCount(1);
    await done.locator('.sb-tree-change').click();
    await expect(page.getByRole('dialog')).toContainText('Body of story 1.');
    await page.keyboard.press('Escape');
    await expect(page.locator('.sb-bp-card')).not.toHaveCount(0);
    await expect(page.locator('.sb-bp .sb-tree-change')).toHaveCount(0);
    // The epic card shows the new count.
    await allSpecs(page).click();
    await expect(page.locator('.sb-bp-card', { hasText: 'Room booking' })).toContainText('6 of 30 closed');
  });

  test('an HTML page shows its local files in the visuals sheet and in the preview of a link', async ({ page }) => {
    await openFolder(page, {
      ...SPECS,
      ...ASSET_PAGE,
      'user-stories/us-2.us.md': `${story(2, 'EP-1', 'Draft')}\nSee [the report](../pages/report.html).\n`,
    });
    await allSpecs(page).click();
    await openEpic(page, 'Room booking');
    await sortBy(page, 'ID');
    const card = page.locator('.sb-bp-card', { hasText: 'Cancel a booking 2' }).first();
    await card.getByRole('button', { name: /^Visuals/ }).click();
    await expect(page.getByRole('dialog').locator('iframe')).toHaveCount(1);
    await expect.poll(() => assetPageStates(page)).toEqual([ASSET_PAGE_LOADED]);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await card.locator('.sb-bp-cover').click();
    await openFull(page);
    await page.locator('#sb-doc a', { hasText: 'the report' }).click();
    await expect(page.getByRole('dialog').locator('iframe')).toHaveCount(1);
    await expect.poll(() => assetPageStates(page)).toEqual([ASSET_PAGE_LOADED]);
  });

  test('a diagram that is alone in the sheet takes the whole sheet', async ({ page }) => {
    await openFolder(page, {
      ...SPECS,
      'pages/flow.mmd': 'flowchart TD\n  A[Start] --> B[Finish]\n',
      'user-stories/us-2.us.md': `${story(2, 'EP-1', 'Draft')}\nSee [the flow](../pages/flow.mmd).\n`,
    });
    await allSpecs(page).click();
    await openEpic(page, 'Room booking');
    await sortBy(page, 'ID');
    await page.locator('.sb-bp-card', { hasText: 'Cancel a booking 2' }).first().locator('.sb-bp-cover').click();
    await openFull(page);
    await page.locator('#sb-doc a', { hasText: 'the flow' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.frameLocator('iframe').getByText('Finish').first()).toBeVisible();
    const sizeOf = (selector: string) => sheet.locator(selector).evaluate((el) => [el.clientWidth, el.clientHeight]);
    await expect.poll(() => sizeOf('iframe')).toEqual(await sizeOf('.sb-link-modal-body'));
  });

  test('visuals open over the board, a deleted story fades away, and a moved one does not show as deleted', async ({ page }) => {
    test.setTimeout(60_000); // The web version looks for new and deleted files only every few seconds.
    const wireframe = '```\n+----------------------+\n| Book a room          |\n| [ Date ]  [ Time ]   |\n| [ Save ]  [ Cancel ] |\n+----------------------+\n```\n';
    await openFolder(page, {
      ...SPECS,
      'user-stories/us-2.us.md': `${story(2, 'EP-1', 'Draft')}\n## Booking screen\n\n${wireframe}\n[Month page](../pages/month.html)\n\n- ASCII wireframe: [wf-day.md](wireframes/wf-day.md)\n- [Story 1](us-1.us.md)\n`,
      'user-stories/wireframes/wf-day.md': `# Day view\n\n${wireframe}`,
      'pages/month.html': '<!doctype html><h1>Month page</h1>',
    });
    await allSpecs(page).click();
    await openEpic(page, 'Room booking');
    await sortBy(page, 'ID');
    const card = (title: string) => page.locator('.sb-bp-card', { hasText: title });
    await card('Cancel a booking 2').first().getByRole('button', { name: /^Visuals/ }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.locator('h3')).toHaveText(['Booking screen', 'Month page', 'wf-day.md']);
    // Each visual says where it is from, and opens exactly that.
    await expect(sheet).toHaveAccessibleName('Visuals in Cancel a booking 2');
    await expect(sheet.locator('.sb-visual-from')).toHaveText(['In this story', 'Linked file', 'Linked file']);
    await expect(sheet.locator('.sb-visual-head .sb-btn')).toHaveText(['Go to section', 'Open file', 'Open file']);
    await expect(sheet.locator('.sb-wireframe-preview svg')).toHaveCount(2);
    await expect(sheet.frameLocator('iframe').locator('h1')).toHaveText('Month page');
    // A page without its own colors has dark text, so it needs a white background, also in the dark theme.
    await expect(sheet.locator('iframe')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    const visuals = card('Cancel a booking 2').first().getByRole('button', { name: /^Visuals/ });
    const doc = page.locator('#sb-doc');
    for (const [button, opens] of [['Go to section: Booking screen', 'Month page'], ['Open file: wf-day.md', 'Day view'], ['Open story', 'Month page']]) {
      await sheet.getByRole('button', { name: button, exact: true }).click();
      await expect(doc).toContainText(opens);
      await expect(sheet).toHaveCount(0);
      await page.keyboard.press('Alt+ArrowLeft');
      await visuals.click();
    }
    await page.keyboard.press('Escape');
    await expect(visuals).toBeFocused();
    await expect(page.locator('.sb-bp')).toBeVisible();

    await page.evaluate(
      async ({ folder, text }) => {
        const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
        const stories = await root.getDirectoryHandle('user-stories');
        await stories.removeEntry('us-1.us.md');
        await stories.removeEntry('us-3.us.md');
        const moved = await root.getDirectoryHandle('epics');
        const writable = await (await moved.getFileHandle('us-3.us.md', { create: true })).createWritable();
        await writable.write(text);
        await writable.close();
      },
      { folder: FOLDER, text: story(3, 'EP-1', 'Draft') }
    );
    const deleted = page.locator('.sb-bp-card[data-kind="deleted"]');
    await expect(deleted).toHaveText(/See free rooms 1/, { timeout: 20_000 });
    await expect(card('Invite people 3').first()).not.toHaveAttribute('data-kind', 'deleted');
    await expect(deleted).toHaveCount(0, { timeout: 8_000 });
    await expect(page.locator('.sb-bp')).toContainText('of 29 closed');

    await card('Cancel a booking 2').first().locator('.sb-bp-cover').click();
    await openFull(page);
    await expect(page.locator('#sb-doc')).toContainText('Month page');
    // The styles of the start page do not reach the app: paragraphs have the text color.
    const colorOf = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).color);
    expect(await colorOf('#app .sb-doc p')).toBe(await colorOf('#app .sb-doc'));
  });

  test('new tabs, the right-click menu, and the path above an open spec', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openFolder(page, { ...SPECS, 'README.md': '---\nowner: Ann\n---\n# Read me\n' });
    await allSpecs(page).click();
    await page.getByRole('tab', { name: 'List', exact: true }).click();
    // A name of an epic opens its board, as it does in the other views.
    await page.locator('.sb-bp-list').getByRole('button', { name: 'Room booking', exact: true }).click();
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');
    // Each page of a spec opens on Board, whatever the last view was.
    await page.getByRole('tab', { name: 'List', exact: true }).click();
    await sortBy(page, 'ID');
    const name = page.locator('.sb-bp-name').first();

    const middle = context.waitForEvent('page');
    await name.click({ button: 'middle' });
    await expect((await middle).locator('#sb-doc')).toContainText('Body of story 1.');
    await (await middle).close();
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');

    await name.click({ button: 'right' });
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem')).toHaveText(['Open in New Tab', 'Copy Path']);
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(name).toBeFocused();
    await name.click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Copy Path' }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('user-stories/us-1.us.md');

    // On hover, a card and the title show a button that copies the path. A press does not open the file.
    const text = () => page.evaluate(() => navigator.clipboard.readText());
    await page.getByRole('tab', { name: 'Board', exact: true }).click();
    const card = page.locator('.sb-bp-card', { hasText: 'Cancel a booking 2' }).first();
    const copy = card.locator('.sb-bp-copy');
    await page.locator('.sb-bp h1').hover();
    await expect(copy).toHaveCSS('opacity', '0');
    await card.hover();
    await expect(copy).toHaveCSS('opacity', '1');
    await copy.click();
    await expect(copy).toHaveClass(/is-copied/);
    expect(await text()).toBe('user-stories/us-2.us.md');
    await page.locator('.sb-bp h1').hover();
    await page.locator('.sb-bp h1 .sb-bp-copy').click();
    expect(await text()).toBe('epics/room-booking/room-booking.epic.md');
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');
    await page.getByRole('tab', { name: 'List', exact: true }).click();

    // The path at the top of the page leads to the boards above the story.
    await name.click();
    await openFull(page);
    await expect(page.locator('#sb-doc')).toContainText('Body of story 1.');
    const path = page.locator('#sb-doc').getByRole('navigation', { name: 'Path' });
    await expect(path.getByRole('listitem')).toHaveText(['All specs', 'EP-1']);
    await expect(page.locator('.sb-bp-h1-id')).toHaveText('US-1');
    // The side panel starts at the toolbar and ends at the bottom of the window.
    const panel = (await page.locator('#sb-right-panel').boundingBox())!;
    const toolbar = (await page.locator('.sb-toolbar').boundingBox())!;
    expect(Math.abs(panel.y - (toolbar.y + toolbar.height))).toBeLessThanOrEqual(1);
    expect(Math.abs(panel.y + panel.height - page.viewportSize()!.height)).toBeLessThanOrEqual(1);
    const board = context.waitForEvent('page');
    await path.getByRole('button', { name: 'EP-1' }).click({ button: 'middle' });
    await expect((await board).locator('.sb-bp h1')).toContainText('Room booking');
    await (await board).close();
    // The path does not depend on the sidebar. Only a file that is not a spec has none.
    await page.locator('.sb-fb-specs-toggle').click();
    await expect(path).toBeVisible();
    await page.locator('#app .sb-tree [data-open-path="README.md"]').click();
    await expect(page.locator('#sb-doc')).toContainText('Read me');
    await expect(path).toHaveCount(0);
    // A file that is not a spec has the Details section. Closed, it stays closed after the file opens again.
    const details = page.locator('.sb-doc-details-panel');
    await expect(details).toHaveAttribute('open', '');
    await details.locator('summary').click();
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(path).toBeVisible();
    await page.keyboard.press('Alt+ArrowRight');
    await expect(details).toHaveCount(1);
    await expect(details).not.toHaveAttribute('open', '');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.locator('#sb-doc')).toContainText('Body of story 1.');
    await path.getByRole('button', { name: 'EP-1' }).click();
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.locator('#sb-doc')).toContainText('Body of story 1.');
  });

  test('the sidebar of a spec opens on Board and shows its comment, which leads to the text', async ({ page }) => {
    const filler = 'Filler paragraph about rooms.\n\n'.repeat(30);
    await openFolder(page, {
      ...SPECS,
      'epics/room-booking/room-booking.epic.md': `---\nid: EP-1\ntitle: Room booking\nstatus: In Progress\n---\n# Room booking\n\n${filler}<!-- @comment[open]: Are recurring bookings in scope? -->\nPeople pick a date and see free rooms.\n`,
    });
    await allSpecs(page).click();
    await expect(page.locator('#sb-right-panel-btn')).toBeHidden();
    await openEpic(page, 'Room booking');
    await expect(page.getByRole('tab', { name: 'Board', exact: true })).toHaveAttribute('aria-selected', 'true');
    const panel = page.locator('#sb-right-panel');
    await expect(panel).toBeVisible();
    await page.locator('#sb-rp-tab-comments').click();
    await expect(panel).toContainText('Are recurring bookings in scope?');
    await panel.getByRole('button', { name: /People pick a date/ }).click();
    await expect(page.getByRole('tab', { name: 'Spec', exact: true })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#sb-doc').getByText('People pick a date and see free rooms.')).toBeInViewport();
    await allSpecs(page).click();
    await expect(page.locator('#sb-right-panel-btn')).toBeHidden();
    await expect(panel).toBeHidden();
  });

  test('the summary of an epic, and its whole text on the Spec tab', async ({ page }) => {
    await openFolder(page, {
      ...SPECS,
      'docs/backlog.md': '# Backlog\n\n## Epic 7: Parking\n\nDrivers find a free space.\n\n### Story 7.1: See spaces\n\nText of the story.\n\n## Epic 8: Lunch\n\nOrder food.\n\n### Story 8.1: Menu\n\nMore.\n',
    });
    const about = page.locator('.sb-bp-about');
    await page.locator('[data-spec-key="epics/room-booking/room-booking.epic.md"]').click();
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');
    // Only a heading below the fields, so there is nothing to say about it.
    await expect(about).toHaveCount(0);

    await page.locator('[data-spec-key]', { hasText: 'Parking' }).first().click();
    await expect(about.locator('.sb-bp-summary')).toHaveText('Drivers find a free space.');
    // The title and the summary show no spec: the file is on the Spec tab. A click on the title only scrolls to the top.
    await page.locator('.sb-bp-title').click();
    await about.locator('.sb-bp-summary').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Spec' }).click();
    // An item inside a file shows the whole file, at its heading.
    await expect(page.locator('#sb-doc h2', { hasText: 'Parking' })).toBeInViewport();
    await expect(page.locator('#sb-doc')).toContainText('Order food.');
    await allSpecs(page).click();
    await expect(page.locator('.sb-bp h1')).toContainText('All specs');
    await expect(about).toHaveCount(0);
  });

  test('the page of a story: Details closed, visuals, and a Files tab; the sheet only reads', async ({ page }) => {
    const folder = 'epics/room-booking';
    await openFolder(page, {
      'README.md': '# Read me\n',
      [`${folder}/room-booking.epic.md`]: '---\nid: EP-1\ntitle: Room booking\n---\n# Room booking\n',
      [`${folder}/s1/s1.us.md`]: '---\nid: US-1\ntitle: Pick a date\nepic-id: EP-1\nstatus: Done\n---\n# Pick a date\n',
      [`${folder}/s2/s2.us.md`]: '---\nid: US-2\ntitle: See free rooms\nepic-id: EP-1\nstatus: Draft\nafter: ../s1/s1.us.md\nnotes: ../../../README.md\n---\n# See free rooms\n\n```mermaid\nflowchart LR\n  A --> B\n```\n',
      [`${folder}/s2/api.md`]: '# Rooms API\n',
    });
    await allSpecs(page).click();
    await openEpic(page, 'Room booking');
    await page.locator('.sb-bp-card .sb-bp-cover', { hasText: 'See free rooms' }).click();
    // The sheet shows every field, also the parent, and cannot change anything.
    const sheet = page.getByRole('dialog');
    const preview = sheet.locator('.sb-spec-hdr');
    await expect(preview.locator('[data-spec-key="epic-id"] dd')).toHaveText('EP-1');
    await expect(preview.locator('[data-spec-key="after"] dd')).toHaveText('US-1 Pick a date');
    await expect(preview.locator('[data-spec-key="notes"] dd')).toHaveText('../../../README.md');
    await expect(preview.getByRole('button')).toHaveCount(0);

    await openFull(page);
    const header = page.locator('.sb-bp-head');
    await expect(header.getByRole('navigation', { name: 'Path' }).getByRole('listitem')).toHaveText(['All specs', 'EP-1']);
    await expect(header.locator('.sb-bp-h1-id')).toHaveText('US-2');
    // The header only reads: no field list and no Edit.
    await expect(header.getByRole('button', { name: 'Edit', exact: true })).toHaveCount(0);
    await expect(header.locator('[data-spec-key]')).toHaveCount(0);
    await expect(page.locator('.sb-bp-tabs').getByRole('tab')).toHaveText([/^Spec/, /^Files 1$/]);
    const details = page.locator('.sb-doc-details-panel');
    await expect(details).not.toHaveAttribute('open', '');
    await details.locator('summary').click();
    await expect(details.locator('tr[data-fm-key="after"]')).toContainText('../s1/s1.us.md');

    await header.getByRole('button', { name: /^Visuals/ }).click();
    await expect(sheet).toHaveAccessibleName('Visuals in See free rooms');
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);

    await page.getByRole('tab', { name: /^Files/ }).click();
    await expect(page.locator('#sb-doc .sb-doc-details-panel')).toBeHidden();
    await page.locator('.sb-bp-files .sb-bp-file').click();
    await expect(sheet.getByRole('heading', { name: 'Rooms API' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await page.getByRole('tab', { name: 'Spec' }).click();
    await expect(page.locator('#sb-doc')).toContainText('See free rooms');
  });

  test('the title and the tabs of a long spec stay under the toolbar, and each tab keeps its place', async ({ page }) => {
    const folder = 'epics/room-booking';
    const text = Array.from({ length: 60 }, (_, i) => `## Rule ${i + 1}\n\nText of rule ${i + 1}.\n`).join('\n');
    await openFolder(page, {
      ...SPECS,
      [`${folder}/room-booking.epic.md`]: `---\nid: EP-1\ntitle: Room booking\nstatus: In Progress\n---\n# Room booking\n\n${text}`,
      ...Object.fromEntries(Array.from({ length: 150 }, (_, i) => [`${folder}/note-${i + 1}.md`, `# Note ${i + 1}\n`])),
    });
    await page.locator(`.sb-tree-item[data-spec-key="${folder}/room-booking.epic.md"] .sb-tree-item-label`).click();
    const tab = (name: RegExp) => page.getByRole('tab', { name });
    /** How far line 1 is below the toolbar, and line 2 below line 1. */
    const gaps = () =>
      page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const [bar, title, tabs] = ['.sb-toolbar', '.sb-bp-trail', '.sb-bp-tabrow'].map(box);
        return [Math.round(title.top - bar.bottom), Math.round(tabs.top - title.bottom)];
      });
    const scrollDown = async () => {
      const before = await scrollTop(page);
      await page.locator('.sb-bp-tabrow').hover();
      await page.mouse.wheel(0, 700);
      await expect.poll(() => scrollTop(page)).toBeGreaterThan(before + 300);
      await expect.poll(gaps).toEqual([0, 0]);
    };
    const places: number[] = [];
    for (const name of [/^Spec/, /^Board/, /^Files/]) {
      await tab(name).click();
      await expect(tab(name)).toHaveAttribute('aria-selected', 'true');
      // The body of the file is built on the first visit of Spec, so wait for its end.
      const last = name.source === '^Spec' ? page.getByText('Text of rule 60.') : page.locator(name.source === '^Board' ? '.sb-bp-card' : '.sb-bp-file').last();
      await expect(last).toBeAttached();
      await scrollDown();
      await expect(page.locator('.sb-bp-title')).toBeInViewport();
      places.push(await scrollTop(page));
    }
    for (const [i, name] of [/^Spec/, /^Board/, /^Files/].entries()) {
      await tab(name).click();
      await expect.poll(() => scrollTop(page)).toBe(places[i]);
    }
    await page.locator('.sb-bp-title').click();
    await expect.poll(() => scrollTop(page)).toBe(0);
  });

  test('an epic page: switch tabs, edit on Spec, and Back and Forward return to the tab', async ({ page }) => {
    const path = 'epics/room-booking/room-booking.epic.md';
    await openFolder(page, { ...SPECS, [path]: `${SPECS[path]}\nRooms for all teams.\n` });
    await page.locator('.sb-tree-item[data-spec-key="epics/room-booking/room-booking.epic.md"] .sb-tree-item-label').click();
    const tab = (name: string | RegExp) => page.getByRole('tab', { name });
    const selected = (name: string) => expect(tab(name)).toHaveAttribute('aria-selected', 'true');
    await selected('Board');
    await expect(page.locator('.sb-bp-card')).not.toHaveCount(0);
    await tab('List').click();
    await expect(page.locator('.sb-bp-list')).toBeVisible();
    await tab('Spec').click();
    await selected('Spec');
    await expect(page.getByRole('searchbox', { name: 'Search epics and stories' })).toHaveCount(0);
    const paragraph = page.locator('#sb-doc .sb-block[data-block-type="paragraph"]');
    await paragraph.click();
    await expect(paragraph).toHaveClass(/sb-editing/);
    await page.keyboard.press('End');
    await page.keyboard.type(' today');
    // A change of tab keeps the edit that is not saved yet.
    await tab('Board').click();
    await expect(page.locator('.sb-bp-card')).not.toHaveCount(0);
    await tab('Spec').click();
    await expect(page.locator('#sb-doc')).toContainText('Rooms for all teams. today');
    await page.keyboard.press('Control+s');
    await expect.poll(() => page.evaluate(async (folder) => {
      const dir = await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)).getDirectoryHandle('epics')).getDirectoryHandle('room-booking');
      return (await (await dir.getFileHandle('room-booking.epic.md')).getFile()).text();
    }, FOLDER)).toContain('Rooms for all teams. today');

    await allSpecs(page).click();
    await expect(page.locator('.sb-bp h1')).toContainText('All specs');
    await page.keyboard.press('Alt+ArrowLeft');
    await selected('Spec');
    await expect(page.locator('#sb-doc')).toContainText('Rooms for all teams. today');
    await page.keyboard.press('Alt+ArrowRight');
    await expect(page.locator('.sb-bp h1')).toContainText('All specs');
  });

  test('a click on a spec goes into its folder in the file list', async ({ page }) => {
    await openFolder(page, SPECS);
    const files = page.locator('.sb-tree').first();
    const folder = files.locator('.sb-fb-drill-current');
    const epic = page.locator('[data-spec-key="epics/room-booking/room-booking.epic.md"]');
    // The arrow only opens the branch.
    await epic.locator('.sb-tree-chevron').click();
    const story = page.locator('[data-spec-key="user-stories/us-1.us.md"]');
    await expect(story).toBeVisible();
    await expect(files.locator('[data-toggle-dir="epics"]')).toBeVisible();

    await epic.click();
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');
    await expect(folder).toHaveText('room-booking');
    await expect(files.locator('[data-open-path="epics/room-booking/room-booking.epic.md"]')).toBeVisible();
    await story.click();
    await expect(page.locator('#sb-doc')).toContainText('Body of story 1.');
    await expect(folder).toHaveText('user-stories');
    await expect(files.locator('[data-open-path="user-stories/us-1.us.md"]')).toBeInViewport();
    // "All specs" has no folder, so the file list stays.
    await allSpecs(page).click();
    await expect(page.locator('.sb-bp h1')).toContainText('All specs');
    await expect(folder).toHaveText('user-stories');
    await files.locator('[data-drill-back]').click();
    await expect(folder).toHaveText('room-booking');
  });

  test('Home in the folder path stays in place, and goes to the top of the list after a scroll', async ({ page }) => {
    const deep = 'requirements/output/epic-01-regional-margin-bi/stories/drafts';
    const many = Array.from({ length: 60 }, (_, n) => [`requirements/f-${String(n).padStart(2, '0')}.md`, '# F']);
    await openFolder(page, { [`${deep}/a.md`]: '# A', 'z/z.md': '# Z', ...Object.fromEntries(many) });
    const files = page.locator('.sb-tree').first();
    const home = files.locator('.sb-fb-drill-home');
    const current = files.locator('.sb-fb-drill-crumb.is-current');
    await expect(home).toHaveText(FOLDER);
    // The list draws the button again when the specs arrive, so one reading can find no button.
    let start = { x: 0, y: 0 };
    await expect(async () => {
      const box = await home.boundingBox();
      expect(box).not.toBeNull();
      start = box!;
    }).toPass();

    // Scrolled at the root: the path shows the folder on screen, and Home still works.
    await files.locator('[data-toggle-dir="requirements"]').click();
    await expect(files.locator('[data-open-path="requirements/f-00.md"]')).toBeVisible();
    await files.evaluate((el) => (el.scrollTop = 600));
    await expect(current).toHaveText('requirements');
    await home.click();
    await expect(current).toHaveText(FOLDER);
    expect(await files.evaluate((el) => el.scrollTop)).toBe(0);

    for (const dir of ['requirements', 'requirements/output', 'requirements/output/epic-01-regional-margin-bi']) {
      const row = files.locator(`.sb-tree-dir[data-toggle-dir="${dir}"]`);
      // The list draws the row again after a click, so scripted clicks get no double-click event of their own.
      await row.click();
      await row.click();
      await row.dispatchEvent('dblclick');
      await expect(current).toHaveText(dir.split('/').pop()!);
      await expect
        .poll(async () => {
          const box = await home.boundingBox();
          return box && Math.abs(box.x - start.x) + Math.abs(box.y - start.y);
        })
        .toBeLessThan(2);
    }
    await home.click();
    await expect(current).toHaveText(FOLDER);
  });

  test('outline dots: the place on screen, the list over the text, and the keyboard', async ({ page }) => {
    const filler = 'Text.\n\n'.repeat(12);
    await openFolder(page, { 'guide.md': ['# Guide', '## One', '### Deep', '#### Deeper', '##### Too deep', '## Two', '## Three'].map((h) => `${h}\n\n${h === '## Two' ? '```mermaid\nflowchart LR\n  A --> B\n```\n\n' : ''}${filler}`).join('') });
    await page.locator('.sb-file-browser .sb-tree-item', { hasText: 'guide.md' }).click();
    const outline = page.getByRole('navigation', { name: 'Outline' });
    const rail = outline.locator('.sb-dots-rail');
    await expect(rail.locator('i')).toHaveCount(6);
    await expect(rail.locator('i').first()).toHaveClass(/is-current/);
    const text = page.locator('#sb-doc h1');
    let before = 0;
    // The rail stands between the text and the scroll bar, and the open list covers it.
    const besideScrollbar = async () => {
      const railBox = (await rail.boundingBox())!;
      const barBox = (await page.locator('.sb-main-scrollbar').boundingBox())!;
      return Math.round(barBox.x - (railBox.x + railBox.width));
    };
    await expect(page.locator('#sb-right-panel')).toBeVisible();
    await expect.poll(besideScrollbar).toBe(0);
    // The side panel can be made narrow, and the rail follows its edge.
    const handle = (await page.locator('.sb-right-panel-resizer').boundingBox())!;
    await page.mouse.move(handle.x + 2, 400);
    await page.mouse.down();
    await page.mouse.move(1270, 400, { steps: 5 });
    await page.mouse.up();
    expect((await page.locator('#sb-right-panel').boundingBox())!.width).toBe(180);
    await expect.poll(besideScrollbar).toBe(0);
    // In a narrow window the panel covers the page, so the dots hide while it is open.
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 800, height: size.height });
    await expect(rail).toBeVisible();
    // Here the text fills the page, and it still ends before the rail.
    await expect.poll(async () => {
      const block = (await page.locator('#sb-doc .sb-block').first().boundingBox())!;
      return Math.round((await rail.boundingBox())!.x - (block.x + block.width));
    }).toBe(2);
    await page.locator('#sb-right-panel-btn').click();
    await expect(rail).toBeHidden();
    await page.setViewportSize(size);
    await expect(rail).toBeVisible();
    await page.locator('#sb-right-panel-btn').click();
    await expect(page.locator('#sb-right-panel')).toBeHidden();
    await expect.poll(besideScrollbar).toBe(0);
    before = (await text.boundingBox())!.x;
    await rail.hover();
    await expect(rail).toHaveAttribute('aria-expanded', 'true');
    const listBox = (await outline.locator('.sb-dots-panel').boundingBox())!;
    const railBox = (await rail.boundingBox())!;
    expect(listBox.x).toBeLessThan(railBox.x);
    expect(listBox.y).toBeLessThanOrEqual(railBox.y);
    expect(listBox.y + listBox.height).toBeGreaterThanOrEqual(railBox.y + railBox.height);
    await expect.poll(async () => {
      const box = (await outline.locator('.sb-dots-panel').boundingBox())!;
      return Math.round(box.x + box.width - (railBox.x + railBox.width));
    }).toBe(0);
    await expect(outline.getByRole('listitem')).toHaveText(['Guide', 'One', 'Deep', 'Deeper', 'Two', 'Three']);
    expect((await text.boundingBox())!.x).toBe(before);
    await expect(outline.getByRole('listitem').filter({ has: page.getByRole('img', { name: 'Has visuals' }) })).toHaveText(['Two']);
    await outline.getByRole('button', { name: 'Two' }).click();
    await expect(outline.locator('[aria-current="location"]')).toHaveText('Two');
    await expect(rail.locator('i.is-current')).toHaveCount(1);
    await expect(rail.locator('i').nth(4)).toHaveClass(/is-current/);
    await page.mouse.move(500, 400);
    await expect(rail).toHaveAttribute('aria-expanded', 'false');

    await rail.focus();
    await page.keyboard.press('Enter');
    await expect(rail).toHaveAttribute('aria-expanded', 'true');
    await expect(outline.getByRole('button', { name: 'Two' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(outline.getByRole('button', { name: 'Three' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(rail).toBeFocused();
    await expect(rail).toHaveAttribute('aria-expanded', 'false');
  });

  test('outline of a long file: the list scrolls without a scroll bar and shows the current heading', async ({ page }) => {
    const headings = Array.from({ length: 60 }, (_, i) => `${i ? ['##', '###', '####'][i % 3] : '#'} Heading ${i}`);
    await openFolder(page, { 'long.md': headings.map((h) => `${h}\n\n${'Text.\n\n'.repeat(6)}`).join('') });
    await page.locator('.sb-file-browser .sb-tree-item', { hasText: 'long.md' }).click();
    const outline = page.getByRole('navigation', { name: 'Outline' });
    const list = outline.getByRole('list');
    await outline.locator('.sb-dots-rail').hover();
    await expect(outline.getByRole('listitem')).toHaveCount(60);
    await expect.poll(() => list.evaluate((el) => el.scrollHeight > el.clientHeight && getComputedStyle(el).scrollbarWidth)).toBe('none');
    const panel = (await outline.locator('.sb-dots-panel').boundingBox())!;
    expect(panel.y + panel.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    await page.mouse.wheel(0, 5000);
    await outline.getByRole('button', { name: 'Heading 59' }).click();
    await page.mouse.move(400, 400);
    await expect(outline.locator('.sb-dots-rail')).toHaveAttribute('aria-expanded', 'false');
    // The list is hidden now, so a search by role needs to include hidden elements.
    await outline.getByRole('list', { includeHidden: true }).evaluate((el) => { el.scrollTop = 0; });
    await outline.locator('.sb-dots-rail').hover();
    await expect(outline.locator('[aria-current="location"]')).toBeInViewport({ ratio: 1 });
  });

  test('a folder without specs: empty Specs section, no Board link, set up by hand', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openFolder(page, { 'README.md': '# Read me\n', 'work/notes/one.md': '# One\n', 'work/notes/two.md': '# Two\n' });
    const specs = page.locator('.sb-fb-specs');
    await expect(specs).toContainText('No specs found');
    await expect(page.getByRole('textbox', { name: 'Search folders, files, bookmarks, or text' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open board' })).toHaveCount(0);
    expect((await specs.boundingBox())!.height).toBeLessThan(120);
    await specs.getByRole('button', { name: 'Set up specs…' }).click();
    const sfp = page.locator('.sb-sfp');
    await expect(sfp.locator('h1')).toHaveText('Set up spec folders');
    // Most setups need no exceptions, so the folder list is closed.
    const notes = sfp.getByLabel('Spec folder rule for work/notes');
    await expect(notes).toBeHidden();
    await sfp.getByText('Exceptions', { exact: true }).click();
    await expect(notes).toHaveValue('auto');
    await expect(sfp.getByRole('status')).toHaveText('0 specs');
    await notes.selectOption('story');
    await expect(sfp.getByRole('status')).toHaveText('2 specs');
    await sfp.getByRole('button', { name: 'Open as Specs' }).click();
    await expect(page.locator('.sb-bp h1')).toContainText('All specs');
    await expect(allSpecs(page)).toHaveAttribute('title', /0 of 2 closed/);
    await expect(specs.locator('.sb-fb-specs-folder')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('the section can be dragged over the whole list, and stays full after a restart and a resize', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openFolder(page, SPECS);
    const specs = page.locator('.sb-fb-specs');
    const tree = page.locator('#app .sb-tree-wrap').first();
    await expect(allSpecs(page)).toBeVisible();
    const half = (await specs.boundingBox())!.height;
    const bar = page.getByRole('separator', { name: 'Resize specs' });
    const box = (await bar.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, 0, { steps: 5 });
    await page.mouse.up();
    const listHeight = async () => (await tree.boundingBox())?.height ?? 0;
    await expect.poll(listHeight).toBeLessThan(1);
    await expect(page.locator('#app .sb-tree [data-open-path="README.md"]')).toBeHidden();
    expect((await specs.boundingBox())!.height).toBeGreaterThan(half * 1.6);
    const filesBar = page.locator('#app .sb-fb-files-bar');
    await expect(filesBar).toBeVisible();
    expect((await filesBar.boundingBox())!.y).toBeLessThan((await specs.boundingBox())!.y);
    await expect(specs.locator('.sb-fb-specs-toggle')).toBeVisible();
    await expect(page.locator('.sb-fb-bookmarks')).toBeVisible();
    await expect(bar).toBeHidden();

    // Opening a file works without the list, and nothing scrolls out of place.
    await specs.locator('[data-spec-key="epics/reports/reports.epic.md"] .sb-tree-chevron').click();
    await specs.locator('[data-spec-path="user-stories/us-4.us.md"]').click();
    await expect(page.locator('#sb-doc')).toContainText('Body of story 4.');
    await expect.poll(listHeight).toBeLessThan(1);
    expect(await page.locator('#app .sb-file-browser').first().evaluate((el) => el.scrollTop)).toBe(0);

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect.poll(listHeight).toBeLessThan(1);
    await page.reload();
    await expect(allSpecs(page)).toBeVisible();
    await expect.poll(listHeight).toBeLessThan(1);

    await filesBar.click();
    await expect.poll(listHeight).toBeGreaterThan(100);
    await specs.getByRole('button', { name: 'Fill the sidebar with specs' }).click();
    await expect.poll(listHeight).toBeLessThan(1);
    await specs.getByRole('button', { name: 'Show files' }).click();
    await expect.poll(listHeight).toBeGreaterThan(100);

    // The button shows only while the pointer or the keyboard is in the section.
    const full = specs.locator('.sb-fb-specs-full');
    await expect(full).toHaveCSS('opacity', '1');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.mouse.move(900, 300);
    await expect(full).toHaveCSS('opacity', '0');
    await specs.hover();
    await expect(full).toHaveCSS('opacity', '1');

    // The tabs of a Git workspace stay above the section. This host has no Git, so show them here.
    await full.click();
    await page.locator('#app .sb-fb-view-tabs').evaluate((el) => (el.hidden = false));
    const tabs = (await page.locator('#app .sb-fb-view-tabs').boundingBox())!;
    expect(tabs.y + tabs.height).toBeLessThanOrEqual((await filesBar.boundingBox())!.y);

    // Folded from full, a click on the empty part of the title row opens it at half.
    await specs.locator('.sb-fb-specs-toggle').click();
    await expect(allSpecs(page)).toBeHidden();
    const head = (await specs.locator('.sb-fb-specs-head').boundingBox())!;
    await page.mouse.click(head.x + head.width / 2, head.y + head.height / 2);
    await expect(allSpecs(page)).toBeVisible();
    await expect(filesBar).toBeHidden();
    await expect.poll(listHeight).toBeGreaterThan(100);
    expect(errors).toEqual([]);
  });

  test('Open as Specs narrows the section and the board, and both bookmarks of a folder work', async ({ page }) => {
    await openFolder(page, SPECS);
    await expect(allSpecs(page)).toBeVisible();
    await page.locator('.sb-tree-dir[data-toggle-dir="epics"]').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Open as Specs' }).click();
    await expect(page.locator('.sb-fb-specs-folder')).toHaveText('epics');
    await allSpecs(page).click();
    await expect(page.locator('.sb-bp')).toBeVisible();
    await expect(page.locator('.sb-bp')).not.toContainText('Show all specs');
    await page.getByRole('button', { name: 'Specs actions' }).click();
    await page.getByRole('menuitem', { name: 'Bookmark folder' }).click();
    await page.locator('.sb-fb-specs').getByRole('button', { name: 'Show all specs' }).click();
    await expect(page.locator('.sb-fb-specs-folder')).toBeHidden();
    const bookmark = page.locator('.sb-fb-bookmarks .sb-bm-item', { hasText: 'epics' });
    await expect(bookmark).toContainText('Specs');
    const bookmarksToggle = page.locator('.sb-fb-bookmarks-toggle');
    if ((await bookmarksToggle.getAttribute('aria-expanded')) === 'false') await bookmarksToggle.click();
    await bookmark.click();
    await expect(page.locator('.sb-fb-specs-folder')).toHaveText('epics');
  });

  test('a picked folder without specs any more: the board says so, and leads back to all specs', async ({ page }) => {
    const epic = '---\nid: EP-1\ntitle: Room booking\nstatus: Draft\n---\n# Room booking\n';
    await openFolder(page, { 'a/epics/a.epic.md': epic, 'a/notes.txt': 'Notes', 'b/epics/b.epic.md': epic.replace('EP-1', 'EP-2') });
    await page.locator('#app .sb-tree-dir[data-toggle-dir="a"]').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Open as Specs' }).click();
    await expect(page.locator('.sb-fb-specs-folder')).toHaveText('a');
    await allSpecs(page).click();
    const board = page.locator('.sb-bp');
    await expect(board.locator('.sb-bp-card')).toHaveCount(1);
    await page.evaluate(async (folder) => {
      const a = await (await (await navigator.storage.getDirectory()).getDirectoryHandle(folder)).getDirectoryHandle('a');
      await a.removeEntry('epics', { recursive: true });
      window.dispatchEvent(new Event('focus'));
    }, FOLDER);
    // The deleted card stays for some seconds first.
    await expect(board).toContainText('No specs found in a', { timeout: 20_000 });
    await board.getByRole('button', { name: 'Show all specs' }).click();
    await expect(board.locator('.sb-bp-card')).toContainText('EP-2');
    await expect(page.locator('.sb-fb-specs-folder')).toBeHidden();
  });

  test('story map on Home: the latest change first, arrow keys, and a story or an epic to open', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openFolder(page, SPECS);
    await expect(page.locator('.sb-home h1')).toHaveText(FOLDER);
    const map = page.getByRole('region', { name: 'Story map' });
    await expect(map.locator('.sb-home-sheet')).toHaveCount(40);
    // US-40 was written last.
    await expect(map.locator('.sb-home-map-title')).toHaveText(['Reports and exports for office managers', 'Room booking']);
    await expect(map.locator('.sb-home-sheet svg').first()).toHaveCSS('cursor', 'pointer');
    await expect(map.locator('.sb-home-sheets').first()).toHaveCSS('cursor', 'default');

    const first = map.locator('.sb-home-sheet').first();
    await first.focus();
    await expect(page.locator('.sb-home-tip')).toContainText('Done');
    await page.keyboard.press('Escape');
    await expect(page.locator('.sb-home-tip')).toHaveCount(0);
    await page.keyboard.press('ArrowDown');
    const label = await page.evaluate(() => document.activeElement!.getAttribute('aria-label')!);
    await expect(map.getByRole('group', { name: 'Stories of Room booking' }).locator('.sb-home-sheet').first()).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#sb-doc')).toContainText('Body of story');
    expect(label).toMatch(/Done/);

    await page.keyboard.press('Alt+ArrowLeft');
    await map.getByRole('button', { name: /^Room booking/ }).click();
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');
    expect(errors).toEqual([]);
  });

  test('Columns: move a status by drag, save it, keep it after a reload, and reset it', async ({ page }) => {
    await openFolder(page, SPECS);
    await allSpecs(page).click();
    const epicRow = page.locator('.sb-tree-item[data-spec-key="epics/room-booking/room-booking.epic.md"]');
    await expect(epicRow).toHaveAttribute('title', /5 of 30 closed/);
    await openEpic(page, 'Room booking');
    await expect(page.locator('[data-bp-col="none"]').first()).toBeAttached();

    const button = optionsButton(page);
    const openColumns = async () => {
      await button.click();
      await page.getByRole('menuitem', { name: 'Columns…' }).click();
    };
    // A second press closes the menu.
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('menuitemradio', { name: 'Priority' })).toHaveAttribute('aria-checked', 'true');
    await button.click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    const dialog = page.getByRole('dialog', { name: 'Columns' });
    const waiting = dialog.locator('[data-status="waitingforbob"]');
    const inColumn = (column: string) => dialog.locator(`[data-column="${column}"] [data-status="waitingforbob"]`);

    // Cancel changes nothing.
    await openColumns();
    await expect(waiting).toHaveText('Waiting for Bob (2)');
    // The page is longer than the screen, but the window is not.
    await page.setViewportSize({ width: 1280, height: 360 });
    await expect(dialog.getByRole('button', { name: 'Save' })).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 1280, height: 720 });
    await waiting.focus();
    await page.keyboard.press('ArrowRight');
    await expect(inColumn('open')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(page.locator('[data-bp-col="none"]').first()).toBeAttached();

    await openColumns();
    await waiting.dragTo(dialog.locator('[data-column="closed"]'));
    await expect(inColumn('closed')).toBeVisible();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('[data-bp-col="none"]')).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(epicRow).toHaveAttribute('title', /6 of 30 closed/);

    await page.reload();
    await allSpecs(page).click();
    await expect(epicRow).toHaveAttribute('title', /6 of 30 closed/);
    await openColumns();
    await expect(inColumn('closed')).toBeVisible();
    await dialog.getByRole('button', { name: 'Reset to defaults' }).click();
    await expect(inColumn('none')).toBeVisible();
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(epicRow).toHaveAttribute('title', /5 of 30 closed/);
  });

  test('sidebar, board, search, and Back', async ({ page }) => {
    await openFolder(page, {
      ...SPECS,
      // Without an epic it has its own card, which shows what blocks it.
      'user-stories/us-90.us.md': '---\nid: US-90\ntitle: Clean the rooms\nstatus: In Progress\ndepends-on: [US-1]\n---\n# Story 90\n',
    });
    const homeBoard = page.getByRole('button', { name: 'Open board' });
    await expect(page.locator('.sb-home')).toContainText('2 epics, 41 stories');
    await homeBoard.click();
    await expect(page.locator('.sb-bp h1')).toContainText('All specs');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(homeBoard).toBeVisible();
    await expect(page.locator('.sb-tree-item [data-spec-tone="epic"]').first()).toBeVisible();
    // Only the Specs section has level icons; the file list keeps its normal icons.
    await expect(page.locator('.sb-tree-item:not([data-spec-key]) [data-spec-tone]')).toHaveCount(0);

    await allSpecs(page).click();
    // Home gives way to the full board.
    await expect(page.locator('.sb-bp h1')).toContainText('All specs');
    await expect(page.locator('.sb-tree-item[data-spec-key=":all"]')).toHaveClass(/active/);
    const epicRow = page.locator('.sb-tree-item[data-spec-key="epics/room-booking/room-booking.epic.md"]');
    await expect(epicRow).toContainText('EP-1');
    await expect(epicRow).toHaveAttribute('title', /5 of 30 closed/);
    await expect(epicRow).not.toContainText('30');
    await epicRow.locator('.sb-tree-item-label').click();
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');
    await expect(epicRow).toHaveClass(/active/);
    await expect(page.locator('[data-bp-col="open"] .sb-bp-card')).toHaveCount(15);
    await page.locator('[data-bp-more="open"]').click();
    await expect(page.locator('[data-bp-col="open"] .sb-bp-card')).toHaveCount(19);

    // The sheet of a card opens its file. Back returns to the same place on the same board.
    const last = page.locator('[data-bp-col="open"] .sb-bp-cover').last();
    await last.scrollIntoViewIfNeeded();
    const before = await scrollTop(page);
    expect(before).toBeGreaterThan(100);
    await last.click();
    await openFull(page);
    await expect(page.locator('#sb-doc')).toContainText('Body of story');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.locator('[data-bp-col="open"] .sb-bp-card')).toHaveCount(19);
    await expect.poll(() => scrollTop(page)).toBeGreaterThan(before - 5);

    // The side buttons of a mouse do the same as Back and Forward. The mouse of Playwright has none.
    const cdp = await page.context().newCDPSession(page);
    const side = async (button: 'back' | 'forward') => {
      for (const type of ['mousePressed', 'mouseReleased'] as const) {
        await cdp.send('Input.dispatchMouseEvent', { type, button, x: 800, y: 400, clickCount: 1 });
      }
    };
    await side('forward');
    await expect(page.locator('#sb-doc')).toContainText('Body of story');
    await side('back');
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');

    // Another item is another page in the history.
    await page.locator('.sb-bp-crumb', { hasText: 'All specs' }).click();
    await expect(page.locator('.sb-bp h1')).toContainText('All specs');
    await page.getByRole('searchbox', { name: 'Search epics and stories' }).fill('US-90');
    await expect(page.locator('.sb-bp-card')).toHaveCount(1);
    await page.locator('.sb-bp-ref').click();
    await expect(page.getByRole('dialog')).toContainText('Body of story 1.');
    await page.getByRole('dialog').getByRole('button', { name: 'Open', exact: true }).click();
    await expect(page.locator('#sb-doc')).toContainText('Body of story 1.');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.locator('.sb-bp-card')).toHaveCount(1);
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');

    // Each item has its own search.
    await expect(page.getByRole('searchbox', { name: 'Search epics and stories' })).toHaveValue('');

    // With a file open, folding the section changes only the sidebar.
    await page.locator('.sb-bp-cover').first().click();
    await openFull(page);
    await expect(page.locator('#sb-doc')).toContainText('Body of story');
    const fold = page.locator('.sb-fb-specs-toggle');
    await fold.click();
    await expect(epicRow).toBeHidden();
    await fold.click();
    await expect(epicRow).toBeVisible();
    await expect(page.locator('#sb-doc')).toContainText('Body of story');
  });

  test('a parent in the search results opens its board with the search, and Back keeps the first one', async ({ page }) => {
    await openFolder(page, SPECS);
    await allSpecs(page).click();
    const search = page.getByRole('searchbox', { name: 'Search epics and stories' });
    const cards = page.locator('.sb-bp-card');
    await search.fill('US-26');
    await expect(cards).toHaveCount(1);
    await openEpic(page, 'Room booking');
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');
    await expect(search).toHaveValue('US-26');
    await expect(cards).toHaveCount(1);
    await search.fill('');
    await expect(cards).not.toHaveCount(1);
    await page.locator('.sb-bp h1').click();
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.locator('.sb-bp h1')).toContainText('All specs');
    await expect(search).toHaveValue('US-26');
  });

  test('a card from inside a file opens the file at its heading, also in a new tab, and Back returns', async ({ page, context }) => {
    const filler = Array.from({ length: 60 }, (_, i) => `Line ${i}.`).join('\n\n');
    await openFolder(page, {
      'docs/backlog.md': `# Backlog\n\n## Epic 1: Rooms\n\n### Story 1.1: Pick a date\n\nStatus: In Progress\n\n${filler}\n\n### Story 1.2: See free rooms\n\nStatus: In Progress\n\nThe last story.\n\n${filler}\n`,
    });
    const specs = page.locator('.sb-fb-specs');
    await specs.locator('[data-spec-key]', { hasText: 'All specs' }).click();
    await openEpic(page, 'Rooms');
    const card = page.locator('.sb-bp-cover', { hasText: 'See free rooms' });
    const [tab] = await Promise.all([context.waitForEvent('page'), card.click({ button: 'middle' })]);
    await expect(tab.locator('#sb-doc h3', { hasText: 'See free rooms' })).toBeInViewport();
    await tab.close();
    // The sheet shows only the section of the story.
    await page.locator('.sb-bp-card', { hasText: 'See free rooms' }).click({ position: { x: 4, y: 4 } });
    await expect(page.getByRole('dialog')).toContainText('The last story.');
    await expect(page.getByRole('dialog')).not.toContainText('Pick a date');
    await page.keyboard.press('Escape');
    await card.click();
    await openFull(page);
    await expect(page.locator('#sb-doc')).toContainText('The last story.');
    // The page is that of the story inside the file.
    await expect(page.locator('.sb-bp h1')).toContainText('See free rooms');
    await expect(page.locator('#sb-doc').getByRole('navigation', { name: 'Path' }).getByRole('listitem')).toHaveText(['All specs', '1']);
    await expect(page.locator('.sb-bp-h1-id')).toHaveText('1.2');
    const heading = page.locator('#sb-doc h3', { hasText: 'See free rooms' });
    await expect(heading).toBeInViewport();
    await expect(page.locator('#sb-doc h3', { hasText: 'Pick a date' })).not.toBeInViewport();
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.locator('.sb-bp-card')).toHaveCount(2);

    // The row in the sidebar opens the same place. Its branch is open already.
    await specs.locator('[data-spec-story]', { hasText: 'See free rooms' }).click();
    await expect(heading).toBeInViewport();
  });

  const writeFile = (page: Page, path: string, text: string) =>
    page.evaluate(
      async ({ folder, path, text }) => {
        let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
        const parts = path.split('/');
        for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part, { create: true });
        const writable = await (await dir.getFileHandle(parts.at(-1)!, { create: true })).createWritable();
        await writable.write(text);
        await writable.close();
      },
      { folder: FOLDER, path, text }
    );

  test('a weak folder: Open as Specs… opens main-tab Spec folders, and Configure spec folders… can undo it', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openFolder(page, {
      'README.md': '# Read me\n',
      'work/story/pick-a-date.md': '# Pick a date\n',
      'work/story/see-rooms.md': '# See free rooms\n',
      'work/epic/booking/booking.md': '# Room booking\n',
    });
    const specs = page.locator('.sb-fb-specs');
    const workRow = page.locator('#app .sb-tree-dir[data-toggle-dir="work"]').first();
    await expect(workRow).toBeVisible();
    await expect(specs).toContainText('No specs found');
    await workRow.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Open as Specs…' }).click();
    const sfp = page.locator('.sb-sfp');
    await expect(sfp.locator('h1')).toHaveText('Open folder as Specs');
    await expect(sfp.getByLabel('Spec folder rule for work/epic')).toHaveValue('epic');
    await expect(sfp.getByLabel('Spec folder rule for work/story')).toHaveValue('story');
    await expect(sfp.getByRole('status')).toHaveText('3 specs');
    await sfp.getByRole('button', { name: 'Cancel' }).click();
    await expect(sfp).toHaveCount(0);
    await expect(specs).toContainText('No specs found');

    await workRow.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Open as Specs…' }).click();
    await expect(sfp.getByRole('status')).toHaveText('3 specs');
    await sfp.getByRole('button', { name: 'Open as Specs' }).click();
    await expect(sfp).toHaveCount(0);
    await expect(specs.locator('.sb-fb-specs-folder')).toHaveText('work');
    await expect(specs.locator('[data-spec-key="work/epic/booking/booking.md"]')).toBeVisible();
    await allSpecs(page).click();
    await expect(allSpecs(page)).toHaveAttribute('title', /0 of 2 closed/);
    await expect(page.locator('.sb-bp h1')).toContainText('All specs');

    await page.reload();
    await expect(specs.locator('.sb-fb-specs-folder')).toHaveText('work');
    await expect(specs.locator('[data-spec-key="work/epic/booking/booking.md"]')).toBeVisible();

    await page.getByRole('button', { name: 'Specs actions' }).click();
    await page.getByRole('menuitem', { name: 'Configure spec folders…' }).click();
    await expect(sfp.locator('h1')).toHaveText('Configure spec folders');
    await expect(sfp.locator('.sb-sfp-scope')).toContainText('work');
    await sfp.getByText('Exceptions', { exact: true }).click();
    await expect(sfp.getByLabel('Spec folder rule for work/story')).toHaveValue('story');
    await sfp.getByLabel('Spec folder rule for work/story').selectOption('auto');
    await expect(sfp.getByRole('status')).toHaveText('1 spec');
    await sfp.getByRole('button', { name: 'Save & apply' }).click();
    await allSpecs(page).click();
    await expect(page.locator('.sb-bp h1')).toContainText('All specs');
    await expect(specs.locator('[data-spec-key="work/epic/booking/booking.md"]')).toBeVisible();
    await expect(specs.locator('[data-spec-key="work/story/pick-a-date.md"]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('Spec folders: pick an example with the tree, the search and a drop', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const base = 'PolicyService/.agent-artifacts/api-specifications';
    await openFolder(page, {
      'README.md': '# Read me\n',
      ...Object.fromEntries(
        ['v1', 'v2', 'v3'].flatMap((v) => [
          [`${base}/policy-service-${v}/policy-service-${v}.md`, `# Policy Service ${v}\n`],
          [`${base}/policy-service-${v}/apis/index.md`, '# API Specifications Index\n'],
          [`${base}/policy-service-${v}/apis/renewal.md`, '# Renewal Sequence Diagram\n'],
        ])
      ),
    });
    await page.getByRole('button', { name: 'Set up specs…' }).click();
    const sfp = page.locator('.sb-sfp');
    await sfp.getByRole('radio', { name: 'From my examples' }).check();
    await expect(sfp.locator('.sb-sfp-preview-empty')).toContainText('Choose an example');

    const slot = (level: string) => sfp.locator(`[data-sfp-slot="${level}"]`);
    const main = (level: string) => slot(level).locator('.sb-sfp-slot-main');
    const rows = sfp.getByRole('treeitem');
    await main('epic').click();
    await expect(sfp.getByRole('combobox', { name: 'Search an example for Epic' })).toBeFocused();
    // An arrow opens the folder and the list stays. A press on the name picks it.
    await sfp.getByRole('treeitem', { name: 'PolicyService', exact: true }).locator('[data-toggle]').click();
    await sfp.getByRole('treeitem', { name: '.agent-artifacts' }).locator('[data-toggle]').click();
    await sfp.getByRole('treeitem', { name: 'api-specifications' }).locator('[data-toggle]').click();
    await sfp.getByRole('treeitem', { name: 'policy-service-v1' }).click();
    await expect(rows).toHaveCount(0);
    await expect(main('epic')).toBeFocused();
    await expect(slot('epic')).toContainText('Every folder in .agent-artifacts/api-specifications');
    await expect(slot('epic').locator('[data-sfp-count]')).toHaveText('3 found');

    // Text that matches nothing cannot be picked. Escape clears it, then closes the picker.
    await main('story').click();
    await page.keyboard.type('no such file');
    await page.keyboard.press('Enter');
    await expect(slot('story')).toContainText('No Markdown file or folder matches');
    await page.keyboard.press('Escape');
    await expect(rows.first()).toBeVisible();
    // The search covers all folders, and the titles inside the files. Files come first.
    await page.keyboard.type('sequence');
    await expect(rows).toHaveCount(3);
    await sfp.getByRole('combobox', { name: /^Search an example/ }).fill('policy');
    await expect(rows.first()).toContainText('policy-service-v1.md');
    await sfp.getByRole('button', { name: /^Files \d+$/ }).click();
    await expect(rows.locator('.is-folder')).toHaveCount(0);
    await sfp.getByRole('button', { name: /^All \d+$/ }).click();
    await sfp.getByRole('combobox', { name: /^Search an example/ }).fill('renewal v2');
    await expect(rows).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(main('story')).toContainText('renewal.md');
    // One example finds the stories of every version.
    await expect(slot('story').locator('[data-sfp-count]')).toHaveText('6 found');

    // Drops: only a known path counts.
    const drop = (level: string, path: string) =>
      slot(level).evaluate((el, text) => {
        const dataTransfer = new DataTransfer();
        dataTransfer.setData('text/plain', text);
        el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
      }, path);
    await drop('feature', 'hello');
    const alert = sfp.locator('.sb-sfp-templates-wrap').getByRole('alert');
    await expect(alert).toContainText('not a Markdown file');
    await drop('feature', `${base}/policy-service-v1/apis`);
    await expect(main('feature')).toContainText('apis');
    await expect(alert).toBeEmpty();
    await sfp.getByRole('button', { name: 'Remove the Feature example' }).click();
    await expect(main('feature')).toContainText('Choose an example');

    await sfp.getByRole('button', { name: 'Open as Specs' }).click();
    await expect(page.locator('.sb-bp h1')).toContainText('All specs');
    // The sidebar uses the examples too.
    await expect(allSpecs(page)).toHaveAttribute('title', /0 of 6 closed/);
    await page.getByRole('button', { name: 'Specs actions' }).click();
    await page.getByRole('menuitem', { name: 'Configure spec folders…' }).click();
    await expect(sfp.getByRole('radio', { name: 'From my examples' })).toBeChecked();
    await expect(slot('epic')).toContainText('policy-service-v1');
    // Nothing sticks out when the page is narrow.
    await page.setViewportSize({ width: 560, height: 900 });
    await sfp.getByRole('radio', { name: 'Automatic' }).check();
    const form = sfp.locator('.sb-sfp-form');
    expect(await form.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  test('Spec folders: one folder holds all specs, and a real drag from the file list fills an example', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await openFolder(page, {
      'README.md': '# Read me\n',
      'product/items/one.md': '# One\n',
      'product/items/two.md': '# Two\n',
      'archive/items/old.md': '# Old\n',
    });
    await page.getByRole('button', { name: 'Set up specs…' }).click();
    const sfp = page.locator('.sb-sfp');
    const scope = sfp.locator('.sb-sfp-scope');
    const rows = sfp.getByRole('treeitem');
    await expect(scope).toContainText('Whole workspace');
    await scope.locator('.sb-sfp-slot-main').click();
    // Only folders, and the arrow keys work.
    await expect(rows).toHaveText(['archive', 'product']);
    await page.keyboard.type('prod');
    await page.keyboard.press('Enter');
    await expect(scope).toContainText('product');
    await expect(scope).toContainText('Other folders are ignored');
    await expect(scope.locator('.sb-sfp-slot-main')).toBeFocused();

    await sfp.getByRole('radio', { name: 'From my examples' }).check();
    const story = sfp.locator('[data-sfp-slot="story"]');
    await story.locator('.sb-sfp-slot-main').click();
    // The examples start inside the folder.
    await expect(rows).toHaveText(['items', 'one.mdOne', 'two.mdTwo']);
    await page.keyboard.press('Escape');

    const file = (path: string) => page.locator(`#app .sb-tree-item[data-open-path="${path}"]`).first();
    for (const dir of ['product', 'product/items', 'archive', 'archive/items']) {
      await page.locator(`#app .sb-tree-dir[data-toggle-dir="${dir}"]`).first().click();
    }
    await file('archive/items/old.md').dragTo(story);
    await expect(sfp.getByRole('alert').filter({ hasText: 'in “product”' })).toBeVisible();
    await file('product/items/one.md').dragTo(story);
    await expect(story).toContainText('one.md');
    await expect(sfp.getByRole('status').first()).toHaveText('2 specs');

    await sfp.getByRole('button', { name: 'Open as Specs' }).click();
    await expect(allSpecs(page)).toHaveAttribute('title', /0 of 2 closed/);
    await expect(page.locator('.sb-fb-specs .sb-fb-specs-folder')).toHaveText('product');

    // Back to the whole workspace: the old file counts too.
    await page.getByRole('button', { name: 'Specs actions' }).click();
    await page.getByRole('menuitem', { name: 'Configure spec folders…' }).click();
    await scope.locator('.sb-sfp-slot-main').click();
    await scope.getByRole('button', { name: 'Use the whole workspace' }).click();
    await expect(scope).toContainText('Whole workspace');
    await sfp.getByRole('button', { name: 'Save & apply' }).click();
    await expect(page.locator('.sb-fb-specs .sb-fb-specs-folder')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('Spec folders: files that come in after the page opened can be found and picked', async ({ page }) => {
    await openFolder(page, { 'README.md': '# Read me\n', 'one/a.md': '# A\n' });
    await page.getByRole('button', { name: 'Set up specs…' }).click();
    const sfp = page.locator('.sb-sfp');
    await sfp.getByRole('radio', { name: 'From my examples' }).check();
    const story = sfp.locator('[data-sfp-slot="story"]');
    await story.locator('.sb-sfp-slot-main').click();
    await page.keyboard.type('late');
    await expect(sfp.getByRole('treeitem')).toHaveCount(0);
    await writeFile(page, 'other/late.md', '# Came later\n');
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(sfp.getByRole('treeitem')).toHaveCount(1, { timeout: 20_000 });
    // The choices, the picker and the text in it stay when files change.
    await expect(sfp.getByRole('radio', { name: 'From my examples' })).toBeChecked();
    await expect(sfp.getByRole('combobox', { name: /^Search an example/ })).toHaveValue('late');
    await expect(sfp.getByRole('treeitem')).toContainText('Came later');
    await page.keyboard.press('Enter');
    await expect(story.locator('[data-sfp-count]')).toHaveText('1 found');
  });

  test('the arrow and the icon open a branch, and open branches are kept', async ({ page }) => {
    await openFolder(page, SPECS);
    const specs = page.locator('.sb-fb-specs');
    const epic = specs.locator('[data-spec-key="epics/reports/reports.epic.md"]');
    const stories = specs.locator('[data-spec-story], [data-spec-path^="user-stories/"]');
    await expect(epic).toBeVisible();
    // The arrow, the icon and the gap between them open the branch. The title opens the board.
    const icon = (await epic.locator('.sb-tree-type-icon').boundingBox())!;
    const row = (await epic.boundingBox())!;
    await epic.click({ position: { x: icon.x - row.x - 2, y: row.height / 2 } });
    await expect(stories.first()).toBeVisible();
    // A story has a dot, clearly to the right of the icon of its epic.
    const dot = stories.first().locator('.sb-tree-type-icon');
    await expect(dot.locator('svg')).toBeHidden();
    expect((await dot.boundingBox())!.x - icon.x).toBe(16);
    await epic.locator('.sb-tree-type-icon').click();
    await expect(stories).toHaveCount(0);
    await epic.locator('.sb-tree-type-icon').click();
    await expect(page.locator('.sb-bp')).toHaveCount(0);
    await expect(stories.first()).toBeVisible();
    const open = await stories.count();
    await page.getByRole('button', { name: 'Specs actions' }).click();
    await page.getByRole('menuitem', { name: 'Collapse all items' }).click();
    await expect(stories).toHaveCount(0);
    await page.getByRole('button', { name: 'Specs actions' }).click();
    await page.getByRole('menuitem', { name: 'Restore previously opened items' }).click();
    await expect(stories).toHaveCount(open);
    await page.reload();
    await expect(stories).toHaveCount(open);
  });

  test('story rows: change mark, a safe menu, and middle click opens the heading in a new tab', async ({ page, context }) => {
    const filler = Array.from({ length: 60 }, (_, i) => `Line ${i}.`).join('\n\n');
    const backlog = `# Backlog\n\n## Epic 1: Rooms\n\n### Story 1.1: Pick a date\n\nStatus: Done\n\n${filler}\n\n### Story 1.2: See free rooms\n\nStatus: Done\n\nThe last story.\n\n${filler}\n`;
    await openFolder(page, { ...SPECS, 'docs/backlog.md': backlog });
    const specs = page.locator('.sb-fb-specs');
    const row = specs.locator('[data-spec-path="user-stories/us-1.us.md"]');
    const epicToggle = specs.locator('[data-spec-key="epics/room-booking/room-booking.epic.md"] .sb-tree-chevron');
    await epicToggle.click();
    await expect(row).toBeVisible();
    await writeFile(page, 'user-stories/us-1.us.md', story(1, 'EP-1', 'Done'));
    await expect(row.locator('.sb-tree-change')).toHaveAttribute('title', 'Updated', { timeout: 20_000 });

    await row.click({ button: 'right' });
    const menu = page.locator('.sb-fb-menu');
    await expect(menu).toBeVisible();
    for (const name of [/Delete/, /Rename/, /^Cut/, /^Paste/, /New File/]) {
      await expect(menu.getByRole('menuitem', { name })).toHaveCount(0);
    }
    await page.keyboard.press('Escape');

    await specs.locator('[data-spec-key="docs/backlog.md#epic-1-rooms"] .sb-tree-chevron').click();
    const inside = specs.locator('[data-spec-path="docs/backlog.md"][data-spec-story]', { hasText: 'See free rooms' });
    const [tab] = await Promise.all([context.waitForEvent('page'), inside.click({ button: 'middle' })]);
    expect(tab.url()).toContain('see-free-rooms');
  });

  test('the link preview sheet grows on the first scroll, up to 95% of the window', async ({ page }) => {
    await page.setViewportSize({ width: 920, height: 1060 });
    const body = 'Sample text for the preview.\n\n'.repeat(80);
    await openFolder(page, { 'README.md': '# Main\n\n[the other spec](other.md)\n', 'other.md': `# Other spec\n\n${body}` });
    await page.locator('.sb-tree-item', { hasText: 'README' }).first().click();
    await page.locator('#sb-doc a', { hasText: 'the other spec' }).click();
    const sheet = page.locator('.sb-link-modal');
    const top = async () => Math.round((await sheet.boundingBox())!.y);
    await expect.poll(top).toBe(106);
    await sheet.locator('.sb-link-modal-body').hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(top).toBe(53);
  });
});

test.describe('@web pinned parents', () => {
  test('a pinned epic is first on the board, the list and Home, stays after a reload, and can be unpinned', async ({ page }) => {
    const epicFile = (id: number, title: string) => `---\nid: EP-${id}\ntitle: ${title}\nstatus: Draft\n---\n# ${title}\n`;
    // Written first, so it is the oldest change, and it has the last ID: it is last without a pin.
    await openFolder(page, {
      'epics/zeta.epic.md': epicFile(3, 'Zeta epic'),
      'epics/alpha.epic.md': epicFile(1, 'Alpha epic'),
      'epics/beta.epic.md': epicFile(2, 'Beta epic'),
    });
    const cards = page.locator('[data-bp-col="open"] .sb-bp-cover');
    const names = page.locator('.sb-bp-list tbody .sb-bp-name');
    const rows = page.locator('.sb-home-map-title');
    const home = page.locator('#sb-nav-back');
    const hasTeamFile = () =>
      page.evaluate(async (folder) => {
        const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
        try {
          await root.getFileHandle('.spec-explorer.yaml');
          return true;
        } catch {
          return false;
        }
      }, FOLDER);

    await allSpecs(page).click();
    await expect(cards.last()).toContainText('Zeta epic');
    const pin = page.getByRole('button', { name: 'Pin Zeta epic to the top' });
    await pin.click();
    await expect(cards.first()).toContainText('Zeta epic');
    const unpin = page.getByRole('button', { name: 'Unpin Zeta epic' });
    await expect(unpin).toBeFocused();
    await expect(unpin).toHaveAttribute('aria-pressed', 'true');
    expect(await hasTeamFile()).toBe(false);

    await page.getByRole('tab', { name: 'List', exact: true }).click();
    await expect(names.first()).toHaveText('Zeta epic');
    await home.click();
    await expect(rows.first()).toHaveText('Zeta epic');
    await expect(page.locator('.sb-home-map-order')).toHaveText('Pinned first, then latest change');

    await page.reload();
    await allSpecs(page).click();
    await expect(names.first()).toHaveText('Zeta epic');
    await home.click();
    await expect(rows.first()).toHaveText('Zeta epic');

    await unpin.click();
    await expect(rows.last()).toHaveText('Zeta epic');
    await expect(page.locator('.sb-home-map-order')).toHaveText('Latest change first');
    expect(await hasTeamFile()).toBe(false);
  });
});
