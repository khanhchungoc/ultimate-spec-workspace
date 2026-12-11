import { EXPORT_PAYLOAD_SCRIPT_ID } from './exportTypes.ts';

/**
 * Self-contained browser runtime embedded into exported HTML files.
 * Strictly view-only for document content; supports interactive diagrams,
 * adding/replying/resolving comments, and Save-as-new-HTML with reviewer name + timestamp.
 */
export function buildExportViewerScript(): string {
  return `(function () {
  'use strict';

  var PAYLOAD_ID = ${JSON.stringify(EXPORT_PAYLOAD_SCRIPT_ID)};
  var STORAGE_KEY = 'sb_export_reviewer_name';
  var dataEl = document.getElementById(PAYLOAD_ID);
  if (!dataEl) return;

  var state;
  try {
    state = JSON.parse(dataEl.textContent || '{}');
  } catch (err) {
    return;
  }
  if (!Array.isArray(state.comments)) state.comments = [];

  var sessionNewCommentIds = new Set();
  var sessionNewReplyKeys = new Set();
  var pendingComposer = null;
  var resolvedOpen = false;
  var lastSavedName = '';
  try {
    lastSavedName = sessionStorage.getItem(STORAGE_KEY) || localStorage.getItem(STORAGE_KEY) || '';
  } catch (e) {}

  var shellEl = document.getElementById('sb-exp-shell');
  var articleEl = document.getElementById('sb-exp-article');
  var sidebarBody = document.getElementById('sb-exp-sidebar-body');
  var countBadge = document.getElementById('sb-exp-comment-count');
  var toggleCommentsBtn = document.getElementById('sb-exp-toggle-comments');
  var saveBtn = document.getElementById('sb-exp-save-btn');
  var selPopBtn = document.getElementById('sb-exp-selection-pop');
  var tablePopEl = document.getElementById('sb-exp-table-pop');
  var saveDialog = document.getElementById('sb-exp-save-dialog');
  var saveForm = document.getElementById('sb-exp-save-form');
  var nameInput = document.getElementById('sb-exp-reviewer-name');
  var nameError = document.getElementById('sb-exp-name-error');
  var filenamePreview = document.getElementById('sb-exp-filename-preview');
  var toastEl = document.getElementById('sb-exp-toast');

  function makeCommentId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return 'c-' + window.crypto.randomUUID();
    }
    return 'c-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function sanitizeSegment(input, fallback) {
    var cleaned = String(input || '')
      .trim()
      .replace(/[<>:"/\\\\|?*\\u0000-\\u001f]+/g, '')
      .replace(/\\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[.-]+|[.-]+$/g, '');
    return cleaned.slice(0, 60) || fallback;
  }

  function formatStamp(d) {
    function pad(n) { return String(n).padStart(2, '0'); }
    return (
      d.getFullYear() +
      pad(d.getMonth() + 1) +
      pad(d.getDate()) +
      '-' +
      pad(d.getHours()) +
      pad(d.getMinutes())
    );
  }

  function buildFilename(reviewerName, now) {
    var base = sanitizeSegment(state.sourceFileName || 'document', 'document');
    var user = sanitizeSegment(reviewerName, 'reviewer');
    return base + '-' + user + '-' + formatStamp(now || new Date()) + '.html';
  }

  function escapeJsonForScript(json) {
    return json
      .replace(/<\\//g, '<\\\\/')
      .replace(/<!--/g, '<\\\\!--')
      .replace(/\\u2028/g, '\\\\u2028')
      .replace(/\\u2029/g, '\\\\u2029');
  }

  var toastTimer = null;
  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.hidden = true;
    }, 3200);
  }

  function findBlockEl(comment) {
    if (typeof comment.anchorBlockIndex === 'number') {
      var byIdx = articleEl.querySelector('[data-exp-block-idx="' + comment.anchorBlockIndex + '"]');
      if (byIdx) return byIdx;
    }
    return null;
  }

  function getTableRowByIndex(blockEl, rowIdx) {
    if (!blockEl || typeof rowIdx !== 'number') return null;
    var table = blockEl.querySelector('table');
    if (!table) return null;
    if (rowIdx === 0) {
      return table.querySelector('thead tr');
    }
    var bodyRows = table.querySelectorAll('tbody tr');
    return bodyRows[rowIdx - 1] || null;
  }

  function findCommentTargetEl(comment) {
    var blockEl = findBlockEl(comment);
    if (!blockEl) return null;
    var t = comment.target;
    if (t && (t.kind === 'tableCell' || t.kind === 'tableRow') && typeof t.row === 'number') {
      var tr = getTableRowByIndex(blockEl, t.row);
      if (tr) {
        if (t.kind === 'tableCell' && typeof t.col === 'number' && t.col >= 1) {
          var cells = tr.querySelectorAll('th, td');
          if (cells[t.col - 1]) return cells[t.col - 1];
        }
        return tr;
      }
    }
    return blockEl;
  }

  function jumpToComment(comment) {
    var el = findCommentTargetEl(comment);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    el.classList.add('is-flash');
    setTimeout(function () { el.classList.remove('is-flash'); }, 1200);
  }

  function syncBlockHighlights() {
    var blocks = articleEl.querySelectorAll('.sb-exp-block');
    for (var i = 0; i < blocks.length; i++) {
      blocks[i].classList.remove('is-commented');
    }
    var rows = articleEl.querySelectorAll('tr.sb-exp-commented-row');
    for (var r = 0; r < rows.length; r++) {
      rows[r].classList.remove('sb-exp-commented-row');
    }
    var cells = articleEl.querySelectorAll('.sb-exp-commented-cell');
    for (var cIdx = 0; cIdx < cells.length; cIdx++) {
      cells[cIdx].classList.remove('sb-exp-commented-cell');
    }
    for (var j = 0; j < state.comments.length; j++) {
      var c = state.comments[j];
      if (c.status === 'resolved') continue;
      var blockEl = findBlockEl(c);
      if (blockEl) blockEl.classList.add('is-commented');
      var t = c.target;
      if (blockEl && t && (t.kind === 'tableCell' || t.kind === 'tableRow') && typeof t.row === 'number') {
        var tr = getTableRowByIndex(blockEl, t.row);
        if (tr) {
          if (t.kind === 'tableCell' && typeof t.col === 'number' && t.col >= 1) {
            var trCells = tr.querySelectorAll('th, td');
            if (trCells[t.col - 1]) trCells[t.col - 1].classList.add('sb-exp-commented-cell');
          } else {
            tr.classList.add('sb-exp-commented-row');
          }
        }
      }
    }
  }

  function openCommentsPanel() {
    if (shellEl) shellEl.classList.remove('is-comments-hidden');
    if (toggleCommentsBtn) toggleCommentsBtn.setAttribute('aria-expanded', 'true');
  }

  function renderComposer() {
    if (!pendingComposer) return null;
    var box = document.createElement('div');
    box.className = 'sb-exp-composer';

    var label = document.createElement('div');
    label.className = 'sb-exp-comment-meta';
    label.textContent = pendingComposer.preview || 'New comment';
    box.appendChild(label);

    var ta = document.createElement('textarea');
    ta.className = 'sb-exp-textarea';
    ta.placeholder = 'Write a comment...';
    ta.setAttribute('aria-label', 'New comment text');
    box.appendChild(ta);

    var row = document.createElement('div');
    row.className = 'sb-exp-comment-actions';

    var addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'sb-exp-btn sb-exp-btn-sm is-primary';
    addBtn.textContent = 'Add comment';
    addBtn.addEventListener('click', function () {
      var text = ta.value.trim();
      if (!text) {
        ta.focus();
        return;
      }
      var id = makeCommentId();
      var item = {
        id: id,
        status: 'open',
        text: text,
        replies: [],
        target: pendingComposer.target,
        anchorBlockIndex: pendingComposer.anchorBlockIndex,
        anchorHeading: pendingComposer.anchorHeading,
        anchorSnippet: pendingComposer.anchorSnippet,
        anchorBlockType: pendingComposer.anchorBlockType
      };
      state.comments.push(item);
      sessionNewCommentIds.add(id);
      pendingComposer = null;
      renderComments();
      showToast('Comment added. Click Save when ready.');
    });

    var cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'sb-exp-btn sb-exp-btn-sm';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.addEventListener('click', function () {
      pendingComposer = null;
      renderComments();
    });

    row.appendChild(addBtn);
    row.appendChild(cancelBtn);
    box.appendChild(row);
    setTimeout(function () { ta.focus(); }, 0);
    return box;
  }

  function renderCommentCard(c) {
    var card = document.createElement('div');
    card.className = 'sb-exp-comment-card' + (c.status === 'resolved' ? ' is-resolved' : '');

    var meta = document.createElement('div');
    meta.className = 'sb-exp-comment-meta';
    var authorSpan = document.createElement('span');
    authorSpan.className = 'sb-exp-author';
    authorSpan.textContent = c.author ? c.author : (sessionNewCommentIds.has(c.id) ? 'You (unsaved)' : 'Spec comment');
    var statusSpan = document.createElement('span');
    statusSpan.textContent = c.status === 'resolved' ? 'Resolved' : 'Open';
    meta.appendChild(authorSpan);
    meta.appendChild(statusSpan);
    card.appendChild(meta);

    var quoteText = (c.target && c.target.quote) || c.anchorSnippet || c.anchorHeading || '';
    var locPrefix = '';
    if (c.target && c.target.kind === 'tableCell' && typeof c.target.row === 'number' && typeof c.target.col === 'number') {
      locPrefix = (c.target.row === 0 ? 'Header' : 'Row ' + c.target.row) + ' · Col ' + c.target.col + ': ';
    } else if (c.target && c.target.kind === 'tableRow' && typeof c.target.row === 'number') {
      locPrefix = (c.target.row === 0 ? 'Header row' : 'Row ' + c.target.row) + ': ';
    }
    if (quoteText || locPrefix) {
      var quoteBtn = document.createElement('div');
      quoteBtn.className = 'sb-exp-quote';
      quoteBtn.textContent = locPrefix + quoteText;
      quoteBtn.title = 'Jump to section';
      quoteBtn.addEventListener('click', function () { jumpToComment(c); });
      card.appendChild(quoteBtn);
    }

    var body = document.createElement('div');
    body.className = 'sb-exp-comment-text';
    body.textContent = c.text;
    card.appendChild(body);

    if (Array.isArray(c.replies) && c.replies.length > 0) {
      var repliesWrap = document.createElement('div');
      repliesWrap.className = 'sb-exp-replies';
      for (var r = 0; r < c.replies.length; r++) {
        var rep = c.replies[r];
        var repEl = document.createElement('div');
        repEl.className = 'sb-exp-reply';
        var repAuthor = rep && rep.author ? rep.author + ': ' : '';
        repEl.textContent = repAuthor + (typeof rep === 'string' ? rep : (rep.text || ''));
        repliesWrap.appendChild(repEl);
      }
      card.appendChild(repliesWrap);
    }

    var actions = document.createElement('div');
    actions.className = 'sb-exp-comment-actions';

    var replyBtn = document.createElement('button');
    replyBtn.type = 'button';
    replyBtn.className = 'sb-exp-btn sb-exp-btn-sm';
    replyBtn.textContent = 'Reply';
    replyBtn.addEventListener('click', function () {
      if (card.querySelector('.sb-exp-reply-form')) return;
      var form = document.createElement('div');
      form.className = 'sb-exp-reply-form';
      form.style.display = 'flex';
      form.style.flexDirection = 'column';
      form.style.gap = '6px';
      var rta = document.createElement('textarea');
      rta.className = 'sb-exp-textarea';
      rta.style.minHeight = '48px';
      rta.placeholder = 'Write a reply...';
      rta.setAttribute('aria-label', 'Reply text');
      var rrow = document.createElement('div');
      rrow.className = 'sb-exp-comment-actions';
      var postBtn = document.createElement('button');
      postBtn.type = 'button';
      postBtn.className = 'sb-exp-btn sb-exp-btn-sm is-primary';
      postBtn.textContent = 'Post reply';
      postBtn.addEventListener('click', function () {
        var rtext = rta.value.trim();
        if (!rtext) { rta.focus(); return; }
        if (!Array.isArray(c.replies)) c.replies = [];
        var idx = c.replies.length;
        c.replies.push({ text: rtext });
        sessionNewReplyKeys.add(c.id + '::' + idx);
        renderComments();
      });
      var rcancel = document.createElement('button');
      rcancel.type = 'button';
      rcancel.className = 'sb-exp-btn sb-exp-btn-sm';
      rcancel.textContent = 'Cancel';
      rcancel.addEventListener('click', function () { form.remove(); });
      rrow.appendChild(postBtn);
      rrow.appendChild(rcancel);
      form.appendChild(rta);
      form.appendChild(rrow);
      card.appendChild(form);
      rta.focus();
    });
    actions.appendChild(replyBtn);

    var toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'sb-exp-btn sb-exp-btn-sm';
    toggleBtn.textContent = c.status === 'resolved' ? 'Reopen' : 'Resolve';
    toggleBtn.addEventListener('click', function () {
      c.status = c.status === 'resolved' ? 'open' : 'resolved';
      renderComments();
    });
    actions.appendChild(toggleBtn);

    if (sessionNewCommentIds.has(c.id)) {
      var delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'sb-exp-btn sb-exp-btn-sm';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', function () {
        state.comments = state.comments.filter(function (x) { return x.id !== c.id; });
        sessionNewCommentIds.delete(c.id);
        renderComments();
      });
      actions.appendChild(delBtn);
    }

    card.appendChild(actions);
    return card;
  }

  function renderComments() {
    if (!sidebarBody) return;
    sidebarBody.textContent = '';

    var openList = [];
    var resolvedList = [];
    for (var i = 0; i < state.comments.length; i++) {
      if (state.comments[i].status === 'resolved') resolvedList.push(state.comments[i]);
      else openList.push(state.comments[i]);
    }
    if (countBadge) countBadge.textContent = String(openList.length);

    var composerEl = renderComposer();
    if (composerEl) sidebarBody.appendChild(composerEl);

    if (openList.length === 0 && resolvedList.length === 0 && !composerEl) {
      var empty = document.createElement('div');
      empty.className = 'sb-exp-empty';
      empty.textContent = 'No comments yet. Select text or click "+ Comment" on any block.';
      sidebarBody.appendChild(empty);
    }

    for (var j = 0; j < openList.length; j++) {
      sidebarBody.appendChild(renderCommentCard(openList[j]));
    }

    if (resolvedList.length > 0) {
      var resToggle = document.createElement('button');
      resToggle.type = 'button';
      resToggle.className = 'sb-exp-btn sb-exp-btn-sm';
      resToggle.textContent = (resolvedOpen ? 'Hide ' : 'Show ') + resolvedList.length + ' resolved';
      resToggle.addEventListener('click', function () {
        resolvedOpen = !resolvedOpen;
        renderComments();
      });
      sidebarBody.appendChild(resToggle);

      if (resolvedOpen) {
        for (var k = 0; k < resolvedList.length; k++) {
          sidebarBody.appendChild(renderCommentCard(resolvedList[k]));
        }
      }
    }

    syncBlockHighlights();
  }

  function startBlockComment(blockEl, quoteText, targetOverride) {
    var idx = Number(blockEl.getAttribute('data-exp-block-idx'));
    var heading = blockEl.getAttribute('data-exp-heading') || '';
    var btype = blockEl.getAttribute('data-exp-block-type') || 'block';
    var snippet = (blockEl.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 90);
    var target = targetOverride || (quoteText
      ? { kind: 'text', quote: quoteText.slice(0, 220) }
      : { kind: btype === 'heading' ? 'section' : 'block' });
    pendingComposer = {
      anchorBlockIndex: Number.isFinite(idx) ? idx : undefined,
      anchorHeading: heading || undefined,
      anchorSnippet: snippet || undefined,
      anchorBlockType: btype,
      target: target,
      preview: quoteText ? ('"' + quoteText.slice(0, 80) + '"') : (snippet ? snippet.slice(0, 80) : 'Block comment')
    };
    openCommentsPanel();
    renderComments();
  }

  // Block-level "+ Comment" buttons
  articleEl.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('.sb-exp-block-add-btn') : null;
    if (!btn) return;
    var blockEl = btn.closest('.sb-exp-block');
    if (blockEl) startBlockComment(blockEl, '', null);
  });

  function getCellCoords(cellEl) {
    if (!cellEl) return null;
    var tr = cellEl.closest('tr');
    var table = cellEl.closest('table');
    if (!tr || !table) return null;
    var cells = tr.querySelectorAll('th, td');
    var colIdx = 1;
    for (var i = 0; i < cells.length; i++) {
      if (cells[i] === cellEl) { colIdx = i + 1; break; }
    }
    var rowIdx = 0;
    if (!tr.closest('thead')) {
      var bodyRows = table.querySelectorAll('tbody tr');
      for (var r = 0; r < bodyRows.length; r++) {
        if (bodyRows[r] === tr) { rowIdx = r + 1; break; }
      }
    }
    return { row: rowIdx, col: colIdx, tr: tr, cell: cellEl };
  }

  // Table cell/row click popover
  var pendingTableTarget = null;
  function hideTablePop() {
    if (tablePopEl) tablePopEl.hidden = true;
    pendingTableTarget = null;
  }

  articleEl.addEventListener('click', function (e) {
    var cellEl = e.target && e.target.closest ? e.target.closest('.spec-table-wrap td, .spec-table-wrap th') : null;
    if (!cellEl || !tablePopEl) {
      if (tablePopEl && !tablePopEl.contains(e.target)) hideTablePop();
      return;
    }
    var sel = window.getSelection();
    if (sel && !sel.isCollapsed && sel.toString().trim()) {
      hideTablePop();
      return;
    }
    var blockEl = cellEl.closest('.sb-exp-block');
    var coords = getCellCoords(cellEl);
    if (!blockEl || !coords) return;
    pendingTableTarget = { blockEl: blockEl, coords: coords };
    var rect = cellEl.getBoundingClientRect();
    tablePopEl.style.left = Math.max(12, Math.min(window.innerWidth - 230, rect.left + rect.width / 2 - 105)) + 'px';
    tablePopEl.style.top = Math.max(56, rect.top - 40) + 'px';
    tablePopEl.hidden = false;
  });

  if (tablePopEl) {
    tablePopEl.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-exp-table-comment]') : null;
      if (!btn || !pendingTableTarget) return;
      var mode = btn.getAttribute('data-exp-table-comment');
      var info = pendingTableTarget;
      hideTablePop();
      var cellText = (info.coords.cell.textContent || '').replace(/\\s+/g, ' ').trim();
      var rowText = (info.coords.tr.textContent || '').replace(/\\s+/g, ' ').trim();
      if (mode === 'cell') {
        startBlockComment(info.blockEl, cellText || ('Row ' + info.coords.row + ' Col ' + info.coords.col), {
          kind: 'tableCell',
          row: info.coords.row,
          col: info.coords.col,
          quote: cellText.slice(0, 220)
        });
      } else {
        startBlockComment(info.blockEl, rowText || ('Row ' + info.coords.row), {
          kind: 'tableRow',
          row: info.coords.row,
          quote: rowText.slice(0, 220)
        });
      }
    });
  }

  document.addEventListener('click', function (e) {
    if (!tablePopEl || tablePopEl.hidden) return;
    if (tablePopEl.contains(e.target)) return;
    if (e.target && e.target.closest && e.target.closest('.spec-table-wrap td, .spec-table-wrap th')) return;
    hideTablePop();
  });

  // Text-selection floating "Comment" button
  var pendingSelection = null;
  function hideSelectionPop() {
    if (selPopBtn) selPopBtn.hidden = true;
    pendingSelection = null;
  }

  document.addEventListener('selectionchange', function () {
    if (!selPopBtn) return;
    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      hideSelectionPop();
      return;
    }
    var text = sel.toString().trim();
    if (!text) {
      hideSelectionPop();
      return;
    }
    var range = sel.getRangeAt(0);
    var node = range.commonAncestorContainer;
    var el = node.nodeType === 1 ? node : node.parentElement;
    var blockEl = el && el.closest ? el.closest('.sb-exp-block') : null;
    if (!blockEl || !articleEl.contains(blockEl)) {
      hideSelectionPop();
      return;
    }
    var rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      hideSelectionPop();
      return;
    }
    var cellEl = el && el.closest ? el.closest('.spec-table-wrap td, .spec-table-wrap th') : null;
    var coords = cellEl ? getCellCoords(cellEl) : null;
    hideTablePop();
    pendingSelection = { blockEl: blockEl, text: text, coords: coords };
    selPopBtn.style.left = Math.max(12, Math.min(window.innerWidth - 130, rect.left + rect.width / 2 - 48)) + 'px';
    selPopBtn.style.top = Math.max(56, rect.top - 36) + 'px';
    selPopBtn.hidden = false;
  });

  if (selPopBtn) {
    selPopBtn.addEventListener('mousedown', function (e) { e.preventDefault(); });
    selPopBtn.addEventListener('click', function () {
      if (!pendingSelection) return;
      var selCopy = pendingSelection;
      hideSelectionPop();
      var sel = window.getSelection();
      if (sel) sel.removeAllRanges();
      var targetOverride = selCopy.coords
        ? {
            kind: 'tableCell',
            row: selCopy.coords.row,
            col: selCopy.coords.col,
            quote: selCopy.text.slice(0, 220)
          }
        : null;
      startBlockComment(selCopy.blockEl, selCopy.text, targetOverride);
    });
  }

  // Toggle comments panel
  if (toggleCommentsBtn && shellEl) {
    toggleCommentsBtn.addEventListener('click', function () {
      var hidden = shellEl.classList.toggle('is-comments-hidden');
      toggleCommentsBtn.setAttribute('aria-expanded', String(!hidden));
    });
  }

  // Tables: horizontal scroll shadow + freeze rows/columns controls
  function applyTableFreeze(wrap, freezeRows, freezeCols) {
    var table = wrap.querySelector('table');
    if (!table) return;
    wrap.setAttribute('data-freeze-rows', String(freezeRows));
    wrap.setAttribute('data-freeze-cols', String(freezeCols));

    var allRows = table.querySelectorAll('tr');
    for (var r = 0; r < allRows.length; r++) {
      allRows[r].classList.remove('freeze-row');
      var cells = allRows[r].querySelectorAll('th, td');
      for (var c = 0; c < cells.length; c++) {
        cells[c].classList.remove('freeze-col', 'freeze-col-last');
        cells[c].style.left = '';
        cells[c].style.top = '';
      }
    }

    if (freezeCols > 0 && allRows.length > 0) {
      var firstCells = allRows[0].querySelectorAll('th, td');
      var colOffsets = [];
      var leftAcc = 0;
      for (var ci = 0; ci < Math.min(freezeCols, firstCells.length); ci++) {
        colOffsets.push(leftAcc);
        leftAcc += firstCells[ci].getBoundingClientRect().width;
      }
      for (var ri = 0; ri < allRows.length; ri++) {
        var rowCells = allRows[ri].querySelectorAll('th, td');
        for (var cj = 0; cj < colOffsets.length && cj < rowCells.length; cj++) {
          rowCells[cj].classList.add('freeze-col');
          if (cj === colOffsets.length - 1) rowCells[cj].classList.add('freeze-col-last');
          rowCells[cj].style.left = colOffsets[cj] + 'px';
        }
      }
    }

    if (freezeRows > 0 && allRows.length > 0) {
      var topAcc = 0;
      for (var fr = 0; fr < Math.min(freezeRows, allRows.length); fr++) {
        var tr = allRows[fr];
        tr.classList.add('freeze-row');
        var trCells = tr.querySelectorAll('th, td');
        for (var tc = 0; tc < trCells.length; tc++) {
          trCells[tc].style.top = topAcc + 'px';
        }
        topAcc += tr.getBoundingClientRect().height;
      }
    }
  }

  function initTables() {
    var wraps = articleEl.querySelectorAll('.spec-table-wrap');
    for (var i = 0; i < wraps.length; i++) {
      (function (wrap) {
        var table = wrap.querySelector('table');
        if (!table) return;
        var allRows = table.querySelectorAll('tr');
        var firstCells = allRows.length > 0 ? allRows[0].querySelectorAll('th, td') : [];
        var maxFreezeRows = Math.min(6, allRows.length);
        var maxFreezeCols = Math.min(6, firstCells.length);
        var initRows = Math.max(0, Math.min(maxFreezeRows, Number(wrap.getAttribute('data-freeze-rows')) || 0));
        var initCols = Math.max(0, Math.min(maxFreezeCols, Number(wrap.getAttribute('data-freeze-cols')) || 0));

        var bar = document.createElement('div');
        bar.className = 'sb-exp-table-bar';

        var rowLabel = document.createElement('label');
        rowLabel.textContent = 'Freeze rows ';
        var rowSel = document.createElement('select');
        rowSel.className = 'sb-exp-table-select';
        rowSel.setAttribute('aria-label', 'Freeze rows');
        for (var r = 0; r <= maxFreezeRows; r++) {
          var ropt = document.createElement('option');
          ropt.value = String(r);
          ropt.textContent = String(r);
          if (r === initRows) ropt.selected = true;
          rowSel.appendChild(ropt);
        }
        rowLabel.appendChild(rowSel);
        bar.appendChild(rowLabel);

        var colLabel = document.createElement('label');
        colLabel.textContent = 'Freeze cols ';
        var colSel = document.createElement('select');
        colSel.className = 'sb-exp-table-select';
        colSel.setAttribute('aria-label', 'Freeze columns');
        for (var c = 0; c <= maxFreezeCols; c++) {
          var copt = document.createElement('option');
          copt.value = String(c);
          copt.textContent = String(c);
          if (c === initCols) copt.selected = true;
          colSel.appendChild(copt);
        }
        colLabel.appendChild(colSel);
        bar.appendChild(colLabel);

        var hint = document.createElement('span');
        hint.className = 'sb-exp-table-hint';
        hint.textContent = 'Click any cell to comment on cell or row';
        bar.appendChild(hint);

        wrap.parentNode.insertBefore(bar, wrap);

        function refreshFreeze() {
          applyTableFreeze(wrap, Number(rowSel.value) || 0, Number(colSel.value) || 0);
        }
        rowSel.addEventListener('change', refreshFreeze);
        colSel.addEventListener('change', refreshFreeze);

        wrap.addEventListener('scroll', function () {
          wrap.classList.toggle('is-scrolled-x', wrap.scrollLeft > 0);
        });

        refreshFreeze();
      })(wraps[i]);
    }
  }

  // Interactive diagrams: click-to-focus shield, fullscreen toggle, and pan/zoom for SVG diagrams
  function postDiagramRefit(card) {
    var iframe = card ? card.querySelector('.sb-exp-diagram-iframe') : null;
    if (iframe && iframe.contentWindow) {
      try {
        iframe.contentWindow.postMessage({ type: 'sb-diagram-refit' }, '*');
      } catch (e) {}
    }
  }

  function setCardFullscreen(card, next) {
    if (!card) return;
    card.classList.toggle('is-fullscreen', next);
    var fsBtn = card.querySelector('[data-exp-fullscreen="toggle"]');
    if (fsBtn) {
      fsBtn.textContent = next ? 'Exit fullscreen' : 'Fullscreen';
      fsBtn.setAttribute('aria-pressed', String(next));
    }
    var vp = card.querySelector('.sb-exp-diagram-viewport');
    if (vp && next) vp.classList.add('is-interactive');
    setTimeout(function () { postDiagramRefit(card); }, 60);
  }

  function initDiagrams() {
    var cards = document.querySelectorAll('.sb-exp-diagram-card');
    for (var cIdx = 0; cIdx < cards.length; cIdx++) {
      (function (card) {
        var fsBtn = card.querySelector('[data-exp-fullscreen="toggle"]');
        if (fsBtn) {
          fsBtn.addEventListener('click', function () {
            var next = !card.classList.contains('is-fullscreen');
            setCardFullscreen(card, next);
          });
        }
      })(cards[cIdx]);
    }

    var viewports = document.querySelectorAll('.sb-exp-diagram-viewport');
    for (var i = 0; i < viewports.length; i++) {
      (function (vp) {
        var shield = vp.querySelector('.sb-exp-diagram-shield');
        if (shield) {
          shield.addEventListener('click', function () {
            vp.classList.add('is-interactive');
          });
        }
        var stage = vp.querySelector('.sb-exp-diagram-svg-stage');
        if (!stage) return;

        var scale = 1;
        var tx = 0;
        var ty = 0;
        var dragging = false;
        var startX = 0;
        var startY = 0;

        function applyTransform() {
          stage.style.transform = 'translate(' + tx + 'px, ' + ty + 'px) scale(' + scale + ')';
        }

        vp.addEventListener('wheel', function (e) {
          if (!vp.classList.contains('is-interactive')) return;
          e.preventDefault();
          var factor = e.deltaY < 0 ? 1.12 : 0.89;
          scale = Math.max(0.25, Math.min(5, scale * factor));
          applyTransform();
        }, { passive: false });

        stage.addEventListener('pointerdown', function (e) {
          if (!vp.classList.contains('is-interactive')) return;
          dragging = true;
          startX = e.clientX - tx;
          startY = e.clientY - ty;
          stage.classList.add('is-dragging');
          if (stage.setPointerCapture) stage.setPointerCapture(e.pointerId);
        });

        stage.addEventListener('pointermove', function (e) {
          if (!dragging) return;
          tx = e.clientX - startX;
          ty = e.clientY - startY;
          applyTransform();
        });

        stage.addEventListener('pointerup', function () {
          dragging = false;
          stage.classList.remove('is-dragging');
        });

        var card = vp.closest('.sb-exp-diagram-card');
        if (card) {
          var zoomIn = card.querySelector('[data-exp-zoom="in"]');
          var zoomOut = card.querySelector('[data-exp-zoom="out"]');
          var reset = card.querySelector('[data-exp-zoom="reset"]');
          if (zoomIn) zoomIn.addEventListener('click', function () {
            vp.classList.add('is-interactive');
            scale = Math.min(5, scale * 1.2);
            applyTransform();
          });
          if (zoomOut) zoomOut.addEventListener('click', function () {
            vp.classList.add('is-interactive');
            scale = Math.max(0.25, scale / 1.2);
            applyTransform();
          });
          if (reset) reset.addEventListener('click', function () {
            scale = 1; tx = 0; ty = 0;
            applyTransform();
          });
        }
      })(viewports[i]);
    }

    document.addEventListener('click', function (e) {
      var active = document.querySelectorAll('.sb-exp-diagram-viewport.is-interactive');
      for (var i = 0; i < active.length; i++) {
        var card = active[i].closest('.sb-exp-diagram-card');
        if (card && !card.classList.contains('is-fullscreen') && !card.contains(e.target)) {
          active[i].classList.remove('is-interactive');
        }
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      hideTablePop();
      var fsCards = document.querySelectorAll('.sb-exp-diagram-card.is-fullscreen');
      if (fsCards.length > 0) {
        for (var f = 0; f < fsCards.length; f++) {
          setCardFullscreen(fsCards[f], false);
        }
        return;
      }
      var active = document.querySelectorAll('.sb-exp-diagram-viewport.is-interactive');
      for (var i = 0; i < active.length; i++) {
        active[i].classList.remove('is-interactive');
      }
    });
  }

  // Save flow: prompt for reviewer name, stamp session comments/replies, download new HTML
  function updateFilenamePreview() {
    if (!filenamePreview || !nameInput) return;
    var val = nameInput.value.trim() || 'your-name';
    filenamePreview.textContent = buildFilename(val, new Date());
  }

  function stampSessionAuthors(reviewerName) {
    for (var i = 0; i < state.comments.length; i++) {
      var c = state.comments[i];
      if (sessionNewCommentIds.has(c.id)) {
        c.author = reviewerName;
      }
      if (Array.isArray(c.replies)) {
        for (var r = 0; r < c.replies.length; r++) {
          var key = c.id + '::' + r;
          if (sessionNewReplyKeys.has(key)) {
            if (typeof c.replies[r] === 'string') {
              c.replies[r] = { text: c.replies[r], author: reviewerName };
            } else {
              c.replies[r].author = reviewerName;
            }
          }
        }
      }
    }
    sessionNewCommentIds.clear();
    sessionNewReplyKeys.clear();
  }

  function performSaveDownload(reviewerName) {
    stampSessionAuthors(reviewerName);
    lastSavedName = reviewerName;
    try {
      sessionStorage.setItem(STORAGE_KEY, reviewerName);
      localStorage.setItem(STORAGE_KEY, reviewerName);
    } catch (e) {}

    renderComments();

    // Sync JSON payload into live script element, then clone cleanly for serialization.
    dataEl.textContent = escapeJsonForScript(JSON.stringify(state));

    var docClone = document.documentElement.cloneNode(true);
    var clonedDialog = docClone.querySelector('#sb-exp-save-dialog');
    if (clonedDialog) clonedDialog.removeAttribute('open');
    var clonedPop = docClone.querySelector('#sb-exp-selection-pop');
    if (clonedPop) clonedPop.setAttribute('hidden', '');
    var clonedTablePop = docClone.querySelector('#sb-exp-table-pop');
    if (clonedTablePop) clonedTablePop.setAttribute('hidden', '');
    var clonedToast = docClone.querySelector('#sb-exp-toast');
    if (clonedToast) {
      clonedToast.setAttribute('hidden', '');
      clonedToast.textContent = '';
    }
    var clonedSidebar = docClone.querySelector('#sb-exp-sidebar-body');
    if (clonedSidebar) clonedSidebar.textContent = '';
    var clonedBars = docClone.querySelectorAll('.sb-exp-table-bar');
    for (var b = 0; b < clonedBars.length; b++) {
      clonedBars[b].remove();
    }
    var clonedFs = docClone.querySelectorAll('.sb-exp-diagram-card.is-fullscreen');
    for (var f = 0; f < clonedFs.length; f++) {
      clonedFs[f].classList.remove('is-fullscreen');
    }
    var clonedInteractive = docClone.querySelectorAll('.sb-exp-diagram-viewport.is-interactive');
    for (var i = 0; i < clonedInteractive.length; i++) {
      clonedInteractive[i].classList.remove('is-interactive');
    }

    var finalHtml = '<!doctype html>\\n' + docClone.outerHTML;
    var fileName = buildFilename(reviewerName, new Date());
    var blob = new Blob([finalHtml], { type: 'text/html;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    showToast('Saved ' + fileName);
  }

  if (saveBtn && saveDialog && nameInput) {
    saveBtn.addEventListener('click', function () {
      nameInput.value = lastSavedName || '';
      nameInput.removeAttribute('aria-invalid');
      if (nameError) nameError.textContent = '';
      updateFilenamePreview();
      saveDialog.returnValue = '';
      saveDialog.showModal();
      nameInput.focus();
      nameInput.select();
    });

    nameInput.addEventListener('input', function () {
      nameInput.removeAttribute('aria-invalid');
      if (nameError) nameError.textContent = '';
      updateFilenamePreview();
    });

    if (saveForm) {
      saveForm.addEventListener('submit', function (e) {
        var submitter = e.submitter;
        if (submitter && submitter.value === 'cancel') return;
        var val = nameInput.value.trim();
        if (!val) {
          e.preventDefault();
          nameInput.setAttribute('aria-invalid', 'true');
          if (nameError) nameError.textContent = 'Enter your name before saving.';
          nameInput.focus();
        }
      });
    }

    saveDialog.addEventListener('close', function () {
      var result = saveDialog.returnValue;
      saveDialog.returnValue = '';
      if (result === 'save') {
        var val = nameInput.value.trim();
        if (val) performSaveDownload(val);
      }
    });
  }

  initTables();
  initDiagrams();
  renderComments();
})();`;
}
