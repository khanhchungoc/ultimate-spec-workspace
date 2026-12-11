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

  function jumpToComment(comment) {
    var el = findBlockEl(comment);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('is-flash');
    setTimeout(function () { el.classList.remove('is-flash'); }, 1200);
  }

  function syncBlockHighlights() {
    var blocks = articleEl.querySelectorAll('.sb-exp-block');
    for (var i = 0; i < blocks.length; i++) {
      blocks[i].classList.remove('is-commented');
    }
    for (var j = 0; j < state.comments.length; j++) {
      var c = state.comments[j];
      if (c.status === 'resolved') continue;
      var el = findBlockEl(c);
      if (el) el.classList.add('is-commented');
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
    if (quoteText) {
      var quoteBtn = document.createElement('div');
      quoteBtn.className = 'sb-exp-quote';
      quoteBtn.textContent = quoteText;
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
    pendingSelection = { blockEl: blockEl, text: text };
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
      startBlockComment(selCopy.blockEl, selCopy.text, null);
    });
  }

  // Toggle comments panel
  if (toggleCommentsBtn && shellEl) {
    toggleCommentsBtn.addEventListener('click', function () {
      var hidden = shellEl.classList.toggle('is-comments-hidden');
      toggleCommentsBtn.setAttribute('aria-expanded', String(!hidden));
    });
  }

  // Interactive diagrams: click-to-focus shield + pan/zoom for SVG diagrams
  function initDiagrams() {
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
        if (card && !card.contains(e.target)) {
          active[i].classList.remove('is-interactive');
        }
      }
    });

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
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
    var clonedToast = docClone.querySelector('#sb-exp-toast');
    if (clonedToast) {
      clonedToast.setAttribute('hidden', '');
      clonedToast.textContent = '';
    }
    var clonedSidebar = docClone.querySelector('#sb-exp-sidebar-body');
    if (clonedSidebar) clonedSidebar.textContent = '';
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

  initDiagrams();
  renderComments();
})();`;
}
