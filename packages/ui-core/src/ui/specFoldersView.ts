/** Connects the Spec folders page to the app: what the page lists, reads, previews and saves. */
import { serializeSpecConfigYaml } from '../../../shared/src/specConfigYaml.ts';
import { MARKDOWN_RE, SPEC_FOLDERS_VIEW_PATH, type SpecFolderSetup, type SpecLevelsMode } from '../../../shared/src/specs.ts';
import type { StorageAdapter, UserSettings } from '../adapter.ts';
import { parsePinnedSpecs, setPinnedSpecs } from '../../../shared/src/specPins.ts';
import { underRoots, type SpecItem } from '../specBoard.ts';
import { levelRows, mergeLevels } from '../specClues.ts';
import { addLinkRows, outsideLinkAt, resolveSpecLinks, specAlias } from '../specLinks.ts';
import { isSpecInput } from '../specSidecars.ts';
import type { SpecSource } from '../specSource.ts';
import { ALL_SPECS } from '../specView.ts';
import type { AppSession } from './appSession.ts';
import { isMarkdownFile } from './fileBrowser.ts';
import type { SpecConfigFile } from './specConfigFile.ts';
import { createSpecFoldersPage, type SpecFoldersPageController } from './specFoldersPage.ts';

export interface SpecFoldersViewDeps {
  adapter: StorageAdapter;
  docEl: HTMLElement;
  source: SpecSource | null;
  /** The team file. */
  configFile: SpecConfigFile;
  /** The items of the board, null before the first look. */
  items(): readonly SpecItem[] | null;
  failed(): boolean;
  /** The files that `source` reads with this folder setup. */
  paths(setup: SpecFolderSetup): Promise<readonly string[]>;
  clearPage(): void;
  loadFile(path: string, headingSlug: string | null): Promise<void>;
  flashStatus(text: string): void;
  scheduleStickyUpdate(): void;
  saveSetting(patch: Partial<UserSettings>): void;
  /** Tells the file list about the saved setup. */
  showInFileList(): void;
  refresh(): Promise<void>;
  openBoard(scope: string): void;
}

export interface SpecFoldersView {
  /** What the page is for, before it is shown. */
  request(dir: string, mode: SpecLevelsMode): void;
  render(): void;
  /** Shows the page, or tells the open one about new files. */
  sync(): void;
  offer(path: string): void;
  destroy(): void;
}

export function createSpecFoldersView(session: AppSession, deps: SpecFoldersViewDeps): SpecFoldersView {
  const { adapter, docEl } = deps;
  let page: SpecFoldersPageController | null = null;
  let asked: { dir: string; mode: SpecLevelsMode } = { dir: '', mode: 'change' };
  let returnTo = '';
  /** The files and allowed links on the page. */
  let shown: readonly string[] = [];

  /** All Markdown files of the workspace, and their folders. */
  function buildPickOptions(): { path: string; kind: 'file' | 'folder' }[] {
    // A picked folder can have files that the file list does not know.
    const paths = new Set([...session.knownFiles.filter((path) => MARKDOWN_RE.test(path)), ...(deps.source?.files() ?? []).map(({ path }) => path)]);
    const files = [...paths].map((path) => ({ path }));
    const dirs = new Set<string>();
    for (const { path } of files) {
      const parts = path.split('/').slice(0, -1);
      for (let i = 1; i <= parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
    }
    return [
      ...[...dirs].sort().map((path) => ({ path, kind: 'folder' as const })),
      ...files.map(({ path }) => ({ path, kind: 'file' as const })).sort((a, b) => a.path.localeCompare(b.path)),
    ];
  }

  /** An allowed link changes no file of the list, only what the page can read. */
  const current = (): readonly string[] => [
    ...session.knownFiles,
    ...[...session.knownLinks].filter(([, link]) => link.allowed).map(([path]) => `allowed:${path}`),
  ];

  /** VS Code first gives a part of the files, and the rest later. */
  function sync() {
    const files = current();
    const same = files.length === shown.length && files.every((file, i) => file === shown[i]);
    const isShown = page !== null && docEl.querySelector('.sb-sfp-form') !== null;
    if (isShown && same) return;
    shown = files;
    if (!isShown || !page!.filesChanged()) render();
  }

  /** The folders for the exceptions, with each file under the path that this folder pick reads. */
  function rows(source: SpecSource, mode: SpecLevelsMode, below: string) {
    const setup = session.settings.specFolders ?? {};
    const inputs = session.knownFiles.filter(isSpecInput);
    const picked = { ...setup, roots: below ? [below] : [] };
    const alias = specAlias(resolveSpecLinks(inputs, session.knownLinks, picked).paths, session.knownLinks);
    const renamed = <T extends { path: string }>(file: T): T => ({ ...file, path: alias(file.path) });
    const found = levelRows(
      source.files().map(renamed),
      source.clues().map(renamed),
      (deps.items() ?? []).map((item) => (item.path === null ? item : { ...item, path: alias(item.path) })),
      setup,
      below,
      mode !== 'ask'
    );
    return mode === 'ask' ? found : addLinkRows(found, inputs, session.knownLinks, setup, below);
  }

  function destroy() {
    page?.destroy();
    page = null;
  }

  function render() {
    shown = current();
    deps.clearPage();
    destroy();
    const { source } = deps;
    if (!source) {
      docEl.innerHTML = '<div class="sb-page sb-sfp"><p class="sb-sfp-empty">Spec folders are not available in this host.</p></div>';
      return;
    }
    if (deps.items() === null && !deps.failed()) {
      docEl.innerHTML = '<div class="sb-page sb-sfp"><p class="sb-sfp-empty">Loading workspace folders…</p></div>';
      return;
    }
    const { dir, mode } = asked;
    const setup = session.settings.specFolders ?? {};
    page = createSpecFoldersPage(docEl, {
      rows: (below) => rows(source, mode, below),
      mode,
      dir,
      initialAutoDetect: setup.autoDetect !== false,
      initialTemplates: setup.templates,
      initialParentRules: setup.parentRules,
      pickOptions: buildPickOptions,
      unreadFolders: () => session.knownLazyDirs.length,
      linkNote: (picked) => {
        const found = outsideLinkAt(picked, session.knownLinks);
        return found && { link: found.link, real: found.info.real, allowed: found.info.allowed, around: found.info.around };
      },
      allowLink: adapter.allowSpecLinks && ((link) => adapter.allowSpecLinks!([link])),
      disallowLink: adapter.disallowSpecLinks && ((link) => adapter.disallowSpecLinks!([link])),
      readFiles: async (picked) => {
        try {
          // Also files that came in after the last look.
          return await source.parsed(await deps.paths({ ...session.settings.specFolders, roots: picked ? [picked] : [] }));
        } catch {
          return []; // An example then teaches only its name and place.
        }
      },
      openFilePath: returnTo && isMarkdownFile(returnTo) ? returnTo : undefined,
      preview: async (draft) => {
        const next = {
          ...setup,
          levels: mergeLevels(setup.levels, draft.choices),
          autoDetect: draft.autoDetect,
          templates: draft.autoDetect ? undefined : draft.templates,
          parentRules: draft.autoDetect ? undefined : draft.parentRules,
          roots: draft.dir ? [draft.dir] : [],
        };
        return underRoots(await source.preview(next, await deps.paths(next)), next.roots);
      },
      onSave: async (draft, found) => {
        const levels = mergeLevels(session.settings.specFolders?.levels, draft.choices);
        // "Open as Specs" on a folder where all is ignored must not narrow the whole list to that folder.
        const picked = found > 0 || draft.dir !== dir ? draft.dir : (session.settings.specFolders?.roots?.[0] ?? '');
        const nextSetup = {
          ...session.settings.specFolders,
          levels,
          roots: picked ? [picked] : [],
          autoDetect: draft.autoDetect,
          templates: draft.autoDetect || Object.keys(draft.templates).length === 0 ? undefined : draft.templates,
          parentRules: draft.autoDetect || draft.parentRules.length === 0 ? undefined : draft.parentRules,
        };
        deps.saveSetting({
          specFolders: nextSetup,
          ...(picked ? { specsOpen: true } : {}),
        });
        // The pins of the file stay.
        void deps.configFile
          .update((old) => setPinnedSpecs(serializeSpecConfigYaml(nextSetup), parsePinnedSpecs(old)))
          .catch(() => undefined);
        deps.showInFileList();
        await deps.refresh();
        deps.flashStatus(found > 0 ? `Spec folders saved — ${found} ${found === 1 ? 'spec' : 'specs'}` : 'Spec folders saved');
        if (mode !== 'change' && found > 0) deps.openBoard(ALL_SPECS);
        else if (returnTo && returnTo !== SPEC_FOLDERS_VIEW_PATH) void deps.loadFile(returnTo, null);
        else deps.openBoard(ALL_SPECS);
      },
      onCancel: () => {
        const target = returnTo && returnTo !== SPEC_FOLDERS_VIEW_PATH ? returnTo : '';
        void deps.loadFile(target, null);
      },
    });
    deps.scheduleStickyUpdate();
  }

  return {
    request(dir, mode) {
      if (session.activePath !== SPEC_FOLDERS_VIEW_PATH) returnTo = session.activePath;
      asked = { dir, mode };
    },
    render,
    sync,
    offer: (path) => page?.offer(path),
    destroy,
  };
}
