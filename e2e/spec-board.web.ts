import { expect, test, type Page } from '@playwright/test';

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

const scrollTop = (page: Page) =>
  page.evaluate(() => Math.max(window.scrollY, ...[...document.querySelectorAll('*')].filter((el) => el.contains(document.querySelector('.sb-bp'))).map((el) => el.scrollTop)));

test.describe('@web spec board', () => {
  test('List view: switch, expand, search, sort, and stay on the list after Back', async ({ page }) => {
    await openFolder(page, SPECS);
    await page.getByRole('button', { name: 'Specs', exact: true }).click();
    // Cards stay inside their column.
    const column = (await page.locator('[data-bp-col="open"]').first().boundingBox())!;
    const card = (await page.locator('[data-bp-col="open"] .sb-bp-card').first().boundingBox())!;
    expect(card.width).toBeLessThanOrEqual(column.width + 1);

    await page.getByRole('button', { name: 'List', exact: true }).click();
    const rows = page.locator('.sb-bp-list tbody tr');
    await expect(rows).toHaveCount(2);
    const toggle = page.getByRole('button', { name: 'Items in Room booking' });
    await toggle.press('Enter');
    await expect(rows).toHaveCount(32);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toBeFocused();
    await page.getByRole('button', { name: 'Expand all' }).click();
    await expect(rows).toHaveCount(42);
    await page.getByLabel('Sort by').selectOption('title');
    await expect(rows.nth(1)).toContainText('Cancel a booking');
    await page.getByRole('searchbox', { name: 'Search ID or title' }).fill('US-26');
    await expect(rows).toHaveCount(2);
    await rows.nth(1).locator('.sb-bp-name').click();
    await expect(page.locator('#sb-doc')).toContainText('Body of story 26.');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(rows).toHaveCount(2);
    await expect(page.getByRole('button', { name: 'List', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('the blocking card is marked, and search results open on the board or in this tab', async ({ page }) => {
    await openFolder(page, SPECS);
    await page.getByRole('button', { name: 'Specs', exact: true }).click();
    await page.getByLabel('Sort by').selectOption('id');
    const blocker = page.locator('.sb-bp-card', { hasText: 'See free rooms 1' }).first();
    const blockedBy = (id: string) => page.locator('.sb-bp-blocked .sb-bp-ref', { hasText: new RegExp(`^${id}$`) });
    await blockedBy('US-1').hover();
    await expect(blocker).toHaveClass(/is-blocker/);
    await page.locator('.sb-bp h1').hover();
    await expect(page.locator('.is-blocker')).toHaveCount(0);
    // The blocking card is in a closed row: the row is marked.
    await page.getByRole('button', { name: 'Stories in Reports and exports' }).press('Enter');
    await expect(page.getByRole('button', { name: 'Stories in Reports and exports' })).toBeFocused();
    await blockedBy('US-4').hover();
    await expect(page.locator('.sb-bp-row-head.is-blocker')).toContainText('Reports and exports');

    const search = async (text: string, option: RegExp) => {
      await page.locator('.sb-addr-input').click();
      await page.locator('.sb-addr-input').fill(text);
      await page.locator('.sb-addr-dropdown').getByRole('option', { name: option }).first().click();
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
    // From an open file, Specs mode still leads to the board.
    await page.locator('.sb-bp-cover').first().click();
    await expect(page.locator('#sb-doc')).toContainText('Body of story');
    await search('room-booking.epic', /room-booking\.epic\.md/);
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');
    // A folder that is no item shows in Files.
    await search('user-stories', /^Expand user-stories/);
    await expect(page.getByRole('button', { name: 'Files', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('rows per epic, and a background edit moves a card without losing the place', async ({ page }) => {
    await openFolder(page, SPECS);
    await page.getByRole('button', { name: 'Specs', exact: true }).click();
    const row = page.locator('.sb-bp-row', { hasText: 'Room booking' });
    await expect(page.locator('.sb-bp-row')).toHaveCount(2);
    await page.getByLabel('Sort by').selectOption('id');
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
    await expect(row.locator('.sb-bp-row-head')).toContainText('6 of 30 closed', { timeout: 20_000 });
    await expect(row.locator('[data-bp-col="closed"] .sb-bp-cover').first()).toHaveText('See free rooms 1');
    await expect(row.locator('[data-bp-col="closed"] .sb-bp-cover').first()).toBeFocused();
    // The card has the mark of the file list until its file is opened.
    const done = row.locator('[data-bp-col="closed"] .sb-bp-card').first();
    await expect(done.locator('.sb-tree-change')).toHaveAttribute('title', 'Updated', { timeout: 10_000 });
    await expect(row.locator('.sb-bp-row-head .sb-tree-change')).toHaveAttribute('data-kind', 'folder');
    await expect(page.locator('.sb-bp-card .sb-tree-change')).toHaveCount(1);
    await done.locator('.sb-tree-change').click();
    await expect(page.locator('#sb-doc')).toContainText('Body of story 1.');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.locator('.sb-bp-card')).not.toHaveCount(0);
    await expect(page.locator('.sb-bp .sb-tree-change')).toHaveCount(0);
    // The title of a row opens the board of its epic, which has no rows.
    await row.getByRole('button', { name: 'Room booking', exact: true }).click();
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');
    await expect(page.locator('.sb-bp-row')).toHaveCount(0);
  });

  test('visuals open over the board, a deleted story fades away, and a moved one does not show as deleted', async ({ page }) => {
    test.setTimeout(60_000); // The web version looks for new and deleted files only every few seconds.
    const wireframe = '```\n+----------------------+\n| Book a room          |\n| [ Date ]  [ Time ]   |\n| [ Save ]  [ Cancel ] |\n+----------------------+\n```\n';
    await openFolder(page, {
      ...SPECS,
      'user-stories/us-2.us.md': `${story(2, 'EP-1', 'Draft')}\n## Booking screen\n\n${wireframe}\n[Month page](../pages/month.html)\n`,
      'pages/month.html': '<!doctype html><h1>Month page</h1>',
    });
    await page.getByRole('button', { name: 'Specs', exact: true }).click();
    await page.getByLabel('Sort by').selectOption('id');
    const card = (title: string) => page.locator('.sb-bp-card', { hasText: title });
    await card('Cancel a booking 2').first().getByRole('button', { name: 'Show 2 visuals' }).click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.locator('h3')).toHaveText(['Booking screen', 'Month page']);
    await expect(sheet.locator('.sb-wireframe-preview svg')).toBeVisible();
    await expect(sheet.frameLocator('iframe').locator('h1')).toHaveText('Month page');
    await page.keyboard.press('Escape');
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
    await expect(page.locator('.sb-bp')).toContainText('of 39 closed');

    await card('Cancel a booking 2').first().locator('.sb-bp-cover').click();
    await expect(page.locator('#sb-doc')).toContainText('Month page');
    // The styles of the start page do not reach the app: paragraphs have the text color.
    const colorOf = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).color);
    expect(await colorOf('#app .sb-doc p')).toBe(await colorOf('#app .sb-doc'));

    // A closed Details section stays closed after the file opens again.
    const details = page.locator('.sb-doc-details-panel');
    await expect(details).toHaveAttribute('open', '');
    await details.locator('summary').click();
    await page.keyboard.press('Alt+ArrowLeft');
    await card('Cancel a booking 2').first().locator('.sb-bp-cover').click();
    await expect(details).toHaveCount(1);
    await expect(details).not.toHaveAttribute('open', '');
  });

  test('new tabs, the right-click menu, and the path above an open spec', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openFolder(page, SPECS);
    await page.getByRole('button', { name: 'Specs', exact: true }).click();
    await page.getByRole('button', { name: 'List', exact: true }).click();
    // A name of an epic opens its board, as it does in the other views.
    await page.locator('.sb-bp-list').getByRole('button', { name: 'Room booking', exact: true }).click();
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');
    await page.getByLabel('Sort by').selectOption('id');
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

    // The path bar has its own room, and leads to the boards above the story.
    await name.click();
    await expect(page.locator('#sb-doc')).toContainText('Body of story 1.');
    const path = page.getByRole('navigation', { name: 'Spec path' });
    await expect(path.locator('.sb-breadcrumb-item')).toHaveText(['All specs', 'Room booking', 'See free rooms 1']);
    const bar = (await path.boundingBox())!;
    expect((await page.locator('#sb-doc').boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    const board = context.waitForEvent('page');
    await path.getByRole('button', { name: 'Room booking' }).click({ button: 'middle' });
    await expect((await board).locator('.sb-bp h1')).toContainText('Room booking');
    await (await board).close();
    await page.getByRole('button', { name: 'Files', exact: true }).click();
    await expect(path).toBeHidden();
    await page.getByRole('button', { name: 'Specs', exact: true }).click();
    await path.getByRole('button', { name: 'Room booking' }).click();
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.locator('#sb-doc')).toContainText('Body of story 1.');
  });

  test('outline dots: the place on screen, the list over the text, and the keyboard', async ({ page }) => {
    const filler = 'Text.\n\n'.repeat(12);
    await openFolder(page, { 'guide.md': ['# Guide', '## One', '### Deep', '#### Deeper', '##### Too deep', '## Two', '## Three'].map((h) => `${h}\n\n${h === '## Two' ? '```mermaid\nflowchart LR\n  A --> B\n```\n\n' : ''}${filler}`).join('') });
    await page.locator('.sb-tree-item', { hasText: 'guide.md' }).click();
    const outline = page.getByRole('navigation', { name: 'Outline' });
    const rail = outline.locator('.sb-dots-rail');
    await expect(rail.locator('i')).toHaveCount(6);
    await expect(rail.locator('i').first()).toHaveClass(/is-current/);
    const text = page.locator('#sb-doc h1');
    const before = (await text.boundingBox())!.x;
    await rail.hover();
    await expect(outline.getByRole('listitem')).toHaveText(['Guide', 'One', 'Deep', 'Deeper', 'Two', 'Three']);
    expect((await text.boundingBox())!.x).toBe(before);
    await expect(outline.getByRole('listitem').filter({ has: page.getByRole('img', { name: 'Has visuals' }) })).toHaveText(['Two']);
    await outline.getByRole('button', { name: 'Two' }).click();
    await expect(outline.locator('[aria-current="location"]')).toHaveText('Two');
    await expect(rail.locator('i.is-current')).toHaveCount(1);
    await expect(rail.locator('i').nth(4)).toHaveClass(/is-current/);
    await page.mouse.move(900, 400);
    await expect(rail).toHaveAttribute('aria-expanded', 'false');

    await rail.focus();
    await page.keyboard.press('Enter');
    await expect(rail).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(outline.getByRole('button', { name: 'Two' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(rail).toBeFocused();
    await expect(rail).toHaveAttribute('aria-expanded', 'false');
  });

  test('a folder without specs has no Specs mode and no Board link', async ({ page }) => {
    await openFolder(page, { 'README.md': '# Read me\n' });
    await expect(page.locator('.sb-tree-item').first()).toBeVisible();
    await expect(page.locator('.sb-fb-mode')).toBeHidden();
    await expect(page.locator('.sb-home-board')).toHaveCount(0);
  });

  test('sidebar, board, search, and Back', async ({ page }) => {
    await openFolder(page, SPECS);
    await expect(page.locator('.sb-home-board')).toBeVisible();
    await expect(page.locator('.sb-tree-item [data-spec-tone="epic"]').first()).toBeVisible();

    await page.getByRole('button', { name: 'Specs', exact: true }).click();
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

    // A card opens its file. Back returns to the same place on the same board.
    const last = page.locator('[data-bp-col="open"] .sb-bp-cover').last();
    await last.scrollIntoViewIfNeeded();
    const before = await scrollTop(page);
    expect(before).toBeGreaterThan(100);
    await last.click();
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
    await expect(page.locator('[data-bp-col="none"]').first()).toBeVisible();
    await page.getByRole('searchbox', { name: 'Search ID or title' }).fill('US-26');
    await expect(page.locator('.sb-bp-card')).toHaveCount(1);
    await page.locator('.sb-bp-ref').click();
    await expect(page.locator('#sb-doc')).toContainText('Body of story 1.');
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.locator('.sb-bp-card')).toHaveCount(1);
    await page.keyboard.press('Alt+ArrowLeft');
    await expect(page.locator('.sb-bp h1')).toContainText('Room booking');

    // With a file open, the switch changes only the sidebar.
    await page.locator('.sb-bp-cover').first().click();
    await expect(page.locator('#sb-doc')).toContainText('Body of story');
    await page.getByRole('button', { name: 'Files', exact: true }).click();
    await page.getByRole('button', { name: 'Specs', exact: true }).click();
    await expect(page.locator('#app .is-specs')).toBeVisible();
    await expect(page.locator('#sb-doc')).toContainText('Body of story');
  });
});
