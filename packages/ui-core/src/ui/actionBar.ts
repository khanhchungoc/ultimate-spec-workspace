import { escapeHtml } from '../markdown/renderer.ts';
import { DIAGRAM_MENU_CHOICES, filterDiagramMenuChoices, type DiagramPickerChoice } from '../diagrams/diagramStarters.ts';
import { CALLOUT_ICON, iconSvg, type IconName } from './icons.ts';
import type { ConvertSyntaxKind, InsertSyntaxKind } from '../markdown/syntaxTransform.ts';

export type ActionBarMode = 'insert' | 'selection' | 'block';

export type ActionBarTarget =
  | 'prose'
  | 'heading'
  | 'list'
  | 'blockquote'
  | 'tableCell'
  | 'table'
  | 'code'
  | 'diagram'
  | 'comment'
  | 'divider'
  | 'multiBlock'
  | 'empty';

export interface ActiveInlineFormats {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  code?: boolean;
  ul?: boolean;
  ol?: boolean;
}

export interface ActionBarContext {
  mode: ActionBarMode;
  target: ActionBarTarget;
  headingDepth?: number;
  listKind?: 'ul' | 'ol' | 'task';
  alertKind?: string;
  activeFormats?: ActiveInlineFormats;
  freezeCols?: number;
  freezeRows?: number;
  maxCols?: number;
  maxRows?: number;
  hasTextBlocks?: boolean;
  canShowHistory?: boolean;
  anchorEl?: HTMLElement;
}

export type InlineFormatCommand =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strikethrough'
  | 'code'
  | 'link'
  | 'ul'
  | 'ol';

export type TableQuickAction = 'add-row-below' | 'add-col-right' | 'copy-markdown';

export interface ActionBarItem {
  id: string;
  label: string;
  ariaLabel: string;
  shortcut?: string;
  icon?: IconName;
  textBadge?: string;
  iconOnly?: boolean;
  isDropdown?: boolean;
  pressed?: boolean;
  danger?: boolean;
  hasSubmenu?: boolean;
  hasPopupMenu?: boolean;
  /** Dropdown that shows only its icon and caret (label stays in the tooltip). */
  compactDropdown?: boolean;
}

export interface ActionBarGroup {
  id: string;
  ariaLabel: string;
  items: ActionBarItem[];
}

export interface ActionBarCallbacks {
  onInlineFormat: (cmd: InlineFormatCommand, triggerBtn: HTMLElement) => void;
  onClearFormatting?: () => void;
  onInsertSyntax: (kind: InsertSyntaxKind) => void;
  onInsertDiagram?: (choice: DiagramPickerChoice) => void;
  onConvertSyntax: (kind: ConvertSyntaxKind) => void;
  onTableAction: (action: TableQuickAction) => void;
  onFreezeTable: (freezeCols: number, freezeRows: number) => void;
  onAddComment: (commentText: string) => void;
  onQuoteToChat: () => void;
  onBookmark?: () => void;
  onShowHistory?: () => void;
  onEditBlock: () => void;
  onDeleteBlock: () => void;
  onDeleteSelection?: () => void;
  onOpenInsertBelow: (anchorEl: HTMLElement) => void;
}

export type CalloutKind = 'alertNote' | 'alertTip' | 'alertImportant' | 'alertWarning' | 'alertCaution';

/** Callout types in menu order (icon + label). */
export const CALLOUT_KINDS: Array<{ kind: CalloutKind; label: string; icon: IconName }> = [
  { kind: 'alertNote', label: 'Note', icon: CALLOUT_ICON.NOTE },
  { kind: 'alertTip', label: 'Tip', icon: CALLOUT_ICON.TIP },
  { kind: 'alertImportant', label: 'Important', icon: CALLOUT_ICON.IMPORTANT },
  { kind: 'alertWarning', label: 'Warning', icon: CALLOUT_ICON.WARNING },
  { kind: 'alertCaution', label: 'Caution', icon: CALLOUT_ICON.CAUTION },
];

export interface ActionBarController {
  element: HTMLElement;
  openAtRect: (rect: DOMRect, ctx: ActionBarContext) => void;
  openAtElement: (el: HTMLElement, ctx: ActionBarContext, opts?: { filterQuery?: string }) => void;
  openCommentAtElement: (el: HTMLElement, ctx: ActionBarContext) => void;
  /** Opens the Add block dropdown on its own (no toolbar), anchored under `anchorEl`. */
  openInsertMenu: (anchorEl: HTMLElement) => void;
  setMenuFilter: (query: string) => void;
  isMenuOpen: () => boolean;
  /** Moves keyboard focus into the open dropdown; false when no dropdown is open. */
  focusMenu: () => boolean;
  /** Picks the first choice in the open block dropdown; false when there is none. */
  pickFirstMenuItem: () => boolean;
  close: () => void;
  isOpen: () => boolean;
  getMode: () => ActionBarMode | null;
  contains: (node: Node | null) => boolean;
  destroy: () => void;
}

export function formatShortcutHint(keyCombo: string, isMac?: boolean): string {
  const mac =
    isMac ??
    (typeof navigator !== 'undefined' &&
      /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || ''));
  if (mac) return keyCombo;
  return keyCombo.replace(/⌘/g, 'Ctrl+').replace(/⇧/g, 'Shift+');
}

export function getBlockTypeLabel(ctx: ActionBarContext): string {
  switch (ctx.target) {
    case 'heading':
      return `H${ctx.headingDepth ?? 1}`;
    case 'list':
      if (ctx.listKind === 'ol') return 'Numbered';
      if (ctx.listKind === 'task') return 'Task';
      return 'Bullet';
    case 'blockquote':
      return ctx.alertKind ? 'Callout' : 'Quote';
    case 'code':
      return 'Code';
    case 'diagram':
      return 'Mermaid';
    default:
      return 'Text';
  }
}

export interface BlockMenuOption {
  kind: InsertSyntaxKind;
  label: string;
  description?: string;
  keywords?: string[];
  icon?: IconName;
  badge?: string;
  secondary?: boolean;
}

export function filterBlockMenuOptions(
  options: BlockMenuOption[],
  query: string
): BlockMenuOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter((opt) => {
    if (opt.label.toLowerCase().includes(q)) return true;
    if (opt.description && opt.description.toLowerCase().includes(q)) return true;
    if (opt.keywords && opt.keywords.some((kw) => kw.toLowerCase().includes(q))) return true;
    return false;
  });
}

export function getBlockMenuItems(isInsert: boolean): {
  textAndHeadings: BlockMenuOption[];
  lists: BlockMenuOption[];
  blocks: BlockMenuOption[];
} {
  return {
    textAndHeadings: [
      { kind: 'paragraph', label: 'Paragraph', keywords: ['text', 'p', 'body'], icon: 'text' },
      { kind: 'heading1', label: 'Heading 1', keywords: ['h1', 'title'], icon: 'heading-1' },
      { kind: 'heading2', label: 'Heading 2', keywords: ['h2', 'subtitle'], icon: 'heading-2' },
      { kind: 'heading3', label: 'Heading 3', keywords: ['h3', 'section'], icon: 'heading-3' },
      { kind: 'heading4', label: 'Heading 4', keywords: ['h4'], icon: 'heading-4', secondary: true },
      { kind: 'heading5', label: 'Heading 5', keywords: ['h5'], icon: 'heading-5', secondary: true },
      { kind: 'heading6', label: 'Heading 6', keywords: ['h6'], icon: 'heading-6', secondary: true },
    ],
    lists: [
      { kind: 'bulletList', label: 'Bullet list', keywords: ['ul', 'unordered', 'bullets'], icon: 'list-ul' },
      { kind: 'orderedList', label: 'Numbered list', keywords: ['ol', 'ordered', 'numbers'], icon: 'list-ol' },
      { kind: 'taskList', label: 'Task list', keywords: ['todo', 'checkbox', 'checklist'], icon: 'list-todo' },
    ],
    blocks: [
      ...(isInsert ? [{ kind: 'table' as const, label: 'Table', keywords: ['grid', 'columns', 'rows'], icon: 'table' as const }] : []),
      { kind: 'blockquote', label: 'Quote', keywords: ['blockquote', 'cite'], icon: 'blockquote' },
      // One Callout entry: it starts as a Note; the type is changed afterwards from the callout's own bar.
      {
        kind: 'alertNote',
        label: 'Callout',
        keywords: ['alert', 'note', 'tip', 'important', 'warning', 'caution', 'admonition'],
        icon: 'callout',
      },
      { kind: 'code', label: 'Code block', keywords: ['fence', 'snippet', 'pre'], icon: 'code' },
      ...(isInsert
        ? [
            { kind: 'mermaid' as const, label: 'Diagram', keywords: ['diagram', 'mermaid', 'mermaid diagram', 'flowchart', 'sequence', 'erd', 'c4', 'state', 'use case', 'gantt'], icon: 'diagram' as const },
            { kind: 'divider' as const, label: 'Divider', keywords: ['hr', 'separator', 'line'], icon: 'minus' as const },
            {
              kind: 'accordion' as const,
              label: 'Accordion',
              keywords: ['details', 'summary', 'collapse', 'expand', 'toggle'],
              icon: 'chevron-down' as const,
            },
          ]
        : []),
    ],
  };
}

export interface BlockMenuRenderState {
  isInsert: boolean;
  showAll: boolean;
  textAndHeadings: BlockMenuOption[];
  showMoreHeadings: boolean;
  lists: BlockMenuOption[];
  blocks: BlockMenuOption[];
}

export function getVisibleBlockMenuSections(
  submenuId: string,
  ctx: ActionBarContext | null,
  filterQuery = '',
  headingsExpanded = false
): BlockMenuRenderState {
  const isInsert = submenuId === 'submenu:insert-block';
  const menuGroups = getBlockMenuItems(isInsert);
  const q = filterQuery.trim().toLowerCase();
  // A typed filter (slash command) searches every block type, whichever dropdown it opened.
  const showAll = isInsert || Boolean(q);
  const pick = (id: string, opts: BlockMenuOption[]) =>
    showAll || submenuId === id ? filterBlockMenuOptions(opts, q) : [];

  const matchedTextAndHeadings = pick('submenu:block-type', menuGroups.textAndHeadings);
  const hasSecondaryHeadings = matchedTextAndHeadings.some((opt) => opt.secondary);
  const currentIsSecondaryHeading =
    !isInsert && ctx?.target === 'heading' && (ctx.headingDepth ?? 1) >= 4;
  const showSecondary =
    isInsert || headingsExpanded || Boolean(q) || currentIsSecondaryHeading || !hasSecondaryHeadings;

  return {
    isInsert,
    showAll,
    textAndHeadings: showSecondary
      ? matchedTextAndHeadings
      : matchedTextAndHeadings.filter((opt) => !opt.secondary),
    showMoreHeadings: !showSecondary && hasSecondaryHeadings,
    lists: pick('submenu:list-type', menuGroups.lists),
    blocks: pick('submenu:block-kind', menuGroups.blocks),
  };
}

function getInlineFormatItems(
  active?: ActiveInlineFormats,
  includeLists = false,
  includeLink = true
): ActionBarItem[] {
  const items: ActionBarItem[] = [
    {
      id: 'fmt:bold',
      label: 'Bold',
      ariaLabel: 'Bold',
      shortcut: '⌘B',
      icon: 'bold',
      iconOnly: true,
      pressed: Boolean(active?.bold),
    },
    {
      id: 'fmt:italic',
      label: 'Italic',
      ariaLabel: 'Italic',
      shortcut: '⌘I',
      icon: 'italic',
      iconOnly: true,
      pressed: Boolean(active?.italic),
    },
    {
      id: 'fmt:underline',
      label: 'Underline',
      ariaLabel: 'Underline',
      shortcut: '⌘U',
      icon: 'underline',
      iconOnly: true,
      pressed: Boolean(active?.underline),
    },
    {
      id: 'fmt:strikethrough',
      label: 'Strikethrough',
      ariaLabel: 'Strikethrough',
      shortcut: '⌘⇧X',
      icon: 'strikethrough',
      iconOnly: true,
      pressed: Boolean(active?.strikethrough),
    },
    {
      id: 'fmt:code',
      label: 'Inline code',
      ariaLabel: 'Inline code',
      shortcut: '⌘E',
      icon: 'code',
      iconOnly: true,
      pressed: Boolean(active?.code),
    },
    ...(includeLink
      ? [
          {
            id: 'fmt:link',
            label: 'Link',
            ariaLabel: 'Insert link',
            shortcut: '⌘K',
            icon: 'link' as IconName,
            iconOnly: true,
          },
        ]
      : []),
  ];
  if (includeLists) {
    items.push(
      {
        id: 'fmt:ul',
        label: 'Bullet list',
        ariaLabel: 'Bullet list',
        shortcut: '⌘⇧8',
        icon: 'list-ul',
        iconOnly: true,
        pressed: Boolean(active?.ul),
      },
      {
        id: 'fmt:ol',
        label: 'Numbered list',
        ariaLabel: 'Numbered list',
        shortcut: '⌘⇧7',
        icon: 'list-ol',
        iconOnly: true,
        pressed: Boolean(active?.ol),
      }
    );
  }
  items.push({
    id: 'fmt:clear',
    label: 'Clear formatting',
    ariaLabel: 'Clear formatting',
    icon: 'clear-format',
    iconOnly: true,
  });
  return items;
}

function isConvertibleTextTarget(target: ActionBarTarget): boolean {
  return target === 'prose' || target === 'heading' || target === 'list' || target === 'blockquote';
}

function getTextStyleIcon(ctx: ActionBarContext): IconName {
  if (ctx.target === 'heading') {
    const depth = Math.min(6, Math.max(1, ctx.headingDepth ?? 1));
    return `heading-${depth}` as IconName;
  }
  return 'text';
}

/** Maps a callout keyword (`NOTE`, `TIP`...) to its menu entry. */
export function getCalloutKindInfo(alertKind?: string): (typeof CALLOUT_KINDS)[number] {
  const key = alertKind ? `alert${alertKind.charAt(0).toUpperCase()}${alertKind.slice(1).toLowerCase()}` : '';
  return CALLOUT_KINDS.find((c) => c.kind === key) ?? CALLOUT_KINDS[0];
}

/**
 * Three "turn into" dropdowns: Text & headings, Lists, Blocks — plus a callout type
 * dropdown when the block is a callout.
 */
function getBlockTypeGroup(ctx: ActionBarContext): ActionBarGroup {
  const isList = ctx.target === 'list';
  const isBlock = ctx.target === 'blockquote';
  const textStyleLabel = `Text style: ${getBlockTypeLabel(ctx)}`;
  const listIcon: IconName =
    isList && ctx.listKind === 'ol' ? 'list-ol' : isList && ctx.listKind === 'task' ? 'list-todo' : 'list-ul';
  const blockIcon: IconName = isBlock ? (ctx.alertKind ? 'callout' : 'blockquote') : 'blocks';
  const items: ActionBarItem[] = [
    {
      id: 'submenu:block-type',
      label: textStyleLabel,
      ariaLabel: textStyleLabel,
      icon: getTextStyleIcon(ctx),
      isDropdown: true,
      compactDropdown: true,
      hasSubmenu: true,
      hasPopupMenu: true,
    },
    {
      id: 'submenu:list-type',
      label: 'List',
      ariaLabel: 'Turn into list',
      icon: listIcon,
      isDropdown: true,
      compactDropdown: true,
      pressed: isList,
      hasSubmenu: true,
      hasPopupMenu: true,
    },
    {
      id: 'submenu:block-kind',
      label: 'Block',
      ariaLabel: 'Turn into quote, callout or code',
      icon: blockIcon,
      isDropdown: true,
      compactDropdown: true,
      pressed: isBlock,
      hasSubmenu: true,
      hasPopupMenu: true,
    },
  ];
  if (ctx.alertKind) {
    const current = getCalloutKindInfo(ctx.alertKind);
    items.push({
      id: 'submenu:callout-type',
      label: current.label,
      ariaLabel: `Callout type: ${current.label}`,
      icon: current.icon,
      isDropdown: true,
      hasSubmenu: true,
      hasPopupMenu: true,
    });
  }
  return { id: 'block-type', ariaLabel: 'Block type', items };
}

/**
 * Computes the context-filtered toolbar groups for the ActionBar.
 * Pure function so it can be unit-tested without a browser DOM.
 */
const HISTORY_ELIGIBLE_TARGETS = new Set<ActionBarTarget>([
  'prose',
  'heading',
  'list',
  'blockquote',
  'tableCell',
  'table',
  'code',
  'multiBlock',
]);

function maybeHistoryItem(ctx: ActionBarContext): ActionBarItem[] {
  return ctx.canShowHistory && HISTORY_ELIGIBLE_TARGETS.has(ctx.target)
    ? [{ id: 'show-history', label: 'See history', ariaLabel: 'See history', icon: 'history', iconOnly: true }]
    : [];
}

export function getActionBarGroups(ctx: ActionBarContext): ActionBarGroup[] {
  const groups: ActionBarGroup[] = [];

  if (ctx.mode === 'insert') {
    groups.push({
      id: 'block-type',
      ariaLabel: 'Add block',
      items: [
        {
          id: 'submenu:insert-block',
          label: 'Add block',
          ariaLabel: 'Add block type',
          icon: 'plus',
          isDropdown: true,
          hasSubmenu: true,
          hasPopupMenu: true,
        },
      ],
    });
    groups.push({
      id: 'review',
      ariaLabel: 'Review',
      items: [
        {
          id: 'submenu:comment',
          label: 'Comment',
          ariaLabel: 'Add comment',
          icon: 'comment',
          iconOnly: true,
          hasSubmenu: true,
        },
      ],
    });
    return groups;
  }

  if (ctx.mode === 'selection') {
    if (ctx.target === 'multiBlock') {
      const hasText = Boolean(ctx.hasTextBlocks);
      if (hasText) {
        groups.push({
          id: 'text-style',
          ariaLabel: 'Inline formatting',
          items: getInlineFormatItems(ctx.activeFormats, false, false),
        });
        groups.push(getBlockTypeGroup(ctx));
      }
      groups.push({
        id: 'review',
        ariaLabel: 'Contextual actions',
        items: [
          {
            id: 'submenu:comment',
            label: 'Comment',
            ariaLabel: 'Add comment',
            icon: 'comment',
            iconOnly: true,
            hasSubmenu: true,
          },
          { id: 'action:quote', label: 'Cite to AI', ariaLabel: 'Cite to AI', icon: 'cite', iconOnly: true, shortcut: '⌘⇧Q' },
          { id: 'action:bookmark', label: 'Bookmark', ariaLabel: 'Bookmark this selection', icon: 'bookmark', iconOnly: true },
          ...maybeHistoryItem(ctx),
        ],
      });
      groups.push({
        id: 'selection-ops',
        ariaLabel: 'Selection actions',
        items: [
          {
            id: 'selection:delete',
            label: 'Delete',
            ariaLabel: 'Delete selected content',
            icon: 'trash',
            iconOnly: true,
            danger: true,
          },
        ],
      });
      return groups;
    }

    const convertible = isConvertibleTextTarget(ctx.target);
    const isTextEditable = convertible || ctx.target === 'tableCell';

    // Selecting text means formatting it: inline formatting and review come first, block type last.
    if (ctx.target === 'code' || ctx.target === 'diagram') {
      groups.push({
        id: 'code-diagram',
        ariaLabel: 'Diagram and code actions',
        items: [
          { id: 'block:edit', label: 'Edit source', ariaLabel: 'Edit source', icon: 'edit', iconOnly: true },
          { id: 'block:delete', label: 'Delete', ariaLabel: 'Delete block', icon: 'trash', iconOnly: true, danger: true },
        ],
      });
    } else if (ctx.target === 'table') {
      groups.push({
        id: 'table-selection',
        ariaLabel: 'Table actions',
        items: [
          { id: 'table:copy-markdown', label: 'Copy table', ariaLabel: 'Copy table as Markdown', icon: 'copy', iconOnly: true },
          { id: 'block:delete', label: 'Delete table', ariaLabel: 'Delete table', icon: 'trash', iconOnly: true, danger: true },
        ],
      });
    }

    if (isTextEditable) {
      groups.push({
        id: 'text-style',
        ariaLabel: 'Inline formatting',
        items: getInlineFormatItems(ctx.activeFormats, ctx.target === 'tableCell'),
      });
    }

    if (convertible) groups.push(getBlockTypeGroup(ctx));

    groups.push({
      id: 'review',
      ariaLabel: 'Contextual actions',
      items: [
        {
          id: 'submenu:comment',
          label: 'Comment',
          ariaLabel: 'Add comment',
          icon: 'comment',
          iconOnly: true,
          hasSubmenu: true,
        },
        { id: 'action:quote', label: 'Cite to AI', ariaLabel: 'Cite to AI', icon: 'cite', iconOnly: true, shortcut: '⌘⇧Q' },
        { id: 'action:bookmark', label: 'Bookmark', ariaLabel: 'Bookmark this selection', icon: 'bookmark', iconOnly: true },
        ...maybeHistoryItem(ctx),
      ],
    });

    return groups;
  }

  // mode === 'block'
  if (ctx.target === 'table') {
    groups.push({
      id: 'table-ops',
      ariaLabel: 'Table actions',
      items: [
        { id: 'table:add-row-below', label: 'Add row', ariaLabel: 'Add table row', icon: 'row-add', iconOnly: true },
        { id: 'table:add-col-right', label: 'Add column', ariaLabel: 'Add table column', icon: 'col-add', iconOnly: true },
        { id: 'table:copy-markdown', label: 'Copy table', ariaLabel: 'Copy table as Markdown', icon: 'copy', iconOnly: true },
        {
          id: 'submenu:freeze',
          label: 'Freeze',
          ariaLabel: 'Freeze custom columns and rows',
          icon: 'pin',
          hasSubmenu: true,
        },
      ],
    });
  } else if (ctx.target === 'code' || ctx.target === 'diagram') {
    groups.push({
      id: 'diagram-ops',
      ariaLabel: 'Diagram and code actions',
      items: [{ id: 'block:edit', label: 'Edit source', ariaLabel: 'Edit source', icon: 'edit', iconOnly: true }],
    });
  } else if (isConvertibleTextTarget(ctx.target)) {
    groups.push(getBlockTypeGroup(ctx));
  }

  groups.push({
    id: 'block-ops',
    ariaLabel: 'Block actions',
    items: [
      { id: 'block:add-below', label: 'Add below', ariaLabel: 'Add below', icon: 'plus', iconOnly: true },
      { id: 'block:delete', label: 'Delete block', ariaLabel: 'Delete block', icon: 'trash', iconOnly: true, danger: true },
    ],
  });

  groups.push({
    id: 'review',
    ariaLabel: 'Contextual actions',
    items: [
      {
        id: 'submenu:comment',
        label: 'Comment',
        ariaLabel: 'Add comment',
        icon: 'comment',
        iconOnly: true,
        hasSubmenu: true,
      },
      { id: 'action:quote', label: 'Cite to AI', ariaLabel: 'Cite to AI', icon: 'cite', iconOnly: true, shortcut: '⌘⇧Q' },
      { id: 'action:bookmark', label: 'Bookmark', ariaLabel: 'Bookmark this block', icon: 'bookmark', iconOnly: true },
      ...maybeHistoryItem(ctx),
    ],
  });

  return groups;
}

export function renderItemHtml(item: ActionBarItem): string {
  const classes = ['sb-btn', 'sb-btn-compact', 'sb-actionbar-btn'];
  if (item.iconOnly) classes.push('sb-actionbar-icon-btn');
  if (item.isDropdown) classes.push('sb-actionbar-dropdown-btn');
  if (item.compactDropdown) classes.push('sb-actionbar-compact-dropdown');
  if (item.danger) classes.push('sb-btn-danger');
  const pressedAttr = item.pressed !== undefined ? ` aria-pressed="${String(item.pressed)}"` : '';
  const hasPopupAttr = item.hasSubmenu
    ? ` aria-expanded="false"${item.hasPopupMenu ? ' aria-haspopup="menu"' : ''}`
    : '';
  const formattedShortcut = item.shortcut ? formatShortcutHint(item.shortcut) : '';
  const tooltipText = formattedShortcut ? `${item.label}  ${formattedShortcut}` : item.ariaLabel;
  const shortcutAttr = formattedShortcut ? ` data-shortcut="${escapeHtml(formattedShortcut)}"` : '';
  const tipLabelAttr = ` data-tip-label="${escapeHtml(item.label)}"`;

  let content: string;
  if (item.isDropdown) {
    const leadingIcon = item.icon ? `${iconSvg(item.icon, 16)}` : '';
    const label = item.compactDropdown ? '' : `<span class="sb-actionbar-label">${escapeHtml(item.label)}</span>`;
    content = `${leadingIcon}${label}<span class="sb-actionbar-caret" aria-hidden="true">${iconSvg('chevron-down', 12)}</span>`;
  } else if (item.iconOnly && item.icon) {
    content = iconSvg(item.icon, 16);
  } else if (item.icon) {
    content = `${iconSvg(item.icon, 16)}<span class="sb-actionbar-label">${escapeHtml(item.label)}</span>`;
  } else {
    content = `<span class="sb-actionbar-badge">${escapeHtml(item.textBadge ?? item.label)}</span>`;
  }

  return `<button type="button" class="${classes.join(' ')}" data-act-id="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.ariaLabel)}" title="${escapeHtml(tooltipText)}"${tipLabelAttr}${shortcutAttr}${pressedAttr}${hasPopupAttr}>${content}</button>`;
}

/**
 * Reorders menu groups and items in-place when opening upward so the most-used
 * item (e.g. Paragraph) sits at the bottom closest to the trigger/mouse.
 */
export function reorderMenuForUpwardOpen(menuEl: HTMLElement): void {
  const children = Array.from(menuEl.children);
  if (children.length <= 1) return;
  const groups: HTMLElement[][] = [[]];
  for (const child of children) {
    if (child.tagName === 'HR') {
      groups.push([]);
    } else {
      groups[groups.length - 1].push(child as HTMLElement);
    }
  }
  const nonEmptyGroups = groups.filter((g) => g.length > 0).reverse();
  const next: HTMLElement[] = [];
  nonEmptyGroups.forEach((group, idx) => {
    if (idx > 0) {
      const sep = menuEl.ownerDocument.createElement('hr');
      sep.className = 'sb-actionbar-menu-sep';
      next.push(sep);
    }
    const labels = group.filter((el) => el.classList.contains('sb-actionbar-menu-group-label'));
    const items = group.filter((el) => !el.classList.contains('sb-actionbar-menu-group-label')).reverse();
    next.push(...labels, ...items);
  });
  menuEl.replaceChildren(...next);
}

export function computeClampedFloatingLeft(
  desiredLeft: number,
  boxWidth: number,
  viewportWidth: number,
  paneBounds?: { left: number; right: number } | null
): number {
  const hasPane = Boolean(paneBounds && paneBounds.right > paneBounds.left);
  const minLeft = hasPane ? Math.max(8, Math.round(paneBounds!.left) + 8) : 8;
  const maxRight = hasPane
    ? Math.min(viewportWidth - 8, Math.round(paneBounds!.right) - 8)
    : viewportWidth - 8;
  const maxLeft = Math.max(minLeft, maxRight - boxWidth);
  return Math.round(Math.max(minLeft, Math.min(maxLeft, desiredLeft)));
}

export function createActionBar(
  container: HTMLElement,
  callbacks: ActionBarCallbacks
): ActionBarController {
  const bar = document.createElement('div');
  bar.className = 'sb-actionbar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('focusgroup', 'toolbar wrap');
  bar.setAttribute('aria-label', 'Context actions');
  bar.hidden = true;

  const subPop = document.createElement('div');
  subPop.className = 'sb-menu sb-actionbar-popover';
  subPop.hidden = true;

  const statusEl = document.createElement('p');
  statusEl.className = 'sb-sr-only';
  statusEl.setAttribute('role', 'status');
  statusEl.setAttribute('aria-live', 'polite');

  container.append(bar, subPop, statusEl);

  let currentCtx: ActionBarContext | null = null;
  let openSubmenuId: string | null = null;
  let lastTriggerBtn: HTMLElement | null = null;
  let menuFilterQuery = '';
  let headingsExpanded = false;
  let diagramsExpanded = false;
  let openedByHover = false;
  let hoveredTrigger: HTMLElement | null = null;
  let hoveredPopover = false;
  let hoverOpenTimer: ReturnType<typeof setTimeout> | null = null;
  let hoverCloseTimer: ReturnType<typeof setTimeout> | null = null;
  // Where the bar sits relative to the text it acts on; menus open away from that text.
  let barPlacement: 'above' | 'below' = 'above';
  let floatingAnchorEl: HTMLElement | null = null;
  let floatingAnchorRect: DOMRect | null = null;
  let positionFrame: number | null = null;
  const hintPopovers: HTMLElement[] = [];
  let hintSeq = 0;

  const HOVER_OPEN_DELAY_MS = 150;
  const HOVER_CLOSE_DELAY_MS = 250;

  const supportsFocusGroup =
    typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;
  const supportsHintTooltip =
    typeof HTMLButtonElement !== 'undefined' &&
    'interestForElement' in HTMLButtonElement.prototype &&
    typeof CSS !== 'undefined' &&
    CSS.supports?.('position-area', 'block-end');

  const clearHintPopovers = () => {
    hintPopovers.forEach((tip) => tip.remove());
    hintPopovers.length = 0;
  };

  const wireHintTooltips = () => {
    clearHintPopovers();
    if (!supportsHintTooltip) return;
    bar.querySelectorAll<HTMLButtonElement>('button[data-act-id][title]').forEach((btn) => {
      if (
        !btn.classList.contains('sb-actionbar-icon-btn') &&
        !btn.classList.contains('sb-actionbar-compact-dropdown')
      ) {
        return;
      }
      const tipLabel = btn.dataset.tipLabel ?? btn.getAttribute('aria-label') ?? '';
      const shortcut = btn.dataset.shortcut ?? '';
      if (!tipLabel) return;
      const tip = document.createElement('div');
      tip.id = `sb-actionbar-tip-${++hintSeq}`;
      tip.className = 'sb-actionbar-hint';
      tip.setAttribute('popover', 'hint');
      tip.setAttribute('role', 'tooltip');
      if (shortcut) {
        tip.innerHTML = `<span>${escapeHtml(tipLabel)}</span><kbd class="sb-kbd">${escapeHtml(shortcut)}</kbd>`;
        btn.setAttribute('aria-describedby', tip.id);
      } else {
        tip.textContent = tipLabel;
      }
      btn.setAttribute('interestfor', tip.id);
      btn.removeAttribute('title');
      container.append(tip);
      hintPopovers.push(tip);
    });
  };

  const announce = (msg: string) => {
    statusEl.textContent = '';
    setTimeout(() => {
      statusEl.textContent = msg;
    }, 20);
  };

  const clearHoverTimers = () => {
    if (hoverOpenTimer !== null) {
      clearTimeout(hoverOpenTimer);
      hoverOpenTimer = null;
    }
    if (hoverCloseTimer !== null) {
      clearTimeout(hoverCloseTimer);
      hoverCloseTimer = null;
    }
  };

  const closeSubmenu = (restoreFocus = false) => {
    const prevTrigger = lastTriggerBtn;
    clearHoverTimers();
    openSubmenuId = null;
    lastTriggerBtn = null;
    menuFilterQuery = '';
    headingsExpanded = false;
    diagramsExpanded = false;
    openedByHover = false;
    hoveredPopover = false;
    subPop.hidden = true;
    subPop.innerHTML = '';
    subPop.classList.remove('sb-insert-popover');
    subPop.style.maxHeight = '';
    bar.querySelectorAll<HTMLElement>('[aria-expanded="true"]').forEach((btn) => {
      btn.setAttribute('aria-expanded', 'false');
    });
    if (restoreFocus && prevTrigger && prevTrigger.isConnected) {
      prevTrigger.focus();
    }
    if (bar.hidden) {
      setViewportListening(false);
    }
  };

  const cancelPositionFrame = () => {
    if (positionFrame !== null) {
      cancelAnimationFrame(positionFrame);
      positionFrame = null;
    }
  };

  const positionFloating = () => {
    positionFrame = null;
    if (bar.hidden && subPop.hidden) return;
    if (!bar.hidden) {
      let rect: DOMRect | null = null;
      if (floatingAnchorEl?.isConnected) {
        rect = floatingAnchorEl.getBoundingClientRect();
      } else if (currentCtx?.mode === 'selection') {
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed && sel.rangeCount > 0) {
          const selRect = sel.getRangeAt(0).getBoundingClientRect();
          if (selRect.width > 0 || selRect.height > 0) rect = selRect;
        }
      }
      if (!rect) rect = floatingAnchorRect;
      if (rect) positionFloatingBox(bar, rect);
    }
    if (!subPop.hidden && lastTriggerBtn?.isConnected) positionSubPopover(lastTriggerBtn);
  };

  const schedulePosition = () => {
    if (bar.hidden && subPop.hidden) return;
    if (positionFrame === null) positionFrame = requestAnimationFrame(positionFloating);
  };

  const onViewportChange = () => schedulePosition();
  let viewportListening = false;

  const setViewportListening = (active: boolean) => {
    if (active === viewportListening) return;
    viewportListening = active;
    if (active) {
      window.addEventListener('scroll', onViewportChange, { passive: true, capture: true });
      window.addEventListener('resize', onViewportChange, { passive: true });
    } else {
      window.removeEventListener('scroll', onViewportChange, { capture: true });
      window.removeEventListener('resize', onViewportChange);
      cancelPositionFrame();
    }
  };

  const close = () => {
    hoveredTrigger = null;
    setViewportListening(false);
    closeSubmenu(false);
    clearHintPopovers();
    bar.hidden = true;
    bar.classList.remove('open');
    floatingAnchorEl = null;
    floatingAnchorRect = null;
    currentCtx = null;
  };

  const getPaneBounds = (): { left: number; right: number } | null => {
    const pane =
      (floatingAnchorEl?.closest('.sb-doc, .sb-table-spotlight-body') as HTMLElement | null) ??
      (container.querySelector('#sb-doc, .sb-doc') as HTMLElement | null);
    if (!pane) return null;
    const r = pane.getBoundingClientRect();
    return r.width > 0 ? { left: r.left, right: r.right } : null;
  };

  const isStickyBarVisible = (el: HTMLElement): boolean => {
    if (el.hidden || el.getAttribute('aria-hidden') === 'true') return false;
    if (typeof getComputedStyle === 'function') {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      if (style.opacity !== undefined && style.opacity !== '' && Number.parseFloat(style.opacity) <= 0) {
        return false;
      }
    }
    return true;
  };

  const getStickyHeaderMinTop = (anchorEl?: HTMLElement | null, fallbackMinTop = 48): number => {
    if (typeof document === 'undefined') return fallbackMinTop;
    const dialog = anchorEl?.closest?.('dialog[open]') as HTMLElement | null;
    if (dialog) {
      const dlgHeader = dialog.querySelector('.sb-table-spotlight-header, .sb-toolbar') as HTMLElement | null;
      if (dlgHeader && isStickyBarVisible(dlgHeader)) {
        const r = dlgHeader.getBoundingClientRect();
        if (r.height > 0 && r.bottom > 0) return Math.ceil(r.bottom) + 8;
      }
      return 8;
    }
    const root = (anchorEl?.closest?.('.sb-root') as HTMLElement | null) ?? document;
    const toolbar = (root.querySelector('.sb-toolbar') ?? document.querySelector('.sb-toolbar')) as HTMLElement | null;
    const breadcrumbs = (root.querySelector('.sb-spec-path') ??
      document.querySelector('.sb-spec-path')) as HTMLElement | null;
    let maxBottom = 0;
    for (const el of [toolbar, breadcrumbs, root.querySelector<HTMLElement>('.sb-folder-pane')]) {
      if (!el || !isStickyBarVisible(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.height > 0 && r.bottom > 0) {
        maxBottom = Math.max(maxBottom, r.bottom);
      }
    }
    return maxBottom > 0 ? Math.ceil(maxBottom) + 8 : fallbackMinTop;
  };

  const positionFloatingBox = (box: HTMLElement, anchorRect: DOMRect) => {
    const boxW = box.offsetWidth || 260;
    const boxH = box.offsetHeight || 38;
    const desiredLeft = anchorRect.left + anchorRect.width / 2 - boxW / 2;
    const left = computeClampedFloatingLeft(desiredLeft, boxW, window.innerWidth, getPaneBounds());
    const minTop = getStickyHeaderMinTop(floatingAnchorEl ?? container, 48);
    const fitsAbove = anchorRect.top - boxH - 8 >= minTop;
    const rawTop = fitsAbove ? anchorRect.top - boxH - 8 : anchorRect.bottom + 8;
    const maxTop = Math.max(8, window.innerHeight - boxH - 8);
    const floorTop = fitsAbove ? 8 : Math.min(minTop, maxTop);
    barPlacement = fitsAbove ? 'above' : 'below';
    box.style.left = `${left}px`;
    box.style.top = `${Math.round(Math.max(floorTop, Math.min(maxTop, rawTop)))}px`;
  };

  const positionSubPopover = (triggerBtn: HTMLElement): boolean => {
    const tRect = triggerBtn.getBoundingClientRect();
    const paneBounds = getPaneBounds();
    const minTop = getStickyHeaderMinTop(floatingAnchorEl ?? triggerBtn, 8);
    if (subPop.classList.contains('sb-insert-popover')) {
      // Add block dropdown: open below the new line; fit the room it has and scroll the rest.
      const gap = 6;
      const roomBelow = window.innerHeight - tRect.bottom - gap - 8;
      const roomAbove = tRect.top - gap - minTop;
      const up = roomBelow < 200 && roomAbove > roomBelow;
      subPop.style.maxHeight = `${Math.round(Math.min(360, Math.max(120, up ? roomAbove : roomBelow)))}px`;
      const w = subPop.offsetWidth || 300;
      const h = subPop.offsetHeight || 200;
      subPop.classList.toggle('is-open-up', up);
      subPop.style.left = `${computeClampedFloatingLeft(tRect.left, w, window.innerWidth, paneBounds)}px`;
      subPop.style.top = `${Math.round(up ? Math.max(minTop, tRect.top - gap - h) : tRect.bottom + gap)}px`;
      return up;
    }
    const pW = subPop.offsetWidth || 220;
    const pH = subPop.offsetHeight || 120;
    const left = computeClampedFloatingLeft(tRect.left, pW, window.innerWidth, paneBounds);
    // Open away from the text: upward when the bar is above it, downward when below.
    // Flip only when the preferred side has no room.
    const fitsBelow = tRect.bottom + 6 + pH <= window.innerHeight - 8;
    const fitsAbove = tRect.top - pH - 6 >= minTop;
    const openUp = barPlacement === 'above' ? fitsAbove || !fitsBelow : !fitsBelow && fitsAbove;
    subPop.classList.toggle('is-open-up', openUp);
    if (openUp) {
      const menuEl = subPop.querySelector('.sb-actionbar-menu') as HTMLElement | null;
      if (menuEl && menuEl.dataset.orderedUp !== 'true') {
        reorderMenuForUpwardOpen(menuEl);
        menuEl.dataset.orderedUp = 'true';
      }
    } else {
      const menuEl = subPop.querySelector('.sb-actionbar-menu') as HTMLElement | null;
      if (menuEl?.dataset.orderedUp === 'true') {
        reorderMenuForUpwardOpen(menuEl);
        menuEl.dataset.orderedUp = 'false';
      }
    }
    const maxTop = Math.max(8, window.innerHeight - pH - 8);
    const top = openUp
      ? Math.max(Math.min(minTop, maxTop), tRect.top - pH - 6)
      : Math.min(tRect.bottom + 6, maxTop);
    subPop.style.left = `${Math.round(left)}px`;
    subPop.style.top = `${Math.round(top)}px`;
    return openUp;
  };

  const syncRovingTabindex = () => {
    if (supportsFocusGroup) return;
    const items = Array.from(bar.querySelectorAll<HTMLButtonElement>('button[data-act-id]'));
    items.forEach((b, i) => {
      b.tabIndex = i === 0 ? 0 : -1;
    });
  };

  const isMenuPopup = (submenuId: string | null): boolean =>
    submenuId === 'submenu:callout-type' ||
    (submenuId !== null && BLOCK_MENU_IDS.has(submenuId));

  const scheduleHoverClose = () => {
    if (!openedByHover || subPop.hidden || !isMenuPopup(openSubmenuId)) return;
    if (hoveredTrigger !== null || hoveredPopover) return;
    if (hoverCloseTimer !== null) clearTimeout(hoverCloseTimer);
    hoverCloseTimer = setTimeout(() => {
      hoverCloseTimer = null;
      if (!openedByHover || subPop.hidden || !isMenuPopup(openSubmenuId)) return;
      if (hoveredTrigger !== null || hoveredPopover) return;
      closeSubmenu(false);
    }, HOVER_CLOSE_DELAY_MS);
  };

  subPop.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch') return;
    hoveredPopover = true;
    if (hoverCloseTimer !== null) {
      clearTimeout(hoverCloseTimer);
      hoverCloseTimer = null;
    }
  });

  subPop.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'touch') return;
    hoveredPopover = false;
    scheduleHoverClose();
  });

  const renderBar = (ctx: ActionBarContext) => {
    hoveredTrigger = null;
    const groups = getActionBarGroups(ctx);
    const parts: string[] = [];
    groups.forEach((g, idx) => {
      if (idx > 0) {
        parts.push('<span class="sb-actionbar-sep" role="separator" aria-orientation="vertical"></span>');
      }
      parts.push(
        `<div class="sb-actionbar-group" role="group" aria-label="${escapeHtml(g.ariaLabel)}">${g.items
          .map(renderItemHtml)
          .join('')}</div>`
      );
    });
    bar.innerHTML = parts.join('');
    syncRovingTabindex();
    wireHintTooltips();

    bar.querySelectorAll<HTMLElement>('button[aria-haspopup="menu"]').forEach((btn) => {
      btn.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'touch' || bar.hidden) return;
        // Keep input forms (Comment, Freeze) click-only so typing is never discarded on hover.
        if (!subPop.hidden && !isMenuPopup(openSubmenuId)) return;

        hoveredTrigger = btn;
        clearHoverTimers();

        const actId = btn.dataset.actId ?? '';
        if (!actId) return;
        if (!subPop.hidden && openSubmenuId === actId) return;

        if (!subPop.hidden && isMenuPopup(openSubmenuId)) {
          openSubmenu(actId, btn, false, true);
          return;
        }

        hoverOpenTimer = setTimeout(() => {
          hoverOpenTimer = null;
          if (bar.hidden || !btn.isConnected || hoveredTrigger !== btn) return;
          if (!subPop.hidden && !isMenuPopup(openSubmenuId)) return;
          openSubmenu(actId, btn, false, true);
        }, HOVER_OPEN_DELAY_MS);
      });

      btn.addEventListener('pointerleave', (e) => {
        if (e.pointerType === 'touch') return;
        if (hoveredTrigger === btn) {
          hoveredTrigger = null;
        }
        if (hoverOpenTimer !== null) {
          clearTimeout(hoverOpenTimer);
          hoverOpenTimer = null;
        }
        scheduleHoverClose();
      });
    });
  };

  const wireMenuKeyboardNav = (menuEl: HTMLElement) => {
    if (supportsFocusGroup) return;
    const getItems = () =>
      Array.from(
        menuEl.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
      ).filter((el) => el.offsetParent !== null || !el.closest('[hidden]'));

    getItems().forEach((item) => {
      item.setAttribute('role', 'menuitem');
      item.tabIndex = -1;
    });

    menuEl.addEventListener('keydown', (e) => {
      const items = getItems();
      if (items.length === 0) return;
      const curIdx = items.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        items[(curIdx + 1 + items.length) % items.length].focus();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        items[(curIdx - 1 + items.length) % items.length].focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        items[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        items[items.length - 1].focus();
      } else if (e.key === 'Tab') {
        closeSubmenu(false);
      }
    });
  };

  const isActiveBlockChoice = (kind: ConvertSyntaxKind, ctx: ActionBarContext | null): boolean => {
    if (!ctx) return false;
    if (kind === 'paragraph') return ctx.target === 'prose';
    if (kind.startsWith('heading')) {
      const depth = Number(kind.slice(7));
      return ctx.target === 'heading' && (ctx.headingDepth ?? 1) === depth;
    }
    if (kind === 'bulletList') return ctx.target === 'list' && (ctx.listKind ?? 'ul') === 'ul';
    if (kind === 'orderedList') return ctx.target === 'list' && ctx.listKind === 'ol';
    if (kind === 'taskList') return ctx.target === 'list' && ctx.listKind === 'task';
    if (kind === 'blockquote') return ctx.target === 'blockquote' && !ctx.alertKind;
    if (kind.startsWith('alert')) {
      return ctx.target === 'blockquote' && ctx.alertKind === kind.slice(5).toUpperCase();
    }
    if (kind === 'code') return ctx.target === 'code';
    if (kind === 'mermaid') return ctx.target === 'diagram';
    return false;
  };

  const BLOCK_MENU_IDS = new Set([
    'submenu:insert-block',
    'submenu:block-type',
    'submenu:list-type',
    'submenu:block-kind',
  ]);

  const renderBlockMenu = (submenuId: string, triggerBtn: HTMLElement, autoFocus: boolean) => {
    const hasFilter = Boolean(menuFilterQuery.trim());
    const {
      isInsert,
      showAll,
      textAndHeadings,
      showMoreHeadings,
      lists,
      blocks,
    } = getVisibleBlockMenuSections(submenuId, currentCtx, menuFilterQuery, headingsExpanded);
    const diagramMatches = isInsert && hasFilter ? filterDiagramMenuChoices(menuFilterQuery) : [];

    const renderDiagramChoiceBtn = (choice: DiagramPickerChoice, label: string) => {
      const icon: IconName = choice === 'other-mermaid' ? 'code' : 'diagram';
      const otherCls = choice === 'other-mermaid' ? ' is-other' : '';
      return `<button type="button" class="sb-btn sb-btn-compact sb-actionbar-menu-item sb-insert-diagram-choice${otherCls}" data-diagram-choice="${choice}"><span class="sb-actionbar-menu-icon">${iconSvg(icon, 16)}</span><span class="sb-actionbar-menu-label">${escapeHtml(label)}</span></button>`;
    };

    const renderMenuBtn = (item: BlockMenuOption) => {
      if (isInsert && item.kind === 'mermaid') {
        const chevron = iconSvg(diagramsExpanded ? 'chevron-down' : 'chevron-right', 14);
        const toggle = `<button type="button" class="sb-btn sb-btn-compact sb-actionbar-menu-item sb-insert-diagram-toggle" data-menu-toggle="diagrams" aria-expanded="${diagramsExpanded}"><span class="sb-actionbar-menu-icon">${iconSvg('diagram', 16)}</span><span class="sb-actionbar-menu-label">${escapeHtml(item.label)}</span><span class="sb-insert-diagram-chevron">${chevron}</span></button>`;
        if (!diagramsExpanded) return toggle;
        const visualBtns = DIAGRAM_MENU_CHOICES.slice(0, 7).map((c) => renderDiagramChoiceBtn(c.choice, c.label)).join('');
        const other = DIAGRAM_MENU_CHOICES[7];
        return `${toggle}<div class="sb-insert-diagram-sub" role="presentation"><div class="sb-insert-diagram-grid" role="presentation">${visualBtns}</div>${other ? renderDiagramChoiceBtn(other.choice, other.label) : ''}</div>`;
      }
      const active =
        !isInsert &&
        (item.kind === 'alertNote'
          ? Boolean(currentCtx?.alertKind)
          : isActiveBlockChoice(item.kind as ConvertSyntaxKind, currentCtx));
      const leading = `<span class="sb-actionbar-menu-icon">${item.icon ? iconSvg(item.icon, 16) : ''}</span>`;
      const check = active ? `<span class="sb-actionbar-menu-check">${iconSvg('check', 14)}</span>` : '';
      return `<button type="button" class="sb-btn sb-btn-compact sb-actionbar-menu-item${active ? ' is-active' : ''}" data-sub-kind="${item.kind}"${active ? ' aria-current="true"' : ''}>${leading}<span class="sb-actionbar-menu-label">${escapeHtml(item.label)}</span>${check}</button>`;
    };

    // Add block dropdown: text styles as one row of icon tiles, lists and blocks as two-column grids.
    const renderTile = (item: BlockMenuOption) =>
      `<button type="button" class="sb-btn sb-btn-compact sb-insert-tile" data-sub-kind="${item.kind}" aria-label="${escapeHtml(item.label)}" title="${escapeHtml(item.label)}">${item.icon ? iconSvg(item.icon, 18) : ''}</button>`;

    const sections: string[] = [];
    const addSection = (label: string, items: BlockMenuOption[], includeMoreHeadings = false, asTiles = false, extraHtml = '') => {
      if (items.length === 0 && !includeMoreHeadings && !extraHtml) return;
      if (sections.length > 0) sections.push('<hr class="sb-actionbar-menu-sep" />');
      if (showAll) {
        sections.push(`<div class="sb-actionbar-menu-group-label" role="presentation">${label}</div>`);
      }
      if (isInsert) {
        const cls = asTiles ? 'sb-insert-tiles' : 'sb-insert-grid';
        sections.push(`<div class="${cls}" role="presentation">${items.map(asTiles ? renderTile : renderMenuBtn).join('')}${extraHtml}</div>`);
        return;
      }
      sections.push(items.map(renderMenuBtn).join(''));
      if (includeMoreHeadings) {
        sections.push(
          `<button type="button" class="sb-btn sb-btn-compact sb-actionbar-menu-item sb-actionbar-menu-more" data-menu-more="headings"><span class="sb-actionbar-menu-icon">${iconSvg('chevron-right', 16)}</span><span class="sb-actionbar-menu-label">More headings</span></button>`
        );
      }
    };
    const visibleBlocks = isInsert && hasFilter ? blocks.filter((b) => b.kind !== 'mermaid') : blocks;
    const diagramHtml = diagramMatches.map((c) => renderDiagramChoiceBtn(c.choice, c.label)).join('');
    addSection(isInsert ? 'Text' : 'Text &amp; Headings', textAndHeadings, showMoreHeadings, isInsert);
    addSection('Lists', lists);
    addSection('Blocks', visibleBlocks, false, false, diagramHtml);

    if (sections.length === 0) {
      sections.push('<div class="sb-actionbar-menu-empty" role="presentation">No matching blocks</div>');
    }

    const menuLabel = isInsert ? 'Add block' : (triggerBtn.getAttribute('aria-label') ?? 'Block type');
    subPop.classList.toggle('sb-insert-popover', isInsert);
    subPop.innerHTML = `
      <div class="sb-actionbar-menu${isInsert ? ' sb-insert-menu' : ''}" focusgroup="menu nomemory"${supportsFocusGroup ? '' : ' role="menu"'} aria-label="${escapeHtml(menuLabel)}">
        ${sections.join('')}
      </div>
    `;

    const menuEl = subPop.querySelector('.sb-actionbar-menu') as HTMLElement;
    wireMenuKeyboardNav(menuEl);
    subPop.hidden = false;
    const openUp = positionSubPopover(triggerBtn);

    subPop.querySelector<HTMLButtonElement>('[data-menu-more="headings"]')?.addEventListener('click', () => {
      headingsExpanded = true;
      renderBlockMenu(submenuId, triggerBtn, false);
      subPop.querySelector<HTMLButtonElement>('[data-sub-kind="heading4"]')?.focus();
    });

    subPop.querySelector<HTMLButtonElement>('[data-menu-toggle="diagrams"]')?.addEventListener('click', () => {
      diagramsExpanded = !diagramsExpanded;
      renderBlockMenu(submenuId, triggerBtn, false);
      if (diagramsExpanded) subPop.querySelector('.sb-actionbar-diagram-sub')?.scrollIntoView({ block: 'nearest' });
      subPop.querySelector<HTMLButtonElement>(diagramsExpanded ? '[data-diagram-choice]' : '[data-menu-toggle="diagrams"]')?.focus({ preventScroll: true });
    });

    subPop.querySelectorAll<HTMLButtonElement>('[data-diagram-choice]').forEach((b) => {
      b.addEventListener('click', () => {
        const choice = b.dataset.diagramChoice as DiagramPickerChoice;
        if (callbacks.onInsertDiagram) callbacks.onInsertDiagram(choice);
        else callbacks.onInsertSyntax('mermaid');
        close();
      });
    });

    subPop.querySelectorAll<HTMLButtonElement>('[data-sub-kind]').forEach((b) => {
      b.addEventListener('click', () => {
        const kind = b.dataset.subKind as InsertSyntaxKind | ConvertSyntaxKind;
        // Picking the active list type again turns the list back into plain text.
        const toggleOff =
          !isInsert && submenuId === 'submenu:list-type' && b.classList.contains('is-active');
        if (isInsert) callbacks.onInsertSyntax(kind as InsertSyntaxKind);
        else callbacks.onConvertSyntax(toggleOff ? 'paragraph' : (kind as ConvertSyntaxKind));
        close();
      });
    });

    if (autoFocus) {
      const btns = menuEl.querySelectorAll<HTMLButtonElement>('button');
      (openUp ? btns[btns.length - 1] : btns[0])?.focus();
    }
  };

  const renderCalloutTypeMenu = (triggerBtn: HTMLElement, autoFocus = true) => {
    const current = getCalloutKindInfo(currentCtx?.alertKind).kind;
    subPop.innerHTML = `<div class="sb-actionbar-menu" focusgroup="menu nomemory"${supportsFocusGroup ? '' : ' role="menu"'} aria-label="Callout type">${CALLOUT_KINDS.map((c) => {
      const active = c.kind === current;
      return `<button type="button" class="sb-btn sb-btn-compact sb-actionbar-menu-item sb-callout-choice${active ? ' is-active' : ''}" data-callout-kind="${c.kind}" data-alert="${c.label.toLowerCase()}"${active ? ' aria-current="true"' : ''}><span class="sb-actionbar-menu-icon">${iconSvg(c.icon, 16)}</span><span class="sb-actionbar-menu-label">${c.label}</span>${active ? `<span class="sb-actionbar-menu-check">${iconSvg('check', 14)}</span>` : ''}</button>`;
    }).join('')}</div>`;
    const menuEl = subPop.querySelector('.sb-actionbar-menu') as HTMLElement;
    wireMenuKeyboardNav(menuEl);
    subPop.hidden = false;
    positionSubPopover(triggerBtn);
    subPop.querySelectorAll<HTMLButtonElement>('[data-callout-kind]').forEach((b) => {
      b.addEventListener('click', () => {
        const kind = b.dataset.calloutKind as CalloutKind;
        callbacks.onConvertSyntax(kind);
        close();
      });
    });
    if (autoFocus) {
      (menuEl.querySelector('.is-active, button') as HTMLButtonElement | null)?.focus();
    }
  };

  const openSubmenu = (
    submenuId: string,
    triggerBtn: HTMLElement,
    autoFocus = true,
    fromHover = false
  ) => {
    if (openSubmenuId === submenuId && !subPop.hidden) {
      if (fromHover) {
        return;
      }
      if (openedByHover) {
        // Clicking a hover-opened menu's trigger pins it open instead of toggling it shut.
        openedByHover = false;
        if (hoverCloseTimer !== null) {
          clearTimeout(hoverCloseTimer);
          hoverCloseTimer = null;
        }
        return;
      }
      closeSubmenu(true);
      return;
    }
    const preservedFilter = menuFilterQuery;
    closeSubmenu(false);
    menuFilterQuery = preservedFilter;
    openSubmenuId = submenuId;
    lastTriggerBtn = triggerBtn;
    openedByHover = fromHover;
    triggerBtn.setAttribute('aria-expanded', 'true');

    if (BLOCK_MENU_IDS.has(submenuId)) {
      renderBlockMenu(submenuId, triggerBtn, autoFocus);
      return;
    }

    if (submenuId === 'submenu:callout-type') {
      renderCalloutTypeMenu(triggerBtn, autoFocus);
      return;
    }

    if (submenuId === 'submenu:freeze') {
      const cols = Math.max(1, currentCtx?.freezeCols ?? 1);
      const rows = Math.max(1, currentCtx?.freezeRows ?? 1);
      const maxCols = Math.max(1, currentCtx?.maxCols ?? 12);
      const maxRows = Math.max(1, currentCtx?.maxRows ?? 12);
      subPop.innerHTML = `
        <form class="sb-actionbar-form" id="sb-freeze-form">
          <label class="sb-actionbar-field">
            <span>Freeze columns</span>
            <input type="number" min="1" max="${maxCols}" value="${cols}" id="sb-freeze-cols-input" />
          </label>
          <label class="sb-actionbar-field">
            <span>Freeze rows</span>
            <input type="number" min="1" max="${maxRows}" value="${rows}" id="sb-freeze-rows-input" />
          </label>
          <div class="sb-actionbar-form-actions">
            <button type="submit" class="sb-btn sb-btn-compact primary">Apply</button>
            <button type="button" class="sb-btn sb-btn-compact" data-freeze-cancel>Cancel</button>
          </div>
        </form>
      `;
      subPop.hidden = false;
      positionSubPopover(triggerBtn);
      const colsInput = subPop.querySelector('#sb-freeze-cols-input') as HTMLInputElement;
      const rowsInput = subPop.querySelector('#sb-freeze-rows-input') as HTMLInputElement;
      subPop.querySelector('[data-freeze-cancel]')?.addEventListener('click', () => closeSubmenu(true));
      subPop.querySelector('#sb-freeze-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const nextCols = Math.max(1, Math.min(maxCols, Number(colsInput.value) || 1));
        const nextRows = Math.max(1, Math.min(maxRows, Number(rowsInput.value) || 1));
        close();
        callbacks.onFreezeTable(nextCols, nextRows);
      });
      colsInput.focus();
      return;
    }

    if (submenuId === 'submenu:comment') {
      subPop.innerHTML = `
        <form class="sb-actionbar-form" id="sb-comment-form">
          <label class="sb-actionbar-field">
            <span>Add comment</span>
            <textarea rows="2" placeholder="Write review note..." title="Enter to add · Shift+Enter or Alt+Enter for a new line" id="sb-comment-input"></textarea>
          </label>
          <div class="sb-actionbar-form-actions">
            <button type="submit" class="sb-btn sb-btn-compact primary">Add</button>
            <button type="button" class="sb-btn sb-btn-compact" data-comment-cancel>Cancel</button>
          </div>
        </form>
      `;
      subPop.hidden = false;
      positionSubPopover(triggerBtn);
      const input = subPop.querySelector('#sb-comment-input') as HTMLTextAreaElement;
      input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        e.preventDefault();
        if (e.shiftKey || e.altKey) {
          // Alt+Enter does nothing by default in a text box, so add the line break by hand.
          input.setRangeText('\n', input.selectionStart, input.selectionEnd, 'end');
        } else {
          (subPop.querySelector('#sb-comment-form') as HTMLFormElement).requestSubmit();
        }
      });
      subPop.querySelector('[data-comment-cancel]')?.addEventListener('click', () => closeSubmenu(true));
      subPop.querySelector('#sb-comment-form')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        close();
        callbacks.onAddComment(text);
      });
      input.focus();
    }
  };

  bar.addEventListener('mousedown', (e) => {
    // Keep text selection alive when clicking toolbar buttons in selection mode
    const targetEl = e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement ?? null;
    if (targetEl && !targetEl.closest('input, textarea, select')) {
      e.preventDefault();
    }
  });

  subPop.addEventListener('mousedown', (e) => {
    // Keep text selection alive when clicking submenu items in selection mode (allow inputs to focus).
    const targetEl = e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement ?? null;
    if (targetEl && !targetEl.closest('input, textarea, select, button[type="submit"]')) {
      e.preventDefault();
    }
  });

  if (!supportsFocusGroup) {
    bar.addEventListener('focusin', (e) => {
      const target = (e.target as HTMLElement).closest('button[data-act-id]') as HTMLButtonElement | null;
      if (!target) return;
      bar.querySelectorAll<HTMLButtonElement>('button[data-act-id]').forEach((b) => {
        b.tabIndex = b === target ? 0 : -1;
      });
    });
    bar.addEventListener('keydown', (e) => {
      const items = Array.from(bar.querySelectorAll<HTMLButtonElement>('button[data-act-id]'));
      if (items.length === 0) return;
      const curIdx = items.indexOf(document.activeElement as HTMLButtonElement);
      if (curIdx < 0) return;
      const rtl = getComputedStyle(bar).direction === 'rtl';
      let nextIdx: number | null = null;
      if (e.key === 'ArrowRight') nextIdx = (curIdx + (rtl ? -1 : 1) + items.length) % items.length;
      else if (e.key === 'ArrowLeft') nextIdx = (curIdx + (rtl ? 1 : -1) + items.length) % items.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = items.length - 1;
      if (nextIdx !== null) {
        e.preventDefault();
        items[nextIdx].focus();
      }
    });
  }

  bar.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button[data-act-id]') as HTMLButtonElement | null;
    if (!btn || btn.getAttribute('aria-disabled') === 'true') return;
    const actId = btn.dataset.actId ?? '';

    if (actId.startsWith('submenu:')) {
      openSubmenu(actId, btn);
      return;
    }

    if (actId.startsWith('fmt:')) {
      if (actId === 'fmt:clear') {
        callbacks.onClearFormatting?.();
        announce('Formatting cleared');
        close();
        return;
      }
      const cmd = actId.slice(4) as InlineFormatCommand;
      if (cmd === 'link') {
        // Keep bar open or let link popover anchor to btn; callback handles closing
        callbacks.onInlineFormat(cmd, btn);
        return;
      }
      callbacks.onInlineFormat(cmd, btn);
      close();
      return;
    }

    if (actId.startsWith('insert:')) {
      const kind = actId.slice(7) as InsertSyntaxKind;
      close();
      callbacks.onInsertSyntax(kind);
      return;
    }

    if (actId.startsWith('convert:')) {
      const kind = actId.slice(8) as ConvertSyntaxKind;
      close();
      callbacks.onConvertSyntax(kind);
      return;
    }

    if (actId.startsWith('table:')) {
      const action = actId.slice(6) as TableQuickAction;
      close();
      callbacks.onTableAction(action);
      return;
    }

    if (actId === 'action:quote') {
      close();
      callbacks.onQuoteToChat();
      return;
    }

    if (actId === 'action:bookmark') {
      close();
      callbacks.onBookmark?.();
      return;
    }

    if (actId === 'show-history') {
      close();
      callbacks.onShowHistory?.();
      return;
    }

    if (actId === 'block:edit') {
      close();
      callbacks.onEditBlock();
      return;
    }

    if (actId === 'block:delete') {
      close();
      callbacks.onDeleteBlock();
      return;
    }

    if (actId === 'selection:delete') {
      close();
      (callbacks.onDeleteSelection ?? callbacks.onDeleteBlock)();
      return;
    }

    if (actId === 'block:add-below') {
      const anchor = currentCtx?.anchorEl ?? btn;
      close();
      callbacks.onOpenInsertBelow(anchor);
    }
  });

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && (!bar.hidden || !subPop.hidden)) {
      if (!subPop.hidden) {
        e.stopPropagation();
        closeSubmenu(true);
      } else {
        close();
      }
    }
  };
  document.addEventListener('keydown', onKeyDown);

  return {
    element: bar,
    openAtRect: (rect, ctx) => {
      closeSubmenu(false);
      currentCtx = ctx;
      floatingAnchorEl = ctx.anchorEl ?? null;
      floatingAnchorRect = rect;
      renderBar(ctx);
      bar.hidden = false;
      bar.classList.add('open');
      positionFloatingBox(bar, rect);
      setViewportListening(true);
    },
    openAtElement: (el, ctx, opts) => {
      closeSubmenu(false);
      currentCtx = { ...ctx, anchorEl: el };
      floatingAnchorEl = el;
      floatingAnchorRect = null;
      renderBar(currentCtx);
      bar.hidden = false;
      bar.classList.add('open');
      positionFloatingBox(bar, el.getBoundingClientRect());
      setViewportListening(true);
      if (opts?.filterQuery !== undefined) {
        menuFilterQuery = opts.filterQuery;
        const submenuId = ctx.mode === 'insert' ? 'submenu:insert-block' : 'submenu:block-type';
        const triggerBtn = bar.querySelector(`[data-act-id="${submenuId}"]`) as HTMLElement | null;
        if (triggerBtn) {
          openSubmenu(submenuId, triggerBtn, false);
        }
      }
    },
    openCommentAtElement: (el, ctx) => {
      closeSubmenu(false);
      currentCtx = { ...ctx, anchorEl: el };
      floatingAnchorEl = el;
      floatingAnchorRect = null;
      renderBar(currentCtx);
      bar.hidden = false;
      bar.classList.add('open');
      positionFloatingBox(bar, el.getBoundingClientRect());
      setViewportListening(true);
      const commentBtn = bar.querySelector('[data-act-id="submenu:comment"]') as HTMLElement | null;
      if (commentBtn) {
        openSubmenu('submenu:comment', commentBtn);
      }
    },
    openInsertMenu: (anchorEl) => {
      close();
      currentCtx = { mode: 'insert', target: 'empty', anchorEl };
      floatingAnchorEl = anchorEl;
      floatingAnchorRect = null;
      barPlacement = 'below';
      openSubmenu('submenu:insert-block', anchorEl, false);
      setViewportListening(true);
    },
    setMenuFilter: (query) => {
      menuFilterQuery = query;
      if (
        !subPop.hidden &&
        openSubmenuId !== null &&
        BLOCK_MENU_IDS.has(openSubmenuId) &&
        lastTriggerBtn
      ) {
        renderBlockMenu(openSubmenuId, lastTriggerBtn, false);
      }
    },
    isMenuOpen: () => !subPop.hidden && openSubmenuId !== null,
    focusMenu: () => {
      const first = subPop.hidden ? null : subPop.querySelector<HTMLButtonElement>('button:not(:disabled)');
      first?.focus();
      return Boolean(first);
    },
    pickFirstMenuItem: () => {
      const first = subPop.hidden
        ? null
        : subPop.querySelector<HTMLButtonElement>('button[data-sub-kind], button[data-diagram-choice]');
      first?.click();
      return Boolean(first);
    },
    close,
    isOpen: () => !bar.hidden || !subPop.hidden,
    getMode: () => (bar.hidden && subPop.hidden ? null : currentCtx?.mode ?? null),
    contains: (node) => Boolean(node && (bar.contains(node) || subPop.contains(node))),
    destroy: () => {
      hoveredTrigger = null;
      setViewportListening(false);
      clearHoverTimers();
      document.removeEventListener('keydown', onKeyDown);
      clearHintPopovers();
      bar.remove();
      subPop.remove();
      statusEl.remove();
    },
  };
}
