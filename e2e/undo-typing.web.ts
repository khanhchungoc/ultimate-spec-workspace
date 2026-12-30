import { expect, test, type Page } from '@playwright/test';
import { openFile, openFolder, readFile } from './webFolder';

const DOC = [
  '# Title',
  '',
  'Alpha paragraph.',
  '',
  '- first item',
  '- second item',
  '',
  '> [!NOTE]',
  '> Callout body.',
  '',
  '| Name | Value |',
  '| --- | --- |',
  '| cell | 1 |',
  '',
  '```js',
  'const a = 1;',
  '```',
  '',
  'Last line.',
  '',
].join('\n');

const PAUSE = 1300;

async function open(page: Page, block: string) {
  await openFolder(page, { 'undo.md': DOC });
  await openFile(page, 'undo.md');
  await page.locator('#app .sb-doc .sb-block', { hasText: block }).first().click();
}

/** The text of what has the focus: the block editor, code box or table cell. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement & { value?: string };
    if (!el?.matches('.sb-seamless-editable, .sb-code-edit-textarea, .sb-cell-editable')) return `not in editor: ${el?.tagName}`;
    return (el.value ?? el.textContent ?? '').replace(/\u00a0/g, ' ').trim();
  });

async function save(page: Page) {
  await page.keyboard.press('Control+s');
}

const CASES = [
  { name: 'heading', block: 'Title', saved: (t: string) => `# Title${t}` },
  { name: 'paragraph', block: 'Alpha paragraph', saved: (t: string) => `Alpha paragraph.${t}` },
  { name: 'list', block: 'second item', saved: (t: string) => `- second item${t}` },
  { name: 'callout', block: 'Callout body', saved: (t: string) => `> Callout body.${t}` },
  { name: 'code block', block: 'const a', saved: (t: string) => `const a = 1;${t}` },
  { name: 'table cell', block: 'cell', saved: (t: string) => `| cell${t} |` },
];

for (const c of CASES) {
  test(`@web Undo and Redo of typing in a ${c.name}: one run between pauses, editor stays open`, async ({ page }) => {
    await open(page, c.block);
    if (c.name === 'table cell') await page.locator('.sb-cell-editable', { hasText: 'cell' }).click();
    if (c.name === 'list') await page.locator('.sb-seamless-editable li', { hasText: 'second item' }).click();
    await expect.poll(() => focused(page)).not.toContain('not in editor');
    await page.keyboard.press('End');
    const start = await focused(page);
    await page.keyboard.type(' one', { delay: 40 });
    await page.waitForTimeout(PAUSE);
    const afterOne = await focused(page);
    await page.keyboard.type(' two', { delay: 40 });
    const afterTwo = await focused(page);
    expect(afterTwo).not.toBe(afterOne);

    await page.keyboard.press('Control+z');
    await expect.poll(() => focused(page)).toBe(afterOne);
    await page.keyboard.press('Control+z');
    await expect.poll(() => focused(page)).toBe(start);
    await page.keyboard.press('Control+Shift+z');
    await expect.poll(() => focused(page)).toBe(afterOne);
    await page.keyboard.press('Control+y');
    await expect.poll(() => focused(page)).toBe(afterTwo);
    await page.keyboard.press('Control+z');
    await expect.poll(() => focused(page)).toBe(afterOne);

    // The caret is at the place of the change.
    await page.keyboard.type('Q');
    await save(page);
    await expect.poll(() => readFile(page, 'undo.md')).toContain(c.saved(' oneQ'));
    expect((await readFile(page, 'undo.md'))!.replace(/ oneQ/, '')).toBe(DOC);
  });
}

test('@web Undo from another block opens the editor on the block that changes', async ({ page }) => {
  await open(page, 'Alpha paragraph');
  await expect.poll(() => focused(page)).not.toContain('not in editor');
  await page.keyboard.press('End');
  await page.keyboard.type(' one', { delay: 40 });
  await page.locator('#app .sb-doc .sb-block', { hasText: 'Last line' }).click();
  await expect.poll(() => focused(page)).toBe('Last line.');
  await page.keyboard.press('Control+z');
  await expect.poll(() => focused(page)).toBe('Alpha paragraph.');
  await page.keyboard.type('!');
  await save(page);
  await expect.poll(() => readFile(page, 'undo.md')).toBe(DOC.replace('Alpha paragraph.', 'Alpha paragraph.!'));
});

const cells = (page: Page) => page.locator('.sb-cell-editable').allTextContents();

test('@web Undo and Redo walk back over table cells, one run at a time, editor stays open', async ({ page }) => {
  await open(page, 'cell');
  await page.locator('.sb-cell-editable', { hasText: 'cell' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' one', { delay: 40 });
  await page.keyboard.press('Tab');
  await expect.poll(() => focused(page)).toBe('1');
  await page.keyboard.press('End');
  await page.keyboard.type('23', { delay: 40 });

  await page.keyboard.press('Control+z');
  await expect.poll(() => focused(page)).toBe('1');
  expect(await cells(page)).toEqual(['Name', 'Value', 'cell one', '1']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => focused(page)).toBe('cell');
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => focused(page)).toBe('cell one');
  await page.keyboard.press('Control+y');
  await expect.poll(() => focused(page)).toBe('123');

  // The caret is in the changed cell, and only the edited row changes in the file.
  await page.keyboard.type('4');
  await save(page);
  await expect.poll(() => readFile(page, 'undo.md')).toBe(DOC.replace('| cell | 1 |', '| cell one | 1234 |'));
});

test('@web pasted cells, an added row and a deleted column are each their own Undo step', async ({ page }) => {
  await open(page, 'cell');
  await page.locator('.sb-cell-editable', { hasText: '1' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type('2', { delay: 40 });
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', 'x\ty\nz\tw');
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  const pasted = await cells(page);
  expect(pasted.length).toBe(9);
  await page.keyboard.press('Control+z');
  await expect.poll(() => cells(page)).toEqual(['Name', 'Value', 'cell', '12']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => cells(page)).toEqual(['Name', 'Value', 'cell', '1']);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => cells(page)).toEqual(['Name', 'Value', 'cell', '12']);
  await page.keyboard.press('Control+Shift+z');
  await expect.poll(() => cells(page)).toEqual(pasted);

  const menu = async (cell: string, action: string) => {
    await page.locator('.sb-cell-editable', { hasText: cell }).hover();
    await page.getByRole('button', { name: action.startsWith('row') ? 'Row actions' : 'Column actions' }).click();
    await page.locator(`[data-menu-act="${action}"]`).click();
  };
  await menu('cell', 'row-insert-below');
  await expect.poll(async () => (await cells(page)).length).toBe(12);
  const added = await cells(page);
  await menu('Name', 'col-del');
  await expect.poll(async () => (await cells(page)).length).toBe(8);
  await page.keyboard.press('Control+z');
  await expect.poll(() => cells(page)).toEqual(added);
  await page.keyboard.press('Control+z');
  await expect.poll(() => cells(page)).toEqual(pasted);
  await save(page);
  await expect.poll(() => readFile(page, 'undo.md')).toContain('| cell | x | y |');
});

test('@web Escape out of a table still drops what was typed there', async ({ page }) => {
  await open(page, 'cell');
  await page.locator('.sb-cell-editable', { hasText: 'cell' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type(' one', { delay: 40 });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('.sb-table-editor')).toHaveCount(0);
  await expect(page.locator('#app .sb-doc td', { hasText: 'cell' })).toHaveText('cell');
  await expect(page.locator('#sb-save-btn')).toBeHidden();
  expect(await readFile(page, 'undo.md')).toBe(DOC);
});
