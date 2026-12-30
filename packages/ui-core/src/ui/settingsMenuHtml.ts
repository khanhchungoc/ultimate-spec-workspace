/** Markup of the Settings submenu. `app.ts` wires the buttons by their `data-*` attributes. */

/** [value, text, tooltip] */
type Option = readonly [string, string, string?];

function row(label: string, attr: string, options: readonly Option[]): string {
  const buttons = options
    .map(([value, text, title]) =>
      `<button class="sb-seg-btn" ${attr}="${value}" type="button"${title ? ` title="${title}"` : ''}>${text}</button>`)
    .join('');
  return `<div class="sb-settings-row">
    <span class="sb-settings-label">${label}</span>
    <div class="sb-seg" role="group" aria-label="${label}">${buttons}</div>
  </div>`;
}

function section(heading: string, rows: string): string {
  return `<div class="sb-settings-section"><div class="sb-settings-heading">${heading}</div>${rows}</div>`;
}

export function settingsMenuHtml(
  hostShowsFilePath: boolean,
  canClearLocalData: boolean,
  hasSpecFolders: boolean,
  hasRemoteComments = false
): string {
  const look = [
    row('Font Size', 'data-fs', [['small', 'S'], ['medium', 'M'], ['large', 'L']]),
    row('Font', 'data-font-opt', [
      ['inter', 'Inter', 'Inter: clear letter shapes with lighter weights'],
      ['geist', 'Geist', 'Geist: clean Swiss sans-serif similar to Apple SF Pro'],
      ['vscode', 'VS Code', 'Use the VS Code UI font'],
    ]),
    row('Code font', 'data-code-font-opt', [
      ['open-mono', 'OpenMono', 'OpenMono: OpenCode monospace font'],
      ['jetbrains', 'JetBrains', 'JetBrains Mono: open-source coding font'],
      ['vscode', 'VS Code', 'Use the VS Code editor monospace font'],
    ]),
    row('Theme', 'data-theme-opt', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']]),
    row('Content width', 'data-width-opt', [['centered', 'Centered'], ['full', 'Full']]),
  ].join('');
  const beta = [
    row('Outside change highlights', 'data-diff-flag', [
      ['off', 'Off', 'Do not track or highlight outside changes'],
      ['on', 'On', 'Track and highlight changes made outside the viewer'],
    ]),
    `<div id="sb-diff-mode-row" hidden>${row('Highlight duration', 'data-diff-opt', [
      ['sticky', 'Keep', 'Keep highlights until reviewed'],
      ['flash', 'Fade', 'Fade highlights after 5 seconds'],
    ])}</div>`,
    row('Pinned bookmarks', 'data-pinned-bm-flag', [
      ['off', 'Off', 'Keep standard bookmarks behavior'],
      ['on', 'On', 'Browse bookmarked folders in place and drag files onto them to move'],
    ]),
  ].join('');
  const vsCode = hostShowsFilePath
    ? section('VS Code', row('Breadcrumbs', 'data-crumb-opt', [
        ['auto', 'Auto-hide', "Hide VS Code's breadcrumb bar while this viewer is open (temporarily changes your VS Code setting)"],
        ['show', 'Always show', "Always show VS Code's breadcrumb bar; never change the VS Code setting"],
      ]))
    : '';
  const specs = hasSpecFolders
    ? section('Specs', `<div class="sb-settings-row">
    <span class="sb-settings-label">Spec folders</span>
    <div class="sb-seg"><button class="sb-seg-btn sb-settings-action" id="sb-spec-folders-btn" type="button">Configure…</button></div>
  </div>`)
    : '';
  const backlogTracker = hasRemoteComments
    ? section('Backlog tracker', [
        row('Tracker', 'data-remote-tracker-opt', [
          ['ado', 'Azure DevOps'],
          ['jira', 'Jira'],
          ['disabled', 'Off'],
        ]),
        `<div id="sb-remote-account-row" hidden><div class="sb-settings-row">
    <span class="sb-settings-label">Account</span>
    <div class="sb-seg"><button class="sb-seg-btn sb-settings-action" id="sb-remote-signout-btn" type="button">Sign out</button></div>
  </div></div>`,
      ].join(''))
    : '';
  const clear = canClearLocalData
    ? `<div class="sb-menu-sep" role="separator"></div>
    <button class="sb-btn sb-settings-clear" id="sb-clear-local-data-btn" type="button" title="Remove locally saved settings, history, and cached copies">Clear All Local Data</button>`
    : '';
  return `<div class="sb-menu sb-settings-submenu" id="sb-settings-submenu" role="menu" aria-label="Settings" hidden>
    ${section('Look', look)}${specs}${backlogTracker}${vsCode}${section('Beta', beta)}${clear}
  </div>`;
}
