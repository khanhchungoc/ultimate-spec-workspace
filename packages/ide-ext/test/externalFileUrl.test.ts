import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSafeLocalFileUrl } from '../src/externalFileUrl.ts';

test('resolveSafeLocalFileUrl resolves local Windows and POSIX document URIs', () => {
  const winHref =
    'file:///C:/Users/KhanhChuNgoc/OneDrive%20-%20NASHTECH/Shortcuts/Project-Engagement-UK%20-%20OPTIMISING%20PROPERTY%20LENDING%20-%20Implementation/Development/1%20Development%20plans/Baselined%20Documents/Dec2026%20copy%20of%20UTB_LightWeight_SRS%20For%20Optimize%20Property%20Lending_2026Aug.docx';
  const winRes = resolveSafeLocalFileUrl(winHref, 'win32');
  assert.deepEqual(winRes, {
    ok: true,
    fsPath:
      'C:\\Users\\KhanhChuNgoc\\OneDrive - NASHTECH\\Shortcuts\\Project-Engagement-UK - OPTIMISING PROPERTY LENDING - Implementation\\Development\\1 Development plans\\Baselined Documents\\Dec2026 copy of UTB_LightWeight_SRS For Optimize Property Lending_2026Aug.docx',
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
