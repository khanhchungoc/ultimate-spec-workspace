/** The folder that the web app tests open, and what they read in it. */
import { expect, type Page } from '@playwright/test';

export const FOLDER = 'web-e2e';
export const FIXTURES: Record<string, string> = {
  'index.md': '# Index\n\nOpening paragraph.\n\nSee [the rules](rules.md).\n',
  'flow.md': '# Flow\n\nText before.\n\n```mermaid\nflowchart LR\n  Web[Web app] --> API[Booking API]\n  API --> DB[Database]\n```\n\nText after.\n',
  'rules.md': '# Rules\n\nRule one.\n',
  'page.html':
    '<!doctype html><html><body><p id="out">before script</p>' +
    '<script>document.getElementById("out").textContent = "changed by script";</script></body></html>\n',
  'form.pdf':
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Size 4/Root 1 0 R>>\n%%EOF',
  'text.pdf': textPdf(0),
  'rotated.pdf': textPdf(90),
  'scan.pdf': scanPdf(),
};

/** A one-page PDF with two lines of text. */
function textPdf(rotate: number): string {
  const content = 'BT /F1 20 Tf 20 60 Td (Hello PDF text) Tj 0 -30 Td (Second line) Tj ET';
  return (
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n' +
    `3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Rotate ${rotate}/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n` +
    `4 0 obj<</Length ${content.length}>>stream\n${content}\nendstream endobj\n` +
    '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Size 6/Root 1 0 R>>\n%%EOF'
  );
}

/** A one-page PDF with one fax-coded picture, as scanners make them. Its left half is black. */
function scanPdf(): string {
  const picture = '2bcc3245fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffc00400400>';
  const content = 'q 200 0 0 100 0 0 cm /Im1 Do Q';
  return (
    '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]/Contents 4 0 R/Resources<</XObject<</Im1 5 0 R>>>>>>endobj\n' +
    `4 0 obj<</Length ${content.length}>>stream\n${content}\nendstream endobj\n` +
    '5 0 obj<</Type/XObject/Subtype/Image/Width 400/Height 200/BitsPerComponent 1/ColorSpace/DeviceGray' +
    '/Filter[/ASCIIHexDecode/CCITTFaxDecode]/DecodeParms[null<</K -1/BlackIs1 true/Columns 400/Rows 200>>]' +
    `/Length ${picture.length}>>stream\n${picture}\nendstream endobj\ntrailer<</Size 6/Root 1 0 R>>\n%%EOF`
  );
}

/** Fills a private browser folder (OPFS) and hands it to the app in place of the folder picker. */
export async function openFolder(page: Page, extra: Record<string, string> = {}): Promise<void> {
  await page.addInitScript((folder) => {
    window.showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
  }, FOLDER);
  await page.goto('/');
  await page.evaluate(
    async ({ folder, files }) => {
      const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
      for (const [name, text] of Object.entries(files)) {
        const parts = name.split('/');
        let parent = dir;
        for (const part of parts.slice(0, -1)) parent = await parent.getDirectoryHandle(part, { create: true });
        // A name that ends with "/" is an empty folder.
        if (name.endsWith('/')) continue;
        const writable = await (await parent.getFileHandle(parts[parts.length - 1], { create: true })).createWritable();
        await writable.write(text);
        await writable.close();
      }
    },
    { folder: FOLDER, files: { ...FIXTURES, ...extra } }
  );
  await page.getByRole('button', { name: 'Open folder…' }).click();
  await expect(page.locator('#app .sb-root')).toBeVisible();
}

/** The file's text in the folder, or null when there is no such file. */
export function readFile(page: Page, name: string): Promise<string | null> {
  return page.evaluate(
    async ({ folder, name }) => {
      try {
        const parts = name.split('/');
        let dir = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder);
        for (const part of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(part);
        return await (await (await dir.getFileHandle(parts[parts.length - 1])).getFile()).text();
      } catch (err) {
        if ((err as DOMException).name === 'NotFoundError') return null;
        // A save was replacing the file at this moment: callers poll, so they read it again.
        if ((err as DOMException).name === 'NotReadableError') return '(being saved)';
        throw err;
      }
    },
    { folder: FOLDER, name }
  );
}

export async function openFile(page: Page, name: string): Promise<void> {
  // The address hash is how the web host opens a given file.
  await page.evaluate((file) => {
    location.hash = new URLSearchParams({ file }).toString();
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, name);
}
