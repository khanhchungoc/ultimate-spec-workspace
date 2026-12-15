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

test('main view hides native scrollbar and renders shared transparent overlay scrollbar', () => {
  assert.match(
    css,
    /html:has\(\.sb-root:not\(\.sb-file-browser-view\)\),\s*body:has\(\.sb-root:not\(\.sb-file-browser-view\)\),\s*\.sb-has-overlay-scrollbar\s*\{[^}]*scrollbar-width:\s*none;/
  );
  assert.match(
    css,
    /@supports not \(scrollbar-width: none\)\s*\{[\s\S]*html:has\(\.sb-root:not\(\.sb-file-browser-view\)\)::-webkit-scrollbar,\s*body:has\(\.sb-root:not\(\.sb-file-browser-view\)\)::-webkit-scrollbar,\s*\.sb-has-overlay-scrollbar::-webkit-scrollbar\s*\{[^}]*display:\s*none;[^}]*width:\s*0;[^}]*height:\s*0;/
  );
  assert.match(
    css,
    /\.sb-main-scrollbar\s*\{[^}]*position:\s*fixed;[^}]*top:\s*var\(--sb-toolbar-height,\s*44px\);[^}]*z-index:\s*var\(--sb-z-sticky\);/
  );
  assert.match(
    css,
    /\.sb-tree-scrollbar-thumb,\s*\.sb-main-scrollbar-thumb\s*\{[^}]*background:\s*var\(--sb-ide-scrollbar-slider,/
  );
  assert.match(
    css,
    /html:hover:not\(:has\(\.sb-right-panel:hover,\s*\.sb-drawer:hover,\s*\.sb-file-browser-view\)\) \.sb-main-scrollbar-thumb,\s*\.sb-has-overlay-scrollbar:hover \.sb-main-scrollbar-thumb,\s*\.sb-main-scrollbar\.is-scrolling \.sb-main-scrollbar-thumb,\s*\.sb-main-scrollbar\.is-dragging \.sb-main-scrollbar-thumb\s*\{[^}]*opacity:\s*1;/
  );
  assert.match(
    css,
    /@media \(prefers-contrast: more\)\s*\{[\s\S]*\.sb-tree-scrollbar-thumb,\s*\.sb-main-scrollbar-thumb\s*\{[^}]*background:\s*CanvasText;[^}]*opacity:\s*1;/
  );
});


