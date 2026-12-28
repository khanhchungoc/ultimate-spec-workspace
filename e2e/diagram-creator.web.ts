import { expect, test, type Page } from '@playwright/test';

const FOLDER = 'diagram-creator-e2e';
const FIXTURES: Record<string, string> = {
  'empty.md': '',
};

async function openEmptyDoc(page: Page): Promise<void> {
  await page.addInitScript((folder) => {
    window.showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
  }, FOLDER);
  await page.goto('/');
  await page.evaluate(
    async ({ folder, files }) => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
      for (const [name, text] of Object.entries(files)) {
        const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await writable.write(text);
        await writable.close();
      }
    },
    { folder: FOLDER, files: FIXTURES }
  );
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('#app .sb-root')).toBeVisible();
  await page.evaluate(() => {
    location.hash = new URLSearchParams({ file: 'empty.md' }).toString();
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('.sb-empty-add-btn')).toBeVisible();
}

test.describe('@web diagram creator', () => {
  let errors: string[] = [];

  test.beforeEach(({ page }) => {
    errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
  });

  test.afterEach(() => {
    expect(errors).toEqual([]);
  });

  test('inline Diagram submenu opens fullscreen Flowchart with host actions and Escape removes untouched starter', async ({
    page,
  }) => {
    await openEmptyDoc(page);

    await page.locator('.sb-empty-add-btn').click();
    const diagramToggle = page.locator('[data-menu-toggle="diagrams"]');
    await expect(diagramToggle).toBeVisible();
    await expect(diagramToggle).toHaveAttribute('aria-expanded', 'false');

    await diagramToggle.click();
    await expect(page.locator('.sb-dialog')).toHaveCount(0);
    await expect(diagramToggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('[data-diagram-choice]')).toHaveCount(8);

    await page.locator('[data-diagram-choice="flowchart"]').click();

    const fsCard = page.locator('.sb-diagram-card.sb-diagram-fullscreen.has-host-actions');
    await expect(fsCard).toBeVisible();
    await expect(fsCard.locator('.sb-diagram-floating-toolbar')).toBeHidden();
    await expect(fsCard.locator('iframe.sb-diagram-ultimate-iframe')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.locator('.sb-diagram-card')).toHaveCount(0);
    await expect(page.locator('.sb-empty-add-btn')).toBeVisible();
  });

  test('typing /gantt and pressing Enter opens fullscreen Gantt directly and Escape removes untouched starter', async ({
    page,
  }) => {
    await openEmptyDoc(page);

    await page.locator('.sb-empty-add-btn').click();
    const draftInput = page.locator('.sb-insert-draft-input');
    await expect(draftInput).toBeVisible();
    await draftInput.click();
    await page.keyboard.type('/gantt');

    await expect(page.locator('[data-menu-toggle="diagrams"]')).toHaveCount(0);
    await expect(page.locator('[data-diagram-choice="gantt"]')).toBeVisible();
    await page.keyboard.press('Enter');

    const fsCard = page.locator('.sb-diagram-card.sb-diagram-fullscreen.has-host-actions');
    await expect(fsCard).toBeVisible();
    await expect(fsCard.locator('.sb-diagram-floating-toolbar')).toBeHidden();
    await expect(fsCard.locator('iframe.sb-diagram-ultimate-iframe')).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.locator('.sb-diagram-card')).toHaveCount(0);
    await expect(page.locator('.sb-empty-add-btn')).toBeVisible();
  });

  test('choosing Other Mermaid (code) opens inline code editor with mindmap starter', async ({ page }) => {
    await openEmptyDoc(page);

    await page.locator('.sb-empty-add-btn').click();
    const draftInput = page.locator('.sb-insert-draft-input');
    await expect(draftInput).toBeVisible();
    await draftInput.click();
    await page.keyboard.type('/mermaid');

    const otherBtn = page.locator('[data-diagram-choice="other-mermaid"]');
    await expect(otherBtn).toBeVisible();
    await otherBtn.click();

    const codeEditor = page.locator('textarea.sb-code-edit-textarea');
    await expect(codeEditor).toBeVisible();
    await expect(codeEditor).toHaveValue(/mindmap/);
  });
});
