import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const cssPath = resolve(import.meta.dirname, '../src/styles/spec-browser.css');
const css = readFileSync(cssPath, 'utf8');

test('file browser sidebar, spec viewer tab, and right outline sidebar hide scrollbars unless hovered', () => {
  assert.match(
    css,
    /html,\s*body,\s*\.sb-root\s*\{[^}]*--sb-scrollbar-thumb:\s*transparent;[^}]*scrollbar-color:\s*var\(--sb-scrollbar-thumb\)\s+transparent;/
  );
  assert.match(
    css,
    /\.sb-tree,\s*\.sb-fb-outline-body,\s*\.sb-fb-bookmarks-body,\s*\.sb-right-panel-pane\s*\{[^}]*--sb-scrollbar-thumb:\s*transparent;[^}]*scrollbar-color:\s*var\(--sb-scrollbar-thumb\)\s+transparent;/
  );
  assert.match(
    css,
    /html:hover:not\(:has\(\.sb-right-panel:hover,\s*\.sb-drawer:hover,\s*\.sb-file-browser-view\)\),\s*\.sb-tree-wrap:hover \.sb-tree,\s*\.sb-fb-outline:hover \.sb-fb-outline-body,\s*\.sb-fb-bookmarks:hover \.sb-fb-bookmarks-body,\s*\.sb-right-panel:hover \.sb-right-panel-pane\s*\{[^}]*--sb-scrollbar-thumb:\s*var\(--sb-scrollbar-active-thumb\);/
  );
  assert.doesNotMatch(css, /transition[^;]*scrollbar-color/);
});

test('wide code blocks inside .sb-doc always show a visible horizontal scrollbar', () => {
  assert.match(
    css,
    /\.sb-doc\s*\{[^}]*--sb-scrollbar-thumb:\s*var\(--sb-scrollbar-active-thumb\);[^}]*scrollbar-color:\s*var\(--sb-scrollbar-thumb\)\s+transparent;/
  );
  assert.match(
    css,
    /\.spec-code\s*\{[^}]*overflow-x:\s*auto;[^}]*--sb-scrollbar-thumb:\s*var\(--sb-muted\);[^}]*scrollbar-width:\s*thin;[^}]*scrollbar-color:\s*var\(--sb-scrollbar-thumb\)\s+transparent;/
  );
});

