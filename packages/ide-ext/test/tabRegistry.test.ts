import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSpecTabRegistry, selectReusablePanel, isFocusableTabInput } from '../src/tabRegistry.ts';

describe('createSpecTabRegistry', () => {
  it('registers a panel with or without an initial file', () => {
    const registry = createSpecTabRegistry<string>();
    registry.register('panelA');
    assert.equal(registry.getFile('panelA'), undefined);
    assert.deepEqual(registry.getAllPanels(), ['panelA']);

    registry.register('panelB', 'c:/repo/a.md', 'a.md');
    assert.deepEqual(registry.getFile('panelB'), { fsKey: 'c:/repo/a.md', relPath: 'a.md' });
    assert.equal(registry.findByFile('c:/repo/a.md'), 'panelB');
    assert.deepEqual(registry.getAllPanels(), ['panelA', 'panelB']);
  });

  it('updates old fsKey when setFile is called with a new file', () => {
    const registry = createSpecTabRegistry<string>();
    registry.register('panelA', 'c:/repo/a.md', 'a.md');
    registry.setFile('panelA', 'c:/repo/b.md', 'b.md');

    assert.equal(registry.findByFile('c:/repo/a.md'), undefined);
    assert.equal(registry.findByFile('c:/repo/b.md'), 'panelA');
    assert.deepEqual(registry.getFile('panelA'), { fsKey: 'c:/repo/b.md', relPath: 'b.md' });
  });

  it('tracks multiple panels with different files', () => {
    const registry = createSpecTabRegistry<string>();
    registry.register('panelA', 'c:/repo/a.md', 'a.md');
    registry.register('panelB', 'c:/repo/b.md', 'b.md');

    assert.equal(registry.findByFile('c:/repo/a.md'), 'panelA');
    assert.equal(registry.findByFile('c:/repo/b.md'), 'panelB');
    assert.equal(registry.findByFile('c:/repo/c.md'), undefined);
  });

  it('clears file mapping on clearFile without removing panel', () => {
    const registry = createSpecTabRegistry<string>();
    registry.register('panelA', 'c:/repo/a.md', 'a.md');
    registry.clearFile('panelA');

    assert.equal(registry.findByFile('c:/repo/a.md'), undefined);
    assert.equal(registry.getFile('panelA'), undefined);
    assert.deepEqual(registry.getAllPanels(), ['panelA']);
  });

  it('removes panel and file mapping on unregister', () => {
    const registry = createSpecTabRegistry<string>();
    registry.register('panelA', 'c:/repo/a.md', 'a.md');
    registry.unregister('panelA');

    assert.equal(registry.findByFile('c:/repo/a.md'), undefined);
    assert.equal(registry.getFile('panelA'), undefined);
    assert.deepEqual(registry.getAllPanels(), []);
  });

  it('tracks MRU order via touch and returns panels beyond top N', () => {
    const registry = createSpecTabRegistry<string>();
    registry.register('p1', 'c:/1.md', '1.md');
    registry.register('p2', 'c:/2.md', '2.md');
    registry.register('p3', 'c:/3.md', '3.md');
    registry.register('p4', 'c:/4.md', '4.md');
    assert.deepEqual(registry.getPanelsBeyondTopN(3), ['p1']);

    registry.touch('p1');
    assert.deepEqual(registry.getPanelsBeyondTopN(3), ['p2']);
  });

  it('assigns stable panel IDs for getId/findById and clears them on unregister', () => {
    const registry = createSpecTabRegistry<string>();
    registry.register('home');
    registry.register('docA', 'c:/repo/a.md', 'a.md');

    const homeId = registry.getId('home');
    const docId = registry.getId('docA');
    assert.ok(homeId);
    assert.ok(docId);
    assert.notEqual(homeId, docId);
    assert.equal(registry.findById(homeId), 'home');
    assert.equal(registry.findById(docId), 'docA');

    // Updating the file preserves the tab ID.
    registry.setFile('docA', 'c:/repo/b.md', 'b.md');
    assert.equal(registry.getId('docA'), docId);

    registry.unregister('docA');
    assert.equal(registry.getId('docA'), undefined);
    assert.equal(registry.findById(docId), undefined);
  });
});

describe('selectReusablePanel', () => {
  type FakePanel = { id: string; viewColumn?: number; alive: boolean; custom?: boolean };
  const make = (id: string, viewColumn?: number, alive = true, custom = false): FakePanel => ({
    id,
    viewColumn,
    alive,
    custom,
  });

  it('does not reuse a panel moved to another group such as a floating window', () => {
    const floatingMd = make('md-floating', 2);
    const newHtml = make('html-main', 1);

    const picked = selectReusablePanel({
      standalonePanel: undefined,
      lastActivePanel: floatingMd,
      isCustomEditor: (p) => Boolean(p.custom),
      isAlive: (p) => p.alive,
      getViewColumn: (p) => p.viewColumn,
      targetViewColumn: 1,
      excludePanel: newHtml,
    });

    assert.equal(picked, undefined);
  });

  it('never reuses a custom-editor panel bound to a document URI', () => {
    const floatingStandalone = make('standalone-floating', 2);
    const mainCustom = make('md-main', 1, true, true);
    const incoming = make('new-main', 1);

    const picked = selectReusablePanel({
      standalonePanel: floatingStandalone,
      lastActivePanel: mainCustom,
      isCustomEditor: (p) => Boolean(p.custom),
      isAlive: (p) => p.alive,
      getViewColumn: (p) => p.viewColumn,
      targetViewColumn: 1,
      excludePanel: incoming,
    });

    assert.equal(picked, undefined);
  });

  it('reuses a non-custom-editor panel in the target group while ignoring floating-window panels', () => {
    const floatingStandalone = make('standalone-floating', 2);
    const mainLastActive = make('panel-main', 1, true, false);
    const incoming = make('new-main', 1);

    const picked = selectReusablePanel({
      standalonePanel: floatingStandalone,
      lastActivePanel: mainLastActive,
      isCustomEditor: (p) => Boolean(p.custom),
      isAlive: (p) => p.alive,
      getViewColumn: (p) => p.viewColumn,
      targetViewColumn: 1,
      excludePanel: incoming,
    });

    assert.equal(picked, mainLastActive);
  });

  it('preserves priority order within the target group and skips excluded or dead panels', () => {
    const deadStandalone = make('dead', 1, false);
    const liveLastActive = make('last-active', 1, true);
    const liveStandalone = make('standalone', 1, true);

    assert.equal(
      selectReusablePanel({
        standalonePanel: liveStandalone,
        lastActivePanel: liveLastActive,
        isAlive: (p) => p.alive,
        getViewColumn: (p) => p.viewColumn,
        targetViewColumn: 1,
      }),
      liveStandalone
    );

    assert.equal(
      selectReusablePanel({
        standalonePanel: deadStandalone,
        lastActivePanel: liveLastActive,
        isAlive: (p) => p.alive,
        getViewColumn: (p) => p.viewColumn,
        targetViewColumn: 1,
      }),
      liveLastActive
    );

    assert.equal(
      selectReusablePanel({
        standalonePanel: deadStandalone,
        lastActivePanel: liveLastActive,
        isAlive: (p) => p.alive,
        getViewColumn: (p) => p.viewColumn,
        targetViewColumn: 1,
        excludePanel: liveLastActive,
      }),
      undefined
    );
  });

  it('returns undefined when targetViewColumn is undefined or candidate columns are unknown', () => {
    const unknownCol = make('unknown', undefined);
    const mainPanel = make('main', 1);

    assert.equal(
      selectReusablePanel({
        standalonePanel: mainPanel,
        lastActivePanel: mainPanel,
        isAlive: (p) => p.alive,
        getViewColumn: (p) => p.viewColumn,
        targetViewColumn: undefined,
      }),
      undefined
    );

    assert.equal(
      selectReusablePanel({
        standalonePanel: unknownCol,
        lastActivePanel: unknownCol,
        isAlive: (p) => p.alive,
        getViewColumn: (p) => p.viewColumn,
        targetViewColumn: 1,
      }),
      undefined
    );
  });
});


it('isFocusableTabInput leaves out terminals, webviews and notebook diffs', () => {
  assert.equal(isFocusableTabInput({ uri: 'u' }), true);
  assert.equal(isFocusableTabInput({ original: 'a', modified: 'b' }), true);
  assert.equal(isFocusableTabInput({ original: 'a', modified: 'b', notebookType: 'n' }), false);
  assert.equal(isFocusableTabInput({ viewType: 'other.webview' }), false);
  assert.equal(isFocusableTabInput({}), false);
  assert.equal(isFocusableTabInput(undefined), false);
});
