import { saveItemsOrder } from '../supabase.js';
import { state } from './store.js';
import { escapeHtml, tr } from './shared.js';
import { renderListBoard } from './board.js';

let saveToastTimer = null;
/* ---------- ИНДИКАТОР АВТОСОХРАНЕНИЯ + UNDO ---------- */
export function captureMoveSnapshot() {
  if (!state.activeListState?.items) return;
  state.lastMoveSnapshot = state.activeListState.items.map((it) => ({
    id: it.id,
    tier: it.tier,
    position: it.position
  }));
}

async function performUndoLastMove() {
  if (!state.lastMoveSnapshot || !state.activeListState?.items) return;
  const snapMap = new Map(state.lastMoveSnapshot.map((s) => [String(s.id), s]));
  state.lastMoveSnapshot = null;

  state.activeListState.items.forEach((it) => {
    const prev = snapMap.get(String(it.id));
    if (prev) {
      it.tier = prev.tier;
      it.position = prev.position;
    }
  });

  state.activeListState.items.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  renderListBoard();

  const updates = state.activeListState.items.map((it) => ({
    id: it.id,
    tier: it.tier,
    position: it.position
  }));

  notifySaveStatus('saving');
  try {
    await saveItemsOrder(updates);
    notifySaveStatus('saved', `✓ ${tr('Undone', 'Отменено')}`);
  } catch (err) {
    console.error(err);
    notifySaveStatus('error');
  }
}

export function notifySaveStatus(status, customText = '', allowUndo = false) {
  let toastEl = document.getElementById('saveStatusToast');
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.id = 'saveStatusToast';
    toastEl.className = 'save-toast';
    document.body.appendChild(toastEl);
  }

  clearTimeout(saveToastTimer);
  const showUndoBtn = allowUndo && status === 'saved' && Boolean(state.lastMoveSnapshot);
  toastEl.className = `save-toast is-visible save-toast--${status}${showUndoBtn ? ' has-undo' : ''}`;

  let text = customText;
  if (!text) {
    if (status === 'saving') text = `⏳ ${tr('Saving...', 'Сохранение...')}`;
    else if (status === 'saved') text = `✓ ${tr('Saved', 'Сохранено')}`;
    else text = `✕ ${tr('Save failed', 'Ошибка сохранения')}`;
  }

  toastEl.innerHTML = showUndoBtn
    ? `<span>${escapeHtml(text)}</span><button type="button" class="save-toast__undo" id="toastUndoBtn">↩ ${tr('Undo', 'Отменить')}</button>`
    : `<span>${escapeHtml(text)}</span>`;

  if (showUndoBtn) {
    document.getElementById('toastUndoBtn')?.addEventListener('click', () => {
      performUndoLastMove();
    });
  }

  if (status !== 'saving') {
    const timeoutMs = status === 'error' ? 3500 : showUndoBtn ? 4200 : 1600;
    saveToastTimer = setTimeout(() => {
      toastEl.classList.remove('is-visible', 'has-undo');
    }, timeoutMs);
  }
}
