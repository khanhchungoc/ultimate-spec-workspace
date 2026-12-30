export type IconName =
  | 'files'
  | 'save'
  | 'table'
  | 'quote'
  | 'settings'
  | 'chevron-down'
  | 'chevron-up'
  | 'chevron-right'
  | 'arrow-up'
  | 'arrow-down'
  | 'arrow-left'
  | 'arrow-right'
  | 'home'
  | 'undo'
  | 'restore'
  | 'redo'
  | 'trash'
  | 'more'
  | 'copy'
  | 'bold'
  | 'italic'
  | 'code'
  | 'link'
  | 'break'
  | 'list-ul'
  | 'list-ol'
  | 'plus'
  | 'calendar'
  | 'close'
  | 'maximize'
  | 'minimize'
  | 'external'
  | 'image'
  | 'check'
  | 'edit'
  | 'pin'
  | 'chevrons-down-up'
  | 'chevrons-up-down'
  | 'collapse-all'
  | 'expand-all'
  | 'comment'
  | 'underline'
  | 'strikethrough'
  | 'task'
  | 'minus'
  | 'diagram'
  | 'folder'
  | 'folder-open'
  | 'file'
  | 'file-code'
  | 'file-json'
  | 'file-config'
  | 'file-log'
  | 'file-feature'
  | 'database'
  | 'file-pdf'
  | 'file-word'
  | 'file-ppt'
  | 'mail'
  | 'fit-width'
  | 'reply'
  | 'reopen'
  | 'grip'
  | 'text'
  | 'heading-1'
  | 'heading-2'
  | 'heading-3'
  | 'heading-4'
  | 'heading-5'
  | 'heading-6'
  | 'blockquote'
  | 'list-todo'
  | 'list-state'
  | 'callout'
  | 'info'
  | 'lightbulb'
  | 'alert-important'
  | 'alert-warning'
  | 'alert-caution'
  | 'cite'
  | 'clear-format'
  | 'row-add'
  | 'search'
  | 'filter'
  | 'col-add'
  | 'blocks'
  | 'panel-right'
  | 'panel-left'
  | 'panel-top'
  | 'split-vertical'
  | 'bookmark'
  | 'scissors'
  | 'clipboard-paste'
  | 'file-plus'
  | 'folder-plus'
  | 'folder-minus'
  | 'upload'
  | 'history'
  | 'refresh'
  | 'git-branch'
  | 'git-diff'
  | 'clock'
  | 'git-added'
  | 'git-modified'
  | 'git-deleted'
  | 'git-conflict'
  | 'cloud'
  | 'eye'
  | 'eye-off'
  | 'locate'
  | 'board'
  | 'spec-initiative'
  | 'spec-epic'
  | 'spec-feature'
  | 'spec-story'
  | 'state-open'
  | 'state-progress'
  | 'state-closed'
  | 'state-none'
  | 'stop'
  | 'priority-high'
  | 'priority-medium'
  | 'priority-low';

const ICON_PATHS: Record<IconName, string> = {
  files:
    '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  save:
    '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7"/><path d="M7 3v4a1 1 0 0 0 1 1h7"/>',
  table:
    '<path d="M12 3v18"/><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>',
  quote:
    '<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.756-2.017-2-2H4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2 1 0 1 0 1 1v1c0 1-1 2-2 2s-1 .008-1 1.031V20c0 1 0 1 1 1z"/><path d="M15 21c3 0 7-1 7-8V5c0-1.25-.757-2.017-2-2h-4c-1.25 0-2 .75-2 1.972V11c0 1.25.75 2 2 2h.75c0 2.25.25 4-2.75 4v3c0 1 0 1 1 1z"/>',
  settings:
    '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  'chevron-up': '<path d="m18 15-6-6-6 6"/>',
  'chevron-right': '<path d="m9 18 6-6-6-6"/>',
  'arrow-up': '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  'arrow-down': '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  'arrow-right': '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  home: '<path d="M2 11 12 3l10 8"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/>',
  undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/>',
  restore: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  redo: '<path d="M21 7v6h-6"/><path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3l3 2.7"/>',
  trash:
    '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
  more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  copy:
    '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
  italic:
    '<line x1="19" x2="10" y1="4" y2="4"/><line x1="14" x2="5" y1="20" y2="20"/><line x1="15" x2="9" y1="4" y2="20"/>',
  code: '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
  link:
    '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  break: '<polyline points="9 10 4 15 9 20"/><path d="M20 4v7a4 4 0 0 1-4 4H4"/>',
  'list-ul':
    '<path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/>',
  'list-ol':
    '<path d="M10 12h11"/><path d="M10 18h11"/><path d="M10 6h11"/><path d="M4 10h2"/><path d="M4 6h1v4"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  calendar:
    '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
  close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  maximize:
    '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>',
  minimize:
    '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>',
  external:
    '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  image:
    '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  edit: '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>',
  // Tabler `pin`, MIT license.
  pin: '<path d="M15 4.5l-4 4l-4 1.5l-1.5 1.5l7 7l1.5 -1.5l1.5 -4l4 -4"/><path d="M9 15l-4.5 4.5"/><path d="M14.5 4l5.5 5.5"/>',
  'chevrons-down-up': '<path d="m7 20 5-5 5 5"/><path d="m7 4 5 5 5-5"/>',
  'chevrons-up-down': '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
  'collapse-all':
    '<rect x="4" y="4" width="13" height="10" rx="2"/><path d="M8 18h10a2 2 0 0 0 2-2V8"/><path d="M7.5 9h6"/>',
  'expand-all':
    '<rect x="4" y="4" width="13" height="10" rx="2"/><path d="M8 18h10a2 2 0 0 0 2-2V8"/><path d="M7.5 9h6M10.5 6v6"/>',
  comment: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><line x1="4" x2="20" y1="20" y2="20"/>',
  strikethrough: '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><line x1="4" x2="20" y1="12" y2="12"/>',
  task: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="m9 12 2 2 4-4"/>',
  minus: '<path d="M5 12h14"/>',
  diagram: '<rect width="7" height="5" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="16" rx="1"/><path d="M6.5 8v4a2 2 0 0 0 2 2h9v2"/>',
  folder:
    '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" fill="currentColor" stroke="none"/>',
  'folder-open':
    '<path d="M2 5a2 2 0 0 1 2-2h3.93a2 2 0 0 1 1.67.9l.8 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v1.2H6.4a2.4 2.4 0 0 0-2.2 1.45L2 15.8V5Z" fill="currentColor" fill-opacity="0.45" stroke="none"/><path d="M3.4 20a1.3 1.3 0 0 1-1.24-1.7l2.15-5.35A1.9 1.9 0 0 1 6.08 11.8H21a1.2 1.2 0 0 1 1.16 1.5l-1.56 5.4A1.9 1.9 0 0 1 18.77 20H3.4Z" fill="currentColor" stroke="none"/>',
  file:
    '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  'file-code':
    '<path d="M10 12.5 8 15l2 2.5"/><path d="m14 12.5 2 2.5-2 2.5"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/>',
  'file-json':
    '<path d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5a2 2 0 0 0 2 2h1"/><path d="M16 21h1a2 2 0 0 0 2-2v-5a2 2 0 0 1 2-2 2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1"/>',
  'file-config':
    '<path d="M3 7h9"/><path d="M18 7h3"/><circle cx="15" cy="7" r="3"/><path d="M3 17h3"/><path d="M12 17h9"/><circle cx="9" cy="17" r="3"/>',
  'file-log': '<path d="m4 7 3 3-3 3"/><path d="M11 7h9"/><path d="M11 12h9"/><path d="M4 17h16"/>',
  'file-feature': '<path d="m3 6 2 2 3-4"/><path d="m3 16 2 2 3-4"/><path d="M12 6h9"/><path d="M12 16h9"/>',
  database: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  'file-pdf':
    '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 17v-5h2a1.5 1.5 0 0 1 0 3H8"/><path d="M14 12v5"/><path d="M14 12h2.5"/><path d="M14 14.5h2"/>',
  'file-word':
    '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 12h8"/><path d="M8 15.5h8"/><path d="M8 19h5"/>',
  'file-ppt':
    '<path d="M2 4h20"/><rect width="18" height="12" x="3" y="4" rx="2"/><path d="M12 16v4"/><path d="m8 20 4-4 4 4"/>',
  mail: '<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>',
  'fit-width':
    '<path d="M2 5v14"/><path d="M22 5v14"/><path d="M6 12h12"/><path d="m9 9-3 3 3 3"/><path d="m15 9 3 3-3 3"/>',
  reply: '<polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>',
  reopen: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  grip: '<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>',
  text: '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>',
  'heading-1': '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="m17 12 3-2v8"/>',
  'heading-2': '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="M21 18h-4c0-4 4-3 4-6 0-1.5-2-2.5-4-1"/>',
  'heading-3': '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="M17.5 10.5c1.7-1 3.5 0 3.5 1.5a2 2 0 0 1-2 2"/><path d="M17 17.5c2 1.5 4 .3 4-1.5a2 2 0 0 0-2-2"/>',
  'heading-4': '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="M17 10v3a1 1 0 0 0 1 1h3"/><path d="M21 10v8"/>',
  'heading-5': '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><path d="M17 13v-3h4"/><path d="M17 17.7c.4.2.8.3 1.3.3 1.5 0 2.7-1.1 2.7-2.5S19.8 13 18.3 13H17"/>',
  'heading-6': '<path d="M4 12h8"/><path d="M4 18V6"/><path d="M12 18V6"/><circle cx="19" cy="16" r="2"/><path d="M20 10c-2 2-3 3.5-3 6"/>',
  blockquote: '<path d="M17 6H3"/><path d="M21 12H8"/><path d="M21 18H8"/><path d="M3 12v6"/>',
  'list-state': '<circle cx="6" cy="6.5" r="3"/><circle cx="6" cy="17.5" r="3"/><path d="M13 6.5h8"/><path d="M13 17.5h8"/>',
  'list-todo': '<rect x="3" y="5" width="6" height="6" rx="1"/><path d="m3 17 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  callout: '<rect width="18" height="16" x="3" y="4" rx="2"/><path d="M8 10h.01"/><path d="M11 10h5"/><path d="M8 14h8"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  lightbulb: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  'alert-important': '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v2"/><path d="M12 13h.01"/>',
  'alert-warning': '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  'alert-caution': '<path d="M12 16h.01"/><path d="M12 8v4"/><path d="M15.312 2a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586l-4.688-4.688A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2z"/>',
  cite: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M8 12a2 2 0 0 0 2-2V8H8"/><path d="M14 12a2 2 0 0 0 2-2V8h-2"/>',
  'clear-format': '<path d="M4 7V4h16v3"/><path d="M5 20h6"/><path d="M13 4 8 20"/><path d="m15 15 5 5"/><path d="m20 15-5 5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  filter: '<path d="M3 6h18"/><path d="M7 12h10"/><path d="M10 18h4"/>',
  'row-add': '<rect width="18" height="12" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M12 17v4"/><path d="M10 19h4"/>',
  'col-add': '<rect width="12" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="M17 12h4"/><path d="M19 10v4"/>',
  blocks: '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
  'panel-right': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/><path class="sb-panel-fill" fill="none" stroke="none" d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4z"/>',
  'panel-top': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 12h18"/><path d="M9 3v9"/><path d="M15 3v9"/><path class="sb-panel-fill" stroke="none" fill="none" d="M5 3h14a2 2 0 0 1 2 2v7H3V5a2 2 0 0 1 2-2z"/>',
  'panel-left': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path class="sb-panel-fill" fill="none" stroke="none" d="M9 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4z"/>',
  'split-vertical': '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 12h18"/>',
  bookmark: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><path d="M8.12 8.12 12 12"/><path d="M20 4 8.12 15.88"/><circle cx="6" cy="18" r="3"/><path d="M14.8 14.8 20 20"/>',
  'clipboard-paste': '<path d="M15 2H9a1 1 0 0 0-1 1v2c0 .6.4 1 1 1h6c.6 0 1-.4 1-1V3c0-.6-.4-1-1-1Z"/><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2M16 4h2a2 2 0 0 1 2 2v2M11 14h10"/><path d="m17 10 4 4-4 4"/>',
  'file-plus': '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M9 15h6"/><path d="M12 18v-6"/>',
  'folder-plus': '<path d="M12 10v6"/><path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  'folder-minus': '<path d="M9 13h6"/><path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
  'git-branch': '<line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
  'git-diff': '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M13 6h3a2 2 0 0 1 2 2v7"/><path d="M11 18H8a2 2 0 0 1-2-2V9"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  'git-added': '<path d="M12 5v14"/><path d="M5 12h14"/>',
  'git-modified': '<circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
  'git-deleted': '<path d="M5 12h14"/>',
  'git-conflict': '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  'eye-off':
    '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
  locate:
    '<line x1="2" x2="5" y1="12" y2="12"/><line x1="19" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="5"/><line x1="12" x2="12" y1="19" y2="22"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/>',
  board: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M8 7v7"/><path d="M12 7v4"/><path d="M16 7v9"/>',
  'spec-initiative': '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  'spec-epic': '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  'spec-feature': '<path d="m12 2 10 5-10 5L2 7z"/><path d="m2 12 10 5 10-5" fill="none"/><path d="m2 17 10 5 10-5" fill="none"/>',
  'spec-story': '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  'state-open': '<circle cx="12" cy="12" r="9"/>',
  'state-progress': '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
  'state-closed': '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  'state-none': '<circle cx="12" cy="12" r="9"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 2.5-3 4"/><path d="M12 17h.01"/>',
  stop: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  'priority-high': '<path d="m17 11-5-5-5 5"/><path d="m17 18-5-5-5 5"/>',
  'priority-medium': '<path d="M5 9h14"/><path d="M5 15h14"/>',
  'priority-low': '<path d="m6 9 6 6 6-6"/>',
};

/** Icon per callout (GitHub alert) type; shared by the renderer and the action bar. */
export const CALLOUT_ICON: Record<'NOTE' | 'TIP' | 'IMPORTANT' | 'WARNING' | 'CAUTION', IconName> = {
  NOTE: 'info',
  TIP: 'lightbulb',
  IMPORTANT: 'alert-important',
  WARNING: 'alert-warning',
  CAUTION: 'alert-caution',
};

const FILE_TYPE_ICONS: Record<string, IconName> = {
  md: 'files',
  markdown: 'files',
  mdx: 'files',
  txt: 'files',
  text: 'files',
  log: 'file-log',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  webp: 'image',
  gif: 'image',
  svg: 'image',
  avif: 'image',
  bmp: 'image',
  ico: 'image',
  xlsx: 'table',
  xls: 'table',
  xlsm: 'table',
  xlsb: 'table',
  ods: 'table',
  csv: 'table',
  tsv: 'table',
  pdf: 'file-pdf',
  doc: 'file-word',
  docx: 'file-word',
  odt: 'file-word',
  rtf: 'file-word',
  ppt: 'file-ppt',
  pptx: 'file-ppt',
  odp: 'file-ppt',
  mmd: 'diagram',
  mermaid: 'diagram',
  drawio: 'diagram',
  bpmn: 'diagram',
  dmn: 'diagram',
  puml: 'diagram',
  excalidraw: 'diagram',
  eml: 'mail',
  msg: 'mail',
  json: 'file-json',
  jsonl: 'file-json',
  ndjson: 'file-json',
  jsonc: 'file-json',
  yaml: 'file-config',
  yml: 'file-config',
  toml: 'file-config',
  ini: 'file-config',
  feature: 'file-feature',
  xml: 'file-code',
  ts: 'file-code',
  tsx: 'file-code',
  js: 'file-code',
  jsx: 'file-code',
  py: 'file-code',
  css: 'file-code',
  html: 'file-code',
  sh: 'file-code',
  sql: 'database',
};

/**
 * Returns the icon name for a file path based on its extension.
 */
export function getFileTreeIconName(filePath: string): IconName {
  const base = filePath.split(/[\\/]/).pop() ?? '';
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) return 'file';
  const ext = base.slice(dotIdx + 1).toLowerCase();
  return FILE_TYPE_ICONS[ext] ?? 'file';
}

export type FileTreeIconTone = 'doc' | 'data' | 'diagram' | 'code' | 'image' | 'pdf' | 'ppt' | 'other';

const FILE_TREE_TONES: Record<string, FileTreeIconTone> = {
  md: 'doc', markdown: 'doc', mdx: 'doc', txt: 'doc', text: 'doc', log: 'doc', feature: 'doc', eml: 'doc', msg: 'doc',
  doc: 'doc', docx: 'doc', odt: 'doc', rtf: 'doc',
  pdf: 'pdf',
  ppt: 'ppt', pptx: 'ppt', odp: 'ppt',
  csv: 'data', tsv: 'data', xlsx: 'data', xls: 'data', xlsm: 'data', xlsb: 'data', ods: 'data', json: 'data', yaml: 'data', yml: 'data',
  jsonl: 'data', ndjson: 'data', jsonc: 'data', toml: 'data', ini: 'data', sql: 'data',
  bpmn: 'diagram', dmn: 'diagram', drawio: 'diagram', mmd: 'diagram', mermaid: 'diagram',
  puml: 'diagram', excalidraw: 'diagram',
  html: 'code', proto: 'code', ts: 'code', tsx: 'code', js: 'code', jsx: 'code', py: 'code',
  css: 'code', sh: 'code', xml: 'code',
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', svg: 'image',
  avif: 'image', bmp: 'image', ico: 'image',
};

/** Colour group for a file's tree icon (CSS maps each tone to a theme colour via `data-tone`). */
export function getFileTreeIconTone(filePath: string): FileTreeIconTone {
  const base = filePath.split(/[\\/]/).pop() ?? '';
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) return 'other';
  return FILE_TREE_TONES[base.slice(dotIdx + 1).toLowerCase()] ?? 'other';
}

/**
 * Renders a crisp single-stroke Lucide-style inline SVG icon.
 */
export function iconSvg(name: IconName, size = 16): string {
  const safeSize = Number.isFinite(size) && size > 0 ? Math.round(size) : 16;
  const body = ICON_PATHS[name];
  return `<svg width="${safeSize}" height="${safeSize}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" class="sb-icon">${body}</svg>`;
}

/** Tree geometry in px: fixed 12px per depth level, 16px icon, 4px gaps. */
export const TREE_INDENT = 12;
export const TREE_BASE_PAD = 4;
export const TREE_ICON = 16;

/** Minimum indent equals TREE_INDENT because sidebar indentation stays fixed across resizes. */
export const TREE_MIN_INDENT = TREE_INDENT;
/** Kept for callers expecting the named constant. */
export const TREE_MIN_NAME = 140;

/**
 * Fixed 12px indent step for the whole tree across all sidebar widths and depths.
 */
export function treeIndentStep(_maxDepth?: number, _panelWidth?: number): number {
  return TREE_INDENT;
}

/** Folder chevron (right when collapsed, down when expanded) in a 16px box. */
export function treeChevronHtml(expanded: boolean): string {
  return `<span class="sb-tree-chevron" aria-hidden="true">${iconSvg(expanded ? 'chevron-down' : 'chevron-right', TREE_ICON)}</span>`;
}

/** Empty 16px box so file icons line up under folder icons. */
export const TREE_SPACER_HTML = '<span class="sb-tree-chevron sb-tree-spacer" aria-hidden="true"></span>';

/** Bare symbols (no page outline) for tree rows. Icons without an entry keep their normal shape. */
const TREE_GLYPHS: Partial<Record<IconName, string>> = {
  files: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  'file-word': '<path d="M4 7h16M4 12h16M4 17h10"/>',
  'file-pdf': '<path d="M6 3h8l4 4v14H6z"/><path d="M9 14h6M9 17h4"/>',
  'file-code': '<path d="m9 8-4 4 4 4M15 8l4 4-4 4"/>',
  'file-ppt': '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M12 16v4M8 20h8"/>',
};

/** Tinted file-type symbol for file and ghost rows. Stroke 1.5 on a 24 grid is 1px at 16px, so lines stay sharp. */
export function treeFileIconHtml(path: string): string {
  const name = getFileTreeIconName(path);
  const glyph = TREE_GLYPHS[name];
  const svg = glyph
    ? `<svg width="${TREE_ICON}" height="${TREE_ICON}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" shape-rendering="geometricPrecision" aria-hidden="true" class="sb-icon">${glyph}</svg>`
    : iconSvg(name, TREE_ICON);
  return `<span class="sb-tree-type-icon sb-tree-file-icon" data-tone="${getFileTreeIconTone(path)}" aria-hidden="true">${svg}</span>`;
}
