import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { forAllSync, type Rng } from '../../ui-core/test/helpers/propTest.ts';
import { makeMover, rewriteLinks } from '../../shared/src/linkRewrite.ts';
import { scanForLinks } from '../../shared/src/linkScan.ts';
import { followMovesInBookmarks } from '../src/bookmarkMoves.ts';
import { parseGitStatusPorcelain, mapRepoChangesToWorkspaceRoot } from '../src/gitStatus.ts';
import { MACRO_EXTENSIONS, resolveSafeLocalFileUrl, SAFE_EXTERNAL_EXTENSIONS } from '../src/externalFileUrl.ts';
import { createWebviewOutbox } from '../src/webviewOutbox.ts';
import { selectReusablePanel } from '../src/tabRegistry.ts';

describe('Property tests: IDE extension pure logic (PRs #104, #173, #177, #180, #193)', () => {
  it('rewrites Markdown links consistently with scanForLinks across moved files and folders', () => {
    forAllSync(
      'link-rewrite-and-scan-parity',
      { seed: 8173, runs: 80 },
      (rng) => {
        const useSpace = rng.bool(0.4);
        const name = `${rng.word(3, 6)}${useSpace ? ' doc' : ''}.md`;
        const oldPath = `/w/specs/${name}`;
        const newPath = `/w/archive/${rng.word(3, 5)}/${name}`;
        const linkTarget = useSpace ? `specs/${name.replace(/ /g, '%20')}` : `specs/${name}`;
        const linkingDoc = `/w/index.md`;
        const linkingText = `# Index\n\nSee [target](${linkTarget}) for details.\n`;
        const unrelatedText = `# Other\n\nNo link matches here ${rng.word(4, 7)}.\n`;
        return { oldPath, newPath, linkingDoc, linkingText, unrelatedText };
      },
      ({ oldPath, newPath, linkingDoc, linkingText, unrelatedText }) => {
        const moves = [{ from: oldPath, to: newPath }];
        const mover = makeMover(moves);
        const existing = new Set([oldPath, linkingDoc, '/w/other.md']);
        const rewriteOpts = { root: '/w', exists: (p: string) => existing.has(p) };

        const rewritten = rewriteLinks(linkingText, linkingDoc, linkingDoc, mover, rewriteOpts);
        assert.ok(rewritten !== null);
        assert.equal(rewritten.includes('/w/'), false);

        const unrelatedRewritten = rewriteLinks(unrelatedText, '/w/other.md', '/w/other.md', mover, rewriteOpts);
        assert.equal(unrelatedRewritten, null);

        const files = [
          { file: linkingDoc, text: linkingText },
          { file: '/w/other.md', text: unrelatedText },
        ];
        const scanRes = scanForLinks(files, moves, {
          caseInsensitive: false,
          mover,
          isLinking: (f) => f.endsWith('.md'),
          rewrite: (f) => rewriteLinks(f.text, f.file, f.file, mover, rewriteOpts),
        });
        assert.deepEqual(
          scanRes.affected.map((a) => a.file),
          [linkingDoc]
        );
        assert.equal(scanRes.affected[0].text, rewritten);
      }
    );
  });

  it('follows file and directory moves in bookmarks without corrupting sibling prefixes or metadata', () => {
    forAllSync(
      'bookmark-follow-moves',
      { seed: 8177, runs: 80 },
      (rng) => {
        const folder = rng.word(3, 6);
        const target = rng.word(3, 6);
        const oldDir = `/w/specs/${folder}`;
        const newDir = `/w/archive/${target}`;
        const child = `${oldDir}/sub/${rng.word(3, 6)}.md`;
        const siblingPrefix = `${oldDir}-extra/stay.md`;
        const slug = `sec-${rng.word(3, 5)}`;
        return { oldDir, newDir, child, siblingPrefix, slug };
      },
      ({ oldDir, newDir, child, siblingPrefix, slug }) => {
        const mover = makeMover([{ from: oldDir, to: newDir }]);
        const bookmarks = [
          { id: 'b1', absPath: oldDir, kind: 'dir', label: 'folder', createdAt: 1 },
          { id: 'b2', absPath: child, kind: 'file', anchor: { headingSlug: slug }, parentId: 'p1', createdAt: 2 },
          { id: 'b3', absPath: siblingPrefix, kind: 'file', label: 'sibling', createdAt: 3 },
        ];
        const next = followMovesInBookmarks(bookmarks, mover);
        assert.ok(next !== null);
        assert.equal((next[0] as { absPath: string }).absPath, newDir);
        assert.equal(
          (next[1] as { absPath: string }).absPath,
          `${newDir}${child.slice(oldDir.length)}`
        );
        assert.deepEqual((next[1] as { anchor: unknown }).anchor, { headingSlug: slug });
        assert.equal((next[1] as { parentId: string }).parentId, 'p1');
        assert.equal((next[2] as { absPath: string }).absPath, siblingPrefix);
      }
    );
  });

  it('parses NUL-delimited git porcelain output and maps nested repo changes safely', () => {
    forAllSync(
      'git-porcelain-and-root-mapping',
      { seed: 8180, runs: 80 },
      (rng) => {
        const count = rng.int(1, 5);
        const codes = [' M', 'M ', 'A ', ' D', '??', 'UU'] as const;
        const chunks: string[] = [];
        const expectedPaths: string[] = [];
        for (let i = 0; i < count; i++) {
          const code = rng.pick(codes);
          const rel = `dir/${rng.word(3, 6)}_${i}.md`;
          chunks.push(`${code} ${rel}`);
          expectedPaths.push(rel);
        }
        const renamedNew = `dir/renamed_${rng.word(3, 5)}.md`;
        const renamedOld = `dir/old_${rng.word(3, 5)}.md`;
        chunks.push(`R  ${renamedNew}\0${renamedOld}`);
        expectedPaths.push(renamedNew);
        const raw = `${chunks.join('\0')}\0`;
        const sub = rng.word(3, 6);
        return { raw, expectedPaths, sub };
      },
      ({ raw, expectedPaths, sub }) => {
        const parsed = parseGitStatusPorcelain(raw);
        assert.equal(parsed.length, expectedPaths.length);
        assert.deepEqual(
          parsed.map((c) => c.path),
          expectedPaths
        );

        const mapped = mapRepoChangesToWorkspaceRoot(parsed, '/repo', `/repo/${sub}`);
        for (const item of mapped) {
          assert.equal(item.path.startsWith(`${sub}/`), false);
        }
      }
    );
  });

  it('allows safe local documents and blocks UNC hosts or unsafe extensions in resolveSafeLocalFileUrl', () => {
    const safeExts = [...SAFE_EXTERNAL_EXTENSIONS].filter((ext) => !MACRO_EXTENSIONS.has(ext));
    forAllSync(
      'external-file-url-guard',
      { seed: 8193, runs: 100 },
      (rng) => {
        const ext = rng.pick(safeExts);
        const stem = rng.word(3, 8);
        const badExt = rng.pick(['.exe', '.sh', '.ps1', '.bat', '.lnk', '', ...MACRO_EXTENSIONS]);
        const host = rng.word(3, 7);
        return { ext, stem, badExt, host, useLocalhost: rng.bool(0.4) };
      },
      ({ ext, stem, badExt, host, useLocalhost }) => {
        const auth = useLocalhost ? 'file://localhost' : 'file://';
        const safeUrl = `${auth}/Users/demo/${stem}%20file${ext}#section`;
        const okRes = resolveSafeLocalFileUrl(safeUrl, 'darwin');
        assert.equal(okRes.ok, true);
        if (okRes.ok) {
          assert.equal(okRes.ext, ext.toLowerCase());
          assert.equal(okRes.fsPath, `/Users/demo/${stem} file${ext}`);
        }

        const badExtRes = resolveSafeLocalFileUrl(`file:///Users/demo/${stem}${badExt}`, 'linux');
        assert.equal(badExtRes.ok, false);

        const uncRes = resolveSafeLocalFileUrl(`file://${host}/share/${stem}${ext}`, 'win32');
        assert.equal(uncRes.ok, false);
      }
    );
  });

  it('coalesces queued outbox messages until ready and only reuses alive panels in targetViewColumn', () => {
    forAllSync(
      'webview-outbox-and-tab-reuse',
      { seed: 8104, runs: 60 },
      (rng) => {
        const f1 = `${rng.word(3, 6)}.md`;
        const f2 = `${rng.word(3, 6)}2.md`;
        const targetCol = rng.int(1, 3);
        const otherCol = targetCol === 1 ? 2 : 1;
        return { f1, f2, targetCol, otherCol };
      },
      ({ f1, f2, targetCol, otherCol }) => {
        const sent: Array<{ type: string; path?: string; css?: string }> = [];
        const outbox = createWebviewOutbox((m) => sent.push(m as { type: string; path?: string; css?: string }), false);

        outbox.post({ type: 'switchFile', path: f1 });
        outbox.post({ type: 'switchFile', path: f2 });
        outbox.post({ type: 'reviewedCopyChanged', path: f1 });
        outbox.post({ type: 'reviewedCopyChanged', path: f2 });
        outbox.post({ type: 'reviewedCopyChanged', path: f1 });
        assert.equal(sent.length, 0);

        outbox.setReady();
        assert.equal(outbox.isReady(), true);
        const switchMsgs = sent.filter((m) => m.type === 'switchFile');
        assert.equal(switchMsgs.length, 1);
        assert.equal(switchMsgs[0].path, f2);
        const copyPaths = sent.filter((m) => m.type === 'reviewedCopyChanged').map((m) => m.path);
        assert.deepEqual(copyPaths, [f2, f1]);

        type Panel = { id: string; alive: boolean; col?: number; custom?: boolean };
        const wrongCol: Panel = { id: 'other-group', alive: true, col: otherCol };
        const dead: Panel = { id: 'dead', alive: false, col: targetCol };
        const excluded: Panel = { id: 'excl', alive: true, col: targetCol };
        const custom: Panel = { id: 'custom', alive: true, col: targetCol, custom: true };
        const good: Panel = { id: 'good', alive: true, col: targetCol };

        const picked = selectReusablePanel({
          standalonePanel: wrongCol,
          lastActivePanel: good,
          isCustomEditor: (p) => Boolean(p.custom),
          isAlive: (p) => p.alive,
          getViewColumn: (p) => p.col,
          targetViewColumn: targetCol,
          excludePanel: excluded,
        });
        assert.equal(picked, good);

        const skippedCustom = selectReusablePanel({
          standalonePanel: dead,
          lastActivePanel: custom,
          isCustomEditor: (p) => Boolean(p.custom),
          isAlive: (p) => p.alive,
          getViewColumn: (p) => p.col,
          targetViewColumn: targetCol,
        });
        assert.equal(skippedCustom, undefined);

        const undefinedTarget = selectReusablePanel({
          standalonePanel: good,
          lastActivePanel: good,
          isAlive: (p) => p.alive,
          getViewColumn: (p) => p.col,
          targetViewColumn: undefined,
          excludePanel: wrongCol,
        });
        assert.equal(undefinedTarget, undefined);
      }
    );
  });
});
