import { expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';

const FOLDER = 'web-e2e-sheets';
const SHEETS = [
  'HoTs', 'IHOTS', 'ITs - SF', 'Template', 'SCurve', 'Cashflow - Year View', 'Sensitivity Matrix',
  '1. RWA Calculator', 'Summary RWAs', 'Glossary', 'RWA Calculations', 'Lookups', 'RoE Inputs', 'Sheet1',
];

/** Every sheet has the same 120 x 30 grid, with one long text and one badly rounded number. RoE Inputs also has a far cell. */
async function workbook(): Promise<number[]> {
  const zip = new JSZip();
  zip.file(
    'xl/workbook.xml',
    `<workbook><sheets>${SHEETS.map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`
  );
  const text = (value: string) => `<c t="inlineStr"><is><t>${value}</t></is></c>`;
  const row = (cells: string[]) => `<row>${cells.join('')}</row>`;
  const rows = [row(Array.from({ length: 30 }, (_, c) => text(c === 2 ? 'Use' : `Head ${c + 1}`)))];
  for (let r = 1; r <= 120; r++) {
    rows.push(
      row(
        Array.from({ length: 30 }, (_, c) =>
          c === 2
            ? text(r % 3 ? 'Commercial' : 'Asset Finance / Block Discounting, with a longer note that has to wrap in its cell')
            : `<c><v>${r === 7 ? '7.0000000000000007E-2' : (r * (c + 1)) / 100}</v></c>`
        )
      )
    );
  }
  // Below the first 500 rows that the viewer draws.
  const far = '<row r="610"><c r="V610" t="inlineStr"><is><t>Hurdle rate</t></is></c></row>';
  SHEETS.forEach((name, i) =>
    zip.file(
      `xl/worksheets/sheet${i + 1}.xml`,
      `<worksheet><sheetData>${rows.join('')}${name === 'RoE Inputs' ? far : ''}</sheetData></worksheet>`
    )
  );
  return Array.from(await zip.generateAsync({ type: 'uint8array' }));
}

async function openFolder(page: Page): Promise<void> {
  await page.addInitScript((folder) => {
    window.showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
  }, FOLDER);
  await page.goto('/');
  await page.evaluate(
    async ({ folder, bytes }) => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
      const writable = await (await dir.getFileHandle('model.xlsx', { create: true })).createWritable();
      await writable.write(new Uint8Array(bytes));
      await writable.close();
      const note = await (await dir.getFileHandle('note.md', { create: true })).createWritable();
      await note.write('# Note\n\nSee [the model](model.xlsx).\n');
      await note.close();
    },
    { folder: FOLDER, bytes: await workbook() }
  );
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('#app .sb-file-browser .sb-tree-item[data-open-path="model.xlsx"]')).toBeVisible();
}

test('@web a workbook fills the viewer, with its sheet tabs in one row at the bottom', async ({ page }) => {
  await openFolder(page);
  await page.locator('#app .sb-file-browser .sb-tree-item[data-open-path="model.xlsx"]').click();

  const grid = page.locator('#app .sb-sheet-table-wrap');
  const bar = page.locator('#app .sb-sheet-bar');
  await expect(grid).toBeVisible();
  await expect(page.locator('#app .sb-sheet-toolbar')).toHaveText('');

  for (const size of [{ width: 1280, height: 720 }, { width: 700, height: 900 }]) {
    await page.setViewportSize(size);
    // The tab bar ends at the bottom of the window, the grid ends at the tab bar, and the page does not scroll.
    await expect.poll(async () => { const b = (await bar.boundingBox())!; return Math.round(b.y + b.height); }).toBe(size.height);
    const g = (await grid.boundingBox())!;
    const b = (await bar.boundingBox())!;
    expect(Math.round(g.y + g.height)).toBe(Math.round(b.y));
    expect(g.height).toBeGreaterThan(size.height * 0.75);
    expect(b.height).toBeLessThan(40);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/sheet-${size.width}.png` });
  }

  // The list opens any sheet, and its tab scrolls into view.
  await bar.getByRole('combobox', { name: 'All sheets' }).selectOption({ label: 'Lookups' });
  const lookups = bar.getByRole('tab', { name: 'Lookups' });
  await expect(lookups).toHaveAttribute('aria-selected', 'true');
  await expect(lookups).toBeInViewport({ ratio: 1 });
  await lookups.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(bar.getByRole('tab', { name: 'RoE Inputs' })).toHaveAttribute('aria-selected', 'true');

  // Scrolled both ways: the header stays on top and the first column stops beside the row numbers.
  await grid.evaluate((el) => el.scrollTo(600, 900));
  await page.setViewportSize({ width: 1000, height: 700 });
  const place = () =>
    grid.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const head = el.querySelector('thead')!.getBoundingClientRect();
      const [num, first] = Array.from(el.querySelectorAll('tbody tr:nth-child(60) > *')).map((c) => c.getBoundingClientRect());
      return [head.top - box.top, num.left - box.left, first.left - num.right].map(Math.round);
    });
  await expect.poll(place).toEqual([0, 0, 0]);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/sheet-scrolled.png` });

  // A single word never breaks across lines.
  const word = grid.locator('tbody tr').first().locator('td').nth(2);
  expect((await word.boundingBox())!.height).toBeLessThan(32);

  // The preview sheet of a link uses the same layout inside its own frame.
  await page.locator('#app .sb-file-browser .sb-tree-item[data-open-path="note.md"]').click();
  await page.locator('#app .sb-doc a', { hasText: 'the model' }).click();
  const modal = page.locator('.sb-link-modal');
  await expect(modal.locator('.sb-sheet-bar')).toBeVisible();
  const bottomGap = async () => {
    const m = (await modal.boundingBox())!;
    const b = (await modal.locator('.sb-sheet-bar').boundingBox())!;
    return Math.abs(Math.round(m.y + m.height - b.y - b.height));
  };
  await expect.poll(bottomGap).toBeLessThanOrEqual(1);
  await modal.locator('.sb-sheet-table-wrap').evaluate((el) => el.scrollTo(600, 900));
  await expect
    .poll(() =>
      modal.locator('.sb-sheet-table-wrap tbody tr').first().evaluate((tr) => {
        const [num, first] = Array.from(tr.children).map((c) => c.getBoundingClientRect());
        return Math.round(first.left - num.right);
      })
    )
    .toBe(0);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/sheet-modal.png` });
});

test('@web the search box and Find reach text on every sheet of a workbook', async ({ page }) => {
  await openFolder(page);
  const hit = page.locator('#app .sb-sheet-hit');
  const tab = (name: string) => page.locator('#app .sb-sheet-bar').getByRole('tab', { name, exact: true });
  const search = async (text: string) => {
    await page.keyboard.press('Control+l');
    await page.locator('.sb-colb-field input').fill(text);
  };

  // From the home page: the result names the sheet, and opens at the cell.
  await search('hurdle RATE');
  const result = page.locator('.sb-addr-item', { hasText: 'Hurdle rate' });
  await expect(result).toContainText('RoE Inputs');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/sheet-search.png` });
  await result.click();
  await expect(tab('RoE Inputs')).toHaveAttribute('aria-selected', 'true');
  await expect(hit).toHaveText('Hurdle rate');
  await expect(hit).toBeInViewport({ ratio: 1 });
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/sheet-hit.png` });

  // The open file: the same result goes back to the cell from another sheet.
  await tab('Lookups').click();
  await expect(hit).toHaveCount(0);
  await search('hurdle rate');
  await result.click();
  await expect(hit).toHaveText('Hurdle rate');

  // Find counts all sheets and goes to a cell that is not drawn yet.
  await tab('HoTs').click();
  await page.keyboard.press('Control+f');
  const find = page.locator('.sb-find-input');
  await find.fill('hurdle');
  await expect(page.locator('.sb-find-count')).toHaveText('1 of 1');
  await expect(tab('RoE Inputs')).toHaveAttribute('aria-selected', 'true');
  await expect(hit).toBeInViewport({ ratio: 1 });
  // It starts on the open sheet and steps on from there.
  await find.fill('Head 5');
  await expect(page.locator('.sb-find-count')).toHaveText('13 of 14');
  await find.press('Enter');
  await expect(page.locator('.sb-find-count')).toHaveText('14 of 14');
  await expect(tab('Sheet1')).toHaveAttribute('aria-selected', 'true');
  await expect(hit).toHaveText('Head 5');

  // The address that a new tab opens with also leads to the cell.
  await find.press('Escape');
  await page.locator('#app .sb-file-browser .sb-tree-item[data-open-path="note.md"]').click();
  await expect(page.locator('#sb-doc')).toContainText('the model');
  await page.evaluate(() => {
    location.hash = new URLSearchParams({ file: 'model.xlsx', h: 'RoE Inputs!V610' }).toString();
  });
  await expect(hit).toHaveText('Hurdle rate');
  await expect(hit).toBeInViewport({ ratio: 1 });
});
