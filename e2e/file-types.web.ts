import { expect, test } from '@playwright/test';

const FOLDER = 'web-e2e-types';
/** One small file for each type, with a word that must get a colour. */
const FILES: Record<string, { text: string; coloured: string }> = {
  'events.jsonl': { text: '{"id": 1, "ok": true}\n{"id": 2, "ok": false}\n', coloured: 'false' },
  'events.ndjson': { text: '{"id": 1, "ok": true}\n{"id": 2, "ok": false}\n', coloured: 'false' },
  'settings.jsonc': { text: '// a note\n{ "debug": true }\n', coloured: '// a note' },
  'app.toml': { text: '# a note\n[server]\nport = 80\n', coloured: '# a note' },
  'app.ini': { text: '; a note\n[server]\nport=80\n', coloured: '; a note' },
  'login.feature': {
    text: 'Feature: Login\n\n  Scenario: Valid user\n    Given a user\n    When they log in\n    Then they see the home page\n',
    coloured: 'Feature:',
  },
  'schema.sql': { text: '-- a note\nSELECT id FROM users WHERE id = 1;\n', coloured: '-- a note' },
};

test('@web data, Gherkin and SQL files open in the text editor with colours and their own icons', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  await page.addInitScript((folder) => {
    window.showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
  }, FOLDER);
  await page.goto('/');
  await page.evaluate(
    async ({ folder, files }) => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
      for (const [name, { text }] of Object.entries(files)) {
        const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
        await writable.write(text);
        await writable.close();
      }
    },
    { folder: FOLDER, files: FILES }
  );
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('#app .sb-root')).toBeVisible();

  for (const [name, { coloured }] of Object.entries(FILES)) {
    const row = page.locator(`#app .sb-file-browser .sb-tree-item[data-open-path="${name}"]`);
    await expect(row.locator('.sb-tree-file-icon')).not.toHaveAttribute('data-tone', 'other');
    await row.click();
    await expect(page).toHaveURL(new RegExp(name));
    await expect(page.locator('#app .sb-code-file .cm-content [class*="tok-"]', { hasText: coloured }).first()).toBeVisible();
    // Formatting would break the one-record-per-line rule of JSON Lines and drop comments.
    await expect(page.getByRole('button', { name: 'Format JSON' })).toBeHidden();
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` });
  }
  expect(errors).toEqual([]);
});
