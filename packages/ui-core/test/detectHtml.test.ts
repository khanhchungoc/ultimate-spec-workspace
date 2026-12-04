import test from 'node:test';
import assert from 'node:assert/strict';
import { isUltimateDiagramHtml } from '../src/diagrams/ultimateDiagram/detectHtml.ts';

test('isUltimateDiagramHtml accepts data script + save button in any attribute order and quote style', () => {
  assert.equal(
    isUltimateDiagramHtml('<button id="btn-save"></button><script id="diagram-data" type="application/json">{}</script>'),
    true
  );
  assert.equal(
    isUltimateDiagramHtml("<button class='x' id='btn-save'></button><script type='application/json' id='diagram-data'>{}</script>"),
    true
  );
});

test('isUltimateDiagramHtml rejects prose mentions and partial pages', () => {
  assert.equal(isUltimateDiagramHtml('<p>The diagram-data script and btn-save button</p>'), false);
  assert.equal(isUltimateDiagramHtml('<script id="diagram-data" type="application/json">{}</script>'), false);
  assert.equal(isUltimateDiagramHtml('<button id="btn-save"></button>'), false);
  assert.equal(
    isUltimateDiagramHtml('<button id="btn-save"></button><script id="diagram-data" type="text/plain">{}</script>'),
    false
  );
  assert.equal(isUltimateDiagramHtml(''), false);
});
