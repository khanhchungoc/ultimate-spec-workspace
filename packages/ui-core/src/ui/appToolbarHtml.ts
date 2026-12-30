/** The HTML of the app's toolbar. `app.ts` finds the buttons by their ids. */
import { iconSvg } from './icons.ts';

export function appToolbarHtml(dockedPanel: boolean, hostFileList: boolean): string {
  return `<div class="sb-toolbar">
        <button class="sb-btn sb-btn-icon" id="sb-drawer-btn" type="button" aria-expanded="false" aria-controls="sb-drawer" ${dockedPanel ? 'aria-pressed="false" aria-label="Toggle side panel" title="Toggle side panel (Ctrl+B)"' : 'aria-label="Files" title="Files (Ctrl+B)"'}${hostFileList ? ' hidden' : ''}>${iconSvg(dockedPanel ? 'panel-left' : 'files', 16)}</button>
        <div class="sb-nav-group" role="group" aria-label="Navigation">
          <button class="sb-btn sb-btn-icon sb-nav-btn" id="sb-nav-back" type="button" title="Back (Alt+Left)" aria-label="Back" disabled>${iconSvg('arrow-left', 16)}</button>
          <button class="sb-btn sb-btn-icon sb-nav-btn" id="sb-nav-forward" type="button" title="Forward (Alt+Right)" aria-label="Forward" disabled>${iconSvg('arrow-right', 16)}</button>
          <button class="sb-btn sb-btn-icon sb-nav-btn" id="sb-home-btn" type="button" aria-pressed="false" title="Home" aria-label="Home">${iconSvg('home', 16)}</button>
        </div>
        <div class="sb-history-group" id="sb-history-group" role="group" aria-label="Undo and Redo" hidden>
          <button class="sb-btn sb-btn-icon sb-nav-btn" id="sb-undo-btn" type="button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled>${iconSvg('undo', 16)}</button>
          <button class="sb-btn sb-btn-icon sb-nav-btn" id="sb-redo-btn" type="button" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled>${iconSvg('redo', 16)}</button>
        </div>
        <span class="sb-toolbar-sep sb-filepath-sep" aria-hidden="true"></span>
        <div class="sb-addr-slot" id="sb-addr-slot"></div>
        <button class="sb-btn sb-btn-icon" id="sb-folder-pane-btn" type="button" hidden aria-pressed="false" aria-label="Keep the folder browser open" title="Keep the folder browser open">${iconSvg('panel-top', 16)}</button>
        <button class="sb-btn sb-btn-icon sb-open-tabs-trigger" id="sb-open-tabs-btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Open tabs" title="Open tabs" hidden><span class="sb-open-tabs-count" aria-hidden="true"></span></button>
        <span class="sb-filepath" id="sb-filepath" title="Select a spec..." hidden><span class="sb-filepath-name">Select a spec...</span></span>
        <span class="sb-sr-only" id="sb-dirty-status" role="status" aria-live="polite"></span>
        <span class="sb-spacer"></span>
        <div class="sb-toolbar-edit-host" id="sb-toolbar-edit-host" hidden></div>
        <div class="sb-toolbar-edit-cluster" id="sb-toolbar-edit-cluster">
          <button class="sb-btn" id="sb-cancel-btn" type="button" title="Discard all unsaved changes in this file" disabled hidden>Discard</button>
          <button class="sb-btn" id="sb-save-btn" type="button" title="Save file (Ctrl+S)" disabled hidden><span class="sb-save-dot" aria-hidden="true"></span><span>Save</span></button>
        </div>
        <span class="sb-toolbar-sep" id="sb-toolbar-edit-sep" aria-hidden="true" hidden></span>
        <div class="sb-toolbar-view-tools" id="sb-toolbar-view-tools">
          <button class="sb-btn" id="sb-open-source-btn" type="button" title="Open diagram source" hidden>Open Source</button>
          <button class="sb-btn sb-review-cta" id="sb-review-btn" type="button" aria-pressed="false" title="Cite to AI: collect notes to paste into the AI chat (Ctrl+Shift+Q)" hidden>${iconSvg('cite', 16)}<span>Cite to AI</span></button>
        </div>
        <button class="sb-btn sb-btn-icon" id="sb-settings-btn" type="button" aria-haspopup="menu" aria-expanded="false" aria-controls="sb-settings-pop" aria-label="More options" title="More options">${iconSvg('more', 16)}</button>
        <button class="sb-btn sb-btn-icon" id="sb-right-panel-btn" type="button" aria-pressed="true" aria-controls="sb-right-panel" aria-label="File info and comments panel" title="Show/hide file info and comments" hidden>${iconSvg('panel-right', 16)}</button>
      </div>`;
}
