import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSafeLocalFileUrl } from '../src/externalFileUrl.ts';

test('resolveSafeLocalFileUrl resolves local Windows and POSIX document URIs', () => {
  const winHref =
    'file:///C:/Users/demo/Shared%20Files/Sample%20Docs/Sample%20Requirements%20v1.docx';
  const winRes = resolveSafeLocalFileUrl(winHref, 'win32');
  assert.deepEqual(winRes, {
    ok: true,
    fsPath:
      'C:\\Users\\demo\\Shared Files\\Sample Docs\\Sample Requirements v1.docx',
    ext: '.docx',
  });

  const posixRes = resolveSafeLocalFileUrl('file:///Users/demo/Specs/overview.pdf#page=2', 'darwin');
  assert.deepEqual(posixRes, {
    ok: true,
    fsPath: '/Users/demo/Specs/overview.pdf',
    ext: '.pdf',
  });

  const localhostRes = resolveSafeLocalFileUrl('file://localhost/tmp/notes.md', 'linux');
  assert.deepEqual(localhostRes, {
    ok: true,
    fsPath: '/tmp/notes.md',
    ext: '.md',
  });
});

test('resolveSafeLocalFileUrl blocks remote UNC hosts, unsafe extensions, and non-file schemes', () => {
  for (const unc of [
    'file://evil.example/share/doc.docx',
    'file:////evil.example/share/doc.docx',
    'file://10.0.0.1/c$/secret.docx',
  ]) {
    const res = resolveSafeLocalFileUrl(unc, 'win32');
    assert.equal(res.ok, false, unc);
  }

  for (const [unsafe, plat] of [
    ['file:///C:/Windows/System32/cmd.exe', 'win32'],
    ['file:///C:/Users/demo/noext', 'win32'],
    ['file:///C:/Users/demo/shortcut.lnk', 'win32'],
    ['file:///Users/demo/run.sh', 'darwin'],
    ['file:///C:/Users/demo/script.ps1', 'win32'],
    ['file:///etc/passwd', 'linux'],
  ] as const) {
    const res = resolveSafeLocalFileUrl(unsafe, plat);
    assert.equal(res.ok, false, unsafe);
    if (!res.ok) assert.match(res.error, /Blocked opening/);
  }

  assert.equal(resolveSafeLocalFileUrl('https://example.com/doc.docx', 'linux').ok, false);
  assert.equal(resolveSafeLocalFileUrl('file:///', 'linux').ok, false);
});

test('resolveSafeLocalFileUrl blocks macro-enabled Office files', () => {
  for (const ext of ['xlsm', 'xltm', 'xlam', 'docm', 'dotm', 'pptm', 'potm', 'XLSM']) {
    assert.equal(resolveSafeLocalFileUrl(`file:///C:/docs/a.${ext}`, 'win32').ok, false, ext);
  }
  assert.equal(resolveSafeLocalFileUrl('file:///C:/docs/a.xlsx', 'win32').ok, true);
});
