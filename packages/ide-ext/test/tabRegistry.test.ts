import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSpecTabRegistry } from '../src/tabRegistry.ts';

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
});
