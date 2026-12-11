/**
 * Standalone default-light-theme fallback tokens and export viewer chrome CSS.
 * When exported from a live Spec Browser window, loaded stylesheets are also inlined
 * ahead of this block so the rendered Markdown matches the active app 1:1.
 */
export const EXPORT_CHROME_CSS = `
:root,
html[data-theme="light"] {
  --sb-font-ui: 'Inter', 'Inter Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  --sb-font-code: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  --sb-font-size: 14px;
  --sb-bg: #ffffff;
  --sb-surface: #f8fafc;
  --sb-surface-2: #f1f5f9;
  --sb-fg: #0f172a;
  --sb-muted: #475569;
  --sb-border: #e2e8f0;
  --sb-accent: #2563eb;
  --sb-accent-soft: #eff6ff;
  --sb-heading-hue: #2563eb;
  --sb-h1: color-mix(in oklab, var(--sb-heading-hue) 50%, var(--sb-fg));
  --sb-h2: color-mix(in oklab, var(--sb-heading-hue) 62%, var(--sb-fg));
  --sb-h3: color-mix(in oklab, var(--sb-heading-hue) 70%, var(--sb-fg));
  --sb-h4: color-mix(in oklab, var(--sb-heading-hue) 58%, var(--sb-fg));
  --sb-h5: color-mix(in oklab, var(--sb-heading-hue) 44%, var(--sb-fg));
  --sb-h6: color-mix(in oklab, var(--sb-heading-hue) 30%, var(--sb-fg));
  --sb-warn: #b45309;
  --sb-warn-soft: #fef3c7;
  --sb-danger: #dc2626;
  --sb-ok: #15803d;
  --sb-ok-soft: #dcfce7;
  --sb-radius: 8px;
  --sb-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
}

*, *::before, *::after {
  box-sizing: border-box;
}

html, body {
  margin: 0;
  padding: 0;
  background: var(--sb-bg);
  color: var(--sb-fg);
  font-family: var(--sb-font-ui);
  font-feature-settings: "cv05", "cv08";
  font-size: var(--sb-font-size);
  line-height: 1.65;
}

.sb-exp-topbar {
  position: sticky;
  top: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 20px;
  background: rgba(255, 255, 255, 0.94);
  backdrop-filter: blur(8px);
  border-bottom: 1px solid var(--sb-border);
}

.sb-exp-topbar-left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.sb-exp-badge {
  flex: none;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--sb-surface-2);
  color: var(--sb-muted);
  border: 1px solid var(--sb-border);
}

.sb-exp-doc-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sb-exp-topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.sb-exp-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  font-size: 13px;
  font-weight: 500;
  border-radius: 6px;
  border: 1px solid var(--sb-border);
  background: #ffffff;
  color: var(--sb-fg);
  cursor: pointer;
}

.sb-exp-btn:hover {
  background: var(--sb-surface);
}

.sb-exp-btn.is-primary {
  background: var(--sb-accent);
  border-color: var(--sb-accent);
  color: #ffffff;
}

.sb-exp-btn.is-primary:hover {
  filter: brightness(0.95);
}

.sb-exp-btn-sm {
  padding: 3px 8px;
  font-size: 12px;
}

.sb-exp-shell {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  min-height: calc(100vh - 50px);
}

.sb-exp-shell.is-comments-hidden {
  grid-template-columns: minmax(0, 1fr);
}

.sb-exp-shell.is-comments-hidden .sb-exp-sidebar {
  display: none;
}

.sb-exp-main {
  min-width: 0;
  padding: 28px 32px 80px;
}

.sb-exp-article {
  max-width: 860px;
  margin: 0 auto;
}

.sb-exp-block {
  position: relative;
  min-width: 0;
  max-width: 100%;
  border-radius: 6px;
  padding: 2px 4px;
  margin: 2px -4px;
  transition: background-color 140ms ease;
}

.sb-exp-block:hover .sb-exp-block-add-btn,
.sb-exp-block:focus-within .sb-exp-block-add-btn {
  opacity: 1;
}

.sb-exp-block.is-commented {
  background: rgba(254, 243, 199, 0.35);
  box-shadow: inset 3px 0 0 #d97706;
  padding-left: 10px;
}

.sb-exp-block.is-flash {
  background: rgba(37, 99, 235, 0.14);
}

.sb-exp-block-add-btn {
  position: absolute;
  top: 4px;
  right: 4px;
  opacity: 0;
  z-index: 5;
  padding: 2px 7px;
  font-size: 11px;
  font-weight: 500;
  border-radius: 5px;
  border: 1px solid var(--sb-border);
  background: #ffffff;
  color: var(--sb-muted);
  cursor: pointer;
  transition: opacity 120ms ease;
}

.sb-exp-block-add-btn:hover {
  color: var(--sb-accent);
  border-color: var(--sb-accent);
}

/* Base Markdown typography with accented heading styling */
.sb-exp-article h1,
.sb-exp-article h2,
.sb-exp-article h3,
.sb-exp-article h4,
.sb-exp-article h5,
.sb-exp-article h6 {
  line-height: 1.3;
  letter-spacing: -0.01em;
  margin-top: 1.25em;
  margin-bottom: 0.45em;
}
.sb-exp-article .sb-heading-row h1,
.sb-exp-article .sb-heading-row h2,
.sb-exp-article .sb-heading-row h3,
.sb-exp-article .sb-heading-row h4,
.sb-exp-article .sb-heading-row h5,
.sb-exp-article .sb-heading-row h6 {
  margin-top: 0;
  margin-bottom: 0;
}
.sb-exp-article h1, .sb-exp-article .spec-h1 { color: var(--sb-h1); font-size: 1.9em; }
.sb-exp-article h2, .sb-exp-article .spec-h2 { color: var(--sb-h2); font-size: 1.45em; }
.sb-exp-article h3, .sb-exp-article .spec-h3 { color: var(--sb-h3); font-size: 1.2em; }
.sb-exp-article h4, .sb-exp-article .spec-h4 { color: var(--sb-h4); font-size: 1.05em; }
.sb-exp-article h5, .sb-exp-article .spec-h5 { color: var(--sb-h5); font-size: 0.98em; }
.sb-exp-article h6, .sb-exp-article .spec-h6 { color: var(--sb-h6); font-size: 0.92em; }
.sb-exp-article p { margin: 0.65em 0; }
.sb-exp-article pre {
  background: var(--sb-surface);
  border: 1px solid var(--sb-border);
  border-radius: var(--sb-radius);
  padding: 12px 14px;
  overflow-x: auto;
  font-family: var(--sb-font-code);
  font-size: 13px;
}
.sb-exp-article code {
  font-family: var(--sb-font-code);
  font-size: 0.9em;
}
.sb-exp-article :not(pre) > code {
  background: var(--sb-surface-2);
  padding: 1px 5px;
  border-radius: 4px;
}

/* Tables: horizontal scroll, freeze rows/columns controls, and cell/row comments */
.sb-exp-table-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin: 10px 0 4px;
  padding: 5px 10px;
  border-radius: 6px;
  background: var(--sb-surface);
  border: 1px solid var(--sb-border);
  font-size: 12px;
  color: var(--sb-muted);
}

.sb-exp-table-bar label {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-weight: 500;
}

.sb-exp-table-select {
  font-family: var(--sb-font-ui);
  font-size: 12px;
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid var(--sb-border);
  background: #ffffff;
  color: var(--sb-fg);
}

.sb-exp-table-hint {
  margin-left: auto;
  font-size: 11px;
  color: var(--sb-muted);
}

.sb-exp-article .spec-table-wrap {
  position: relative;
  width: fit-content;
  max-width: 100%;
  max-height: min(72vh, 680px);
  overflow: auto;
  border: 1px solid var(--sb-border);
  border-radius: 6px;
  margin: 6px 0 12px;
  background: var(--sb-bg);
}

.sb-exp-article .spec-table-wrap table {
  width: max-content;
  min-width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  margin: 0;
  font-size: 14px;
}

.sb-exp-article table {
  border-collapse: separate;
  border-spacing: 0;
  margin: 12px 0;
  font-size: 14px;
}

.sb-exp-article th, .sb-exp-article td {
  border-right: 1px solid var(--sb-border);
  border-bottom: 1px solid var(--sb-border);
  padding: 7px 10px;
  text-align: left;
  vertical-align: top;
  background: var(--sb-bg);
}

.sb-exp-article tr > th:last-child,
.sb-exp-article tr > td:last-child {
  border-right: 0;
}

.sb-exp-article tbody tr:last-child > td,
.sb-exp-article tbody tr:last-child > th {
  border-bottom: 0;
}

.sb-exp-article th {
  background: var(--sb-surface);
  font-weight: 600;
}

.sb-exp-article .spec-table-wrap td:hover,
.sb-exp-article .spec-table-wrap th:hover {
  cursor: pointer;
}

.sb-exp-article .spec-table-wrap th.freeze-col,
.sb-exp-article .spec-table-wrap td.freeze-col {
  position: sticky;
  z-index: 2;
  background: var(--sb-bg);
}

.sb-exp-article .spec-table-wrap thead th.freeze-col {
  z-index: 4;
  background: var(--sb-surface);
}

.sb-exp-article .spec-table-wrap.is-scrolled-x .freeze-col-last {
  box-shadow: 4px 0 8px -4px rgba(15, 23, 42, 0.18);
}

.sb-exp-article .spec-table-wrap tr.freeze-row > th,
.sb-exp-article .spec-table-wrap tr.freeze-row > td {
  position: sticky;
  z-index: 3;
  background: var(--sb-surface);
}

.sb-exp-article .spec-table-wrap tr.freeze-row > .freeze-col {
  z-index: 5;
}

.sb-exp-article tr.sb-exp-commented-row > td,
.sb-exp-article tr.sb-exp-commented-row > th {
  background: rgba(254, 243, 199, 0.45);
}

.sb-exp-article td.sb-exp-commented-cell,
.sb-exp-article th.sb-exp-commented-cell {
  background: rgba(254, 243, 199, 0.72);
  box-shadow: inset 0 0 0 1.5px #d97706;
}

.sb-exp-article tr.is-flash > td,
.sb-exp-article tr.is-flash > th,
.sb-exp-article td.is-flash,
.sb-exp-article th.is-flash {
  background: rgba(37, 99, 235, 0.18);
}

.sb-exp-table-pop {
  position: fixed;
  z-index: 70;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 7px;
  border-radius: 7px;
  background: #0f172a;
  color: #ffffff;
  box-shadow: var(--sb-shadow);
}

.sb-exp-table-pop[hidden] {
  display: none;
}

.sb-exp-table-pop button {
  padding: 3px 8px;
  font-family: var(--sb-font-ui);
  font-size: 12px;
  font-weight: 500;
  border-radius: 5px;
  border: 1px solid rgba(255, 255, 255, 0.2);
  background: rgba(255, 255, 255, 0.1);
  color: #ffffff;
  cursor: pointer;
}

.sb-exp-table-pop button:hover {
  background: var(--sb-accent);
  border-color: var(--sb-accent);
}

.sb-exp-article blockquote {
  margin: 10px 0;
  padding: 8px 14px;
  border-left: 3px solid var(--sb-accent);
  background: var(--sb-surface);
  border-radius: 0 6px 6px 0;
}
.sb-exp-article img {
  max-width: 100%;
  height: auto;
  border-radius: 6px;
}
.sb-exp-workspace-link {
  color: var(--sb-muted);
  text-decoration: underline dotted;
  cursor: help;
}

/* Interactive diagram cards */
.sb-exp-diagram-card {
  border: 1px solid var(--sb-border);
  border-radius: var(--sb-radius);
  background: #ffffff;
  overflow: hidden;
  margin: 14px 0;
}

.sb-exp-diagram-card.is-fullscreen {
  position: fixed;
  inset: 0;
  z-index: 120;
  margin: 0;
  border-radius: 0;
  border: 0;
  display: flex;
  flex-direction: column;
  background: #ffffff;
}

.sb-exp-diagram-card.is-fullscreen .sb-exp-diagram-viewport {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
}

.sb-exp-diagram-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 12px;
  background: var(--sb-surface);
  border-bottom: 1px solid var(--sb-border);
  font-size: 12px;
}

.sb-exp-diagram-title {
  font-weight: 600;
  color: var(--sb-fg);
}

.sb-exp-diagram-controls {
  display: flex;
  align-items: center;
  gap: 4px;
}

.sb-exp-diagram-viewport {
  position: relative;
  height: 460px;
  overflow: hidden;
  background: #ffffff;
}

.sb-exp-diagram-iframe {
  width: 100%;
  height: 100%;
  border: 0;
  display: block;
}

.sb-exp-diagram-svg-stage {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  transform-origin: 0 0;
  cursor: grab;
  user-select: none;
}

.sb-exp-diagram-svg-stage.is-dragging {
  cursor: grabbing;
}

.sb-exp-diagram-shield {
  position: absolute;
  inset: 0;
  z-index: 4;
  display: flex;
  align-items: flex-end;
  justify-content: flex-end;
  padding: 10px 12px;
  background: transparent;
  cursor: pointer;
}

.sb-exp-diagram-shield span {
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.72);
  color: #ffffff;
  opacity: 0;
  transition: opacity 140ms ease;
}

.sb-exp-diagram-viewport:hover .sb-exp-diagram-shield span {
  opacity: 1;
}

.sb-exp-diagram-viewport.is-interactive .sb-exp-diagram-shield {
  display: none;
}

.sb-exp-diagram-fallback {
  padding: 18px 16px;
  color: var(--sb-muted);
  font-size: 13px;
  background: var(--sb-surface);
}

/* Comments sidebar */
.sb-exp-sidebar {
  border-left: 1px solid var(--sb-border);
  background: var(--sb-surface);
  display: flex;
  flex-direction: column;
  height: calc(100vh - 50px);
  position: sticky;
  top: 50px;
}

.sb-exp-sidebar-head {
  padding: 12px 14px;
  border-bottom: 1px solid var(--sb-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-weight: 600;
  font-size: 13px;
}

.sb-exp-sidebar-body {
  flex: 1;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.sb-exp-empty {
  font-size: 13px;
  color: var(--sb-muted);
  padding: 16px 8px;
  text-align: center;
}

.sb-exp-comment-card {
  background: #ffffff;
  border: 1px solid var(--sb-border);
  border-radius: var(--sb-radius);
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sb-exp-comment-card.is-resolved {
  opacity: 0.72;
}

.sb-exp-comment-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
  color: var(--sb-muted);
}

.sb-exp-author {
  font-weight: 600;
  color: var(--sb-fg);
}

.sb-exp-quote {
  font-size: 12px;
  color: var(--sb-muted);
  border-left: 2px solid var(--sb-border);
  padding-left: 8px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
}

.sb-exp-comment-text {
  font-size: 13px;
  white-space: pre-wrap;
  word-break: break-word;
}

.sb-exp-replies {
  border-top: 1px solid var(--sb-border);
  padding-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sb-exp-reply {
  font-size: 12.5px;
  padding-left: 8px;
  border-left: 2px solid var(--sb-surface-2);
  white-space: pre-wrap;
  word-break: break-word;
}

.sb-exp-comment-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}

.sb-exp-composer {
  background: #ffffff;
  border: 1px solid var(--sb-accent);
  border-radius: var(--sb-radius);
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.sb-exp-textarea {
  width: 100%;
  min-height: 64px;
  padding: 7px 8px;
  border: 1px solid var(--sb-border);
  border-radius: 6px;
  font-size: 13px;
  resize: vertical;
}

.sb-exp-selection-pop {
  position: fixed;
  z-index: 60;
  padding: 5px 10px;
  font-size: 12px;
  font-weight: 600;
  border-radius: 6px;
  border: 1px solid var(--sb-accent);
  background: var(--sb-accent);
  color: #ffffff;
  box-shadow: var(--sb-shadow);
  cursor: pointer;
}

.sb-exp-selection-pop[hidden] {
  display: none;
}

/* Native modal <dialog> for Save + Reviewer Name */
dialog.sb-exp-dialog {
  padding: 0;
  border: 1px solid var(--sb-border);
  border-radius: 10px;
  max-width: 420px;
  width: calc(100% - 32px);
  box-shadow: var(--sb-shadow);
  background: #ffffff;
  color: var(--sb-fg);
}

dialog.sb-exp-dialog:modal {
  overscroll-behavior: contain;
}

dialog.sb-exp-dialog::backdrop {
  background: rgba(15, 23, 42, 0.42);
  overflow: hidden;
  overscroll-behavior: contain;
}

.sb-exp-dialog-body {
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sb-exp-dialog-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.sb-exp-dialog-hint {
  margin: 0;
  font-size: 13px;
  color: var(--sb-muted);
}

.sb-exp-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.sb-exp-field label {
  font-size: 13px;
  font-weight: 500;
}

.sb-exp-field input {
  padding: 8px 10px;
  border: 1px solid var(--sb-border);
  border-radius: 6px;
  font-size: 14px;
}

.sb-exp-field-error {
  margin: 0;
  font-size: 12px;
  color: var(--sb-danger);
  min-height: 16px;
}

.sb-exp-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

.sb-exp-toast {
  position: fixed;
  bottom: 18px;
  right: 18px;
  z-index: 70;
  padding: 8px 14px;
  border-radius: 8px;
  background: #0f172a;
  color: #ffffff;
  font-size: 13px;
  box-shadow: var(--sb-shadow);
}

.sb-exp-toast[hidden] {
  display: none;
}

@media (max-width: 960px) {
  .sb-exp-shell {
    grid-template-columns: minmax(0, 1fr);
  }
  .sb-exp-sidebar {
    position: static;
    height: auto;
    border-left: 0;
    border-top: 1px solid var(--sb-border);
  }
}
`;
